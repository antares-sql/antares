import { SnapshotColumn } from 'common/interfaces/schemaDiff';

import { typeRisk } from './typeRisk';

const NUMBER = /^(?:SMALLINT|INTEGER|BIGINT|INT128|NUMERIC|DECIMAL|FLOAT|DOUBLE PRECISION)\b/;
const TEXT = /^(CHAR|VARCHAR)\(/;

/** What ALTER COLUMN TYPE does without touching the rows: for the rest their values go in a new column. The type of a domain is not known */
export function canAlterType (before: SnapshotColumn, after: SnapshotColumn): boolean {
   if ((before.charset ?? '') !== (after.charset ?? '') || (before.collation ?? '') !== (after.collation ?? '')) return false;
   if (before.type === after.type) return true;
   if (typeRisk('firebird', before.type, after.type)) return false;
   if (TEXT.test(before.type)) return TEXT.exec(before.type)[1] === TEXT.exec(after.type)?.[1];
   return (NUMBER.test(before.type) && NUMBER.test(after.type)) || (before.type === 'DATE' && after.type === 'TIMESTAMP');
}
