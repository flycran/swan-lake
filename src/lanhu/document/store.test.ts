import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { TEMP_NAMESPACE } from '../../utils/assetOutput';
import { documentStoreDir } from './store';

describe('documentStoreDir', () => {
  it('返回 Axure 页面资源的临时目录', () => {
    expect(documentStoreDir()).toBe(path.join(tmpdir(), TEMP_NAMESPACE, 'axure-file'));
  });
});
