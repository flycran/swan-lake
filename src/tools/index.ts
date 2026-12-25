import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod/v4';
import { compareDesignImageTool } from './compareDesignImage/compareDesignImageTool';
import { downloadDesignImageTool } from './downloadDesignImage/downloadDesignImageTool';
import { downloadDesignSliceTool } from './downloadDesignSlice/downloadDesignSliceTool';
import { downloadProductDocumentsTool } from './downloadProductDocuments/downloadProductDocumentsTool';
import { generateDesignCodeTool } from './generateDesignCode/generateDesignCodeTool';
import { getDesignNodeImageTool } from './getDesignNodeImage/getDesignNodeImageTool';
import { getDesignVdomTool } from './getDesignVdom/getDesignVdomTool';
import { getProductDocumentPageTool } from './getProductDocumentPage/getProductDocumentPageTool';
import { getProductDocumentPagesTool } from './getProductDocumentPages/getProductDocumentPagesTool';
import { getProjectBoardMapTool } from './getProjectBoardMap/getProjectBoardMapTool';
import { listProductDocumentsTool } from './listProductDocuments/listProductDocumentsTool';
import { listProjectImagesTool } from './listProjectImages/listProjectImagesTool';
import { listProjectSectorsTool } from './listProjectSectors/listProjectSectorsTool';
import { listTeamProjectsTool } from './listTeamProjects/listTeamProjectsTool';
import { listTeamsTool } from './listTeams/listTeamsTool';
import { runDesignRuntimeTool } from './runDesignRuntime/runDesignRuntimeTool';

/**
 * 所有工具通用的缓存控制入参。
 * 不进各工具的 schema 定义，注册时统一追加：MCP SDK 校验入参时会丢掉 schema 未声明的字段。
 */
const no_cache = z
  .boolean()
  .optional()
  .describe('本次调用跳过所有请求的缓存读取，直接请求上游并用新响应刷新缓存；不传则正常命中缓存');

/** 给每个工具的 inputSchema 追加通用入参后再交给真实的 server 注册 */
function withCommonInput(server: McpServer): McpServer {
  return new Proxy(server, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver);
      if (prop !== 'registerTool' || typeof value !== 'function') return value;
      return (name: string, config: { inputSchema?: unknown }, callback: unknown) => {
        const inputSchema =
          config.inputSchema instanceof z.ZodObject
            ? config.inputSchema.extend({ no_cache })
            : config.inputSchema;
        return value.call(target, name, { ...config, inputSchema }, callback);
      };
    },
  });
}

/** 汇总注册全部工具，新增工具时在此追加 */
export function registerTools(server: McpServer): void {
  const toolServer = withCommonInput(server);
  listTeamsTool(toolServer);
  listTeamProjectsTool(toolServer);
  listProjectImagesTool(toolServer);
  listProjectSectorsTool(toolServer);
  getProjectBoardMapTool(toolServer);
  getDesignVdomTool(toolServer);
  generateDesignCodeTool(toolServer);
  runDesignRuntimeTool(toolServer);
  downloadDesignImageTool(toolServer);
  downloadDesignSliceTool(toolServer);
  getDesignNodeImageTool(toolServer);
  compareDesignImageTool(toolServer);
  listProductDocumentsTool(toolServer);
  downloadProductDocumentsTool(toolServer);
  getProductDocumentPagesTool(toolServer);
  getProductDocumentPageTool(toolServer);
}
