import { describe, expect, it } from 'vitest';
import {
  buildBoardCommentText,
  buildImageCommentText,
  normalizeBoardCommentText,
  normalizeImageCommentText,
} from './text';

const user1 = '3f2504e0-4f89-41d3-9a0c-0305e82c3301';
const user2 = '9b36f0a1-2c3d-4e5f-8a9b-0c1d2e3f4a5b';

describe('normalizeBoardCommentText', () => {
  it('去标签并把提及归一化成 @[昵称](用户 id)', () => {
    expect(normalizeBoardCommentText('<p>总看板评论</p>')).toBe('总看板评论');
    expect(
      normalizeBoardCommentText(
        `<p><span data-type="mention" class="lh-comment-mention" data-id="${user1}" data-label="Flycran">@Flycran</span>这是一条@回复</p>`,
      ),
    ).toBe(`@[Flycran](${user1})这是一条@回复`);
  });

  it('多段落、换行与实体转成纯文本', () => {
    expect(normalizeBoardCommentText('<p>第一行</p><p>第二行&amp;</p>')).toBe('第一行\n第二行&');
  });

  it('只处理真正的提及 span，其它带 data-id 的 span 原样保留文字', () => {
    expect(
      normalizeBoardCommentText(
        `<p><span data-id="other">普通 span</span> 和 <span data-type="mention" data-id="${user1}" data-label="Flycran">@Flycran</span></p>`,
      ),
    ).toBe(`普通 span 和 @[Flycran](${user1})`);
    expect(normalizeBoardCommentText(`<p><span lh-user-id="${user2}">@李四</span></p>`)).toBe(
      `@[李四](${user2})`,
    );
  });

  it('昵称里的 \\ 和 ] 归一化时转义', () => {
    expect(
      normalizeBoardCommentText(
        `<p><span data-type="mention" data-id="${user1}" data-label="张三]李四">@张三]李四</span></p>`,
      ),
    ).toBe(`@[张三\\]李四](${user1})`);
    expect(normalizeBoardCommentText(`<p><span lh-user-id="${user2}">@a\\b</span></p>`)).toBe(
      `@[a\\\\b](${user2})`,
    );
  });
});

describe('normalizeImageCommentText', () => {
  it('优先富文本并归一化 lh-user-id 提及', () => {
    expect(
      normalizeImageCommentText({
        content: ' @Flycran 提及回复',
        content_rich_text: `&nbsp;<span contenteditable="false" lh-user-id="${user1}">@Flycran</span>&nbsp;提及回复`,
      }),
    ).toBe(`@[Flycran](${user1}) 提及回复`);
  });

  it('富文本为空或只有 <br> 时回退纯文本 content', () => {
    expect(normalizeImageCommentText({ content: '画板内评论', content_rich_text: '<br>' })).toBe(
      '画板内评论',
    );
    expect(normalizeImageCommentText({ content: '画板内回复' })).toBe('画板内回复');
  });
});

describe('buildBoardCommentText', () => {
  it('生成 <p> 段落、提及 span 和去重 at_list', () => {
    const text = buildBoardCommentText(`请 @[Flycran](${user1}) 和 @[Flycran](${user1}) 看一下`);

    expect(text.commentText).toBe(
      `<p>请 <span data-type="mention" class="lh-comment-mention" data-id="${user1}" data-label="Flycran">@Flycran</span> 和 <span data-type="mention" class="lh-comment-mention" data-id="${user1}" data-label="Flycran">@Flycran</span> 看一下</p>`,
    );
    expect(text.atList).toEqual([user1]);
    expect(text.plainText).toBe('请 @Flycran 和 @Flycran 看一下');
  });

  it('昵称里的 ] 和 \\ 用反斜杠转义，单独的反斜杠原样保留', () => {
    const text = buildBoardCommentText(`@[张三\\]李四](${user1}) 和 @[a\\b](${user2})`);

    expect(text.commentText).toBe(
      `<p><span data-type="mention" class="lh-comment-mention" data-id="${user1}" data-label="张三]李四">@张三]李四</span> 和 <span data-type="mention" class="lh-comment-mention" data-id="${user2}" data-label="a\\b">@a\\b</span></p>`,
    );
    expect(text.atList).toEqual([user1, user2]);
    expect(text.plainText).toBe('@张三]李四 和 @a\\b');
  });

  it('用户 id 不是 UUID 时 @[...] 保持普通文本', () => {
    const text = buildBoardCommentText('请 @[Flycran](u1) 和 @[Flycran](not-a-uuid) 看一下');

    expect(text.commentText).toBe('<p>请 @[Flycran](u1) 和 @[Flycran](not-a-uuid) 看一下</p>');
    expect(text.atList).toEqual([]);
  });

  it('多行拆成多个段落，普通 @ 文本不转提及，HTML 被转义', () => {
    const text = buildBoardCommentText('第一行 <tag>\n第二行 @Flycran');

    expect(text.commentText).toBe('<p>第一行 &lt;tag&gt;</p><p>第二行 @Flycran</p>');
    expect(text.atList).toEqual([]);
    expect(text.plainText).toBe('第一行 <tag>\n第二行 @Flycran');
  });
});

describe('buildImageCommentText', () => {
  it('生成 content_rich_text、纯文本 content 和去重 users_id', () => {
    const text = buildImageCommentText(`请 @[Flycran](${user1}) 看一下`);

    expect(text.contentRichText).toBe(
      `请 <span contenteditable="false" lh-user-id="${user1}">@Flycran</span> 看一下`,
    );
    expect(text.content).toBe('请 @Flycran 看一下');
    expect(text.userIds).toEqual([user1]);
  });

  it('没有提及时就是转义后的纯文本，换行用 <br>', () => {
    const text = buildImageCommentText('第一行\n第二行');

    expect(text.contentRichText).toBe('第一行<br>第二行');
    expect(text.content).toBe('第一行\n第二行');
    expect(text.userIds).toEqual([]);
  });

  it('读取归一化与写入生成可往返', () => {
    const source = `请 @[张三\\]李四](${user1}) 和 @[Flycran](${user2}) 看一下`;
    const built = buildImageCommentText(source);

    expect(
      normalizeImageCommentText({
        content: built.content,
        content_rich_text: built.contentRichText,
      }),
    ).toBe(source);

    const board = buildBoardCommentText(source);
    expect(normalizeBoardCommentText(board.commentText)).toBe(source);
  });
});
