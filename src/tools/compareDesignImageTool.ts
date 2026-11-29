import type { McpServer } from '@modelcontextprotocol/server';
import sharp from 'sharp';
import { z } from 'zod/v4';
import { designRectToPixelRect, type PixelRect } from '../lanhu/asset/crop';
import { downloadDesignImage } from '../lanhu/asset/download';
import { attributeRegion, collectLayerRects, type LayerHit } from '../lanhu/compare/attribute';
import {
  type PixelCompareResult,
  type RegionReport,
  runPixelCompare,
} from '../lanhu/compare/pixel';
import {
  type CompareSizePlan,
  clampDesignRect,
  cropToDesignRect,
  cropToScreenshotRect,
  type DesignRect,
  mapIgnoreRegions,
  type NormalizedImage,
  normalizeImage,
  type RawImage,
  readScreenshotSource,
  resolveCompareSize,
  type ScreenshotSource,
  toRawRgba,
} from '../lanhu/compare/raster';
import { loadDesignTree } from '../lanhu/design/load';
import { FormatContent } from '../utils';
import { imageContent, writeTempAsset } from '../utils/assetOutput';
import { errorMessage, resolveImageTarget } from '../utils/designTarget';
import { image_id, name, output, project_id } from '../utils/schema';

const cropSchema = z.object({
  x: z.number().finite().default(0),
  y: z.number().finite().default(0),
  width: z.number().positive(),
  height: z.number().positive(),
  unit: z.enum(['px', 'percent']).default('px'),
});

const inputSchema = z.object({
  project_id,
  image_id,
  name,
  screenshot_path: z
    .string()
    .min(1)
    .optional()
    .describe('待对比截图的本地绝对路径；与 screenshot_base64 二选一'),
  screenshot_base64: z
    .string()
    .min(1)
    .optional()
    .describe('待对比截图的 base64 或 data URL；与 screenshot_path 二选一'),
  design_crop: cropSchema
    .optional()
    .describe(
      '设计图裁剪框，默认整张画板。unit=px 时使用设计标注的 1x 坐标（相对画板左上角）；unit=percent 时相对画板宽高',
    ),
  screenshot_crop: cropSchema
    .optional()
    .describe(
      '截图裁剪框，默认整张截图。unit=px 时相对截图左上角；unit=percent 时相对截图宽高。用于裁掉浏览器边框或只对比页面某段',
    ),
  compare_size: z
    .enum(['auto', 'design', 'screenshot'])
    .default('auto')
    .describe(
      '统一比例的基准：auto 默认不放大任何一方；design 以设计裁剪区为准；screenshot 以截图裁剪区为准',
    ),
  aspect_mode: z
    .enum(['strict', 'fill'])
    .default('strict')
    .describe('宽高比不一致时的处理：strict 直接报错；fill 按对比画布拉伸'),
  threshold: z
    .number()
    .min(0)
    .max(1)
    .default(0.1)
    .describe('pixelmatch 感知色差阈值，越小越敏感，默认 0.1'),
  include_aa: z
    .boolean()
    .default(false)
    .describe('是否把抗锯齿像素计入差异；默认 false，即忽略抗锯齿'),
  grid_size: z
    .number()
    .int()
    .min(4)
    .max(128)
    .default(16)
    .describe('差异区域聚合的块大小（对比画布像素），默认 16'),
  max_regions: z
    .number()
    .int()
    .min(1)
    .max(50)
    .default(8)
    .describe('返回的差异区域数量上限，默认 8'),
  ignore_regions: z
    .array(cropSchema)
    .default([])
    .describe('忽略区域（如状态栏、时间、头像），坐标相对 screenshot_crop；不计入差异和分母'),
  max_compare_pixels: z
    .number()
    .int()
    .min(1)
    .default(10_000_000)
    .describe('对比画布像素上限，超出时等比缩小，默认 1000 万'),
  output,
});

export type compareDesignImageParams = z.output<typeof inputSchema>;

interface AttributedRegion {
  region: RegionReport;
  designRegion: DesignRect;
  hits: LayerHit[];
}

interface ReportInput {
  targetName?: string;
  imageId: string;
  rootWidth: number;
  rootHeight: number;
  design: NormalizedImage;
  screenshot: ScreenshotSource;
  designCropDesign: DesignRect;
  shotCrop: PixelRect;
  size: CompareSizePlan;
  compareSize: compareDesignImageParams['compare_size'];
  result: PixelCompareResult;
  attributed: AttributedRegion[];
  warnings: string[];
}

function formatRect(rect: { x: number; y: number; width: number; height: number }, digits = 0) {
  const f = (value: number) => (digits === 0 ? String(Math.round(value)) : value.toFixed(digits));
  return `(${f(rect.x)},${f(rect.y)}) ${f(rect.width)}×${f(rect.height)}`;
}

