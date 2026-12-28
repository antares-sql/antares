import { RowCheckInput, RowCheckWriter } from '../../core/RowCheckWriter';
import { DuckDBDialect } from './DuckDBDialect';

export class DuckDBRowCheckWriter extends RowCheckWriter {
   constructor (input: RowCheckInput) {
      super(input, input.dialect ?? new DuckDBDialect());
   }

   protected _ref (name: string, schema = this._target.name) {
      return (this._dialect as DuckDBDialect).objectRef(schema, name);
   }

   protected _asText (value: string) {
      return `(${value})::VARCHAR`;
   }

   protected _length (text: string) {
      return `length(${text})`;
   }
}
