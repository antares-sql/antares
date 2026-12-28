import customizations from 'common/customizations';
import { MigrationParams, MigrationResponse, SchemaDiff, SchemaSnapshot } from 'common/interfaces/schemaDiff';
import { clientNames } from 'common/libs/clientNames';
import { compareSchemas } from 'common/libs/schemaDiff/compareSchemas';
import { migrationItems } from 'common/libs/schemaDiff/migrationItems';
import { applyRenames } from 'common/libs/schemaDiff/renames';

import { DatabaseClient } from '../db/core/contracts';
import { QueryDialect } from '../db/core/QueryDialect';
import { loadEngine, loadScriptEngine } from '../db/EngineRegistry';

/** Script for a destination that is still the one of the comparison */
export async function migrationScript ({ snapshots: { source, target }, options, choices, labels }: Pick<MigrationParams, 'snapshots' | 'options' | 'choices' | 'labels'>, date: Date, dialect?: QueryDialect): Promise<string> {
   if (!customizations[target.client].schemaMigration) throw new Error(`Migration scripts for ${clientNames.get(target.client) ?? target.client} are not available`);

   const diff = compareSchemas(source, target, options, choices.renames);
   const items = new Map(migrationItems(diff).map(item => [item.key, item]));
   const selected = choices.selected.filter(key => items.has(key) && !items.get(key).obstacle);
   const missing = selected.find(key => items.get(key).needs.some(need => !selected.includes(need)));
   if (missing) throw new Error(`"${items.get(missing).change?.name ?? items.get(missing).object.name}" needs something that is not selected`);

   const { createMigrationWriter } = await loadScriptEngine(target.client);
   const writer = createMigrationWriter({ source, target, diff, choices: { ...choices, selected }, dialect });
   if (!writer.statements.length) throw new Error('There is nothing to change');
   const pad = (value: number) => String(value).padStart(2, '0');
   const server = ({ client, version }: SchemaSnapshot) => `${clientNames.get(client) ?? client} ${version}`.trim();
   return writer.script([
      'Migration script written by Antares SQL',
      `Source: ${labels.source} (${server(source)})`,
      `Destination, changed by this script: ${labels.target} (${server(target)})`,
      `Date: ${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
   ]);
}

/** The objects of the script that are not in the destination as they were, or that weren't there */
export function changedObjects ({ snapshots: { source, target }, options, choices }: Pick<MigrationParams, 'snapshots' | 'options' | 'choices'>, current: SchemaSnapshot): string[] {
   const diff = compareSchemas(source, target, options, choices.renames);
   const selected = new Set(choices.selected);
   const { tables } = applyRenames(target, source, choices.renames);
   const chosen = migrationItems(diff).filter(({ key }) => selected.has(key)).map(({ object }) => object);
   const keyOf = ({ type, name, signature = '', table = '' }: SchemaDiff['objects'][number]) => JSON.stringify([type, name, signature, table]);
   /** As it's called in the destination */
   const touched = new Set(chosen.flatMap(object => {
      const { type, name, signature, table } = { ...object, name: object.target?.name ?? object.name };
      const oldTable = tables.get(table ?? '') ?? table;
      return [name, tables.get(name) ?? name].map(item => keyOf({ type, name: item, signature, table: oldTable } as SchemaDiff['objects'][number]));
   }));
   const all = { columnOrder: true, comments: true, collation: true, definer: true, tableOptions: true };
   return compareSchemas({ ...target }, current, all).objects
      .filter(object => object.status !== 'equal' && touched.has(keyOf(object)))
      .map(({ name }) => name);
}

/** Reads the destination again, then writes the script: if an object of it is not the one of the comparison anymore there is none */
export async function writeMigration (client: DatabaseClient, params: MigrationParams, { tabUid, signal, date = new Date() }: { tabUid: string; signal?: AbortSignal; date?: Date }): Promise<MigrationResponse> {
   if (!client) throw new Error('The connection of the destination must be open');
   const { target } = params.snapshots;
   let current: SchemaSnapshot;
   try {
      current = await (await loadEngine(client._client)).createSnapshotReader(client, { tabUid, signal }).read(target.name);
   }
   finally {
      await client.destroyConnectionToCommit(tabUid);
   }
   const changed = changedObjects(params, current);
   return changed.length ? { changed } : { script: await migrationScript({ ...params, snapshots: { ...params.snapshots, target: current } }, date, client.dialect) };
}
