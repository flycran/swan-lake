import type { McpServer } from '@modelcontextprotocol/server';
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

/** 汇总注册全部工具，新增工具时在此追加 */
export function registerTools(server: McpServer): void {
  listTeamsTool(server);
  listTeamProjectsTool(server);
  listProjectImagesTool(server);
  listProjectSectorsTool(server);
  getProjectBoardMapTool(server);
  getDesignVdomTool(server);
  generateDesignCodeTool(server);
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
