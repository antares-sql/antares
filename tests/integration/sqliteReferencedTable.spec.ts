/**
 * SQLite rebuilds a table to alter it (create, copy, drop): the rows of the tables that reference it
 * must not block the rebuild, nor be deleted or changed by the ON DELETE actions.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { getTestEngines } from './helpers/engines';

const PARENT = 'it_fk_genres';
const CHILDREN = { 'NO ACTION': 'it_fk_tracks', CASCADE: 'it_fk_tracks_cascade', 'SET NULL': 'it_fk_tracks_null' };
const RENAMED = 'it_fk_styles';
const NAMES = [...Object.values(CHILDREN), PARENT, RENAMED];

for (const engine of getTestEngines().filter(e => e.name === 'sqlite')) {
   describe.sequential(`${engine.name} alter table referenced by foreign keys`, () => {
      const { schema } = engine;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let client: any;
      const noChanges = { additions: [] as unknown[], changes: [] as unknown[], deletions: [] as unknown[] };
      const PRIMARY = { name: 'PRIMARY', type: 'PRIMARY', fields: ['id'] };

      const rowsOf = async (table: string) => (await client.raw(`SELECT * FROM "${table}" ORDER BY id`)).rows;
      const foreignKeys = async () => Number((await client.raw('PRAGMA foreign_keys')).rows[0].foreign_keys);
      const columnNames = async (table: string) =>
         (await client.getTableColumns({ schema, table })).map((c: { name: string }) => c.name);

      /** Saves the table as the props tab does, with a new nullable field `note` */
      const addNote = async (table: string, structure: Record<string, unknown> = {}) => {
         const columns = await client.getTableColumns({ schema, table });
         const note = { ...columns[1], name: 'note', orgName: 'note', type: 'TEXT', nullable: true, default: null as string };

         await client.alterTable({
            schema,
            table,
            additions: [note],
            changes: [],
            deletions: [],
            tableStructure: { name: table, fields: [...columns, note], foreigns: [], indexes: [PRIMARY], ...structure },
            indexChanges: noChanges,
            foreignChanges: noChanges,
            checkChanges: noChanges,
            options: {}
         });
      };

      beforeEach(async () => {
         client = await engine.connect();
         await client.raw('PRAGMA foreign_keys = 0');
         for (const name of NAMES)
            await client.raw(`DROP TABLE IF EXISTS "${name}"`);
         await client.raw('PRAGMA foreign_keys = 1');

         await client.raw(`CREATE TABLE "${PARENT}" (id INTEGER NOT NULL PRIMARY KEY, name TEXT)`);
         await client.raw(`INSERT INTO "${PARENT}" VALUES (1, 'Rock'), (2, NULL)`);
      });

      afterEach(async () => {
         if (client) {
            await client.raw('ROLLBACK').catch((): null => null);
            await client.raw('PRAGMA foreign_keys = 0');
            for (const name of NAMES)
               await client.raw(`DROP TABLE IF EXISTS "${name}"`);
            await client.destroy();
         }
      });

      const createChild = async (action: keyof typeof CHILDREN) => {
         const child = CHILDREN[action];
         await client.raw(`CREATE TABLE "${child}" (id INTEGER NOT NULL PRIMARY KEY, genre_id INTEGER REFERENCES "${PARENT}" (id) ON DELETE ${action})`);
         await client.raw(`INSERT INTO "${child}" VALUES (10, 1), (11, 2), (12, NULL)`);
         return child;
      };

      for (const action of Object.keys(CHILDREN) as (keyof typeof CHILDREN)[]) {
         it(`adds a field and keeps the referencing rows (ON DELETE ${action})`, async () => {
            const child = await createChild(action);
            const before = await rowsOf(child);

            await addNote(PARENT);

            expect(await columnNames(PARENT)).toEqual(['id', 'name', 'note']);
            expect(await rowsOf(PARENT)).toEqual([{ id: 1, name: 'Rock', note: null }, { id: 2, name: null, note: null }]);
            expect(before).toHaveLength(3);
            expect(await rowsOf(child)).toEqual(before);

            // The foreign key still works
            expect(await foreignKeys()).toBe(1);
            await expect(client.raw(`INSERT INTO "${child}" VALUES (13, 99)`)).rejects.toThrow(/FOREIGN KEY/);
         });
      }

      for (const enabled of [1, 0]) {
         it(`renames the table in the foreign keys of the other tables (foreign_keys = ${enabled})`, async () => {
            const child = await createChild('CASCADE');
            const before = await rowsOf(child);
            await client.raw(`PRAGMA foreign_keys = ${enabled}`);

            await addNote(PARENT, { name: RENAMED });

            expect(await columnNames(PARENT)).toEqual([]);
            expect(await rowsOf(RENAMED)).toHaveLength(2);
            expect(await rowsOf(child)).toEqual(before);
            expect((await client.getKeyUsage({ schema, table: child }))[0].refTable).toBe(RENAMED);
            expect(await foreignKeys()).toBe(enabled);
         });
      }

      it('renames a table that references itself, with indexes, triggers and AUTOINCREMENT', async () => {
         await client.raw(`DROP TABLE "${PARENT}"`);
         await client.raw(`CREATE TABLE "${PARENT}" (id INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT, parent_id INTEGER REFERENCES "${PARENT}" (id))`);
         await client.raw(`INSERT INTO "${PARENT}" VALUES (1, NULL), (2, 1), (3, 1)`);
         await client.raw(`DELETE FROM "${PARENT}" WHERE id = 3`);
         await client.raw(`CREATE TRIGGER it_fk_trigger AFTER INSERT ON "${PARENT}" BEGIN UPDATE "${PARENT}" SET parent_id = 1 WHERE id = NEW.id; END`, { split: false });
         const foreigns = [{ constraintName: 'it_fk', field: 'parent_id', refTable: PARENT, refField: 'id', onUpdate: 'NO ACTION', onDelete: 'NO ACTION' }];
         const indexes = [PRIMARY, { name: 'it_fk_index', type: 'INDEX', fields: ['parent_id'] }];

         await addNote(PARENT, { name: RENAMED, foreigns, indexes });

         expect((await client.getKeyUsage({ schema, table: RENAMED }))[0].refTable).toBe(RENAMED);
         expect((await client.getTableIndexes({ schema, table: RENAMED })).map((i: { name: string }) => i.name)).toContain('it_fk_index');
         await client.raw(`INSERT INTO "${RENAMED}" (parent_id) VALUES (NULL)`);
         expect((await rowsOf(RENAMED)).pop()).toMatchObject({ id: 4, parent_id: 1 }); // Next id kept, trigger run
      });

      it('changes only the case of the name', async () => {
         const child = await createChild('CASCADE');
         const before = await rowsOf(child);

         await addNote(PARENT, { name: PARENT.toUpperCase() });

         const { rows } = await client.raw(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = '${PARENT}' COLLATE NOCASE`);
         expect(rows).toEqual([{ name: PARENT.toUpperCase() }]);
         expect(await rowsOf(child)).toEqual(before);
      });

      it('leaves the foreign keys disabled if they were', async () => {
         await createChild('CASCADE');
         await client.raw('PRAGMA foreign_keys = 0');

         await addNote(PARENT);

         expect(await foreignKeys()).toBe(0);
      });

      it('restores table, rows and foreign keys when the change fails', async () => {
         const child = await createChild('CASCADE');
         const before = await rowsOf(child);
         const fields = (await client.getTableColumns({ schema, table: PARENT }))
            .map((c: { name: string }) => ({ ...c, nullable: false }));

         await expect(addNote(PARENT, { fields })).rejects.toThrow(/NOT NULL/); // A name is NULL

         expect(await columnNames(PARENT)).toEqual(['id', 'name']);
         expect(await rowsOf(PARENT)).toHaveLength(2);
         expect(await rowsOf(child)).toEqual(before);
         expect(await foreignKeys()).toBe(1);
      });

      it('rejects a new foreign key that the existing rows violate', async () => {
         const child = await createChild('NO ACTION');
         await client.raw(`INSERT INTO "${PARENT}" VALUES (3, 'Jazz')`);
         const foreigns = [{ constraintName: 'it_fk', field: 'id', refTable: child, refField: 'id', onUpdate: 'NO ACTION', onDelete: 'NO ACTION' }];

         await expect(addNote(PARENT, { foreigns })).rejects.toThrow(/FOREIGN KEY/);

         expect(await columnNames(PARENT)).toEqual(['id', 'name']);
         expect(await foreignKeys()).toBe(1);
      });

      it('rejects a change that removes the key referenced by other tables', async () => {
         const child = await createChild('NO ACTION');

         await expect(addNote(PARENT, { indexes: [] })).rejects.toThrow(/foreign key/i);

         expect(await columnNames(PARENT)).toEqual(['id', 'name']);
         expect(await rowsOf(child)).toHaveLength(3);
      });

      it('is not blocked by rows that already violated a foreign key', async () => {
         const child = await createChild('NO ACTION');
         await client.raw('PRAGMA foreign_keys = 0');
         await client.raw(`INSERT INTO "${child}" VALUES (13, 99)`);
         await client.raw('PRAGMA foreign_keys = 1');

         await addNote(PARENT);

         expect(await columnNames(PARENT)).toEqual(['id', 'name', 'note']);
         expect(await rowsOf(child)).toHaveLength(4);
      });

      it('does not roll back a transaction opened by the user', async () => {
         await client.raw('BEGIN');
         await client.raw(`INSERT INTO "${PARENT}" VALUES (3, 'Jazz')`);

         await expect(addNote(PARENT)).rejects.toThrow(/transaction/);

         await client.raw('COMMIT');
         expect(await rowsOf(PARENT)).toHaveLength(3);
      });
   });
}
