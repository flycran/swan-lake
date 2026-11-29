import { describe, expect, it } from 'vitest';
import { renderChiefPrompt, renderPrompt, resolveSampleTask } from './prompts';

describe('renderPrompt', () => {
  it('替换全部变量', () => {
    expect(
      renderPrompt('任务是 {{task}}，视口 {{viewport}}', {
        task: '还原页面',
        viewport: '1440×900',
      }),
    ).toBe('任务是 还原页面，视口 1440×900');
  });

  it('缺少变量时报错', () => {
    expect(() => renderPrompt('{{task}} {{missing}}', { task: 'x' })).toThrow(
      '提示词缺少变量：missing',
    );
  });

  it('未解析的非单词变量报错', () => {
    expect(() => renderPrompt('{{bad-name}}', {})).toThrow('提示词存在未解析变量');
  });
});

describe('renderChiefPrompt', () => {
  it('填入数据与输出路径，并强调不能查看对照组', () => {
    const prompt = renderChiefPrompt({
      inputPath: '/chief/input.json',
      outputPath: '/chief/report.md',
      sampleId: 'demo',
      totalPages: '3',
    });

    expect(prompt).toContain('/chief/input.json');
    expect(prompt).toContain('/chief/report.md');
    expect(prompt).toContain('不能查看对照组页面');
    expect(prompt).not.toContain('{{');
  });
});

describe('resolveSampleTask', () => {
  it('读取 promptFile', async () => {
    const task = await resolveSampleTask({ id: 'x', design: 'x', promptFile: 'example.md' });
    expect(task).toContain('lanhuapp.com');
  });

  it('支持内联 prompt', async () => {
    expect(await resolveSampleTask({ id: 'x', design: 'x', prompt: '内联任务' })).toBe('内联任务');
  });

  it('拒绝越出样本目录的路径', async () => {
    await expect(
      resolveSampleTask({ id: 'x', design: 'x', promptFile: '../../package.json' }),
    ).rejects.toThrow('样本提示词路径越界');
  });
});
