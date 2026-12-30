import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getDesignImageInfo, storeSchemaRevise } from '../../api/sdk.gen';
import { ApiBusinessError } from '../api/client-config';
import { fetchCodeMetadata } from '../api/fetch';
import { loadCodeMetadata } from './load';

vi.mock('../../api/sdk.gen', () => ({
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
  mockedMetadata.mockResolvedValue(metadata as never);
});

describe('loadCodeMetadata', () => {
  it('返回设计图信息和 code 元数据', async () => {
    const result = await loadCodeMetadata(projectId, imageId);

    expect(result).toEqual({ image: { latest_version: 'v1' }, metadata });
    expect(mockedImage).toHaveBeenCalledWith(
      expect.objectContaining({ query: { project_id: projectId, image_id: imageId } }),
    );
    expect(mockedRevise).toHaveBeenCalledWith(
      expect.objectContaining({ query: { version_id: 'v1' } }),
    );
    expect(mockedMetadata).toHaveBeenCalledWith('https://example.test/code.json');
  });

  it('设计图信息请求失败时透传错误', async () => {
    mockedImage.mockRejectedValue(new Error('network'));

    await expect(loadCodeMetadata(projectId, imageId)).rejects.toThrow('network');
  });

  it('设计图业务失败时使用服务端 msg，缺失时使用默认文案', async () => {
    mockedImage.mockRejectedValue(new ApiBusinessError('10009', '画板不存在'));
    await expect(loadCodeMetadata(projectId, imageId)).rejects.toThrow('画板不存在');

    mockedImage.mockRejectedValue(new ApiBusinessError('10009', ''));
    await expect(loadCodeMetadata(projectId, imageId)).rejects.toThrow('业务失败（code=10009）');
  });

  it('设计图缺少 latest_version 时拒绝', async () => {
    mockedImage.mockResolvedValue({ data: { code: '00000', result: {} } } as never);

    await expect(loadCodeMetadata(projectId, imageId)).rejects.toThrow('设计图缺少 latest_version');
  });

  it('schema 请求失败时透传错误', async () => {
    mockedRevise.mockRejectedValue(new Error('schema down'));

    await expect(loadCodeMetadata(projectId, imageId)).rejects.toThrow('schema down');
  });

  it('schema 业务失败或缺少数据地址时拒绝', async () => {
    mockedRevise.mockRejectedValue(new ApiBusinessError('10009', '未开启'));
    await expect(loadCodeMetadata(projectId, imageId)).rejects.toThrow('未开启');

    mockedRevise.mockRejectedValue(new ApiBusinessError('10009', ''));
    await expect(loadCodeMetadata(projectId, imageId)).rejects.toThrow('业务失败（code=10009）');

    mockedRevise.mockResolvedValue({ data: { code: '00000', data: {} } } as never);
    await expect(loadCodeMetadata(projectId, imageId)).rejects.toThrow(
      '画板未开启设计图转代码或当前版本缺少 code 数据地址',
    );
  });

  it('元数据请求失败时拒绝', async () => {
    mockedMetadata.mockRejectedValue(new Error('metadata down'));
    await expect(loadCodeMetadata(projectId, imageId)).rejects.toThrow('metadata down');
  });
});
