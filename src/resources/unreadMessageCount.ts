import type { McpServer } from '@modelcontextprotocol/server';
import { runWithoutCacheRead } from '../lanhu/api/query-client';
import { loadUnreadMessageCount, type UnreadMessagePoller } from '../lanhu/message/message';

export const UNREAD_MESSAGE_COUNT_URI = 'swan-lake://messages/unread-count';

/**
 * 注册「消息中心未读通知数量」资源。
 *
 * 开启轮询（`--poll-interval`）时读取最近一次轮询结果，还没轮询过或没开启轮询时即时请求一次。
 */
export function registerUnreadMessageCountResource(
  server: McpServer,
  poller?: UnreadMessagePoller,
): void {
  server.registerResource(
    'unread-message-count',
    UNREAD_MESSAGE_COUNT_URI,
    {
      title: '消息中心未读通知数量',
      description:
        '当前账号在消息中心的未读系统通知数量（不限定模板类别；与评论自身的已读状态无关）',
      mimeType: 'application/json',
    },
    async (uri) => {
      let count = poller?.latest();
      if (count === undefined) {
        count = poller
          ? await poller.refresh()
          : await runWithoutCacheRead(() => loadUnreadMessageCount());
      }
      return {
        contents: [
          { uri: uri.href, mimeType: 'application/json', text: JSON.stringify({ count }) },
        ],
      };
    },
  );
}
