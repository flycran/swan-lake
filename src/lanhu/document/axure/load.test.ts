import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchAxureMapping, fetchAxurePageMapping } from '../../api/fetch';
import { loadProductDocument } from '../meta';
import { buildAssetIndex, downloadPageAssets } from './download';
import { type LoadedAxureProject, loadAxurePage, loadAxureProject } from './load';

vi.mock('../../api/fetch', () => ({
  fetchAxureMapping: vi.fn(),
  fetchAxurePageMapping: vi.fn(),
}));
vi.mock('../meta', () => ({ loadProductDocument: vi.fn() }));
vi.mock('./download', () => ({
  buildAssetIndex: vi.fn(),
  downloadPageAssets: vi.fn(),
}));

const mockedMeta = vi.mocked(loadProductDocument);
const mockedFetchMapping = vi.mocked(fetchAxureMapping);
const mockedFetchPage = vi.mocked(fetchAxurePageMapping);
const mockedBuildIndex = vi.mocked(buildAssetIndex);
const mockedDownload = vi.mocked(downloadPageAssets);

const projectId = '00000000-0000-4000-8000-000000000001';
const docId = '00000000-0000-4000-8000-000000000002';

const projectMapping = {
  pages: { 'home.html': { mapping_md5: 'page-md5' } },
  sitemap: {
    rootNodes: [{ pageName: '首页', url: 'home.html' }],
  },
};

const pageMapping = {
  url: 'home.html',
  html: { src: 'index.html', sign_md5: 'html-md5' },
};

function project(mappingMd5 = 'page-md5'): LoadedAxureProject {
  return {
    meta: { type: 'axure', version: '1', mappingUrl: 'https://example.test/mapping' },
    mapping: {
      pages: { 'home.html': { mapping_md5: mappingMd5 } },
      sitemap: { rootNodes: [] },
    },
    pages: [{ file: 'home.html', name: '首页', path: [], depth: 0 }],
  };
}

let tempRoot: string;
/** 不预先创建，验证 loadAxurePage 自己会建目录 */
let storeDir: string;

beforeEach(async () => {
  vi.clearAllMocks();
  tempRoot = await mkdtemp(path.join(tmpdir(), 'swan-lake-load-'));
  storeDir = path.join(tempRoot, 'axure-file');
  mockedMeta.mockResolvedValue({
    type: 'axure',
    version: '1',
    mappingUrl: 'https://example.test/mapping',
  } as never);
  mockedFetchMapping.mockResolvedValue({ data: projectMapping } as never);
  mockedFetchPage.mockResolvedValue({ data: pageMapping } as never);
  mockedBuildIndex.mockReturnValue(new Map([['index.html', 'html-md5']]));
  mockedDownload.mockResolvedValue({
    invalid: ['bad.png：缺少 sign_md5'],
    failed: [{ src: 'cdn.png', error: '网络失败' }],
  } as never);
});

afterEach(async () => {
  await rm(tempRoot, { recursive: true, force: true });
});

describe('loadAxureProject', () => {
  it('读取元信息、工程 mapping 和页面目录', async () => {
    const result = await loadAxureProject(projectId, docId);

    expect(result.pages).toEqual([{ file: 'home.html', name: '首页', path: [], depth: 0 }]);
    expect(mockedFetchMapping).toHaveBeenCalledWith('https://example.test/mapping');
  });

  it('非 Axure 文档直接拒绝', async () => {
    mockedMeta.mockResolvedValue({ type: 'pdf', version: '1' } as never);

    await expect(loadAxureProject(projectId, docId)).rejects.toThrow('文档类型为 pdf，不是 Axure');
  });

  it('缺少文档类型时提示未知类型', async () => {
    mockedMeta.mockResolvedValue({ type: '', version: '1' } as never);

    await expect(loadAxureProject(projectId, docId)).rejects.toThrow('文档类型为 未知，不是 Axure');
  });

  it('缺少工程 mapping 地址时拒绝', async () => {
    mockedMeta.mockResolvedValue({ type: 'axure', version: '1' } as never);

    await expect(loadAxureProject(projectId, docId)).rejects.toThrow('文档缺少工程 mapping 地址');
  });

  it('工程 mapping 拉取失败时透传错误', async () => {
    mockedFetchMapping.mockResolvedValue({ error: new Error('network') } as never);

    await expect(loadAxureProject(projectId, docId)).rejects.toThrow(
      '拉取工程 mapping 失败：Error: network',
    );
  });
});

describe('loadAxurePage', () => {
  it('写入页面 mapping 并汇总资源问题', async () => {
    const result = await loadAxurePage(project(), 'home.html', storeDir);

    expect(result.mappingPath).toBe(path.join(storeDir, 'page-md5.json'));
    expect(JSON.parse(await readFile(result.mappingPath, 'utf8'))).toEqual(pageMapping);
    expect(result.index).toEqual(new Map([['index.html', 'html-md5']]));
    expect(result.resourceIssues).toEqual(['bad.png：缺少 sign_md5', 'cdn.png：网络失败']);
    expect(mockedDownload).toHaveBeenCalledWith(pageMapping, { destDir: storeDir });
  });

  it('mapping_md5 带 .json 后缀时直接使用', async () => {
    const result = await loadAxurePage(project('page.json'), 'home.html', storeDir);

    expect(result.mappingPath).toBe(path.join(storeDir, 'page.json'));
  });

  it('页面不存在时拒绝', async () => {
    await expect(loadAxurePage(project(), 'missing.html', storeDir)).rejects.toThrow(
      '页面不存在：missing.html',
    );
    expect(mockedFetchPage).not.toHaveBeenCalled();
  });

  it('页面 mapping 拉取失败时拒绝', async () => {
    mockedFetchPage.mockResolvedValue({ error: new Error('network') } as never);

    await expect(loadAxurePage(project(), 'home.html', storeDir)).rejects.toThrow(
      '拉取页面 mapping 失败：Error: network',
    );
    expect(mockedDownload).not.toHaveBeenCalled();
  });

  it('拒绝带路径的 mapping_md5', async () => {
    await expect(loadAxurePage(project('../evil'), 'home.html', storeDir)).rejects.toThrow(
      '非法 mapping_md5：../evil',
    );
    expect(mockedDownload).not.toHaveBeenCalled();
  });
});
