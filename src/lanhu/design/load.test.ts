import { beforeEach, describe, expect, it, vi } from 'vitest';

const { getDesignImageInfoMock, fetchDesignSourceMock } = vi.hoisted(() => ({
  getDesignImageInfoMock: vi.fn(),
  fetchDesignSourceMock: vi.fn(),
}));

vi.mock('../../api/sdk.gen', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../api/sdk.gen')>();
  return { ...actual, getDesignImageInfo: getDesignImageInfoMock };
});
vi.mock('../api/fetch', () => ({ fetchDesignSource: fetchDesignSourceMock }));

import { ApiBusinessError } from '../api/client-config';
import { loadDesignTree } from './load';

const projectId = '00000000-0000-4000-8000-000000000001';
const imageId = '00000000-0000-4000-8000-000000000002';

/** 自造最小设计源文档：单画板，无真实项目数据 */
const sourceDoc = {
  pluginVersion: 'test',
  ArtboardScale: 1,
  sketchVersion: {},
  pageName: 'Page 1',
  skVersion: 1,
  ArtboardID: 'board',
  flowData: [],
  skBuild: 1,
  flow: false,
  info: [
    {
      id: 'board',
      parentID: null,
      type: 'artboard',
      name: 'Board',
      left: 0,
      top: 0,
      width: 100,
      height: 100,
    },
  ],
  plVersion: '1',
  type: 'sketchPlugin',
};

function mockDesignInfo(
  version: Record<string, unknown>,
  resultOverrides: Record<string, unknown> = {},
): void {
  getDesignImageInfoMock.mockResolvedValue({
    data: {
      code: '00000',
      msg: 'success',
      result: { versions: [version], ...resultOverrides },
    },
  });
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('loadDesignTree', () => {
  it('缺少 json_url 时以业务错误 reject，而不是原生 Invalid URL', async () => {
    mockDesignInfo({ id: 'v1', url: 'https://example.com/board.png' });

    const error = await loadDesignTree(projectId, imageId).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toBe(
      '画板缺少设计源文件（json_url 为空），该画板可能未正常上传',
    );
    expect((error as Error).message).not.toMatch(/Invalid URL/);
    expect(fetchDesignSourceMock).not.toHaveBeenCalled();
  });

  it('json_url 存在时行为不变：按该地址拉取设计源并建树', async () => {
    const jsonUrl = 'https://example.com/DesignJSON.json?Expires=1&Signature=x';
    mockDesignInfo({ id: 'v1', json_url: jsonUrl, url: 'https://example.com/board.png' });
    fetchDesignSourceMock.mockResolvedValue(sourceDoc);

    const loaded = await loadDesignTree(projectId, imageId);

    expect(fetchDesignSourceMock).toHaveBeenCalledWith(jsonUrl);
    expect(loaded.version.json_url).toBe(jsonUrl);
    expect(loaded.tree).toMatchObject({ id: 'board', level: 0 });
  });

  it('设计源缺少画板宽高时拒绝', async () => {
    mockDesignInfo({ id: 'v1', json_url: 'https://example.com/design.json' });
    fetchDesignSourceMock.mockResolvedValue({
      ...sourceDoc,
      info: [{ ...sourceDoc.info[0], width: undefined, height: undefined }],
    });

    await expect(loadDesignTree(projectId, imageId)).rejects.toThrow('设计图缺少有效尺寸');
  });

  it('设计图信息请求失败时透传错误', async () => {
    getDesignImageInfoMock.mockRejectedValue(new Error('network'));

    await expect(loadDesignTree(projectId, imageId)).rejects.toThrow('network');
  });

  it('业务失败时给出明确错误', async () => {
    getDesignImageInfoMock.mockRejectedValue(new ApiBusinessError('10009', ''));
    await expect(loadDesignTree(projectId, imageId)).rejects.toThrow('画板不存在');

    getDesignImageInfoMock.mockRejectedValue(new ApiBusinessError('10001', '服务异常'));
    await expect(loadDesignTree(projectId, imageId)).rejects.toThrow('服务异常');

    getDesignImageInfoMock.mockRejectedValue(new ApiBusinessError('10001', ''));
    await expect(loadDesignTree(projectId, imageId)).rejects.toThrow('业务失败（code=10001）');
  });

  it('缺少版本时拒绝', async () => {
    getDesignImageInfoMock.mockResolvedValue({ data: { code: '00000', result: { versions: [] } } });
    await expect(loadDesignTree(projectId, imageId)).rejects.toThrow('设计图缺少版本信息');
  });

  it('设计源拉取失败时拒绝', async () => {
    mockDesignInfo({ id: 'v1', json_url: 'https://example.com/design.json' });
    fetchDesignSourceMock.mockRejectedValue(new Error('source down'));
    await expect(loadDesignTree(projectId, imageId)).rejects.toThrow('source down');
  });

  it('请求 dds_status=1 并保留设计图转代码可用状态', async () => {
    const jsonUrl = 'https://example.com/DesignJSON.json?Expires=1&Signature=x';
    mockDesignInfo(
      { id: 'v1', json_url: jsonUrl, url: 'https://example.com/board.png' },
      { dds_jump_status: 1 },
    );
    fetchDesignSourceMock.mockResolvedValue(sourceDoc);

    const loaded = await loadDesignTree(projectId, imageId);

    expect(getDesignImageInfoMock).toHaveBeenCalledWith(
      expect.objectContaining({
        query: { project_id: projectId, image_id: imageId, dds_status: '1' },
      }),
    );
    expect(loaded.info.dds_jump_status).toBe(1);
  });
});
