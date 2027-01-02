/**
 * Plans of the engines with `explain`, through the real IPC handler, on the connection of a tab: estimated, then
 * with the real timings. In a manual-commit tab of PostgreSQL a failed EXPLAIN leaves the transaction usable.
 */
import customizations from 'common/customizations';
import { applyVersion } from 'common/customizations/resolve';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { QueryPlan } from '../../src/common/interfaces/explain';
import { planForAgent, sqlNames } from '../../src/common/libs/explain/forAgent';
import schemaHandlers from '../../src/main/ipc-handlers/schema';
import { fakeIpc } from '../helpers/fakeIpc';
import { getTestEngines } from './helpers/engines';

const TABLE = 'it_explain';

for (const engine of getTestEngines().filter(({ name }) => customizations[name].explain)) {
   describe.sequential(`${engine.name} explain`, () => {
      const { schema } = engine;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let client: any;
      const uid = 'conn';
      const ipc = fakeIpc();
      const q = (id: string) => client.dialect.quoteIdentifier(id);
      const table = () => engine.name === 'firebird' ? q(TABLE) : `${q(schema)}.${q(TABLE)}`;
      const explain = async (params: Record<string, unknown>) =>
         await ipc.invoke('explain-query', { uid, schema, tabUid: 'tab', autocommit: true, ...params }) as { status: string; response: QueryPlan & string };

      beforeAll(async () => {
         client = await engine.connect();
         schemaHandlers({ [uid]: client }, ipc.ipc);
         await client.raw(`DROP TABLE ${table()}`).catch((): null => null);
         await client.raw(`CREATE TABLE ${table()} (${q('id')} INT PRIMARY KEY, ${q('n')} INT)`);
         for (const [id, n] of [[1, 10], [2, 20], [3, 30]])
            await client.raw(`INSERT INTO ${table()} VALUES (${id}, ${n})`);
      });

      afterAll(async () => {
         if (client) {
            await client.raw(`DROP TABLE ${table()}`).catch((): null => null);
            await client.destroy();
         }
      });

      it('estimated plan: the table is in the tree, nothing measured', async () => {
         const { status, response } = await explain({ query: `SELECT * FROM ${table()} WHERE ${q('n')} > 15;` });
         expect(status).toBe('success');
         expect(response.analyzed).toBe(false);
         const nodes = JSON.stringify(response.root);
         expect(nodes).toContain(TABLE);
      });

      it('estimated plan on the pool, without a tab (the AI agent)', async () => {
         const plan = await client.explainQuery({ query: `SELECT * FROM ${table()} WHERE ${q('n')} > 15`, schema, autocommit: true });
         expect(plan.analyzed).toBe(false);
         expect(JSON.stringify(plan.root)).toContain(TABLE);
      });

      it('the agent gets the plan of a query with aliases: every step placed, values removed', async () => {
         const query = `SELECT t.${q('n')} FROM ${table()} t JOIN ${table()} u ON u.${q('id')} = t.${q('id')} WHERE t.${q('n')} > 15`;
         const plan = await client.explainQuery({ query, schema, autocommit: true, forAgent: true });
         const names = new Set([...sqlNames(query), TABLE].map(name => name.toLowerCase()));
         const forAgent = planForAgent(plan, { hidden: () => false, rows: false, known: name => names.has(name.toLowerCase()) });
         expect(forAgent).not.toBeNull();
         expect(JSON.stringify(forAgent)).not.toMatch(/\b15\b/);
      });

      it('real timings where the version has them', async () => {
         const { explainAnalyze } = applyVersion(customizations[engine.name], (await client.getVersion()).number);
         if (!explainAnalyze) return;
         const { status, response } = await explain({ query: `SELECT * FROM ${table()} WHERE ${q('n')} > 15`, analyze: true });
         expect(status).toBe('success');
         expect(response.analyzed).toBe(true);
         const rows = (node: QueryPlan['root']): number[] => [node.actualRows ?? -1, ...node.children.flatMap(rows)];
         expect(rows(response.root)).toContain(2);
      });

      it.runIf(engine.name === 'pg')('a second statement after the query is refused by the server, never run', async () => {
         const query = `SELECT * FROM ${table()}; DELETE FROM ${table()}`;
         for (const params of [{ forAgent: true }, {}, { analyze: true }])
            await expect(client.explainQuery({ query, schema, autocommit: true, ...params })).rejects.toThrow(/multiple commands/);
         const { rows } = await client.raw(`SELECT COUNT(*)::int AS c FROM ${table()}`, { schema });
         expect(rows).toEqual([{ c: 3 }]);
      });

      it.runIf(engine.name === 'mssql')('SHOWPLAN on the session of a manual-commit tab, turned off after: rows again, transaction kept', async () => {
         const tab = { tabUid: 'showplan', autocommit: false };
         await client.raw(`UPDATE ${table()} SET ${q('n')} = 77 WHERE ${q('id')} = 2`, { schema, ...tab });
         await client.raw('SELECT 1 AS x INTO #it_explain_temp', { schema, ...tab });
         for (const analyze of [false, true]) {
            const { status, response } = await explain({ query: 'SELECT * FROM #it_explain_temp', analyze, ...tab });
            expect(status).toBe('success');
            expect(response.analyzed).toBe(analyze);
         }
         const { rows } = await client.raw(`SELECT ${q('n')} AS n FROM ${table()} WHERE ${q('id')} = 2`, { schema, ...tab });
         expect(rows).toEqual([{ n: 77 }]);
         await client.rollbackTab('showplan');
         await client.destroyConnectionToCommit('showplan');

         await explain({ query: `SELECT * FROM ${table()}` });
         const pooled = await client.raw(`SELECT COUNT(*) AS c FROM ${table()}`, { schema });
         expect(pooled.rows).toEqual([{ c: 3 }]);
      });

      it.runIf(engine.name === 'firebird')('the plan of a change only prepares it, in the transaction of a manual-commit tab too', async () => {
         const { status, response } = await explain({ query: `UPDATE ${table()} SET ${q('n')} = 0 WHERE ${q('id')} = 1` });
         expect(status).toBe('success');
         expect(JSON.stringify(response.root)).toContain('Index lookup');

         const tab = { tabUid: 'fbplan', autocommit: false };
         await client.raw(`UPDATE ${table()} SET ${q('n')} = 77 WHERE ${q('id')} = 2`, tab);
         expect((await explain({ query: `DELETE FROM ${table()}`, ...tab })).status).toBe('success');
         const { rows } = await client.raw(`SELECT ${q('n')} AS N FROM ${table()} ORDER BY ${q('id')}`, tab);
         expect(rows.map((row: { N: number }) => row.N)).toEqual([10, 77, 30]);
         await client.rollbackTab('fbplan');
         await client.destroyConnectionToCommit('fbplan');
      });

      it.runIf(['mysql', 'maria', 'firebird'].includes(engine.name))('no plan for the agent through a view whose steps name only an alias of a hidden table', async () => {
         const view = engine.name === 'firebird' ? q('it_explain_v') : `${q(schema)}.${q('it_explain_v')}`;
         await client.raw(`DROP VIEW ${view}`).catch((): null => null);
         await client.raw(`CREATE VIEW ${view} AS SELECT x.${q('n')} FROM ${table()} x WHERE x.${q('n')} > 15`);
         try {
            const query = `SELECT * FROM ${view}`;
            const plan = await client.explainQuery({ query, schema, autocommit: true, forAgent: true });
            const hidden = (name: string) => name.toLowerCase() === TABLE;
            const names = new Set([...sqlNames(query), 'it_explain_v'].map(name => name.toLowerCase()));
            expect(planForAgent(plan, { hidden, rows: false, known: name => names.has(name.toLowerCase()) })).toBeNull();
         }
         finally {
            await client.raw(`DROP VIEW ${view}`).catch((): null => null);
         }
      });

      it.runIf(engine.name === 'duckdb')('for the AI agent, no plan of a query that reads files or URLs (DuckDB reads them while planning)', async () => {
         const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'antares-explain-'));
         const file = path.join(dir, 'secret.txt').replace(/\\/g, '/');
         fs.writeFileSync(file, 'top secret line\nsecond\n');
         try {
            const agent = (query: string) => client.explainQuery({ query, schema, autocommit: true, forAgent: true });
            for (const query of [
               `SELECT * FROM read_csv('${file}', header = true, delim = '\x01')`,
               `SELECT * FROM '${file}'`,
               `WITH f AS (SELECT * FROM glob('${dir.replace(/\\/g, '/')}/*')) SELECT * FROM f`,
               `SELECT * FROM ${table()} WHERE ${q('n')} IN (SELECT 1 FROM read_text('${file}'))`,
               'SELECT * FROM read_csv(\'https://example.invalid/x.csv\')',
               `COPY ${table()} TO '${dir.replace(/\\/g, '/')}/out.csv'`
            ]) {
               const error = await agent(query).then((): Error => null, (err: Error) => err);
               expect(error, query).toBeInstanceOf(Error);
               expect(error.message).not.toContain('top secret');
            }
            expect(fs.existsSync(path.join(dir, 'out.csv'))).toBe(false);
            // Tables of the database, and the functions that read nothing, still have plans
            const plan = await agent(`SELECT * FROM ${table()} t JOIN range(3) r ON true`);
            expect(JSON.stringify(plan.root)).toContain(TABLE);
            // The user, in a tab, can still explain a query on a file
            expect((await client.explainQuery({ query: `SELECT * FROM read_csv('${file}')`, schema, autocommit: true })).analyzed).toBe(false);
         }
         finally {
            fs.rmSync(dir, { recursive: true, force: true });
         }
      });

      it.runIf(engine.name === 'pg')('a failed EXPLAIN in a manual-commit tab leaves its transaction usable', async () => {
         const tab = { tabUid: 'manual', autocommit: false };
         await client.raw(`UPDATE ${table()} SET ${q('n')} = 99 WHERE ${q('id')} = 1`, { schema, ...tab });
         const failed = await explain({ query: 'SELECT * FROM missing_table', ...tab });
         expect(failed.status).toBe('error');
         const { rows } = await client.raw(`SELECT ${q('n')} AS n FROM ${table()} WHERE ${q('id')} = 1`, { schema, ...tab });
         expect(Number(rows[0].n)).toBe(99);
         await client.rollbackTab('manual');
         await client.destroyConnectionToCommit('manual');
      });
   });
}
