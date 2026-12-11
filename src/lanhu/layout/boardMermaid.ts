import type {
  BoardComment,
  BoardGroupWithRows,
  BoardItem,
  BoardLayout,
  BoardLink,
} from './boardModel';

interface DiagramOccurrence {
  nodeId: string;
  item: BoardItem;
  groupIndex: number;
  rowIndex: number;
  sequence: number;
}

interface DiagramRow {
  id: string;
  label: string | null;
  occurrences: DiagramOccurrence[];
  yMin: number;
  yMax: number;
}

interface DiagramGroup {
  id: string;
  label: string;
  bounds: BoardLayout['groups'][number]['bounds'];
  rows: DiagramRow[];
  allOccurrences: DiagramOccurrence[];
}

interface DiagramComment {
  comment: BoardComment;
  nodeId: string;
  target?: DiagramOccurrence;
  group?: DiagramGroup;
  row?: DiagramRow;
}

const CLASS_NAMES: Record<BoardItem['kind'], string> = {
  design: 'design',
  'link-card': 'link',
  'text-card': 'card',
};

/** 把看板布局、连线和注释渲染成 Mermaid flowchart。 */
export function formatBoardMermaid(
  layout: BoardLayout,
  links: readonly BoardLink[],
  comments: readonly BoardComment[],
  groupIndexes?: readonly number[],
): string {
  const groups = createDiagramGroups(layout, groupIndexes);
  const occurrencesByItemId = createOccurrencesByItemId(groups);
  const commentNodes = createDiagramComments(comments, groups, occurrencesByItemId);
  const commentsByTarget = new Map<string, DiagramComment[]>();
  const looseCommentsByRow = new Map<string, DiagramComment[]>();
  const looseCommentsByGroup = new Map<string, DiagramComment[]>();

  for (const rendered of commentNodes) {
    if (rendered.target) {
      const comments = commentsByTarget.get(rendered.target.nodeId);
      if (comments) comments.push(rendered);
      else commentsByTarget.set(rendered.target.nodeId, [rendered]);
      continue;
    }

    if (rendered.row) {
      const comments = looseCommentsByRow.get(rendered.row.id);
      if (comments) comments.push(rendered);
      else looseCommentsByRow.set(rendered.row.id, [rendered]);
    } else if (rendered.group) {
      const comments = looseCommentsByGroup.get(rendered.group.id);
      if (comments) comments.push(rendered);
      else looseCommentsByGroup.set(rendered.group.id, [rendered]);
    }
  }
  const lines: string[] = ["%%{init: {'theme': 'neutral'}}%%", 'flowchart LR', ''];

  for (const [groupIndex, group] of groups.entries()) {
    lines.push(...formatGroup(group, commentsByTarget, looseCommentsByRow, looseCommentsByGroup));
  }

  for (const rendered of commentNodes) {
    if (rendered.target === undefined && rendered.group === undefined) {
      lines.push(...formatCommentNode(rendered));
    }
  }

  lines.push('');
  for (const link of links) {
    lines.push(...formatLink(link, occurrencesByItemId));
  }

  for (const rendered of commentNodes) {
    if (rendered.target) {
      lines.push(`${rendered.nodeId} -.-> ${rendered.target.nodeId}`);
    }
  }

  lines.push(
    '',
    '  classDef design fill:#F0F7FF,stroke:#A5C8E4,color:#334155',
    '  classDef link fill:#F0FDF4,stroke:#86EFAC,color:#166534',
    '  classDef card fill:#FAF5FF,stroke:#D8B4FE,color:#6B21A8',
    '  classDef comment fill:#FFFBEB,stroke:#FCD34D,color:#92400E',
    '  classDef loose-comment fill:#FEF2F2,stroke:#FCA5A5,stroke-dasharray:4,color:#991B1B',
    '  classDef section fill:#FAFAFA,stroke:#E5E7EB',
    '  classDef row fill:#F5F5F5,stroke:#E5E7EB',
    '  linkStyle default stroke:#D1D5DB,stroke-width:1.5px',
  );

  for (const group of groups) {
    lines.push(`  class ${group.id} section`);
    for (const row of group.rows) {
      lines.push(`  class ${row.id} row`);
    }
  }

  return lines.join('\n');
}

