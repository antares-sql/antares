import { RowsSource } from './dataFiles';

/** What a column contains. Values are texts as the engine writes them, null where they don't apply to its type */
export interface ColumnSummary {
   name: string;
   type: string;
   /** 0-100; null without rows */
   nullPercentage: number | null;
   /** Estimated */
   distinct: number;
   min: string | null;
   max: string | null;
   average: string | null;
   deviation: string | null;
   /** Quartiles, estimated */
   q25: string | null;
   median: string | null;
   q75: string | null;
}

export interface DataSummary {
   rows: number;
   columns: ColumnSummary[];
}

export interface DataSummaryParams {
   source: RowsSource;
   schema?: string;
   /** As in ParquetExportParams */
   tabUid: string;
   autocommit?: boolean;
}
