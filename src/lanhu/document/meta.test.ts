import { describe, expect, it, vi } from 'vitest';
import { getDesignImageInfo } from '../../api/sdk.gen';
import { ApiBusinessError } from '../api/client-config';
import { loadProductDocument } from './meta';

vi.mock('../../api/sdk.gen', () => ({ getDesignImageInfo: vi.fn() }));

const mockedApi = vi.mocked(getDesignImageInfo);
const projectId = '00000000-0000-4000-8000-000000000001';
const docId = '00000000-0000-4000-8000-000000000002';

function success(result: unknown) {
  return { data: { code: 0, msg: 'success', result } };
}

describe('loadProductDocument', () => {
  it('返回最新版本的文档元信息', async () => {
    mockedApi.mockResolvedValue(
      success({
        type: 'axure',
        versions: [
          {
            id: 'v2',
            url: 'https://example.test/source',
            json_url: 'https://example.test/mapping',
          },
          { id: 'v1', url: 'https://example.test/old' },
        ],
      }) as never,
    );

    await expect(loadProductDocument(projectId, docId)).resolves.toEqual({
      type: 'axure',
      version: 'v2',
      sourceUrl: 'https://example.test/source',
      mappingUrl: 'https://example.test/mapping',
    });
    expect(mockedApi).toHaveBeenCalledWith(
      expect.objectContaining({ query: { project_id: projectId, image_id: docId } }),
    );
  });

  it('接口传输失败时透传错误', async () => {
    mockedApi.mockRejectedValue(new Error('network'));

    await expect(loadProductDocument(projectId, docId)).rejects.toThrow('network');
  });

  it('业务失败时透传服务端 msg', async () => {
    mockedApi.mockRejectedValue(new ApiBusinessError('10009', '文档不存在'));

    await expect(loadProductDocument(projectId, docId)).rejects.toThrow('文档不存在');
  });

  it('缺少版本时报告缺少版本信息', async () => {
    mockedApi.mockResolvedValue(success({ type: 'axure', versions: [] }) as never);
    await expect(loadProductDocument(projectId, docId)).rejects.toThrow('文档缺少版本信息');
  });

  it('缺少类型时报告缺少类型', async () => {
    mockedApi.mockResolvedValue(success({ versions: [{ id: 'v1' }] }) as never);

    await expect(loadProductDocument(projectId, docId)).rejects.toThrow('文档缺少类型');
  });
});