function createDiagramGroups(
  layout: BoardLayout,
  groupIndexes: readonly number[] = layout.groups.map((_, index) => index),
): DiagramGroup[] {
  return layout.groups.map((group, arrayIndex) => {
    const groupIndex = groupIndexes[arrayIndex] ?? arrayIndex;
    const allOccurrences: DiagramOccurrence[] = [];
    let normalSequence = 0;

    let visibleRowNumber = 0;
    const rows = group.rows.map((row, rowIndex) => {
      const rowId = `G${groupIndex}R${rowIndex}`;
      const occurrences: DiagramOccurrence[] = [];
      let yMin = Number.POSITIVE_INFINITY;
      let yMax = Number.NEGATIVE_INFINITY;

      for (const item of row.items) {
        const occurrence: DiagramOccurrence = {
          nodeId: `G${groupIndex}I${allOccurrences.length}`,
          item,
          groupIndex,
          rowIndex: visibleRowNumber,
          sequence: normalSequence++,
        };
        allOccurrences.push(occurrence);
        yMin = Math.min(yMin, item.y);
        yMax = Math.max(yMax, item.y + item.h);
        occurrences.push(occurrence);
      }

      if (!Number.isFinite(yMin) || !Number.isFinite(yMax)) {
        yMin = group.bounds.y;
        yMax = group.bounds.y + group.bounds.h;
      }

      const label = occurrences.length === 0 ? null : `第${++visibleRowNumber}行`;
      return { id: rowId, label, occurrences, yMin, yMax };
    });

    const label = group.label;
    return {
      id: `G${groupIndex}`,
      label,
      bounds: group.bounds,
      rows,
      allOccurrences,
    };
  });
}

function createOccurrencesByItemId(
  groups: readonly DiagramGroup[],
): Map<string, DiagramOccurrence[]> {
  const result = new Map<string, DiagramOccurrence[]>();
  for (const group of groups) {
    for (const occurrence of group.allOccurrences) {
      const occurrences = result.get(occurrence.item.id);
      if (occurrences) occurrences.push(occurrence);
      else result.set(occurrence.item.id, [occurrence]);
    }
  }
  return result;
}

function createDiagramComments(
  comments: readonly BoardComment[],
  groups: readonly DiagramGroup[],
  occurrencesByItemId: ReadonlyMap<string, DiagramOccurrence[]>,
): DiagramComment[] {
  const rendered: DiagramComment[] = [];

  for (const [index, comment] of comments.entries()) {
    if (comment.kind === 'image') {
      if (typeof comment.imageId !== 'string') {
        throw new TypeError('画板注释缺少 imageId');
      }
      const targets = occurrencesByItemId.get(comment.imageId) ?? [];
      for (const target of targets) {
        rendered.push({
          comment,
          nodeId: `C${index + 1}_${target.nodeId}`,
          target,
        });
      }
      continue;
    }

    const group = chooseGroupByPosition(groups, comment.x, comment.y);
    const selected = group ? chooseRowByPosition(group, comment.x, comment.y) : undefined;
    rendered.push({
      comment,
      nodeId: `BC${index + 1}`,
      group: selected?.group ?? group,
      row: selected?.row,
    });
  }

  return rendered;
}

function chooseGroupByPosition(
  groups: readonly DiagramGroup[],
  x: number,
  y: number,
): DiagramGroup | undefined {
  return minBy(groups, (group) => distanceToBounds(group.bounds, x, y));
}

function chooseRowByPosition(
  group: DiagramGroup,
  x: number,
  y: number,
): { group: DiagramGroup; row: DiagramRow } | undefined {
  const row = minBy(group.rows, (candidate) =>
    distanceToInterval(candidate.yMin, candidate.yMax, y),
  );
  if (!row) return undefined;
  return { group, row };
}

function distanceToBounds(
  bounds: BoardLayout['groups'][number]['bounds'],
  x: number,
  y: number,
): number {
  return Math.hypot(
    distanceToInterval(bounds.x, bounds.x + bounds.w, x),
    distanceToInterval(bounds.y, bounds.y + bounds.h, y),
  );
}

function distanceToInterval(min: number, max: number, value: number): number {
  if (value < min) return min - value;
  if (value > max) return value - max;
  return 0;
}

function minBy<T>(values: readonly T[], score: (value: T) => number): T | undefined {
  let best: T | undefined;
  let bestScore = Number.POSITIVE_INFINITY;
  for (const value of values) {
    const nextScore = score(value);
    if (nextScore < bestScore) {
      best = value;
      bestScore = nextScore;
    }
  }
  return best;
}

