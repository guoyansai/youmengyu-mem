/**
 * 回归锁：某个工作区残留的视图布局让宿主不再解析侧栏视图（点开插件一片空白）时，
 * 「打开记忆面板」必须改在编辑区打开同一页面，任何宿主都一样。
 */
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import Module, { createRequire } from 'node:module';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const distPanel = path.join(repoRoot, 'dist', 'panel.js');

function fakeHost(appName, ws) {
  const ev = () => () => ({ dispose() {} });
  const created = [];
  const commands = [];
  const makeWebview = () => {
    const w = {
      cspSource: 'vscode-resource:',
      options: {},
      html: '',
      _handler: undefined,
      _posted: [],
    };
    w.onDidReceiveMessage = (cb) => { w._handler = cb; return { dispose() {} }; };
    w.postMessage = async (msg) => { w._posted.push(msg); return true; };
    return w;
  };
  const vscode = {
    env: { appName, clipboard: { writeText: async () => {} } },
    workspace: {
      workspaceFolders: [{ uri: { fsPath: ws } }],
      getConfiguration: () => ({ get: (_k, d) => d, update: async () => {} }),
      onDidChangeWorkspaceFolders: ev(),
      onDidChangeConfiguration: ev(),
    },
    window: {
      showInformationMessage: async () => {},
      showWarningMessage: async () => {},
      showErrorMessage: async () => {},
      createWebviewPanel: (viewType) => {
        const panel = { viewType, webview: makeWebview(), reveal() {}, onDidDispose: ev(), visible: true };
        created.push(panel);
        return panel;
      },
    },
    commands: { executeCommand: async (id) => { commands.push(id); } },
    ViewColumn: { Active: -1 },
    EventEmitter: class { constructor() { this.event = ev(); } fire() {} dispose() {} },
  };
  return { vscode, created, commands, makeWebview };
}

function loadWith(vscode) {
  const orig = Module._load;
  Module._load = function (req, ...rest) {
    if (req === 'vscode') return vscode;
    return orig.call(this, req, ...rest);
  };
  try {
    const req = createRequire(import.meta.url);
    for (const k of Object.keys(req.cache)) if (k.startsWith(path.join(repoRoot, 'dist'))) delete req.cache[k];
    return { panelMod: req(distPanel), storeMod: req(path.join(repoRoot, 'dist', 'store.js')) };
  } finally {
    Module._load = orig;
  }
}

async function openWithoutSidebar(appName) {
  const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'aimem-open-'));
  const host = fakeHost(appName, ws);
  const { panelMod, storeMod } = loadWith(host.vscode);
  const store = new storeMod.MemoryStore({ defer: true });
  store.bindWorkspace();
  const ctx = { extensionPath: repoRoot, extensionUri: { fsPath: repoRoot }, subscriptions: [] };
  const panel = new panelMod.MemoryPanel(ctx, store);
  panel.show(store);
  await new Promise((r) => setTimeout(r, 1200));
  return { host, ws };
}

test('侧栏视图不被解析时，打开面板落到编辑区（VS Code 等非 Cursor 宿主）', async (t) => {
  if (!fs.existsSync(distPanel)) return t.skip('dist/panel.js 未编译');
  const { host } = await openWithoutSidebar('Visual Studio Code');
  assert.ok(host.commands.includes('aimemory.panel.focus'), '应先尝试打开侧栏视图');
  assert.equal(host.created.length, 1, '侧栏没解析，应在编辑区开一个面板');
  assert.equal(host.created[0].viewType, 'aimemory.editor');
  assert.match(host.created[0].webview.html, /游梦鱼·长记忆/);
});

test('Cursor 宿主同样只开一个编辑区面板，不重复创建', async (t) => {
  if (!fs.existsSync(distPanel)) return t.skip('dist/panel.js 未编译');
  const { host } = await openWithoutSidebar('Cursor');
  assert.equal(host.created.length, 1);
  assert.match(host.created[0].webview.html, /window\.__AIMEM_BOOT=/);
});

test('侧栏视图正常解析时不额外打开编辑区（非 Cursor）', async (t) => {
  if (!fs.existsSync(distPanel)) return t.skip('dist/panel.js 未编译');
  const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'aimem-open-'));
  const host = fakeHost('Visual Studio Code', ws);
  const { panelMod, storeMod } = loadWith(host.vscode);
  const store = new storeMod.MemoryStore({ defer: true });
  store.bindWorkspace();
  const ctx = { extensionPath: repoRoot, extensionUri: { fsPath: repoRoot }, subscriptions: [] };
  const panel = new panelMod.MemoryPanel(ctx, store);
  const ev = () => ({ dispose() {} });
  panel.resolveWebviewView({ webview: host.makeWebview(), visible: true, onDidChangeVisibility: ev, onDidDispose: ev });
  panel.show(store);
  await new Promise((r) => setTimeout(r, 1200));
  assert.equal(host.created.length, 0);
});

test('搜索只留下命中的记忆，旧查询晚到也不会把列表打回全量', async (t) => {
  if (!fs.existsSync(distPanel)) return t.skip('dist/panel.js 未编译');
  const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'aimem-search-'));
  const host = fakeHost('Cursor', ws);
  const { panelMod, storeMod } = loadWith(host.vscode);
  const store = new storeMod.MemoryStore({ defer: true });
  store.bindWorkspace();
  store.add({ title: '游梦鱼标题', content: '这条只属于游梦鱼', tags: ['fact'] });
  store.add({ title: '别的标题', content: '完全无关的内容abcdef', tags: ['fact'] });
  const ctx = { extensionPath: repoRoot, extensionUri: { fsPath: repoRoot }, subscriptions: [] };
  const panel = new panelMod.MemoryPanel(ctx, store);
  try {
    panel.show(store);
    const until = Date.now() + 1500;
    let web;
    while (Date.now() < until) {
      web = host.created[0]?.webview;
      if (web && web.html && web._handler) break;
      await new Promise((r) => setTimeout(r, 20));
    }
    assert.ok(web && web._handler, '编辑区页面应接住搜索消息');
    assert.match(web.html, /游梦鱼·长记忆·/);
    assert.doesNotMatch(web.html, /data-act="aiSettings"/);
    assert.match(web.html, /AI整理/);
    const query = (sentAt, text) => web._handler({
      type: 'query',
      sentAt,
      state: { query: text, tag: '', space: '', sort: 'relevance', archived: false },
    });
    await query(200, '游梦鱼');
    await query(100, '');
    const results = web._posted.filter((m) => m.type === 'results');
    assert.equal(results.at(-1).total, 1);
    assert.match(results.at(-1).rows[0].t, /游梦鱼/);
    await query(300, 'abcdef');
    const next = web._posted.filter((m) => m.type === 'results');
    assert.equal(next.at(-1).total, 1);
    assert.match(next.at(-1).rows[0].c, /abcdef/);
  } finally {
    fs.rmSync(ws, { recursive: true, force: true });
  }
});
