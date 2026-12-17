/** 版本更新检查结果：由服务端计算，预览前端只负责展示。 */
export type UpdateCheckResult =
  | { status: 'up-to-date'; currentVersion: string }
  | {
      status: 'update-available';
      currentVersion: string;
      latestVersion: string;
      releaseUrl: string;
    }
  | { status: 'backend-error'; message: string };
