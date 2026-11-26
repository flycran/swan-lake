import { beforeEach, describe, expect, it } from 'vitest';
import figmaJson from '../../mocks/figma_json.json';
import { convertDesignSource } from './design-convert';
import { convertNodeStyle } from './sketch-style';

describe('convertNodeStyle测试', () => {
  const sd = convertDesignSource(figmaJson, 'd2c-figma');
  it('冒烟测试 %#', (info) => {
    for (const info of sd.info) {
      expect(() => {
        const output = convertNodeStyle(info);
        void output;
      }).not.toThrow();
    }
  });
});
