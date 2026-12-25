/**
 * 当前登录用户与项目成员的辅助。
 */
import { getUserDetail, listProjectUsernames } from '../../api';
import { ToolError } from '../../tool-result';
import { describeError, unwrap } from '../../utils/request-result-helpers';

/** 当前登录用户 id；用于评论的 `from_self` 判断和「只能修改自己创建的评论」校验。 */
export async function getCurrentUserId(): Promise<string> {
  return unwrap(await getUserDetail()).result.id;
}

/** 项目成员 id → 显示名（`username`，与 `DesignComment.user.name` 一致）。 */
export async function loadProjectUserNames(projectId: string): Promise<Map<string, string>> {
  const res = await listProjectUsernames({ query: { project_id: projectId } });
  if (res.error) throw new ToolError(`拉取项目成员失败：${describeError(res.error)}`);
  const users = res.data?.result ?? [];
  return new Map(users.map((user) => [user.id, user.username || user.nickname]));
}
