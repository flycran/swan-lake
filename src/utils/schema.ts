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
  .default(false)
  .describe(
    '是否启用 CSS 变量模式：token 绑定值输出为 var(--token)，token 声明以 <style>:root{...}</style> 挂在文档上（与画板根元素并列）；运行时可用 document.querySelector("style") 读取 token',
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
    '* 只在无法正常获取完整工具响应时使用，结果将按照长度被跳过开头的部分，并且会强制格式化成文本，json结构会被破坏。谨慎使用',
  );
