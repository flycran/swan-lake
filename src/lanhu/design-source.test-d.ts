import { assertType, describe, it } from 'vitest';
import figmaJson from '../../mocks/figma_json.json';
import type { DesignSourceDocument } from './design-source';

describe('设计源类型与真实数据一致性', () => {
  it('figma_json.json 可赋给 DesignSourceDocument（类型无冲突）', () => {
    assertType<DesignSourceDocument>(figmaJson);
  });
});
