import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { disableHttpFileOutput, enableHttpFileOutput } from '../../tool-result';
import { TEMP_NAMESPACE } from '../../utils/assetOutput';
import { documentFileLocation, documentStoreDir } from './store';

afterEach(() => {
  disableHttpFileOutput();
});

describe('documentStoreDir', () => {
  it('返回 Axure 页面资源的临时目录', () => {
    expect(documentStoreDir()).toBe(path.join(tmpdir(), TEMP_NAMESPACE, 'axure-file'));
  });
});

describe('documentFileLocation', () => {
  it('stdio 模式返回本地路径', () => {
    const filePath = path.join(documentStoreDir(), 'abc.json');

    expect(documentFileLocation(filePath)).toBe(filePath);
  });

  it('HTTP 模式返回 /axure 下的下载 URL', () => {
    enableHttpFileOutput('http://127.0.0.1:3000');
    const filePath = path.join(documentStoreDir(), 'abc.json');

    expect(documentFileLocation(filePath)).toBe('http://127.0.0.1:3000/axure/abc.json');
  });
});
