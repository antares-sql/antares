import { RowCheckInput, RowCheckWriter } from '../../core/RowCheckWriter';
import { SQLServerDialect } from './SQLServerDialect';

export class SQLServerRowCheckWriter extends RowCheckWriter {
   protected readonly _fillsNullable = false;

   constructor (input: RowCheckInput) {
      super(input, input.dialect ?? new SQLServerDialect());
   }

   /** An empty value is like any other */
   protected _repeatableNulls () {
      return 'none' as const;
   }

   protected _length (text: string, isBytes: boolean) {
      return isBytes ? `DATALENGTH(RTRIM(${text}))` : `LEN(${text})`;
   }
}
