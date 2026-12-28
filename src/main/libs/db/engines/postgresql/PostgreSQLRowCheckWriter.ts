import { SnapshotIndex } from 'common/interfaces/schemaDiff';

import { RowCheckInput, RowCheckWriter } from '../../core/RowCheckWriter';
import { PostgreSQLDialect } from './PostgreSQLDialect';

export class PostgreSQLRowCheckWriter extends RowCheckWriter {
   constructor (input: RowCheckInput) {
      super(input, input.dialect ?? new PostgreSQLDialect());
   }

   protected _repeatableNulls ({ extra = '' }: SnapshotIndex) {
      return extra.includes('NULLS NOT DISTINCT') ? 'none' as const : 'any' as const;
   }

   protected _asText (value: string) {
      return `(${value})::text`;
   }
}