function escapeCell(value: string): string {
  return value.replace(/\|/g, '\\|').replace(/\n/g, ' ');
}

function formatHits(hits: LayerHit[]): string {
  if (hits.length === 0) return '(未归属)';
  return hits
    .map((hit) => {
      const layerName = escapeCell(hit.name ?? '(未命名)');
      const type = escapeCell(hit.type ?? '未知');
      return `${layerName} (${type}, lid=${hit.lid})`;
    })
    .join(' / ');
}

function regionToDesign(
  region: RegionReport,
  crop: DesignRect,
  compare: { width: number; height: number },
): DesignRect {
  return {
    x: crop.x + (region.x / compare.width) * crop.width,
    y: crop.y + (region.y / compare.height) * crop.height,
    width: (region.width / compare.width) * crop.width,
    height: (region.height / compare.height) * crop.height,
  };
}

function formatReport(input: ReportInput): string {
  const { result, size, designCropDesign } = input;
  const designDensity = input.design.width / input.rootWidth;
  const compareDensity = size.width / designCropDesign.width;
  const screenshotDensity = input.shotCrop.width / designCropDesign.width;

  const lines: string[] = [];
  lines.push('## 对比摘要');
  lines.push(
    `- 设计图：${escapeCell(input.targetName ?? '(未命名)')}（${input.imageId}），原图 ${input.design.width}x${input.design.height}，画板 ${input.rootWidth}x${input.rootHeight}`,
  );
  lines.push(`- 设计裁剪：${formatRect(input.designCropDesign, 1)}（相对画板，1x 设计单位）`);
  lines.push(
    `- 截图：来源 ${input.screenshot.source}，${input.screenshot.width}x${input.screenshot.height}，裁剪 ${formatRect({ x: input.shotCrop.left, y: input.shotCrop.top, width: input.shotCrop.width, height: input.shotCrop.height })}`,
  );
  lines.push(
    `- 对比画布：${size.width}x${size.height}（${input.compareSize}；设计 ${designDensity.toFixed(2)}x → 对比 ${compareDensity.toFixed(2)}x；截图 ${screenshotDensity.toFixed(2)}x/设计单位）`,
  );
  lines.push(
    `- 差异像素：${result.diffPixels.toLocaleString('en-US')} / ${result.validPixels.toLocaleString('en-US')} = ${(result.diffRatio * 100).toFixed(2)}%`,
  );
  if (result.bbox) {
    lines.push(
      `- 差异包围盒：${formatRect({
        x: result.bbox.left,
        y: result.bbox.top,
        width: result.bbox.right - result.bbox.left,
        height: result.bbox.bottom - result.bbox.top,
      })}`,
    );
  } else {
    lines.push('- 差异包围盒：无');
  }

  lines.push('- 3×3 差异分布（%）：');
  lines.push('```text');
  for (const row of result.heatGrid.cells) {
    lines.push(row.map((value) => (value * 100).toFixed(2).padStart(5)).join('  '));
  }
  lines.push('```');

  lines.push('');
  lines.push(`## 差异区域 Top ${result.regions.length}（共 ${result.regionCount} 个）`);
  if (input.attributed.length === 0) {
    lines.push('未检测到差异区域。');
  } else {
    lines.push('| # | 对比坐标 | 设计坐标 | 差异像素 | 占比 | 候选图层 |');
    lines.push('|---:|---|---|---:|---:|---|');
    input.attributed.forEach(({ region, designRegion, hits }, index) => {
      lines.push(
        `| ${index + 1} | ${formatRect({ x: region.x, y: region.y, width: region.width, height: region.height })} | ${formatRect(designRegion, 1)} | ${region.diffPixels.toLocaleString('en-US')} | ${(region.globalRatio * 100).toFixed(2)}% | ${formatHits(hits)} |`,
      );
    });

    const unattributed = input.attributed.filter(({ hits }) => hits.length === 0);
    if (unattributed.length > 0) {
      const pixels = unattributed.reduce((sum, item) => sum + item.region.diffPixels, 0);
      lines.push('');
      lines.push(
        `未归属：${unattributed.length} 个区域，共 ${pixels.toLocaleString('en-US')} 像素`,
      );
    }
  }

  if (input.warnings.length > 0) {
    lines.push('');
    lines.push('## 提示');
    for (const warning of input.warnings) lines.push(`- ${warning}`);
  }

  lines.push('');
  lines.push(
    '> 实验性功能：这是像素级对比，无法直接区分颜色/布局/字体属性；文本抗锯齿和动态内容可能误报，可调整 threshold 或用 ignore_regions 排除。',
  );
  return lines.join('\n');
}

