import type { McpServer } from '@modelcontextprotocol/server';
import { compareDesignImageTool } from './compareDesignImage/compareDesignImageTool';
import { createBoardCommentTool } from './createBoardComment/createBoardCommentTool';
import { createImageCommentTool } from './createImageComment/createImageCommentTool';
import { deleteBoardCommentTool } from './deleteBoardComment/deleteBoardCommentTool';
import { deleteImageCommentTool } from './deleteImageComment/deleteImageCommentTool';
import { downloadDesignImageTool } from './downloadDesignImage/downloadDesignImageTool';
import { downloadDesignSliceTool } from './downloadDesignSlice/downloadDesignSliceTool';
import { downloadProductDocumentsTool } from './downloadProductDocuments/downloadProductDocumentsTool';
import { generateDesignCodeTool } from './generateDesignCode/generateDesignCodeTool';
import { getCurrentUserTool } from './getCurrentUser/getCurrentUserTool';
import { getDesignNodeImageTool } from './getDesignNodeImage/getDesignNodeImageTool';
import { getDesignVdomTool } from './getDesignVdom/getDesignVdomTool';
import { getProductDocumentPageTool } from './getProductDocumentPage/getProductDocumentPageTool';
import { getProductDocumentPagesTool } from './getProductDocumentPages/getProductDocumentPagesTool';
import { getProjectBoardMapTool } from './getProjectBoardMap/getProjectBoardMapTool';
import { getUnreadMessageCountTool } from './getUnreadMessageCount/getUnreadMessageCountTool';
import { listMessagesTool } from './listMessages/listMessagesTool';
import { listProductDocumentsTool } from './listProductDocuments/listProductDocumentsTool';
import { listProjectImagesTool } from './listProjectImages/listProjectImagesTool';
import { listProjectSectorsTool } from './listProjectSectors/listProjectSectorsTool';
import { listTeamProjectsTool } from './listTeamProjects/listTeamProjectsTool';
import { listTeamsTool } from './listTeams/listTeamsTool';
import { markAllMessagesReadTool } from './markAllMessagesRead/markAllMessagesReadTool';
import { markCommentReadTool } from './markCommentRead/markCommentReadTool';
import { runDesignRuntimeTool } from './runDesignRuntime/runDesignRuntimeTool';
import { searchTeamUsersTool } from './searchTeamUsers/searchTeamUsersTool';
import { updateBoardCommentTool } from './updateBoardComment/updateBoardCommentTool';
import { updateImageCommentTool } from './updateImageComment/updateImageCommentTool';

export interface RegisterToolsOptions {
  /** 是否注册写入类工具（评论增删改）；默认关闭 */
  writable?: boolean;
}

/** 汇总注册工具；写入类工具只在 writable 开启时注册 */
export function registerTools(server: McpServer, options: RegisterToolsOptions = {}): void {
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
  getCurrentUserTool(server);
  searchTeamUsersTool(server);
  getUnreadMessageCountTool(server);
  listMessagesTool(server);

  if (!options.writable) return;
  createBoardCommentTool(server);
  updateBoardCommentTool(server);
  deleteBoardCommentTool(server);
  createImageCommentTool(server);
  updateImageCommentTool(server);
  deleteImageCommentTool(server);
  markCommentReadTool(server);
  markAllMessagesReadTool(server);
}
