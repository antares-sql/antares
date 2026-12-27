import customizations from 'common/customizations';
import { ClientCode, ClientParams, SchemaInfos, TableForeign } from 'common/interfaces/antares';
import { ColumnCheck, ConversionPreview, ConversionTarget, SchemaFacts } from 'common/interfaces/conversion';
import { conflictKey, CopyConflict, CopySchemaParams, CopyTable, DataCopyTaskData, ReplacedTable } from 'common/interfaces/copy';
import { ExportConversion, ExportOptions } from 'common/interfaces/exporter';
import { convertSchema, neededChecks } from 'common/libs/conversion/convertSchema';

import { checkCopy, checkSource } from '../copy/checkCopy';
import { DatabaseClient, hasCapability, requireCapability } from '../db/core/contracts';
import { groupForeignKeys } from '../db/core/SchemaReader';
import { loadEngine } from '../db/EngineRegistry';

export interface PreviewOptions {
   /** Connection of the readings, to stop them (`killTabQuery`) */
   tabUid?: string;
   signal?: AbortSignal;
   /** Tables read so far. `isReadingRows`: the ones whose rows have something to tell, the longest part */
   onProgress?: (progress: { done: number; total: number; table: string; isReadingRows: boolean }) => void;
}

type SourceParams = Pick<CopySchemaParams, 'schema' | 'tables'>;
type TargetParams = SourceParams & Pick<CopySchemaParams, 'targetSchema' | 'isNewSchema'>;

/** Where the tables go: the schema of a connection, with what is already there, or a file */
interface Destination { tables: CopyTable[]; conversionTarget: ConversionTarget; to?: SchemaInfos }

async function connectionDestination (source: DatabaseClient, target: DatabaseClient, params: TargetParams): Promise<Destination> {
   const { to, tables } = await checkCopy(source, target, params);
   if (!target.serverVersion) await target.loadServerVersion();
   return {
      tables,
      to,
      conversionTarget: {
         client: target._client,
         version: target.serverVersion,
         takenNames: to ? await (await loadEngine(target._client)).createSchemaReader(target).getTakenNames(params.targetSchema) : []
      }
   };
}

/** A file is for the oldest supported version: the later ones can run it too */
async function fileDestination (source: DatabaseClient, client: ClientCode, params: SourceParams): Promise<Destination> {
   if (!source) throw new Error('The connection must be open');
   if (!customizations[client]?.conversion) throw new Error(`Unknown database client: ${client}`);
   const { tables } = await checkSource(source, params, true);
   const { minSupportedVersion } = customizations[client];
   return { tables, conversionTarget: { client, ...(minSupportedVersion ? { version: { number: minSupportedVersion } } : {}) } };
}

/** The structure of the tables to convert */
async function readTables (source: DatabaseClient, { tables, conversionTarget }: Destination, params: SourceParams, options: PreviewOptions = {}) {
   const names = tables.map(({ table }) => table);
   const reader = (await loadEngine(source._client)).createSchemaReader(source);
   let done = 0;
   const model = await reader.readSchema(params.schema, names, table => {
      options.signal?.throwIfAborted();
      options.onProgress?.({ done: done++, total: names.length, table, isReadingRows: false });
   });
   return { reader, model, checks: neededChecks(model, conversionTarget) };
}

const isSameName = (a: string, b: string, client: ClientCode) =>
   customizations[client].conversion.sameNameIgnoringCase ? a.toLowerCase() === b.toLowerCase() : a === b;

/** What a copy to another engine would do. Nothing is written: the rows are read only where the structure is not enough */
export async function previewCopy (source: DatabaseClient, target: DatabaseClient, params: TargetParams & Pick<CopySchemaParams, 'choices'>, options: PreviewOptions = {}) {
   return preview(source, await connectionDestination(source, target, params), params, options);
}

/** The same for a file for another engine */
export async function previewFile (source: DatabaseClient, client: ClientCode, params: SourceParams & Pick<CopySchemaParams, 'choices'>, options: PreviewOptions = {}) {
   return preview(source, await fileDestination(source, client, params), params, options);
}

async function preview (source: DatabaseClient, destination: Destination, params: SourceParams & Pick<CopySchemaParams, 'choices'>, options: PreviewOptions): Promise<ConversionPreview> {
   const { to, conversionTarget } = destination;
   const { reader, model, checks } = await readTables(source, destination, params, options);
   const withRows = params.tables.filter(({ includeContent }) => includeContent).map(({ table }) => table);
   const measured = model.tables.filter(({ name }) => checks[name] && withRows.includes(name));
   // Without rows there is nothing to know of them
   const facts: SchemaFacts = Object.fromEntries(Object.entries(checks).map(([table, columns]) =>
      [table, Object.fromEntries(Object.keys(columns).map(column => [column, {}]))]));
   for (const [done, { name, columns }] of measured.entries()) {
      options.signal?.throwIfAborted();
      options.onProgress?.({ done, total: measured.length, table: name, isReadingRows: true });
      facts[name] = await reader.measure({ schema: params.schema, table: name }, columns, checks[name], options.tabUid);
   }
   options.signal?.throwIfAborted();

   const converted = convertSchema(model, conversionTarget, facts, params.choices);
   return { ...converted, model, target: conversionTarget, facts, existing: existingTables(converted.tables, to, conversionTarget.client) };
}

