/**
 * 当前登录用户与项目成员的辅助。
 */
import {
  getUserDetailOptions,
  listProjectUsernamesOptions,
} from '../../api/@tanstack/react-query.gen';
import { read } from '../api/query-client';

/** 当前登录用户 id；用于评论的 `from_self` 判断和「只能修改自己创建的评论」校验。 */
export async function getCurrentUserId(): Promise<string> {
  return (await read(getUserDetailOptions())).result.id;
}

/** 项目成员 id → 显示名：优先团队昵称 `nickname`，为空时用用户昵称 `username`。 */
export async function loadProjectUserNames(projectId: string): Promise<Map<string, string>> {
  const body = await read(listProjectUsernamesOptions({ query: { project_id: projectId } }));
  return new Map(body.result.map((user) => [user.id, user.nickname || user.username]));
}
