import { describe, expect, it } from 'vitest';
import { sourceFileExtension, sourceFileName, sourceFileUrl } from './file';

describe('sourceFileExtension', () => {
  it('按类型给出扩展名', () => {
    expect(sourceFileExtension('pdf')).toBe('.pdf');
    expect(sourceFileExtension('excel')).toBe('.xlsx');
  });

  it('未知类型引导到 issue，而不是猜扩展名', () => {
    expect(() => sourceFileExtension('keynote')).toThrow(/未适配的文档类型 keynote/);
    expect(() => sourceFileExtension(undefined)).toThrow(/未适配的文档类型/);
  });
});

describe('sourceFileUrl / sourceFileName', () => {
  it('OSS 域名统一改写为固定 CDN，并按 slug 命名', () => {
    const url =
      'https://lanhu-axure-file.oss-cn-beijing.aliyuncs.com/0910a510-70fe-40f5-96dd-da695f8dd5e2';
    expect(sourceFileUrl(url)).toBe(
      'https://axure-file.lanhuapp.com/0910a510-70fe-40f5-96dd-da695f8dd5e2',
    );
    expect(sourceFileName(url, 'excel')).toBe('0910a510-70fe-40f5-96dd-da695f8dd5e2.xlsx');
  });
});
