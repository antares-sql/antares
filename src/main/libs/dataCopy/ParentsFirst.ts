import { ConvertedTable } from 'common/interfaces/conversion';

interface Key { columns: number[]; refColumns: number[] }

const NULL = 'NULL';

/**
 * Order of the rows of a table with foreign keys to itself, where they are checked at each statement: a row goes in a
 * statement after the one with the row it refers to. Only the keys are kept, and the rows that came before their parent.
 */
export class ParentsFirst {
   private readonly _keys: Key[];
   /** Keys of the rows in the statements before the current one, by foreign key */
   private readonly _written: Set<string>[];
   private _current: Set<string>[];
   /** Rows by the key they wait for */
   private readonly _waiting = new Map<string, string[][]>();

   constructor (private readonly _table: ConvertedTable) {
      const indexOf = (name: string) => _table.columns.findIndex(column => column.name === name);
      this._keys = _table.foreigns.filter(({ refTable }) => refTable === _table.name).map(({ columns, refColumns }) => ({
         columns: columns.map(indexOf),
         refColumns: refColumns.map(indexOf)
      }));
      this._written = this._keys.map(() => new Set());
      this._current = this._keys.map(() => new Set());
   }

   private _valueOf (row: string[], columns: number[]) {
      const values = columns.map(column => row[column]);
      return values.includes(NULL) ? null : values.join('\0');
   }

   /** The first parent that is not in a statement before the current one */
   private _missing (row: string[]) {
      for (const [i, { columns }] of this._keys.entries()) {
         const parent = this._valueOf(row, columns);
         if (parent !== null && !this._written[i].has(parent)) return { i, parent };
      }
      return null;
   }

   private _add (row: string[]) {
      this._keys.forEach(({ refColumns }, i) => {
         const key = this._valueOf(row, refColumns);
         if (key !== null) this._current[i].add(key);
      });
   }

   /** The statement of the rows given so far ended */
   private _endStatement () {
      this._current.forEach((keys, i) => keys.forEach(key => this._written[i].add(key)));
      this._current = this._keys.map(() => new Set());
   }

   /** The rows in order. `null`: the ones after it need a new statement */
   async * sort (rows: AsyncIterable<string[]>): AsyncGenerator<string[] | null> {
      const isInCurrent = ({ i, parent }: { i: number; parent: string }) => this._current[i].has(parent);

      for await (const first of rows) {
         const ready = [first];
         while (ready.length) {
            const row = ready.shift();
            let missing = this._missing(row);
            if (missing && isInCurrent(missing)) {
               this._endStatement();
               yield null;
               missing = this._missing(row);
            }
            if (missing) {
               const place = `${missing.i} ${missing.parent}`;
               this._waiting.set(place, [...this._waiting.get(place) ?? [], row]);
               continue;
            }

            this._add(row);
            yield row;
            this._keys.forEach(({ refColumns }, i) => {
               const place = `${i} ${this._valueOf(row, refColumns)}`;
               ready.push(...this._waiting.get(place) ?? []);
               this._waiting.delete(place);
            });
         }
      }

      const left = [...this._waiting.values()].reduce((total, rows) => total + rows.length, 0);
      if (left) throw new Error(`Table "${this._table.source}": ${left} rows refer to themselves, to each other or to rows that don't exist`);
   }

   /** The writer ended the statement by itself: it was long enough */
   onStatementEnd () {
      this._endStatement();
   }
}
