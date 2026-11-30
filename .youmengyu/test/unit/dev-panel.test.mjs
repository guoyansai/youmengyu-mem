/**
 * 回归锁：npm run dev 编译后启动扩展开发宿主，并只在开发模式自动打开记忆面板。
 */
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { hostSpawn, launchArgs, pickHost, planDevLaunch } from '../../../scripts/dev-panel.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

function loadDevOpen() {
  const dist = path.join(repoRoot, 'dist', 'dev-open.js');
  if (!fs.existsSync(dist)) return null;
  return createRequire(import.meta.url)(dist);
}

test('npm run dev 先编译再启动面板脚本', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.match(pkg.scripts.dev, /npm run compile && node scripts\/dev-panel\.mjs/);
  const ext = read('src/extension.ts');
  assert.match(ext, /takeDevPanelOpen\(/);
  assert.match(ext, /panel\.show\(store\)/);
  assert.match(ext, /ExtensionMode\.Development/);
});

test('启动参数带上本仓库、开发路径，并关掉其它已装扩展', () => {
  const root = 'D:/repo/aicodingmem';
  const args = launchArgs(root);
  assert.ok(args.includes('--new-window'));
  assert.ok(args.includes('--disable-extensions'));
  assert.ok(args.includes(`--extensionDevelopmentPath=${root}`));
  assert.equal(args[args.length - 1], root);
});

test('有 Cursor 时不用 VS Code', () => {
  const cursor = 'C:/Apps/Cursor.exe';
  const code = 'C:/Apps/Code.exe';
  assert.equal(pickHost([code, cursor]), cursor);
  const plan = planDevLaunch({ root: 'D:/repo', candidates: [code, cursor] });
  assert.equal(plan.ok, true);
  assert.equal(plan.host, cursor);
  assert.equal(plan.marker, path.join('D:/repo', 'dist', '.dev-open-panel'));
});

test('同时有 cmd 和 exe 时启动 exe', () => {
  const cmd = 'C:/bin/cursor.cmd';
  const exe = 'C:/Apps/Cursor.exe';
  assert.equal(pickHost([cmd, exe]), exe);
  const viaCmd = hostSpawn(cmd, ['--new-window'], 'win32');
  assert.match(viaCmd.command, /cmd\.exe$/i);
  assert.equal(viaCmd.args[0], '/d');
  assert.ok(viaCmd.args.includes(cmd));
  const viaExe = hostSpawn(exe, ['--new-window'], 'win32');
  assert.equal(viaExe.command, exe);
  assert.deepEqual(viaExe.args, ['--new-window']);
});

test('找不到宿主时给出可执行的失败说明', () => {
  const plan = planDevLaunch({ root: 'D:/repo', candidates: [] });
  assert.equal(plan.ok, false);
  assert.match(plan.error, /npm run dev/);
  assert.match(plan.error, /Cursor/);
});

test('正式安装忽略标记和环境变量，也不删标记', (t) => {
  const mod = loadDevOpen();
  if (!mod) return t.skip('dist/dev-open.js 未编译');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aimem-dev-'));
  const marker = path.join(dir, 'dist', '.dev-open-panel');
  fs.mkdirSync(path.dirname(marker), { recursive: true });
  fs.writeFileSync(marker, 'stay');
  assert.equal(mod.takeDevPanelOpen(dir, false, '1'), false);
  assert.equal(fs.readFileSync(marker, 'utf8'), 'stay');
});

test('开发宿主读到标记就打开面板，并清掉标记', (t) => {
  const mod = loadDevOpen();
  if (!mod) return t.skip('dist/dev-open.js 未编译');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aimem-dev-'));
  const marker = path.join(dir, 'dist', '.dev-open-panel');
  fs.mkdirSync(path.dirname(marker), { recursive: true });
  fs.writeFileSync(marker, 'open');
  assert.equal(mod.takeDevPanelOpen(dir, true, undefined), true);
  assert.equal(fs.existsSync(marker), false);
});

test('开发宿主没有标记时，AIMEMORY_DEV=1 仍打开面板', (t) => {
  const mod = loadDevOpen();
  if (!mod) return t.skip('dist/dev-open.js 未编译');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aimem-dev-'));
  assert.equal(mod.takeDevPanelOpen(dir, true, '1'), true);
  assert.equal(mod.takeDevPanelOpen(dir, true, '0'), false);
});
