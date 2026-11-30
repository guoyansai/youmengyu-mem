import * as fs from 'fs';
import * as path from 'path';

/** `npm run dev` 写在扩展目录里的一次性标记。dist 已忽略，不会进仓库。 */
export const DEV_PANEL_MARKER = path.join('dist', '.dev-open-panel');

/**
 * 仅扩展开发宿主打开记忆面板。
 * 正式安装即使环境变量被带上、或目录里残留标记，也不打开、不删标记。
 */
export function takeDevPanelOpen(extensionPath: string, isDevelopment: boolean, envFlag?: string): boolean {
  if (!isDevelopment) return false;
  const marker = path.join(extensionPath, DEV_PANEL_MARKER);
  let marked = false;
  try {
    if (fs.existsSync(marker)) {
      fs.unlinkSync(marker);
      marked = true;
    }
  } catch {
    marked = fs.existsSync(marker);
  }
  return marked || envFlag === '1';
}
