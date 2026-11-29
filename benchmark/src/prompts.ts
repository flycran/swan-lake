/**
 * 提示词模板：agent、单组裁判与总裁判的框架提示词放在 prompts/*.md，
 * 样本任务放在 prompts/samples/*.md。模板变量用 {{name}} 表示，缺失变量直接报错。
 */
import { readFile } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import agentTemplate from '../prompts/agent.md' with { type: 'text' };
import chiefTemplate from '../prompts/chief.md' with { type: 'text' };
import judgeTemplate from '../prompts/judge.md' with { type: 'text' };
import type { SampleDefinition } from './types';

const PROMPTS_ROOT = resolve(new URL('../prompts', import.meta.url).pathname);
const SAMPLE_PROMPTS_ROOT = join(PROMPTS_ROOT, 'samples');

const VARIABLE = /\{\{(\w+)\}\}/g;

export function renderPrompt(template: string, vars: Record<string, string>): string {
  const rendered = template.replace(VARIABLE, (_, name: string) => {
    const value = vars[name];
    if (value === undefined) throw new Error(`提示词缺少变量：${name}`);
    return value;
  });

  const leftover = rendered.match(/\{\{[^}]*\}\}/);
  if (leftover !== null) throw new Error(`提示词存在未解析变量：${leftover[0]}`);
  return rendered;
}

export function renderAgentPrompt(vars: Record<string, string>): string {
  return renderPrompt(agentTemplate, vars);
}

export function renderJudgePrompt(vars: Record<string, string>): string {
  return renderPrompt(judgeTemplate, vars);
}

export function renderChiefPrompt(vars: Record<string, string>): string {
  return renderPrompt(chiefTemplate, vars);
}

/** 样本任务：promptFile 相对 prompts/samples 解析，禁止越出该目录 */
export async function resolveSampleTask(sample: SampleDefinition): Promise<string> {
  if (sample.promptFile !== undefined) {
    const path = resolve(SAMPLE_PROMPTS_ROOT, sample.promptFile);
    if (!path.startsWith(`${SAMPLE_PROMPTS_ROOT}${sep}`)) {
      throw new Error(`样本提示词路径越界：${sample.promptFile}`);
    }
    return (await readFile(path, 'utf8')).trim();
  }
  if (sample.prompt !== undefined) return sample.prompt;
  throw new Error('样本缺少 prompt 或 promptFile');
}
