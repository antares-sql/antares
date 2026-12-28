import { DiffRiskReason } from 'common/interfaces/schemaDiff';

import { RowCheckInput, RowCheckWriter } from '../../core/RowCheckWriter';
import { FirebirdDialect } from './FirebirdDialect';

export class FirebirdRowCheckWriter extends RowCheckWriter {
   /** A new check is only for the rows written after it */
   protected readonly _tolerated: DiffRiskReason[] = ['invalidRows'];

   constructor (input: RowCheckInput) {
      super(input, input.dialect ?? new FirebirdDialect());
   }

   protected _ref (name: string) {
      return this._id(name);
   }

   /** (1, NULL) twice is refused, (NULL, NULL) is not */
   protected _repeatableNulls () {
      return 'all' as const;
   }

   protected _length (text: string) {
      return `CHAR_LENGTH(TRIM(TRAILING FROM ${text}))`;
   }
}
