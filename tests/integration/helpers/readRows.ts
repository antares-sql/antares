import { ModelTable } from 'common/interfaces/conversion';
import { PassThrough } from 'stream';

import { CopyValue } from '../../../src/main/libs/dataCopy/values';
import { loadEngine } from '../../../src/main/libs/db/EngineRegistry';
import type { SqlExporter } from '../../../src/main/libs/exporters/sql/SqlExporter';
import { Place } from './places';

/** The rows of a table, as the copy reads them */
export async function readRows ({ client, schema }: Place, table: string): Promise<{ model: ModelTable; rows: Record<string, CopyValue>[] }> {
   const engine = await loadEngine(client._client);
   const reader = engine.createSchemaReader(client);
   const { tables: [model] } = await reader.readSchema(schema, [table]);
   const session = engine.createExporter(client, [], {
      schema,
      tables: [],
      includes: {},
      outputFormat: 'sql',
      sqlInsertAfter: 1,
      sqlInsertDivider: 'rows',
      copy: {
         output: new PassThrough(),
         excludedTables: [],
         missingTables: [],
         existingObjects: [],
         replacedObjects: [],
         onWarning: () => null,
         mergedTables: model.partitions ? [table] : []
      }
   }) as unknown as SqlExporter;
   await session.prepare();
   const rows: Record<string, CopyValue>[] = [];
   try {
      for await (const row of session.streamRows(table, model.columns.map((column, i) => ({ name: `\0${i}`, select: reader.select(column), format: String }))))
         rows.push(Object.fromEntries(model.columns.map((column, i) => [column.name, reader.value(column, row[i])])));
   }
   finally {
      await session.cleanup();
   }
   return { model, rows };
}
