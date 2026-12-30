import { ClientCode, IpcResponse, SchemaDiagram, ScriptErrorContext, ServerVariablesResult/*, EventInfos, QueryResult, RoutineInfos, TableInfos, TriggerInfos */ } from 'common/interfaces/antares';
import { CopySchemaParams, CopySchemaResponse, PreviewCopyParams, PreviewCopyProgress, PreviewCopyResponse } from 'common/interfaces/copy';
import { ExplainParams, QueryPlan } from 'common/interfaces/explain';
import { ExportConversion, ExportOptions } from 'common/interfaces/exporter';
import { ImportOptions, ScriptFileSchemas } from 'common/interfaces/importer';
import { CheckRowsParams, CheckRowsProgress, CheckRowsResponse, CompareSchemasParams, CompareSchemasProgress, CompareSchemasResponse, MigrationParams, MigrationResponse } from 'common/interfaces/schemaDiff';
import { ipcRenderer } from 'electron';

import { unproxify } from '../libs/unproxify';

export default class {
   static createSchema (params: { uid: string; name: string; collation?: string }): Promise<IpcResponse> {
      return ipcRenderer.invoke('create-schema', unproxify(params));
   }

   static updateSchema (params: { uid: string; name: string; collation?: string }): Promise<IpcResponse> {
      return ipcRenderer.invoke('update-schema', unproxify(params));
   }

   static getDatabaseCollation (params: { uid: string; database: string }) {
      return ipcRenderer.invoke('get-schema-collation', unproxify(params));
   }

   static deleteSchema (params: { uid: string; database: string }): Promise<IpcResponse> {
      return ipcRenderer.invoke('delete-schema', unproxify(params));
   }

   static getSchemaDiagram (params: { uid: string; schema: string; tables?: string[] }): Promise<IpcResponse<SchemaDiagram>> {
      return ipcRenderer.invoke('get-schema-diagram', unproxify(params));
   }

   static getStructure (params: { uid: string; schemas: Set<string> }): Promise<IpcResponse/* <{
      name: string;
      size: number;
      tables: TableInfos[];
      functions: RoutineInfos[];
      procedures: RoutineInfos[];
      triggers: TriggerInfos[];
      schedulers: EventInfos[];
   }[]> */> {
      return ipcRenderer.invoke('get-structure', unproxify(params, false));
   }

   static getCollations (uid: string): Promise<IpcResponse/* <{
      charset: string;
      collation: string;
      compiled: boolean;
      default: boolean;
      id: number;
      sortLen: number;
   }[]> */> {
      return ipcRenderer.invoke('get-collations', uid);
   }

   static getVariables (uid: string): Promise<IpcResponse<ServerVariablesResult>> {
      return ipcRenderer.invoke('get-variables', uid);
   }

   static getDefaultCollation (uid: string): Promise<IpcResponse<string | null>> {
      return ipcRenderer.invoke('get-default-collation', uid);
   }

   static getEngines (uid: string): Promise<IpcResponse/* <{
      name: string;
      support: string;
      comment: string;
      transactions: string;
      xa: string;
      savepoints: string;
      isDefault: boolean;
   }[]> */> {
      return ipcRenderer.invoke('get-engines', uid);
   }

   static getVersion (uid: string): Promise<IpcResponse/* <{
      number: string;
      name: string;
      arch: string;
      os: string;
   }> */> {
      return ipcRenderer.invoke('get-version', uid);
   }

   static getProcesses (uid: string): Promise<IpcResponse/* <{
      id: number;
      user: string;
      host: string;
      db: string;
      command: string;
      time: number;
      state: string;
      info: string;
   }[]> */> {
      return ipcRenderer.invoke('get-processes', uid);
   }

   static killProcess (params: { uid: string; pid: number }): Promise<IpcResponse> {
      return ipcRenderer.invoke('kill-process', unproxify(params));
   }

   static killTabQuery (params: { uid: string; tabUid: string }): Promise<IpcResponse> {
      return ipcRenderer.invoke('kill-tab-query', unproxify(params));
   }

   static commitTab (params: { uid: string; tabUid: string }): Promise<IpcResponse> {
      return ipcRenderer.invoke('commit-tab', unproxify(params));
   }

   static rollbackTab (params: { uid: string; tabUid: string }): Promise<IpcResponse> {
      return ipcRenderer.invoke('rollback-tab', unproxify(params));
   }

   static isTabInTransaction (params: { uid: string; tabUid: string }): Promise<IpcResponse<boolean>> {
      return ipcRenderer.invoke('is-tab-in-transaction', unproxify(params));
   }

   static destroyConnectionToCommit (params: { uid: string; tabUid: string }): Promise<IpcResponse> {
      return ipcRenderer.invoke('destroy-connection-to-commit', unproxify(params));
   }

