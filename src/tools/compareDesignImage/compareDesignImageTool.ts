import type { McpServer } from '@modelcontextprotocol/server';
import sharp from 'sharp';
import { z } from 'zod/v4';
import { designRectToPixelRect, type PixelRect } from '../../lanhu/asset/crop';
import { downloadDesignImage } from '../../lanhu/asset/download';
import { attributeRegion, collectLayerRects, type LayerHit } from '../../lanhu/compare/attribute';
import { cropSchema } from '../../lanhu/compare/cropInput';
import {
  type PixelCompareResult,
  type RegionReport,
  runPixelCompare,
} from '../../lanhu/compare/pixel';
import {
  type CompareSizePlan,
  clampDesignRect,
  cropToDesignRect,
  cropTopRows,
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
} from '../../lanhu/compare/raster';
import { loadDesignTree } from '../../lanhu/design/load';
import { isHttpMode, ToolResult, toolWrap } from '../../tool-result';
import { resolveImageTarget } from '../../utils/designTarget';
import { image_id, name, no_cache, output, project_id } from '../../utils/schema';
import compareDesignImageDescription from './compareDesignImage.md' with { type: 'text' };

const inputSchema = z.object({
  project_id,
  image_id,
  name,
  screenshot_path: z
    .string()
    .min(1)
    .optional()
    .describe(
      '待对比截图的本地绝对路径；与 screenshot_base64、screenshot_url 三选一；HTTP 模式下不可用',
    ),
  screenshot_base64: z
    .string()
    .min(1)
    .optional()
    .describe('待对比截图的 base64 或 data URL；与 screenshot_path、screenshot_url 三选一'),
  screenshot_url: z
    .string()
    .min(1)
    .optional()
    .describe(
      '待对比截图的 http/https 图片地址；服务端下载到内存后立即对比，不缓存；与 screenshot_path、screenshot_base64 三选一',
    ),
  design_crop: cropSchema
    .optional()
    .describe(
      '设计图裁剪框，默认整张画板。x/y/width/height 支持三种形态：数字（按 px，1x 设计坐标，相对画板左上角）、"10px"（按 px）或 "10%"（相对画板宽高，0-100 百分比）',
    ),
  screenshot_crop: cropSchema
    .optional()
    .describe(
      '截图裁剪框，默认整张截图。x/y/width/height 支持三种形态：数字（按 px，相对截图左上角）、"10px"（按 px）或 "10%"（相对截图宽高，0-100 百分比）。用于裁掉浏览器边框或只对比页面某段',
    ),
  compare_size: z
    .enum(['auto', 'design', 'screenshot'])
    .default('auto')
    .describe(
      '统一宽度的基准（两张图按同一宽度缩放，不拉伸比例）：auto 取两者较窄的宽度，不放大；design 以设计裁剪区宽度为准；screenshot 以截图裁剪区宽度为准',
    ),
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
    .describe(
      '忽略区域（如状态栏、时间、头像），坐标相对 screenshot_crop；x/y/width/height 支持数字（px）、"10px" 或 "10%"（相对 screenshot_crop 宽高，0-100 百分比）；不计入差异和分母',
    ),
  max_compare_pixels: z
    .number()
    .int()
    .min(1)
    .default(10_000_000)
    .describe('对比画布像素上限，超出时等比缩小，默认 1000 万'),
  output,
  no_cache,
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
}

function formatRect(rect: { x: number; y: number; width: number; height: number }, digits = 0) {
  const f = (value: number) => (digits === 0 ? String(Math.round(value)) : value.toFixed(digits));
  return `(${f(rect.x)},${f(rect.y)}) ${f(rect.width)}×${f(rect.height)}`;
}

function escapeCell(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/\|/g, '\\|').replace(/\n/g, ' ');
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

function regionToDesign(region: RegionReport, crop: DesignRect, compareWidth: number): DesignRect {
  const scale = crop.width / compareWidth;
  return {
    x: crop.x + region.x * scale,
    y: crop.y + region.y * scale,
    width: region.width * scale,
    height: region.height * scale,
  };
}

interface ReportParts {
  header: string;
  heatGrid: string;
  tail: string;
}

function formatReport(input: ReportInput): ReportParts {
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
  const header = lines.join('\n');
  const heatGrid = result.heatGrid.cells
    .map((row) => row.map((value) => (value * 100).toFixed(2).padStart(5)).join('  '))
    .join('\n');

  const tail: string[] = [];
  tail.push('');
  tail.push(`## 差异区域 Top ${result.regions.length}（共 ${result.regionCount} 个）`);
  if (input.attributed.length === 0) {
    tail.push('未检测到差异区域。');
  } else {
    tail.push('| # | 对比坐标 | 设计坐标 | 差异像素 | 占比 | 候选图层 |');
    tail.push('|---:|---|---|---:|---:|---|');
    input.attributed.forEach(({ region, designRegion, hits }, index) => {
      tail.push(
        `| ${index + 1} | ${formatRect({ x: region.x, y: region.y, width: region.width, height: region.height })} | ${formatRect(designRegion, 1)} | ${region.diffPixels.toLocaleString('en-US')} | ${(region.globalRatio * 100).toFixed(2)}% | ${formatHits(hits)} |`,
      );
    });

    const unattributed = input.attributed.filter(({ hits }) => hits.length === 0);
    if (unattributed.length > 0) {
      const pixels = unattributed.reduce((sum, item) => sum + item.region.diffPixels, 0);
      tail.push('');
      tail.push(`未归属：${unattributed.length} 个区域，共 ${pixels.toLocaleString('en-US')} 像素`);
    }
  }

  return { header, heatGrid, tail: tail.join('\n') };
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

async function handle(params: compareDesignImageParams): Promise<void> {
  if (params.screenshot_path && isHttpMode()) {
    throw new Error(
      'HTTP 模式下无法访问服务端本地路径，请使用 screenshot_url 或 screenshot_base64',
    );
  }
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

  const designAsset = await downloadDesignImage(version.url, {
    designWidth: tree.width,
  });
  const design = await normalizeImage(Buffer.from(designAsset.data));
  const screenshot = await readScreenshotSource({
    path: params.screenshot_path,
    base64: params.screenshot_base64,
    url: params.screenshot_url,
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
      maxComparePixels: params.max_compare_pixels,
    },
  );

  // 两边都按统一宽度缩放，再顶部对齐裁到公共高度
  const designRaw = cropTopRows(
    await toRawRgba(design.data, {
      extract: designCropPx,
      resize:
        designCropPx.width === size.width && designCropPx.height === size.designHeight
          ? undefined
          : { width: size.width, height: size.designHeight },
    }),
    size.height,
  );
  const shotRaw = cropTopRows(
    await toRawRgba(screenshot.data, {
      extract: shotCrop,
      resize:
        shotCrop.width === size.width && shotCrop.height === size.screenshotHeight
          ? undefined
          : { width: size.width, height: size.screenshotHeight },
    }),
    size.height,
  );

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
    const designRegion = regionToDesign(region, designCropDesign, size.width);
    return { region, designRegion, hits: attributeRegion(designRegion, layers) };
  });

  for (const warning of [...design.warnings, ...screenshot.warnings, ...size.warnings]) {
    ToolResult.notice(warning);
  }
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
  });
  ToolResult.text(report.header);
  ToolResult.code(report.heatGrid, 'text');
  ToolResult.text(report.tail);

  const diffImage = await renderDiffImage(designRaw, result);
  if (params.output === 'path') {
    await ToolResult.file(diffImage, 'image/png', true);
    return;
  }
  if (params.output === 'resource') {
    ToolResult.resource(diffImage, 'image/png');
    return;
  }
  ToolResult.image(diffImage, 'image/png');
}

export function compareDesignImageTool(server: McpServer) {
  server.registerTool(
    'compareDesignImage',
    {
      title: 'compareDesignImage',
      description: compareDesignImageDescription,
      inputSchema,
    },
    toolWrap(handle),
  );
}
