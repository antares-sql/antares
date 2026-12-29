import { AlterTableParams, CreateTableParams, IpcResponse } from 'common/interfaces/antares';
import { DataFileParams, DataFilePreview, ParquetExportParams, RowsExportParams, RowsSource, TableFromFileParams } from 'common/interfaces/dataFiles';
import { DataSummary, DataSummaryParams } from 'common/interfaces/dataSummary';
import { FileImportParams, InsertRowsParams, TableCount, TableCountParams, TableFromImportParams, TableRowsUpdateParams } from 'common/interfaces/tableApis';
import { ipcRenderer } from 'electron';

import { unproxify, unproxifyRows } from '../libs/unproxify';

export default class {
   static getTableColumns (params: {schema: string; table: string }): Promise<IpcResponse> {
      return ipcRenderer.invoke('get-table-columns', unproxify(params));
   }

   static getTableData (params: {
      uid: string;
      schema: string;
      table: string;
      limit: number;
      page: number;
      sortParams: {
         field: string;
         dir: 'asc' | 'desc' ;
      };
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      where: any;
   }): Promise<IpcResponse> {
      return ipcRenderer.invoke('get-table-data', unproxify(params));
   }

   /** With `limit` a quick count, that may stop at the limit or be the estimate of the engine; without, all the rows */
   static getTableCount (params: TableCountParams): Promise<IpcResponse<TableCount>> {
      return ipcRenderer.invoke('get-table-count', unproxify(params));
   }

   static getTableOptions (params: { uid: string; schema: string; table: string }): Promise<IpcResponse> {
      return ipcRenderer.invoke('get-table-options', unproxify(params));
   }

   static getTableTransactions (params: { uid: string; schema: string; table: string }): Promise<IpcResponse<boolean>> {
      return ipcRenderer.invoke('get-table-transactions', unproxify(params));
   }

   static getTableIndexes (params: { uid: string; schema: string; table: string }): Promise<IpcResponse> {
      return ipcRenderer.invoke('get-table-indexes', unproxify(params));
   }

   static getTableChecks (params: { uid: string; schema: string; table: string }): Promise<IpcResponse> {
      return ipcRenderer.invoke('get-table-checks', unproxify(params));
   }

   static getTableDll (params: { uid: string; schema: string; table: string }): Promise<IpcResponse<string>> {
      return ipcRenderer.invoke('get-table-ddl', unproxify(params));
   }

   static getKeyUsage (params: { uid: string; schema: string; table: string }): Promise<IpcResponse> {
      return ipcRenderer.invoke('get-key-usage', unproxify(params));
   }

   static updateTableCell (params: {
      uid: string;
      schema: string;
      table: string;
      primary?: string;
      id: number | string;
      content: number | string | boolean | Date | Blob | null;
      type: string;
      field: string;
   }): Promise<IpcResponse> {
      return ipcRenderer.invoke('update-table-cell', unproxifyRows(params));
   }

   /** The changed cells of the grid, in one transaction. `reload`: the stored values can differ from the ones shown */
   static updateTableRows (params: TableRowsUpdateParams): Promise<IpcResponse<{ reload: boolean }>> {
      return ipcRenderer.invoke('update-table-rows', unproxifyRows(params));
   }

   /** The statements that `updateTableRows` would run */
   static previewTableRowsUpdate (params: TableRowsUpdateParams): Promise<IpcResponse<string[]>> {
      return ipcRenderer.invoke('preview-table-rows-update', unproxifyRows(params));
   }

   static deleteTableRows (params: {
      uid: string;
      schema: string;
      table: string;
      primary?: string;
      field: string;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      rows: Record<string, any>;
   }): Promise<IpcResponse> {
      return ipcRenderer.invoke('delete-table-rows', unproxifyRows(params));
   }

   static insertTableFakeRows (params: InsertRowsParams): Promise<IpcResponse> {
      return ipcRenderer.invoke('insert-table-fake-rows', unproxify(params));
   }

