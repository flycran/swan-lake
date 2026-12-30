/**
 * 消息中心通知。
 *
 * 消息中心里的消息都是系统通知：文档创建、设计图上传、评论创建/更新/删除等事件都会各产生一条通知。
 * 消息未读与评论已读是两套独立状态：标记消息已读只减少未读通知数，不会把评论标为已读。
 */
import { markMessagesRead } from '../../api';
import {
  getUnreadMessageCountOptions,
  listMessagesOptions,
} from '../../api/@tanstack/react-query.gen';
import { invalidateOperations, read, runWithoutCacheRead } from '../api/query-client';

/** 消息来源；列表接口不接受 `all`，未读数与全部已读接受。 */
type MessageSource = 'team' | 'project' | 'ts' | 'company';
type MessageState = 'all' | 'unread' | 'history';

interface MessageScopeQuery {
  /** 团队 id（消息中心接口里的 tenant_id） */
  team_id?: string;
  project_id?: string;
  /** 模板类别过滤（如 image / comment_image / product / comment_product / bookmark）；不传返回全部消息 */
  template_type?: string;
}

/** 消息中心接口里团队 ID 叫 tenant_id；范围参数都可选。 */
function scopeQuery(query: MessageScopeQuery) {
  return {
    ...(query.team_id ? { tenant_id: query.team_id } : {}),
    ...(query.project_id ? { project_id: query.project_id } : {}),
    ...(query.template_type ? { template_type: query.template_type } : {}),
  };
}

interface UnreadCountQuery extends MessageScopeQuery {
  /** 统计范围，默认 all */
  source_type?: 'all' | MessageSource;
}

function unreadCountOptions(query: UnreadCountQuery) {
  return getUnreadMessageCountOptions({
    query: {
      source_type: query.source_type ?? 'all',
      ...scopeQuery(query),
    },
  });
}

/** 消息中心未读数；返回结果以请求的 `source_type` 为 key。 */
export async function loadUnreadMessageCount(query: UnreadCountQuery = {}): Promise<number> {
  const sourceType = query.source_type ?? 'all';
  const body = await read(unreadCountOptions(query));
  return body.result[sourceType] ?? 0;
}

interface MessageListQuery extends MessageScopeQuery {
  /** 消息状态，默认 unread */
  state?: MessageState;
  /** 消息来源，默认 project */
  source_type?: MessageSource;
  about_me?: boolean;
  /** 页码，从 1 开始 */
  page?: number;
  /** 每页条数，1~100 */
  page_size?: number;
}

/** 读取一页消息中心通知（默认只看未读）。 */
export function loadMessages(query: MessageListQuery = {}) {
  return read(
    listMessagesOptions({
      query: {
        state: query.state ?? 'unread',
        source_type: query.source_type ?? 'project',
        page: query.page ?? 1,
        page_size: query.page_size ?? 20,
        ...scopeQuery(query),
        ...(query.about_me === undefined ? {} : { about_me: String(query.about_me) }),
      },
    }),
  );
}

interface MarkAllReadQuery extends MessageScopeQuery {
  /** 标记范围，默认 all */
  source_type?: 'all' | MessageSource;
}

/** 把指定范围的消息全部标记已读；只改消息未读状态，不会把评论标为已读。 */
export async function markAllMessagesRead(query: MarkAllReadQuery = {}): Promise<void> {
  await markMessagesRead({
    body: {
      source_type: query.source_type ?? 'all',
      read_all: true,
      ...scopeQuery(query),
    },
    throwOnError: true,
  });
  invalidateOperations(['getUnreadMessageCount', 'listMessages']);
}

export const DEFAULT_POLL_INTERVAL_MS = 60_000;

/**
 * 解析 CLI `--poll-interval`（秒）为轮询间隔（毫秒）：不传取默认 60 秒，0 表示禁用轮询。
 * 只接受非负整数秒。
 */
export function parsePollIntervalMs(raw: string | number | undefined): number {
  if (raw === undefined) return DEFAULT_POLL_INTERVAL_MS;
  const text = String(raw).trim();
  const seconds = Number(text);
  if (!/^\d+$/.test(text) || !Number.isSafeInteger(seconds * 1000)) {
    throw new Error(`无效的 --poll-interval：${raw}，需要非负整数秒（0 表示禁用轮询）`);
  }
  return seconds * 1000;
}

export interface UnreadMessagePoller {
  /** 最近一次轮询成功的未读数；还没成功过时为 undefined */
  latest(): number | undefined;
  /** 立即请求一次未读数并更新结果 */
  refresh(): Promise<number>;
  stop(): void;
}

/** 按固定间隔轮询消息中心未读数；每轮都跳过缓存读取。轮询失败保留上一次结果，等下一轮重试。 */
export function startUnreadMessagePoller(intervalMs: number): UnreadMessagePoller {
  let latest: number | undefined;
  const refresh = async () => {
    latest = await runWithoutCacheRead(() => loadUnreadMessageCount());
    return latest;
  };
  const timer = setInterval(() => {
    refresh().catch(() => {});
  }, intervalMs);
  timer.unref?.();
  return {
    latest: () => latest,
    refresh,
    stop: () => clearInterval(timer),
  };
}
