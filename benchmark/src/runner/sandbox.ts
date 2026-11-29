/**
 * 运行目录准备：模板、方案产物与 MCP 配置都复制到独立目录，
 * 每次运行互不影响。
 */
import { cp, mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

interface SandboxOptions {
  runId: string;
  runsRoot: string;
  templateDir: string | null;
  mcpConfig: string | null;
  bundles: Array<{ source: string; target: string }>;
}

export interface Sandbox {
  runId: string;
  runDir: string;
  projectDir: string;
}

export async function prepareSandbox(options: SandboxOptions): Promise<Sandbox> {
  const runDir = join(options.runsRoot, options.runId);
  await rm(runDir, { recursive: true, force: true });

  const projectDir = join(runDir, 'project');
  await mkdir(projectDir, { recursive: true });

  if (options.templateDir !== null) {
    await cp(options.templateDir, projectDir, {
      recursive: true,
      filter: (source) => !/(^|\/)(\.git|node_modules|dist)(\/|$)/.test(source),
    });
  }

  for (const bundle of options.bundles) {
    await cp(bundle.source, join(runDir, bundle.target), { recursive: true });
  }

  if (options.mcpConfig !== null) {
    const benchDir = join(runDir, '.bench');
    await mkdir(benchDir, { recursive: true });
    await writeFile(join(benchDir, 'mcp.json'), options.mcpConfig);
  }

  return { runId: options.runId, runDir, projectDir };
}
