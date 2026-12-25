import { AiAgentConfig, AiTabResponse } from 'common/interfaces/ai';
import { ConnectionParams } from 'common/interfaces/antares';
import { ipcMain } from 'electron';

import { testAgent } from '../libs/ai/acp/testAgent';
import { AgentSessionManager, AiPromptParams } from '../libs/ai/AgentSessionManager';
import { listConnectionTables } from '../libs/ai/connectionTables';
import { TabBridge } from '../libs/ai/tabBridge';
import { DatabaseClient } from '../libs/db/core/contracts';
import { createHandle, IpcMainLike } from './handle';

/** AI agent sessions. Events go to the renderer as `ai-session-event` */
export default (manager: AgentSessionManager, ipc: IpcMainLike = ipcMain, tabs?: TabBridge, connections: Record<string, DatabaseClient> = {}) => {
   const handle = createHandle(ipc);

   handle('ai-prompt', (params: AiPromptParams) => manager.prompt(params));

   handle('ai-cancel', async (workspaceUid: string) => {
      await manager.cancel(workspaceUid);
   });

   handle('ai-stop', async (workspaceUid: string) => {
      await manager.stop(workspaceUid);
   });

   // Answer of the renderer to an `ai-tab-request` of an MCP tool
   handle('ai-tab-response', (response: AiTabResponse) => {
      tabs?.respond(response);
   });

   // Settings: launch an agent without a prompt and report what it declares
   handle('ai-test-agent', (agent: AiAgentConfig) => testAgent(agent));

   // Settings: models installed on an Ollama server (built-in agent)
   handle('ai-list-models', async (endpoint: string) => {
      const { listOllamaModels } = await import('../libs/ai/builtin/ollamaSession');
      return await listOllamaModels(endpoint);
   });

   // Connection form: tables that can be excluded from the agent (connects just for this when not connected)
   handle('ai-list-tables', (conn: ConnectionParams) => listConnectionTables(conn, connections));

   // AI turned off in the settings
   handle('ai-stop-all', async () => {
      await manager.stopAll();
   });
};
