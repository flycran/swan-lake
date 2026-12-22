import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getDesignImageInfo, storeSchemaRevise } from '../../api';
import { fetchCodeMetadata } from '../api/fetch';
import { loadCodeMetadata } from './load';

vi.mock('../../api', () => ({
  getDesignImageInfo: vi.fn(),
  storeSchemaRevise: vi.fn(),
}));
vi.mock('../api/fetch', () => ({ fetchCodeMetadata: vi.fn() }));

const mockedImage = vi.mocked(getDesignImageInfo);
const mockedRevise = vi.mocked(storeSchemaRevise);
const mockedMetadata = vi.mocked(fetchCodeMetadata);

const projectId = '00000000-0000-4000-8000-000000000001';
const imageId = '00000000-0000-4000-8000-000000000002';
const metadata = { id: 'root', children: [] };

function successImage(latest = 'v1') {
  return { data: { code: '00000', result: { latest_version: latest } } };
}

function successRevise(url = 'https://example.test/code.json') {
  return { data: { code: '00000', data: { data_resource_url: url } } };
}

beforeEach(() => {
  vi.clearAllMocks();
  mockedImage.mockResolvedValue(successImage() as never);
  mockedRevise.mockResolvedValue(successRevise() as never);
  mockedMetadata.mockResolvedValue({ data: metadata } as never);
});

describe('loadCodeMetadata', () => {
  it('返回设计图信息和 code 元数据', async () => {
    const result = await loadCodeMetadata(projectId, imageId);

    expect(result).toEqual({ image: { latest_version: 'v1' }, metadata });
    expect(mockedImage).toHaveBeenCalledWith({
      query: { project_id: projectId, image_id: imageId },
    });
    expect(mockedRevise).toHaveBeenCalledWith({ query: { version_id: 'v1' } });
    expect(mockedMetadata).toHaveBeenCalledWith('https://example.test/code.json');
  });

  it('设计图信息请求失败时透传错误', async () => {
    mockedImage.mockResolvedValue({ error: new Error('network') } as never);

    await expect(loadCodeMetadata(projectId, imageId)).rejects.toThrow(
      '拉取设计图信息失败：Error: network',
    );
  });

  it('设计图业务失败时使用服务端 msg，缺失时使用默认文案', async () => {
    mockedImage.mockResolvedValue({ data: { code: '10009', msg: '画板不存在' } } as never);
    await expect(loadCodeMetadata(projectId, imageId)).rejects.toThrow('画板不存在');

    mockedImage.mockResolvedValue({ data: { code: '10009' } } as never);
    await expect(loadCodeMetadata(projectId, imageId)).rejects.toThrow('获取 image 元数据失败');
  });

  it('设计图缺少 latest_version 时拒绝', async () => {
    mockedImage.mockResolvedValue({ data: { code: '00000', result: {} } } as never);

    await expect(loadCodeMetadata(projectId, imageId)).rejects.toThrow('设计图缺少 latest_version');
  });

  it('schema 请求失败时透传错误', async () => {
    mockedRevise.mockResolvedValue({ error: new Error('schema down') } as never);

    await expect(loadCodeMetadata(projectId, imageId)).rejects.toThrow(
      '拉取设计图转代码 schema 失败：Error: schema down',
    );
  });

  it('schema 业务失败或缺少数据地址时拒绝', async () => {
    mockedRevise.mockResolvedValue({ data: { code: '10009', msg: '未开启' } } as never);
    await expect(loadCodeMetadata(projectId, imageId)).rejects.toThrow(
      '画板未开启设计图转代码或当前版本不可用：未开启',
    );

    mockedRevise.mockResolvedValue({ data: { code: '10009' } } as never);
    await expect(loadCodeMetadata(projectId, imageId)).rejects.toThrow(
      '画板未开启设计图转代码或当前版本不可用：获取 code schema 失败',
    );

    mockedRevise.mockResolvedValue({ data: { code: '00000', data: {} } } as never);
    await expect(loadCodeMetadata(projectId, imageId)).rejects.toThrow(
      '画板未开启设计图转代码或当前版本缺少 code 数据地址',
    );
  });

  it('元数据请求失败或没有数据时拒绝', async () => {
    mockedMetadata.mockResolvedValue({ error: new Error('metadata down') } as never);
    await expect(loadCodeMetadata(projectId, imageId)).rejects.toThrow(
      '拉取设计图转代码元数据失败：Error: metadata down',
    );

    mockedMetadata.mockResolvedValue({ data: undefined } as never);
    await expect(loadCodeMetadata(projectId, imageId)).rejects.toThrow(
      '拉取设计图转代码元数据失败：接口未返回数据',
    );
  });
});