   static useSchema (params: { uid: string; schema: string }): Promise<IpcResponse> {
      return ipcRenderer.invoke('use-schema', unproxify(params));
   }

   static rawQuery (params: { uid: string; query: string; schema: string; tabUid: string; autocommit?: boolean; maxRows?: number }): Promise<IpcResponse/* <QueryResult> */ & { script?: ScriptErrorContext; openTransaction?: boolean }> {
      return ipcRenderer.invoke('raw-query', unproxify(params));
   }

   /**
    * Runs as the background task `taskId` (state in the `tasks` store), answers when it ends.
    * `overwrite`: the user confirmed replacing an existing output file. `convertTo`: a file for another engine
    */
   static export (params: ExportOptions & {uid: string; type: ClientCode; overwrite?: boolean; taskId: string; convertTo?: ExportConversion }): Promise<IpcResponse> {
      return ipcRenderer.invoke('export', unproxify(params));
   }

   /** Runs as the background task `taskId` (state in the `tasks` store), answers when it ends */
   static import (params: ImportOptions & { taskId: string }): Promise<IpcResponse> {
      return ipcRenderer.invoke('import-sql', unproxify(params));
   }

   /** What a copy to another engine would do, nothing is written. `onProgress`: while it reads the tables */
   static async previewCopy (params: PreviewCopyParams, onProgress?: (progress: PreviewCopyProgress) => void): Promise<IpcResponse<PreviewCopyResponse>> {
      const listener = (_: unknown, progress: PreviewCopyProgress) => {
         if (progress.taskId === params.taskId) onProgress?.(progress);
      };
      ipcRenderer.on('preview-copy-progress', listener);
      try {
         return await ipcRenderer.invoke('preview-copy', unproxify(params));
      }
      finally {
         ipcRenderer.off('preview-copy-progress', listener);
      }
   }

   static cancelPreviewCopy (taskId: string): Promise<IpcResponse> {
      return ipcRenderer.invoke('cancel-preview-copy', taskId);
   }

   /** Structures of two schemas of the same type, for `compareSchemas()`. Nothing is written. `onProgress`: while it reads each of them */
   static async compareSchemas (params: CompareSchemasParams, onProgress?: (progress: CompareSchemasProgress) => void): Promise<IpcResponse<CompareSchemasResponse>> {
      const listener = (_: unknown, progress: CompareSchemasProgress) => {
         if (progress.taskId === params.taskId) onProgress?.(progress);
      };
      ipcRenderer.on('compare-schemas-progress', listener);
      try {
         return await ipcRenderer.invoke('compare-schemas', unproxify(params));
      }
      finally {
         ipcRenderer.off('compare-schemas-progress', listener);
      }
   }

   /** Text of the script for the chosen differences, or the objects of the destination that are not the compared ones anymore. Nothing is run */
   static writeMigration (params: MigrationParams): Promise<IpcResponse<MigrationResponse>> {
      return ipcRenderer.invoke('write-migration', unproxify(params));
   }

   /** How many rows of the destination each risky difference is about. `onProgress`: while it reads the tables */
   static async checkRows (params: CheckRowsParams, onProgress?: (progress: CheckRowsProgress) => void): Promise<IpcResponse<CheckRowsResponse>> {
      const listener = (_: unknown, progress: CheckRowsProgress) => {
         if (progress.taskId === params.taskId) onProgress?.(progress);
      };
      ipcRenderer.on('check-rows-progress', listener);
      try {
         return await ipcRenderer.invoke('check-rows', unproxify(params));
      }
      finally {
         ipcRenderer.off('check-rows-progress', listener);
      }
   }

   /** Of a comparison or of a script */
   static cancelCompareSchemas (taskId: string): Promise<IpcResponse> {
      return ipcRenderer.invoke('cancel-compare-schemas', taskId);
   }

   /** Copies a schema to another connection: with `conflicts` in the answer nothing was written */
   static copy (params: CopySchemaParams): Promise<IpcResponse<CopySchemaResponse>> {
      return ipcRenderer.invoke('copy-schema', unproxify(params));
   }

   /** Schemas an SQL file names, to choose where to import it */
   static readScriptSchemas (params: { uid: string; type: ClientCode; file: string; entry?: string }): Promise<IpcResponse<ScriptFileSchemas>> {
      return ipcRenderer.invoke('read-script-schemas', unproxify(params));
   }

   /** Plan of a query on the connection of its tab */
   static explainQuery (params: ExplainParams & { uid: string }): Promise<IpcResponse<QueryPlan>> {
      return ipcRenderer.invoke('explain-query', unproxify(params));
   }
}
