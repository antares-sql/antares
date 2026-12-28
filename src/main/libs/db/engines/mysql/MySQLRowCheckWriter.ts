import { DiffRiskReason } from 'common/interfaces/schemaDiff';

import { RowCheckInput, RowCheckWriter } from '../../core/RowCheckWriter';
import { MySQLDialect } from './MySQLDialect';

export class MySQLRowCheckWriter extends RowCheckWriter {
   /** The rows get a zero, an empty text... An error only for some dates */
   protected readonly _tolerated: DiffRiskReason[] = ['missingValues'];

   constructor (input: RowCheckInput) {
      super(input, input.dialect ?? new MySQLDialect());
   }

   protected _asText (value: string) {
      return `CAST(${value} AS CHAR)`;
   }

   /** The spaces at the end count too */
   protected _length (text: string, isBytes: boolean) {
      return `${isBytes ? 'OCTET_LENGTH' : 'CHAR_LENGTH'}(${text})`;
   }

   /** CAST has types of its own, and any value can be compared */
   protected _constant (value: string) {
      return value;
   }
}
