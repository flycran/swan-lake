import { readFile } from 'node:fs/promises';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { downloadSourceFile } from '../../lanhu/document/file';
import { loadProductDocument } from '../../lanhu/document/meta';
import { createServer } from '../../server';

vi.mock('../../lanhu/document/meta', () => ({ loadProductDocument: vi.fn() }));
vi.mock('../../lanhu/document/file', () => ({ downloadSourceFile: vi.fn() }));

const mockedMeta = vi.mocked(loadProductDocument);
const mockedDownload = vi.mocked(downloadSourceFile);

const projectId = '00000000-0000-4000-8000-000000000001';
const docId1 = '00000000-0000-4000-8000-000000000002';
const docId2 = '00000000-0000-4000-8000-000000000003';

function meta(overrides: Record<string, unknown> = {}) {
  return {
    name: '合同',
    type: 'pdf',
    version: '1',
    sourceUrl: 'https://example.test/contract.pdf',
    ...overrides,
  };
}

function sourceFile() {
  return { data: Buffer.from('pdf-data'), mimeType: 'application/pdf' };
}

async function connectClient(): Promise<Client> {
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const server = createServer();
  const client = new Client({ name: 'test-client', version: '0.0.0' });
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  return client;
}

function callTool(args: Record<string, unknown> = {}): Promise<any> {
  return client.callTool({
    name: 'downloadProductDocuments',
    arguments: { project_id: projectId, doc_ids: [docId1], ...args },
  });
}

function textOf(result: any): string {
  return result.content
    .filter((item: any) => item.type === 'text')
    .map((item: any) => item.text)
    .join('\n');
}

let client: Client;

beforeEach(async () => {
  vi.clearAllMocks();
  mockedMeta.mockResolvedValue(meta() as never);
  mockedDownload.mockResolvedValue(sourceFile() as never);
  client = await connectClient();
});

describe('downloadProductDocumentsTool', () => {
  it('下载非 Axure 文档并返回名称、类型和本地路径', async () => {
    const result = await callTool();
    const text = textOf(result);

    expect(text).toContain('合同（pdf）');
    expect(text).toMatch(/[/\\]swan-lake[/\\]file[/\\][0-9a-f-]+\.pdf$/);
    expect(mockedDownload).toHaveBeenCalledWith({
      type: 'pdf',
      url: 'https://example.test/contract.pdf',
    });
  });

  it('没有名称时使用 doc_id 作为标题', async () => {
    mockedMeta.mockResolvedValue(meta({ name: undefined }) as never);

    const result = await callTool();

    expect(textOf(result)).toContain(`${docId1}（pdf）`);
  });

  it('Axure 文档不下载，提示改用页面工具', async () => {
    mockedMeta.mockResolvedValue(meta({ type: 'axure', sourceUrl: undefined }) as never);

    const result = await callTool();

    expect(textOf(result)).toContain('Axure 文档请使用 getProductDocumentPages');
    expect(mockedDownload).not.toHaveBeenCalled();
  });

  it('缺少源文件地址时提示失败', async () => {
    mockedMeta.mockResolvedValue(meta({ sourceUrl: undefined }) as never);

    const result = await callTool();

    expect(textOf(result)).toContain(`${docId1} 下载失败：文档缺少源文件地址`);
    expect(mockedDownload).not.toHaveBeenCalled();
  });

  it('缺少类型时提示失败', async () => {
    mockedMeta.mockResolvedValue(meta({ type: '' }) as never);

    const result = await callTool();

    expect(textOf(result)).toContain(`${docId1} 下载失败：文档缺少类型`);
    expect(mockedDownload).not.toHaveBeenCalled();
  });

  it('单个文档失败不影响后续文档', async () => {
    mockedMeta.mockImplementation(async (_projectId, docId) => {
      if (docId === docId2) throw new Error('接口失败');
      return meta() as never;
    });

    const result = await callTool({ doc_ids: [docId1, docId2] });
    const text = textOf(result);

    expect(text).toContain('合同（pdf）');
    expect(text).toContain(`${docId2} 下载失败：接口失败`);
    expect(mockedDownload).toHaveBeenCalledTimes(1);
  });

  it('下载异常时转成提示而不是中断整个工具', async () => {
    mockedDownload.mockRejectedValue(new Error('CDN 超时'));

    const result = await callTool();

    expect(result.isError).toBeUndefined();
    expect(textOf(result)).toContain(`${docId1} 下载失败：CDN 超时`);
  });

  it('下载结果写入临时文件', async () => {
    const result = await callTool();
    const filePath = textOf(result).split('\n').at(-1)!;

    expect(filePath).toMatch(/[/\\]swan-lake[/\\]file[/\\][0-9a-f-]+\.pdf$/);
    expect(await readFile(filePath)).toEqual(Buffer.from('pdf-data'));
  });

  it('非 Error 异常也会被转换成文本', async () => {
    mockedMeta.mockRejectedValue('字符串异常');

    const result = await callTool();

    expect(textOf(result)).toContain(`${docId1} 下载失败：字符串异常`);
  });
});
