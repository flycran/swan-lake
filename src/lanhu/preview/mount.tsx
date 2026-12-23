/**
 * 预览页公共启动壳：统一的 Mantine 主题、通知容器与根节点挂载。
 */
import '@mantine/core/styles.css';
import '@mantine/notifications/styles.css';
import { MantineProvider } from '@mantine/core';
import { Notifications } from '@mantine/notifications';
import type { ReactNode } from 'react';
import { createRoot } from 'react-dom/client';

export function mountApp(app: ReactNode): void {
  const root = document.getElementById('root');
  if (!root) throw new Error('缺少 #root');

  createRoot(root).render(
    <MantineProvider
      defaultColorScheme="light"
      theme={{ primaryColor: 'blue', defaultRadius: 'md' }}
    >
      <Notifications position="bottom-center" />
      {app}
    </MantineProvider>,
  );
}