   /** Three rows generated like `insertTableFakeRows` would insert them, as text, for the preview */
   static generateTableFakeRows (params: Omit<InsertRowsParams, 'repeat'>): Promise<IpcResponse<Record<string, string | null>[]>> {
      return ipcRenderer.invoke('generate-table-fake-rows', unproxify(params));
   }

   static getForeignList (params: {
      uid: string;
      schema: string;
      table: string;
      column: string;
      description: string | false;
   }): Promise<IpcResponse> {
      return ipcRenderer.invoke('get-foreign-list', unproxify(params));
   }

   static createTable (params: CreateTableParams): Promise<IpcResponse> {
      return ipcRenderer.invoke('create-table', unproxify(params));
   }

   static getDataFileQuery (params: DataFileParams & { uid: string }): Promise<IpcResponse<string>> {
      return ipcRenderer.invoke('get-data-file-query', unproxify(params));
   }

   /** Rows of a file into a table, as a background task: resolves to the rows written */
   static importFile (params: FileImportParams & { taskId: string }): Promise<IpcResponse<number>> {
      return ipcRenderer.invoke('import-table-file', unproxify(params));
   }

   /** A new table with the columns of a file, then its rows: a background task */
   static createTableFromImport (params: TableFromImportParams & { taskId: string }): Promise<IpcResponse<number>> {
      return ipcRenderer.invoke('create-table-from-import', unproxify(params));
   }

   /** Longest value of each column of a file to import */
   static measureImportFile (params: DataFileParams): Promise<IpcResponse<Record<string, number>>> {
      return ipcRenderer.invoke('measure-import-file', unproxify(params));
   }

   /** A file whose rows can be imported into a table of any engine */
   static previewImportFile (params: DataFileParams): Promise<IpcResponse<DataFilePreview>> {
      return ipcRenderer.invoke('preview-import-file', unproxify(params));
   }

   static previewDataFile (params: DataFileParams & { uid: string }): Promise<IpcResponse<DataFilePreview>> {
      return ipcRenderer.invoke('preview-data-file', unproxify(params));
   }

   static createTableFromFile (params: TableFromFileParams & { uid: string }): Promise<IpcResponse> {
      return ipcRenderer.invoke('create-table-from-file', unproxify(params));
   }

   /** Number of rows written */
   /** Runs as the background task `taskId` */
   static exportParquet (params: ParquetExportParams & { uid: string; taskId: string }): Promise<IpcResponse<number>> {
      return ipcRenderer.invoke('export-parquet', unproxify(params));
   }

   /** All the rows of a table or of a query in CSV, JSON, SQL, PHP or Markdown, written in blocks; number of rows written */
   static exportRows (params: RowsExportParams & { uid: string; taskId: string }): Promise<IpcResponse<number>> {
      return ipcRenderer.invoke('export-rows', unproxify(params));
   }

   /** The SELECT of the rows of a table tab (filters, order, columns), without running it */
   static getRowsQuery (params: { uid: string; source: RowsSource }): Promise<IpcResponse<string>> {
      return ipcRenderer.invoke('get-rows-query', unproxify(params));
   }

   static getDataSummary (params: DataSummaryParams & { uid: string }): Promise<IpcResponse<DataSummary>> {
      return ipcRenderer.invoke('get-data-summary', unproxify(params));
   }

   static alterTable (params: AlterTableParams): Promise<IpcResponse> {
      return ipcRenderer.invoke('alter-table', unproxify(params));
   }

   static duplicateTable (params: { uid: string; schema: string; table: string }): Promise<IpcResponse> {
      return ipcRenderer.invoke('duplicate-table', unproxify(params));
   }

   static truncateTable (params: { uid: string; schema: string; table: string; force: boolean }): Promise<IpcResponse> {
      return ipcRenderer.invoke('truncate-table', unproxify(params));
   }

   static dropTable (params: { uid: string; schema: string; table: string }): Promise<IpcResponse> {
      return ipcRenderer.invoke('drop-table', unproxify(params));
   }
}