async function renderDiffImage(design: RawImage, result: PixelCompareResult): Promise<Buffer> {
  const maskPng = await sharp(result.mask, {
    raw: { width: design.width, height: design.height, channels: 4 },
  })
    .png()
    .toBuffer();
  return sharp(design.data, {
    raw: { width: design.width, height: design.height, channels: 4 },
  })
    .composite([{ input: maskPng, blend: 'over' }])
    .png()
    .toBuffer();
}

async function handle(params: compareDesignImageParams) {
  const target = await resolveImageTarget({
    project_id: params.project_id,
    image_id: params.image_id,
    name: params.name,
  });
  const { version, tree } = await loadDesignTree(params.project_id, target.imageId);
  if (!version.url) throw new Error('画板缺少原图 URL');

  const rootWidth = tree.width ?? 0;
  const rootHeight = tree.height ?? 0;
  if (rootWidth <= 0 || rootHeight <= 0) throw new Error('设计图缺少有效尺寸');

  const designAsset = await downloadDesignImage(version.url);
  const design = await normalizeImage(Buffer.from(designAsset.data));
  const screenshot = await readScreenshotSource({
    path: params.screenshot_path,
    base64: params.screenshot_base64,
  });

  const designCropDesign = clampDesignRect(
    cropToDesignRect(params.design_crop, { width: rootWidth, height: rootHeight }),
    { width: rootWidth, height: rootHeight },
  );
  const designCropPx = designRectToPixelRect(
    tree,
    { width: design.width, height: design.height },
    designCropDesign,
  );
  const shotCrop = cropToScreenshotRect(params.screenshot_crop, {
    width: screenshot.width,
    height: screenshot.height,
  });

  const size = resolveCompareSize(
    { width: designCropPx.width, height: designCropPx.height },
    { width: shotCrop.width, height: shotCrop.height },
    {
      compareSize: params.compare_size,
      aspectMode: params.aspect_mode,
      maxComparePixels: params.max_compare_pixels,
    },
  );

  const designRaw = await toRawRgba(design.data, {
    extract: designCropPx,
    resize:
      designCropPx.width === size.width && designCropPx.height === size.height
        ? undefined
        : { width: size.width, height: size.height },
  });
  const shotRaw = await toRawRgba(screenshot.data, {
    extract: shotCrop,
    resize:
      shotCrop.width === size.width && shotCrop.height === size.height
        ? undefined
        : { width: size.width, height: size.height },
  });

  const ignoreRects = mapIgnoreRegions(params.ignore_regions, shotCrop, size);
  const result = runPixelCompare(designRaw, shotRaw, {
    threshold: params.threshold,
    includeAA: params.include_aa,
    gridSize: params.grid_size,
    maxRegions: params.max_regions,
    ignoreRects,
  });

  const layers = collectLayerRects(tree);
  const attributed = result.regions.map((region) => {
    const designRegion = regionToDesign(region, designCropDesign, size);
    return { region, designRegion, hits: attributeRegion(designRegion, layers) };
  });

  const warnings = [...design.warnings, ...screenshot.warnings, ...size.warnings];
  const report = formatReport({
    targetName: target.name,
    imageId: target.imageId,
    rootWidth,
    rootHeight,
    design,
    screenshot,
    designCropDesign,
    shotCrop,
    size,
    compareSize: params.compare_size,
    result,
    attributed,
    warnings,
  });

  const diffImage = await renderDiffImage(designRaw, result);
  if (params.output === 'path') {
    const filePath = await writeTempAsset(`compare-${target.imageId}-diff.png`, {
      data: diffImage,
      mimeType: 'image/png',
    });
    return {
      content: [{ type: 'text' as const, text: `${report}\n\n差异图：${filePath}` }],
    };
  }

  return {
    content: [
      { type: 'text' as const, text: report },
      imageContent({ data: diffImage, mimeType: 'image/png' }),
    ],
  };
}

export function compareDesignImageTool(server: McpServer) {
  server.registerTool(
    'compareDesignImage',
    {
      title: 'compareDesignImage（实验性）',
      description:
        '【实验性】把蓝湖设计图与实现截图做对比，返回差异比例、差异包围盒、3×3 分布、Top 差异区域及其候选图层 lid，并附差异图。截图只支持本地绝对路径或 base64/data URL，不访问网络。对比前会统一比例；默认不放大任何一方、忽略抗锯齿。适合还原 UI 后做视觉走查；文本抗锯齿和动态内容可能误报，可用 ignore_regions 排除。',
      inputSchema,
      _meta: { 'swan-lake/experimental': true },
    },
    async (params) => {
      try {
        return await handle(params);
      } catch (error) {
        return FormatContent.text(errorMessage(error));
      }
    },
  );
}