const existingTables = (tables: { name: string }[], to: SchemaInfos | undefined, client: ClientCode) => (to?.tables ?? [])
   .filter(({ name }) => tables.some(table => isSameName(table.name, name, client)))
   .map(({ name }) => name);

/** The rows were read before the structure changed */
const isMissing = (checks: Record<string, Record<string, ColumnCheck[]>>, facts: SchemaFacts) =>
   Object.entries(checks).some(([table, columns]) => Object.keys(columns).some(column => !facts[table]?.[column]));

/** The tables to replace, with their foreign keys. Refused if a table that stays has one to them */
async function replacedTables (target: DatabaseClient, schema: string, to: SchemaInfos, names: string[]) {
   const replaced: ReplacedTable[] = [];
   for (const { name, type } of to.tables) {
      if (type !== 'table') continue;
      const foreigns = groupForeignKeys(await target.getKeyUsage({ schema, table: name }) as TableForeign[], schema);
      if (names.includes(name)) {
         replaced.push({ name, foreigns: foreigns.map(({ name, refTable }) => ({ name, refTable })) });
         continue;
      }
      const reference = foreigns.find(({ refSchema, refTable }) => refSchema === schema && names.includes(refTable));
      if (reference) throw new Error(`The table "${reference.refTable}" of the destination can't be replaced: its table "${name}", that this copy doesn't replace, has a foreign key to it`);
   }
   return replaced;
}

/** The tables with the choices of the user, if nothing changed since the preview and nothing is left to solve */
async function convertTables (source: DatabaseClient, destination: Destination, params: SourceParams & Pick<CopySchemaParams, 'facts' | 'choices'>) {
   const { facts = {}, choices } = params;
   const { model, checks } = await readTables(source, destination, params);
   if (isMissing(checks, facts)) throw new Error('The structure of the source changed: check the differences again');

   const { tables, differences } = convertSchema(model, destination.conversionTarget, facts, choices);
   const unresolved = differences.find(({ level }) => level === 'unresolved');
   if (unresolved) throw new Error(`A difference of the table "${unresolved.table}" has to be solved first`);
   return {
      model: model.tables,
      tables,
      emptyTables: params.tables.filter(({ includeContent }) => !includeContent).map(({ table }) => table)
   };
}

/** Checks a file for another engine, and converts its tables with the choices of the user */
export async function prepareFile (source: DatabaseClient, params: SourceParams, { client, facts, choices }: ExportConversion): Promise<ExportOptions['conversion']> {
   const destination = await fileDestination(source, client, params);
   return { client, version: destination.conversionTarget.version?.number, ...await convertTables(source, destination, { ...params, facts, choices }) };
}

/**
 * Checks a copy to another engine, and converts its tables with the choices of the user. Before anything is written.
 * `conflicts`: tables of the destination the user didn't accept to lose.
 */
export async function prepareDataCopy (source: DatabaseClient, target: DatabaseClient, params: CopySchemaParams): Promise<{ conflicts: CopyConflict[] } | { data: DataCopyTaskData; replaced: CopyConflict[] }> {
   const { schema, targetSchema } = params;
   const destination = await connectionDestination(source, target, params);
   const { to } = destination;
   const converted = await convertTables(source, destination, params);

   const existing = existingTables(converted.tables, to, target._client);
   const view = to?.tables.find(({ name, type }) => type !== 'table' && existing.includes(name));
   if (view) throw new Error(`"${view.name}" is a view in the destination: a table with its name can't be created`);

   const conflicts = existing.map((name): CopyConflict => ({ type: 'table', name }));
   if (conflicts.some(conflict => !(params.replace ?? []).includes(conflictKey(conflict)))) return { conflicts };

   const replaced = existing.length ? await replacedTables(target, targetSchema, to, existing) : [];
   const sequences = existing.length ? await (await loadEngine(target._client)).getSequenceUsers?.(target, targetSchema) ?? {} : {};
   const replacedSequences = Object.entries(sequences)
      .filter(([, users]) => users.length && users.every(user => existing.includes(user)))
      .map(([name]) => name);

   const config = async (client: DatabaseClient) => await requireCapability(client, 'dbConfig').getDbConfig() as ClientParams['params'];
   return {
      replaced: conflicts,
      data: {
         source: { client: source._client, config: await config(source) },
         target: { client: target._client, config: { ...await config(target), schema: targetSchema } as ClientParams['params'] },
         conversion: {
            schema,
            targetSchema,
            ...converted,
            replaced,
            replacedSequences,
            collation: to ? await fullCollation(target, targetSchema) : undefined
         }
      }
   };
}

/** Collation of a MySQL schema, if its texts can have any character */
async function fullCollation (target: DatabaseClient, schema: string) {
   if (customizations[target._client].sqlDialect !== 'mysql' || !hasCapability(target, 'databaseCollation')) return undefined;
   const collation = await target.getDatabaseCollation({ database: schema }) as string;
   return collation?.startsWith('utf8mb4') ? collation : undefined;
}
