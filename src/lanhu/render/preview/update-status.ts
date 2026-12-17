import type { UpdateCheckViewState } from '../../../update-check-status';

function render(container: HTMLElement, result: UpdateCheckViewState): void {
  container.dataset.status = result.status;
  container.replaceChildren();

  if (result.status === 'update-available') {
    const link = container.ownerDocument.createElement('a');
    link.href = result.releaseUrl;
    link.target = '_blank';
    link.rel = 'noreferrer';
    link.textContent = `v${result.latestVersion}`;
    container.append(`发现新版本 `, link, `（当前 v${result.currentVersion}）`);
    return;
  }
  if (result.status === 'up-to-date') {
    container.textContent = `已是最新版本 v${result.currentVersion}`;
    return;
  }
  if (result.status === 'backend-error') {
    container.textContent = '更新检查暂时不可用';
    container.title = result.message;
    return;
  }
  if (result.status === 'disabled') {
    container.textContent = '更新检查已关闭';
    return;
  }
  container.textContent = '正在检查更新…';
}

/** 从预览后端拉取更新检查结果并渲染到状态栏 */
export async function mountUpdateStatus(container: HTMLElement): Promise<void> {
  render(container, { status: 'pending' });
  try {
    const response = await fetch('/api/update-check');
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    render(container, (await response.json()) as UpdateCheckViewState);
  } catch (error) {
    render(container, {
      status: 'backend-error',
      message: error instanceof Error ? error.message : String(error),
    });
  }
}
