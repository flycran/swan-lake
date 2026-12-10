import { describe, expect, it } from 'vitest';
import { sourceFileMimeType, sourceFileUrl } from './file';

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

describe('sourceFileUrl', () => {
  it('OSS 域名统一改写为固定 CDN', () => {
    const url =
      'https://lanhu-axure-file.oss-cn-beijing.aliyuncs.com/0910a510-70fe-40f5-96dd-da695f8dd5e2';
    expect(sourceFileUrl(url)).toBe(
      'https://axure-file.lanhuapp.com/0910a510-70fe-40f5-96dd-da695f8dd5e2',
    );
  });
});
