import { ImportColumn } from '../libs/importTypes';
import { TableOptions } from './antares';
import { DataFileParams } from './dataFiles';

/** Rows of a table, or matching its filters. `more`: the count stopped at `count`; a missing estimate is 0 */
export interface TableCount {
   count: number;
   type: 'exact' | 'estimate' | 'more';
}

export interface TableCountParams {
   uid: string;
   schema: string;
   table: string;
   /** Views are not counted by themselves: it can take as long as running them */
   isView?: boolean;
   where?: string[];
   /** Rows to count at most; without it, all of them */
   limit?: number;
   /** To cancel the count */
   tabUid?: string;
}

export interface TableUpdateParams {
   uid: string;
   schema: string;
   table: string;
   primary?: string;
   id: number | string;
   content: number | string | boolean | Date | Blob | null;
   type: string;
   field: string;
   /** Key of the edited column in the result rows (e.g. `t.name` when the query uses a table alias) */
   key?: string;
   // eslint-disable-next-line @typescript-eslint/no-explicit-any
   row?: Record<string, any>;
}

/** Changed cells of a row, saved together */
export interface RowChanges {
   /** Original value of the key, when the table has a single-column one */
   id: unknown;
   /** Original values, to find the row without a key */
   orgRow: Record<string, unknown>;
   cells: { field: string; type: string; content: unknown }[];
}

export interface TableRowsUpdateParams {
   uid: string;
   schema: string;
   table: string;
   primary?: string;
   rows: RowChanges[];
}

export interface TableDeleteParams {
   uid: string;
   schema: string;
   table: string;
   primary?: string;
   field: string;
   // eslint-disable-next-line @typescript-eslint/no-explicit-any
   rows: Record<string, any>;
}

export type TableFilterOperator = '=' | '!=' | '>' | '<' | '>=' | '<=' | 'IN' | 'NOT IN' | 'LIKE' | 'NOT LIKE' | 'RLIKE' | 'NOT RLIKE' | 'BETWEEN' | 'IS NULL' | 'IS NOT NULL'

export interface TableFilterClausole {
   active: boolean;
   field: string;
   op: TableFilterOperator;
   value: string;
   value2: string;
}

/** Filters of a table data tab: conditions built in the UI, or a WHERE written by hand */
export interface TableFilterState {
   mode: 'builder' | 'raw';
   rows: TableFilterClausole[];
   raw: string;
}

export interface InsertRowsParams {
   uid: string;
   schema: string;
   table: string;
   row: Record<string, {
      group: string;
      method: string;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      params: any;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      value: any;
      length: number;
   }>;
   repeat: number;
   fields: Record<string, string>;
   locale: string; // key of allFakers in @faker-js/faker
}

/** "Insert rows" with some columns from a file (`group: 'file'`, `params.column`: its column) */
export type FileImportParams = Omit<InsertRowsParams, 'repeat'> & { file: DataFileParams };

/** A new table with the columns of a file (types translated by common/libs/importTypes.ts, edited by the user), then its rows */
export interface TableFromImportParams {
   uid: string;
   schema: string;
   table: string;
   columns: (ImportColumn & { /** Its column in the file */ fileColumn: string })[];
   file: DataFileParams;
   /** Engine, collation... of the new table, the defaults of the connection */
   tableOptions?: TableOptions;
   locale: string;
}
