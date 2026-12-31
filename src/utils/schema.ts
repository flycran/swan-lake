import { z } from 'zod/v4';

export const project_id = z
  .string()
  .regex(
    /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/,
    '不是有效的uuid',
  )
  .describe('项目ID，可以从url query的参数pid或project_id获取');
export const team_id = z
  .string()
  .regex(
    /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/,
    '不是有效的uuid',
  )
  .optional()
  .describe('团队ID，可以从url query的参数tid或team_id获取');
export const team_id_required = team_id
  .unwrap()
  .describe('团队ID，可通过 listTeams 获取，也可从url query的参数tid或team_id获取');
export const sector_id = z
  .string()
  .regex(
    /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/,
    '不是有效的uuid',
  )
  .optional()
  .describe('分组ID，传入后只返回该分组下的内容，可以通过 listProjectSectors 获取');
export const image_id = z
  .string()
  .regex(
    /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/,
    '不是有效的uuid',
  )
  .optional()
  .describe('画板ID，传入后忽略 name');
export const name = z
  .string()
  .min(1)
  .max(200)
  .optional()
  .describe('画板名称，未传 image_id 时使用；必须唯一匹配，否则报错');
export const lids = z
  .array(z.string().min(1))
  .min(1)
  .describe('图层 lid 列表，取自 getDesignVdom 返回 HTML 中元素的 lid 属性值');
export const css_vars = z
  .boolean()
  .default(true)
  .describe(
    '是否启用 CSS 变量模式（默认开启）：token 绑定值输出为 var(--token)，token 声明以 <style>:root{...}</style> 挂在文档上（与画板根元素并列）。传 false 关闭',
  );

export const scale = z
  .number()
  .positive()
  .default(2)
  .describe('目标导出倍率，默认 2：源不是 2x 时会重采样到 2x；传 1 输出 1x');

/** 画板底图导出倍率：默认 1x，像素与画板设计坐标 1:1，便于目测坐标直接使用 */
export const board_scale = z
  .number()
  .positive()
  .default(1)
  .describe('目标导出倍率，默认 1（1x，像素与画板设计坐标 1:1）；传 2 输出 2x');

export const output = z
  .enum(['image', 'path', 'resource'])
  .default('image')
  .describe(
    '图片输出方式：image 直接返回图片（默认）；path 以文件返回，stdio 模式是本地绝对路径，HTTP 模式是下载 URL；resource 以 MCP 资源内容块（blob）返回，需要客户端支持',
  );

export const textOutput = z
  .enum(['inline', 'file', 'resource'])
  .default('inline')
  .describe(
    '文本输出方式：inline（默认）直接返回文本；file 以文件返回，stdio 模式是本地绝对路径，HTTP 模式是下载 URL；resource 以 MCP 资源内容块（blob）返回，需要客户端支持',
  );

export const limit = z
  .number()
  .int()
  .min(1)
  .optional()
  .describe('每页大小，设置即开启分页功能（默认不分页）');
export const offset = z.number().int().min(0).optional().describe('分页的开始位置');
export const search = z
  .string()
  .max(200)
  .optional()
  .describe('文本搜索关键词，不传递则返回全部结果');
export const text_offset = z
  .number()
  .int()
  .min(0)
  .optional()
  .describe(
    '只在响应过长被客户端拒绝时使用：跳过结果开头 N 个字符，并强制按文本返回（JSON 结构会被破坏）。每次调用重新执行工具，不是续读',
  );

export const no_cache = z
  .boolean()
  .optional()
  .describe(
    '跳过缓存读取：传 true 时本次调用跳过所有请求的缓存读取，直接请求上游并用新响应刷新缓存；不传则正常命中缓存',
  );

export const doc_id = z
  .string()
  .regex(
    /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/,
    '不是有效的uuid',
  )
  .describe('文档ID，来自 listProductDocuments 返回的 doc_id');

export const doc_ids = z.array(doc_id).min(1).max(20).describe('要下载的文档ID列表，最多 20 个');

export const page_file = z
  .string()
  .min(1)
  .max(300)
  .describe('页面文件名，取自 getProductDocumentPages 返回的 file');

export const with_screenshots = z
  .boolean()
  .default(false)
  .describe('是否为每个页面生成截图；开启后会启动浏览器，页数较多时明显变慢');
