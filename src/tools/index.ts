import type { McpServer } from '@modelcontextprotocol/server';
import { compareDesignImageTool } from './compareDesignImageTool';
import { downloadDesignImageTool } from './downloadDesignImageTool';
import { downloadDesignSliceTool } from './downloadDesignSliceTool';
import { downloadProductDocumentsTool } from './downloadProductDocumentsTool';
import { getDesignNodeImageTool } from './getDesignNodeImageTool';
import { getDesignVdomTool } from './getDesignVdomTool';
import { getProductDocumentPagesTool } from './getProductDocumentPagesTool';
import { getProductDocumentPageTool } from './getProductDocumentPageTool';
import { getProjectBoardMapTool } from './getProjectBoardMapTool';
import { listProductDocumentsTool } from './listProductDocumentsTool';
import { listProjectImagesTool } from './listProjectImagesTool';
import { listProjectSectorsTool } from './listProjectSectorsTool';
import { listTeamProjectsTool } from './listTeamProjectsTool';
import { listTeamsTool } from './listTeamsTool';
import { runDesignRuntimeTool } from './runDesignRuntimeTool';

/** 汇总注册全部工具，新增工具时在此追加 */
export function registerTools(server: McpServer): void {
  listTeamsTool(server);
  listTeamProjectsTool(server);
  listProjectImagesTool(server);
  listProjectSectorsTool(server);
  getProjectBoardMapTool(server);
  getDesignVdomTool(server);
  runDesignRuntimeTool(server);
  downloadDesignImageTool(server);
  downloadDesignSliceTool(server);
  getDesignNodeImageTool(server);
  compareDesignImageTool(server);
  listProductDocumentsTool(server);
  downloadProductDocumentsTool(server);
  getProductDocumentPagesTool(server);
  getProductDocumentPageTool(server);
}
