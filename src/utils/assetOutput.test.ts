import { describe, expect, it } from 'vitest';
import { extractExt } from './assetOutput';

describe('extractExt', () => {
  it('从 MIME 提取后缀，忽略参数与大小写', () => {
    expect(extractExt('image/png')).toBe('png');
    expect(extractExt('image/svg+xml')).toBe('svg');
    expect(extractExt('application/pdf')).toBe('pdf');
    expect(extractExt('application/x-foo')).toBe('foo');
    expect(extractExt('IMAGE/PNG; charset=binary')).toBe('png');
  });

  it('Office MIME 映射为常见扩展名', () => {
    expect(
      extractExt('application/vnd.openxmlformats-officedocument.wordprocessingml.document'),
    ).toBe('docx');
    expect(
      extractExt('application/vnd.openxmlformats-officedocument.presentationml.presentation'),
    ).toBe('pptx');
    expect(extractExt('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')).toBe(
      'xlsx',
    );
  });

  it('无法提取后缀时报错', () => {
    expect(() => extractExt('invalid')).toThrow('无法从 invalid 提取后缀名');
    expect(() => extractExt('application/;')).toThrow('无法从 application/; 提取后缀名');
  });
});
