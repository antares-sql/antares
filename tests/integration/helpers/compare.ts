import { DiffOptions, SchemaDiff } from 'common/interfaces/schemaDiff';
import { compareSchemas } from 'common/libs/schemaDiff/compareSchemas';

import { readSchemas } from '../../../src/main/libs/schemaDiff/readSchemas';

type Args = Parameters<typeof readSchemas>;

/** What the main process and the window do together */
export async function compareConnections (source: Args[0], target: Args[1], params: Args[2] & { options?: Partial<DiffOptions> }, reading: Args[3]): Promise<SchemaDiff> {
   const snapshots = await readSchemas(source, target, params, reading);
   return compareSchemas(snapshots.source, snapshots.target, params.options);
}