function formatGroup(
  group: DiagramGroup,
  commentsByTarget: ReadonlyMap<string, DiagramComment[]>,
  looseCommentsByRow: ReadonlyMap<string, DiagramComment[]>,
  looseCommentsByGroup: ReadonlyMap<string, DiagramComment[]>,
): string[] {
  const lines = [`  subgraph ${group.id}["${escapeLabel(group.label)}"]`, '    direction TB'];

  for (const row of group.rows) {
    if (row.occurrences.length === 0 || row.label === null) continue;
    lines.push(`    subgraph ${row.id}["${row.label}"]`, '      direction LR');
    for (const occurrence of row.occurrences) {
      lines.push(...formatItemNode(occurrence));
      for (const rendered of commentsByTarget.get(occurrence.nodeId) ?? []) {
        lines.push(...formatCommentNode(rendered));
      }
    }

    for (const [index, occurrence] of row.occurrences.entries()) {
      const next = row.occurrences[index + 1];
      if (next) lines.push(`      ${occurrence.nodeId} ~~~ ${next.nodeId}`);
    }

    for (const rendered of looseCommentsByRow.get(row.id) ?? []) {
      lines.push(...formatCommentNode(rendered));
    }

    lines.push('    end');
  }

  const visibleRows = group.rows.filter((row) => row.occurrences.length > 0);
  for (const [index, row] of visibleRows.entries()) {
    const next = visibleRows[index + 1];
    if (next) lines.push(`    ${row.id} ~~~ ${next.id}`);
  }

  for (const rendered of looseCommentsByGroup.get(group.id) ?? []) {
    lines.push(...formatCommentNode(rendered));
  }

  lines.push('  end');
  return lines;
}

function formatItemNode(occurrence: DiagramOccurrence): string[] {
  const { item, sequence } = occurrence;
  const className = CLASS_NAMES[item.kind];
  const lines = [
    `    %% board: ${item.id} | type: ${item.kind} | x=${item.x} y=${item.y} | ${item.w}x${item.h}`,
  ];

  if (item.kind === 'link-card') {
    const title = item.card?.title ?? item.name;
    lines.push(`    ${occurrence.nodeId}(["🔗 ${escapeLabel(title)}"]):::${className}`);
    if (item.card?.url) lines.push(`    %% url: ${item.card.url}`);
    if (item.card?.description) lines.push(`    %% desc: ${item.card.description}`);
    if (item.card?.icon) lines.push(`    %% icon: ${item.card.icon}`);
    return lines;
  }

  const alreadyNumbered = /^\d+\s*(?:[·.。:：\-—]|\))\s*/.test(item.name);
  const prefix =
    sequence === undefined || alreadyNumbered ? '' : `${String(sequence + 1).padStart(2, '0')} · `;
  const text =
    item.kind === 'text-card' ? `📝 ${item.card?.title ?? item.name}` : `${prefix}${item.name}`;
  lines.push(`    ${occurrence.nodeId}["${escapeLabel(text)}"]:::${className}`);
  if (item.kind === 'text-card' && item.card?.backgroundColor) {
    lines.push(`    %% bgcolor: ${item.card.backgroundColor}`);
  }
  return lines;
}

function formatCommentNode(rendered: DiagramComment): string[] {
  const { comment } = rendered;
  const indent = rendered.row ? '      ' : '  ';
  const className = comment.kind === 'loose' ? 'loose-comment' : 'comment';
  const text = comment.kind === 'loose' ? `${comment.text}` : comment.text;
  const lines = [
    `${indent}%% comment: ${comment.id} | resource_type: ${comment.kind === 'loose' ? 7 : 3}`,
  ];
  if (comment.imageId) {
    lines.push(`${indent}%% attached to: ${comment.imageId}`);
  } else if (comment.kind === 'loose') {
    lines.push(`${indent}%% x=${comment.x} y=${comment.y}`);
  }
  lines.push(`${indent}${rendered.nodeId}{{"💬 ${escapeLabel(text)}"}}:::${className}`);
  return lines;
}

function formatLink(
  link: BoardLink,
  occurrencesByItemId: Map<string, DiagramOccurrence[]>,
): string[] {
  const sources = occurrencesByItemId.get(link.from) ?? [];
  const targets = occurrencesByItemId.get(link.to) ?? [];
  if (sources.length === 0 || targets.length === 0) {
    throw new RangeError(`连线引用了没有图表节点的 image：${link.id}`);
  }

  const sourceGroups = new Set(sources.map((occurrence) => occurrence.groupIndex));
  const targetGroups = new Set(targets.map((occurrence) => occurrence.groupIndex));
  const commonGroups = [...sourceGroups].filter((groupIndex) => targetGroups.has(groupIndex));
  const pairs: Array<[DiagramOccurrence, DiagramOccurrence]> = [];

  if (commonGroups.length > 0) {
    for (const groupIndex of commonGroups) {
      const source = sources.find((occurrence) => occurrence.groupIndex === groupIndex)!;
      const target = targets.find((occurrence) => occurrence.groupIndex === groupIndex)!;
      pairs.push([source, target]);
    }
  } else {
    for (const source of sources) {
      for (const target of targets) {
        pairs.push([source, target]);
      }
    }
  }

  return pairs.map(([source, target]) => {
    if (!link.label) return `  ${source.nodeId} --> ${target.nodeId}`;
    return `  ${source.nodeId} -- "${escapeLabel(link.label)}" --> ${target.nodeId}`;
  });
}

function escapeLabel(text: string): string {
  return text.replaceAll('"', '#quot;').replaceAll('\n', '<br/>');
}
