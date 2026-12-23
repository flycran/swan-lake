import { describe, expect, it } from 'vitest';
import { buildCascaderOptions } from './target';
import type { Catalog } from './types';

const catalog: Catalog = {
  teams: [
    {
      id: 't1',
      name: '团队 1',
      projects: [
        {
          id: 'p1',
          name: '项目 1',
          sectors: [
            { id: 's1', name: '分组 1', images: [{ id: 'i1', name: '设计图 1' }] },
            { id: 's2', name: '空分组', images: [] },
          ],
        },
        { id: 'p2', name: '空项目', sectors: [] },
      ],
    },
    { id: 't2', name: '空团队', projects: [] },
  ],
};

const option = (options: ReturnType<typeof buildCascaderOptions>, value: string) => {
  const found = options.find((item) => item.value === value);
  if (!found) throw new Error(`缺少选项 ${value}`);
  return found;
};

describe('buildCascaderOptions', () => {
  it('团队 / 项目 / 分组只负责展开，没有下级时禁用', () => {
    const teams = buildCascaderOptions(catalog, 'image');
    const team = option(teams, 't1');
    const project = option(team.children!, 'p1');
    const sector = option(project.children!, 's1');

    expect(sector.children).toEqual([{ value: 'i1', label: '设计图 1' }]);
    expect(option(project.children!, 's2').disabled).toBe(true);
    expect(option(team.children!, 'p2').disabled).toBe(true);
    expect(option(teams, 't2').disabled).toBe(true);
  });

  it('目标层级的叶子保持可选', () => {
    const projects = buildCascaderOptions(catalog, 'project');
    const project = option(option(projects, 't1').children!, 'p1');
    expect(project.children).toBeUndefined();
    expect(project.disabled).toBeUndefined();

    const teams = buildCascaderOptions(catalog, 'team');
    expect(option(teams, 't1').disabled).toBeUndefined();
  });
});
