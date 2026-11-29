import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { buildComposeConfig } from './compose';

interface ServiceConfig {
  networks?: string[];
  environment?: Record<string, string>;
  extra_hosts?: string[];
  volumes?: Array<{ source: string; target: string; read_only?: boolean }>;
}

interface ComposeConfig {
  services: Record<string, ServiceConfig>;
}

function build(): ComposeConfig {
  return parse(
    buildComposeConfig({
      image: 'bench:test',
      batchId: '1',
      benchDir: '/tmp/bench',
      references: [{ id: 'page-1', path: '/tmp/cache/page-1.png' }],
      runDirs: [
        { runId: 'group-a', runDir: '/tmp/bench/group-a' },
        { runId: 'group-b', runDir: '/tmp/bench/group-b' },
      ],
      uid: 1000,
      gid: 1000,
    }),
  ) as ComposeConfig;
}

describe('buildComposeConfig', () => {
  it('每个对照组只挂载自己的目录，并在同一网络内用固定端口', () => {
    const config = build();
    const first = config.services.g0!;
    const second = config.services.g1!;

    expect(first.networks).toEqual(['bench']);
    expect(second.networks).toEqual(['bench']);
    expect(first.extra_hosts).toEqual(['host.docker.internal:host-gateway']);
    expect(first.environment?.PORT).toBe('5173');
    expect(first.environment).not.toHaveProperty('DEV_HOST');
    expect(first.volumes).toEqual([
      { type: 'bind', source: '/tmp/bench/group-a', target: '/workspace' },
    ]);
    expect(second.volumes?.[0]?.source).toBe('/tmp/bench/group-b');
  });

  it('裁判挂载参考图与所有对照组，且均为只读', () => {
    const judge = build().services.judge!;
    const targets = judge.volumes?.map((volume) => volume.target) ?? [];

    expect(targets).toContain('/judge');
    expect(targets).toContain('/refs');
    expect(judge.volumes?.find((volume) => volume.target === '/refs')?.source).toBe(
      '/tmp/bench/refs',
    );
    expect(targets).toContain('/groups/group-a');
    expect(targets).toContain('/groups/group-b');
    expect(judge.networks).toEqual(['bench']);
    expect(judge.volumes?.find((volume) => volume.target === '/refs')?.read_only).toBe(true);
    expect(judge.volumes?.find((volume) => volume.target === '/groups/group-a')?.read_only).toBe(
      true,
    );
  });

  it('总裁判只挂载裁判数据目录，不接触对照组与参考图', () => {
    const chief = build().services.chief!;
    const targets = chief.volumes?.map((volume) => volume.target) ?? [];

    expect(chief.networks).toEqual(['chief']);
    expect(targets).toEqual(['/chief']);
    expect(targets).not.toContain('/groups/group-a');
    expect(targets).not.toContain('/refs');
  });

  it('不发布宿主机端口', () => {
    for (const service of Object.values(build().services)) {
      expect(service).not.toHaveProperty('ports');
    }
  });
});
