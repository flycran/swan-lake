/**
 * 当前登录用户辅助。
 */
import { getUserDetail } from '../../api';
import { unwrap } from '../../utils/request-result-helpers';

/** 当前登录用户 id；用于评论的 `from_self` 判断和「只能修改自己创建的评论」校验。 */
export async function getCurrentUserId(): Promise<string> {
  return unwrap(await getUserDetail()).result.id;
}
