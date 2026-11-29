import packageJson from '../../package.json';

/** 源数据异常统一引导到仓库 issue 反馈 */
export const ISSUE_URL = `${packageJson.repository.url
  .replace(/^git\+/, '')
  .replace(/\.git$/, '')}/issues/new`;

/** 无法自动处理的源数据问题 → 带反馈入口的提示 */
export function issueReason(message: string): string {
  return `${message}。请携带画板信息前往 ${ISSUE_URL} 创建 issue。`;
}
