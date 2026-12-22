import { describe, expect, it } from 'vitest';
import { listPages } from './project';

const mapping = {
  pages: { 'b.html': { mapping_md5: 'x' } },
  sitemap: {
    rootNodes: [
      {
        pageName: '首页',
        url: 'a.html',
        children: [
          {
            pageName: '模块',
            children: [{ pageName: '详情', url: 'b.html' }],
          },
        ],
      },
    ],
  },
};

describe('listPages', () => {
  it('按目录顺序展开，文件夹作为路径不产出页面', () => {
    expect(listPages(mapping.sitemap.rootNodes)).toEqual([
      { file: 'a.html', name: '首页', path: [], depth: 0 },
      { file: 'b.html', name: '详情', path: ['首页', '模块'], depth: 2 },
    ]);
  });

  it('空目录返回零页面', () => {
    expect(listPages([])).toEqual([]);
  });
});
