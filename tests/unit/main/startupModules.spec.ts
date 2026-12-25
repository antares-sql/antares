/**
 * Drivers, faker and the AI SDKs take tens of MB: main must load them at first use, not when it starts.
 * Follows the static imports of main.ts, as webpack does (`import()` and `import type` are not followed)
 */
import * as fs from 'fs';
import * as path from 'path';
import ts from 'typescript';
import { expect, it } from 'vitest';

const root = path.resolve(__dirname, '../../..');
const HEAVY = /^(mysql2|pg|pg-query-stream|pg-copy-streams|pgsql-ast-parser|mssql|node-firebird|better-sqlite3|@duckdb\/node-api|@fabio286\/ssh2-promise|@faker-js\/faker|@agentclientprotocol\/sdk|@modelcontextprotocol\/sdk)(\/|$)/;

const resolveFile = (specifier: string, from: string) => {
   const base = specifier.startsWith('common/')
      ? path.join(root, 'src', specifier)
      : path.resolve(path.dirname(from), specifier);
   return [`${base}.ts`, path.join(base, 'index.ts'), base].find(file => file.endsWith('.ts') && fs.existsSync(file));
};

/** Modules required by the emitted code: imports used only as types are gone */
const requiredBy = (file: string) => {
   const { outputText } = ts.transpileModule(fs.readFileSync(file, 'utf-8'), {
      compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2021, isolatedModules: true, removeComments: true }
   });
   return [
      ...outputText.matchAll(/^(?:import|export)\s(?:[^;'"]*?\sfrom\s)?['"]([^'"]+)['"]/gm),
      ...outputText.matchAll(/(?<![\w.])require\(['"]([^'"]+)['"]\)/g)
   ].map(match => match[1]);
};

it('main starts without loading drivers, faker and the AI SDKs', () => {
   const from = new Map<string, string>([[path.join(root, 'src/main/main.ts'), '']]);
   const heavy: string[] = [];
   for (const [file] of from) {
      for (const specifier of requiredBy(file)) {
         if (HEAVY.test(specifier)) heavy.push(`${path.relative(root, file)} → ${specifier}`);
         const next = /^(\.|common\/)/.test(specifier) && resolveFile(specifier, file);
         if (next && !from.has(next)) from.set(next, file);
      }
   }
   expect(from.size).toBeGreaterThan(50);
   expect(heavy).toEqual([]);
});
