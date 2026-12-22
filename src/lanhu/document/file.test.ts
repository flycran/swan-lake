import { beforeEach, describe, expect, it, vi } from 'vitest';
import { downloadSourceFile, sourceFileMimeType, sourceFileUrl } from './file';
import { fetchFile } from './transfer';

vi.mock('./transfer', () => ({ fetchFile: vi.fn() }));

const mockedFetchFile = vi.mocked(fetchFile);

beforeEach(() => {
  vi.clearAllMocks();
});

describe('sourceFileMimeType', () => {
  it('按类型给出 MIME', () => {
    expect(sourceFileMimeType('pdf')).toBe('application/pdf');
    expect(sourceFileMimeType('excel')).toBe(
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
  });

  it('未知类型引导到 issue，而不是猜 MIME', () => {
    expect(() => sourceFileMimeType('keynote')).toThrow(/未适配的文档类型 keynote/);
    expect(() => sourceFileMimeType(undefined)).toThrow(/未适配的文档类型/);
  });
});

describe('downloadSourceFile', () => {
  it('通过固定 CDN 下载并返回 MIME', async () => {
    mockedFetchFile.mockResolvedValue(Buffer.from('pdf'));

    const result = await downloadSourceFile(
      { type: 'pdf', url: 'https://oss.example.test/files/a.pdf?x=1' },
      { retries: 1, timeoutMs: 1000 },
    );

    expect(mockedFetchFile).toHaveBeenCalledWith('https://axure-file.lanhuapp.com/files/a.pdf', {
      retries: 1,
      timeoutMs: 1000,
    });
    expect(result).toEqual({ data: Buffer.from('pdf'), mimeType: 'application/pdf' });
  });
});

describe('sourceFileUrl', () => {
  it('OSS 域名统一改写为固定 CDN', () => {
    const url =
      'https://lanhu-axure-file.oss-cn-beijing.aliyuncs.com/0910a510-70fe-40f5-96dd-da695f8dd5e2';
    expect(sourceFileUrl(url)).toBe(
      'https://axure-file.lanhuapp.com/0910a510-70fe-40f5-96dd-da695f8dd5e2',
    );
  });
});
