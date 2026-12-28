/** Migration scripts as the app makes and runs them */
import { DiffOptions, DiffRename, MigrationChoices, MigrationParams, SnapshotPair } from 'common/interfaces/schemaDiff';
import { compareSchemas } from 'common/libs/schemaDiff/compareSchemas';
import { migrationItems, setSelected } from 'common/libs/schemaDiff/migrationItems';
import { removeComments } from 'common/libs/sqlScanner';
import { expect } from 'vitest';

import { readSchemas } from '../../../src/main/libs/schemaDiff/readSchemas';
import { writeMigration } from '../../../src/main/libs/schemaDiff/writeMigration';
import { describeDiff } from './describeDiff';
import { Place } from './places';

type Side = Pick<Place, 'client' | 'schema'>;

const OPTIONS: DiffOptions = { columnOrder: false, comments: false, collation: false, definer: false, tableOptions: false };

export interface Wanted { renames?: DiffRename[]; fills?: MigrationChoices['fills']; options?: Partial<DiffOptions>; except?: (label: string) => boolean; hasBlocked?: boolean }

export const labelOf = (key: string) => key.split('\0').filter(Boolean).join(' ');

export async function read (source: Side, target: Side): Promise<SnapshotPair> {
   return await readSchemas(source.client, target.client, { schema: source.schema, targetSchema: target.schema }, { tabUids: ['mig-1', 'mig-2'] });
}

export async function scriptFor (source: Side, target: Side, { renames = [], fills = {}, options = {}, except = () => false }: Wanted = {}) {
   const snapshots = await read(source, target);
   const allOptions = { ...OPTIONS, ...options };
   const items = migrationItems(compareSchemas(snapshots.source, snapshots.target, allOptions, renames));
   const everything = setSelected(items, new Set(), items.map(({ key }) => key), true).selected;
   const { selected } = setSelected(items, everything, items.map(({ key }) => key).filter(key => except(labelOf(key))), false);
   const fillsByKey = Object.fromEntries(Object.entries(fills).map(([label, fill]) => [items.find(({ key }) => labelOf(key) === label).key, fill]));
   const params: MigrationParams = {
      taskId: 'x', targetUid: 'x', snapshots, options: allOptions, choices: { selected: [...selected], renames, fills: fillsByKey }, labels: { source: source.schema, target: target.schema }
   };
   const answer = await writeMigration(target.client, params, { tabUid: 'mig-3' });
   if (!('script' in answer)) throw new Error(`No script: ${JSON.stringify(answer)}`);
   return { script: answer.script, params, blocked: items.filter(({ obstacle }) => obstacle).map(({ key }) => labelOf(key)) };
}

/** As a query tab does */
export const runScript = async (place: Side, script: string) => {
   try {
      await place.client.raw(script, { schema: place.schema, comments: false, tabUid: 'mig-tab', autocommit: true });
   }
   catch (error) {
      throw new Error(`${error.message}\n\n${script}`);
   }
};

export async function migrate (source: Side, target: Side, wanted: Wanted = {}) {
   const { script, blocked } = await scriptFor(source, target, wanted);
   if (wanted.hasBlocked) expect(blocked).not.toEqual([]);
   else expect(blocked.join(', ')).toBe('');
   const ofSource = new RegExp(`(?<![\\w.])[\\["\`]?${source.schema}[\\]"\`]?\\.`);
   // SQLite: `main` in every file
   if (source.schema !== target.schema) expect(removeComments(script, target.client._client).split('\n').filter(line => !/_addextendedproperty/.test(line) && ofSource.test(line)).join('\n')).toBe('');
   await runScript(target, script);
   return script;
}

export const differences = async (source: Side, target: Side, options: Partial<DiffOptions> = {}) => {
   const snapshots = await read(source, target);
   return describeDiff(compareSchemas(snapshots.source, snapshots.target, { ...OPTIONS, ...options }));
};
