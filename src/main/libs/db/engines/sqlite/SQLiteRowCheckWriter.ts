import { RowCheckInput, RowCheckWriter } from '../../core/RowCheckWriter';
import { SQLiteDialect } from './SQLiteDialect';

export class SQLiteRowCheckWriter extends RowCheckWriter {
   /** VARCHAR(3) is only a name */
   protected readonly _hasLooseTypes = true;

   constructor (input: RowCheckInput) {
      super(input, input.dialect ?? new SQLiteDialect());
   }
}
