/**
 * 一键打开扩展开发宿主，激活后自动显示记忆面板。
 * npm run dev 会先编译再执行本脚本。
 * node scripts/dev-panel.mjs --dry-run 只打印启动计划，不写标记、不打开窗口。
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const MARKER_REL = join('dist', '.dev-open-panel');

const PATH_NAMES = ['cursor', 'code'];

function withExt(name, platform) {
  if (platform !== 'win32') return [name];
  if (/\.[a-z0-9]+$/i.test(name)) return [name];
  return [`${name}.cmd`, `${name}.exe`, `${name}.bat`, name];
}

/** 按 PATH 和常见安装位置收集 Cursor / VS Code，去重且只留存在的路径。 */
export function candidateHosts(options = {}) {
  const env = options.env || process.env;
  const platform = options.platform || process.platform;
  const exists = options.exists || existsSync;
  const pathDirs = options.pathDirs || String(env.PATH || '').split(delimiter).filter(Boolean);
  const found = [];
  const push = (file) => {
    if (file && exists(file) && !found.includes(file)) found.push(file);
  };
  for (const dir of pathDirs) {
    for (const name of PATH_NAMES) {
      for (const file of withExt(name, platform)) push(join(dir, file));
    }
  }
  const local = env.LOCALAPPDATA || '';
  const home = env.HOME || env.USERPROFILE || '';
  if (platform === 'win32' && local) {
    push(join(local, 'Programs', 'cursor', 'Cursor.exe'));
    push(join(local, 'Programs', 'Microsoft VS Code', 'Code.exe'));
  }
  if (platform === 'darwin') {
    push('/Applications/Cursor.app/Contents/MacOS/Cursor');
    push('/Applications/Visual Studio Code.app/Contents/MacOS/Code');
  }
  if (platform === 'linux' && home) {
    push(join(home, '.local', 'bin', 'cursor'));
    push('/usr/bin/code');
  }
  return found;
}

/** 优先 Cursor。同一产品同时有 exe 和 cmd 时用 exe，Windows 上直接 spawn cmd 会失败。 */
export function pickHost(candidates) {
  const cursor = candidates.filter((file) => /cursor/i.test(file));
  const pool = cursor.length ? cursor : candidates.slice();
  return pool.find((file) => /\.exe$/i.test(file)) || pool[0] || '';
}

/** Windows 的 .cmd / .bat 交给 cmd.exe，其它宿主直接启动。 */
export function hostSpawn(host, args, platform = process.platform) {
  if (platform === 'win32' && /\.(cmd|bat)$/i.test(host)) {
    return { command: process.env.ComSpec || 'cmd.exe', args: ['/d', '/s', '/c', host, ...args] };
  }
  return { command: host, args };
}

export function launchArgs(root) {
  return [
    '--new-window',
    `--extensionDevelopmentPath=${root}`,
    '--disable-extensions',
    root,
  ];
}

export function planDevLaunch(options) {
  const host = pickHost(options.candidates || []);
  if (!host) {
    return {
      ok: false,
      error: '找不到 Cursor 或 VS Code。请安装 Cursor，或把 cursor / code 加进 PATH 后再执行 npm run dev。',
    };
  }
  return {
    ok: true,
    host,
    args: launchArgs(options.root),
    marker: join(options.root, MARKER_REL),
  };
}

function writeMarker(marker) {
  mkdirSync(dirname(marker), { recursive: true });
  writeFileSync(marker, `${new Date().toISOString()}\n`, 'utf8');
}

function main() {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const plan = planDevLaunch({ root, candidates: candidateHosts() });
  if (!plan.ok) {
    console.error(`[dev] ${plan.error}`);
    process.exit(1);
  }
  if (process.argv.includes('--dry-run')) {
    console.log(JSON.stringify({ host: plan.host, args: plan.args, marker: plan.marker }));
    return;
  }
  writeMarker(plan.marker);
  const spec = hostSpawn(plan.host, plan.args);
  const child = spawn(spec.command, spec.args, {
    detached: true,
    stdio: 'ignore',
    env: { ...process.env, AIMEMORY_DEV: '1' },
  });
  child.unref();
  console.log(`[dev] 已启动扩展开发宿主（${plan.host}）`);
  console.log('[dev] 激活后会自动打开记忆面板。改完源码请重新执行 npm run dev。');
}

function invokedDirectly() {
  const entry = process.argv[1] || '';
  return entry.replace(/\\/g, '/').endsWith('scripts/dev-panel.mjs');
}

if (invokedDirectly()) main();
