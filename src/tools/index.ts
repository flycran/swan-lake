import type { McpServer } from '@modelcontextprotocol/server';
import { compareDesignImageTool } from './compareDesignImageTool';
import { downloadDesignImageTool } from './downloadDesignImageTool';
import { downloadDesignSliceTool } from './downloadDesignSliceTool';
import { getDesignNodeImageTool } from './getDesignNodeImageTool';
import { getDesignVdomTool } from './getDesignVdomTool';
import { listProjectImagesTool } from './listProjectImagesTool';
import { listProjectSectorsTool } from './listProjectSectorsTool';
import { runDesignRuntimeTool } from './runDesignRuntimeTool';

/** 汇总注册全部工具，新增工具时在此追加 */
export function registerTools(server: McpServer): void {
  listProjectImagesTool(server);
  listProjectSectorsTool(server);
  getDesignVdomTool(server);
  runDesignRuntimeTool(server);
  downloadDesignImageTool(server);
  downloadDesignSliceTool(server);
  getDesignNodeImageTool(server);
  compareDesignImageTool(server);
}
