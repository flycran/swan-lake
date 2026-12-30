import { beforeEach, describe, expect, it, vi } from 'vitest';
import { client } from '../../api/client.gen';
import {
  AXURE_CDN,
  fetchAxureMapping,
  fetchAxurePageMapping,
  fetchCodeMetadata,
  fetchDesignSource,
} from './fetch';

vi.mock('../../api/client.gen', () => ({
  client: { get: vi.fn() },
}));

const mockedGet = vi.mocked(client.get);

function customClient() {
  return { get: vi.fn().mockReturnValue({ data: {} }) };
}

beforeEach(() => {
  vi.clearAllMocks();
  mockedGet.mockReturnValue({ data: {} } as never);
});

describe('fetchDesignSource', () => {
  it('拆出 origin，并保留 pathname 和 query', () => {
    const custom = customClient();

    fetchDesignSource('https://lanhu.test/files/design.json?sign=abc', { client: custom } as never);

    expect(custom.get).toHaveBeenCalledWith({
      security: [{ name: 'Cookie', type: 'apiKey' }],
      url: '/files/design.json?sign=abc',
      baseUrl: 'https://lanhu.test',
      parseAs: 'json',
      throwOnError: true,
      client: custom,
    });
  });

  it('未传 client 时使用全局 client', () => {
    fetchDesignSource('https://lanhu.test/design.json');

    expect(mockedGet).toHaveBeenCalledWith(
      expect.objectContaining({
        url: '/design.json',
        baseUrl: 'https://lanhu.test',
      }),
    );
  });
});

describe('fetchAxureMapping', () => {
  it('按完整 URL 抓取工程 mapping', () => {
    const custom = customClient();

    fetchAxureMapping('https://lanhu.test/mapping.json?x=1', { client: custom } as never);

    expect(custom.get).toHaveBeenCalledWith(
      expect.objectContaining({
        url: '/mapping.json?x=1',
        baseUrl: 'https://lanhu.test',
      }),
    );
  });
});

describe('fetchAxurePageMapping', () => {
  it('按 mapping_md5 走固定 CDN', () => {
    const custom = customClient();

    fetchAxurePageMapping('page-md5', { client: custom } as never);

    expect(custom.get).toHaveBeenCalledWith({
      security: [{ name: 'Cookie', type: 'apiKey' }],
      url: '/page-md5',
      baseUrl: AXURE_CDN,
      parseAs: 'json',
      throwOnError: true,
      client: custom,
    });
  });
});

describe('fetchCodeMetadata', () => {
  it('从签名 URL 抓取 code 元数据', () => {
    fetchCodeMetadata('https://lanhu.test/code.json?token=1');

    expect(mockedGet).toHaveBeenCalledWith(
      expect.objectContaining({
        url: '/code.json?token=1',
        baseUrl: 'https://lanhu.test',
      }),
    );
  });
});
