/**
 * 回归锁：常驻注入预算、雷同合并、按需检索与只读 MCP。
 * 纯逻辑在 dist/，不加载 vscode。
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const dist = path.join(repoRoot, 'dist');
const rag = require(path.join(dist, 'rag-react.js'));
const mcp = require(path.join(dist, 'mcp-server.js'));
const cfg = require(path.join(dist, 'mcp-config.js'));

const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

function entry(partial) {
  return {
    id: partial.id,
    title: partial.title,
    content: partial.content || '',
    tags: partial.tags || ['lesson'],
    importance: partial.importance ?? 3,
    pinned: Boolean(partial.pinned),
    facts: partial.facts || [],
    updatedAt: partial.updatedAt || '2026-11-01T00:00:00.000Z',
    metadata: partial.metadata,
    archived: Boolean(partial.archived),
    expiresAt: partial.expiresAt,
    deleted: Boolean(partial.deleted),
  };
}

test('注入源码仍分节，并走预算布局与执行协议', () => {
  const inject = read('src/inject.ts');
  assert.match(inject, /仓库画像（最高优先）/);
  assert.match(inject, /近期动态画像/);
  assert.match(inject, /长期记忆条目/);
  assert.match(inject, /export function collectSections/);
  assert.match(inject, /clipInject\(e\.content\)/);
  assert.match(inject, /layoutRag/);
  assert.match(inject, /REACT_PROTOCOL/);
  assert.match(inject, /检索索引/);
  assert.match(rag.REACT_PROTOCOL, /memory_search/);
  assert.match(rag.REACT_PROTOCOL, /memory_get/);
  assert.match(rag.REACT_PROTOCOL, /不要列目录/);
});

test('雷同标题只留更重要的一条，不同约定都保留', () => {
  const kept = rag.dedupeEntries([
    entry({ id: 'low', title: '发布前必须跑全量测试', content: '旧说法', importance: 3 }),
    entry({ id: 'high', title: '发布前必须跑全量测试', content: '新说法', importance: 5, pinned: true }),
    entry({ id: 'other', title: '样式用两空格', content: '缩进约定', importance: 4 }),
  ]);
  assert.deepEqual(kept.map((e) => e.id).sort(), ['high', 'other']);
});

test('常驻块超过字符预算后只留空正文索引', () => {
  const long = '约定正文'.repeat(80);
  const profile = [];
  for (let i = 0; i < 8; i += 1) {
    profile.push(
      entry({
        id: `p${i}`,
        title: `画像规则${i}需要单独记住的发布门禁`,
        content: `${long} MARK${i}`,
        importance: 5,
        pinned: i === 0,
      })
    );
  }
  const rest = [
    entry({ id: 'rest1', title: '构建产物不提交', content: `SENTINEL_BODY ${long}`, importance: 3 }),
  ];
  const laid = rag.layoutRag({ profile, dynamic: [], rest }, 500, true);
  assert.ok(laid.profile.length >= 1);
  assert.ok(laid.profile.length < profile.length);
  const resident = [...laid.profile, ...laid.dynamic].reduce((n, e) => n + e.title.length + e.content.length, 0);
  assert.ok(resident < 500 + 400, `常驻字符 ${resident} 超出预算过多`);
  assert.equal(laid.rest.length, 0);
  assert.ok(laid.index.length >= 1);
  for (const row of laid.index) assert.equal(row.content, '');
  const indexText = rag.renderIndex(laid.index);
  assert.equal(indexText.includes('SENTINEL_BODY'), false);
  assert.match(indexText, /rest1/);
  assert.match(indexText, /教训（1）/);
});

test('BM25 让标题与正文都命中的条目排在偶发命中之前', () => {
  const now = Date.parse('2026-12-01T00:00:00.000Z');
  const entries = [
    entry({ id: 'title', title: '发布门禁', content: '发布前必须跑 asaitest', tags: ['workflow'] }),
    entry({ id: 'body', title: '测试流程', content: '发布门禁之前先跑 lint', tags: ['workflow'] }),
    entry({ id: 'far', title: '样式约定', content: '缩进两空格', tags: ['preference'] }),
  ];
  const hits = rag.retrieve(entries, '发布门禁', 5, now);
  assert.equal(hits[0].entry.id, 'title');
  assert.equal(hits.some((h) => h.entry.id === 'far'), false);
});

test('memory_context 一次返回规则与坑，无关条目和超预算内容被挡掉', () => {
  const now = Date.parse('2026-12-01T00:00:00.000Z');
  const long = '这是一条需要长期遵守的约定正文'.repeat(20);
  const entries = [
    entry({
      id: 'gate',
      title: '发布门禁',
      content: '发布前必须跑 asaitest',
      facts: ['发布前必须跑 asaitest'],
      tags: ['workflow'],
      importance: 5,
      pinned: true,
    }),
    entry({
      id: 'pit',
      title: '打包后侧边栏打不开',
      content: '先注册视图再读盘',
      facts: ['先注册视图再读盘，再加载记忆'],
      tags: ['lesson'],
      importance: 4,
    }),
    entry({ id: 'noise', title: '样式约定', content: long, tags: ['preference'] }),
  ];
  const slice = rag.buildContextSlice(entries, { task: '发布打包', files: ['src/extension.ts'], budget: 400 }, now);
  assert.ok(slice.text.length <= 400, `上下文 ${slice.text.length} 超出预算`);
  assert.match(slice.text, /必守规则/);
  assert.match(slice.text, /相关坑/);
  assert.match(slice.text, /gate/);
  assert.match(slice.text, /pit/);
  assert.equal(slice.text.includes('样式约定'), false);

  const many = Array.from({ length: 8 }, (_, i) =>
    entry({
      id: `r${i}`,
      title: `发布约定${i}`,
      content: long,
      facts: [long],
      tags: ['workflow'],
      importance: 5,
    })
  );
  const tight = rag.buildContextSlice(many, { task: '发布', budget: 300 }, now);
  assert.ok(tight.text.length <= 300, `紧凑预算 ${tight.text.length} 超出 300`);
});

test('检索命中相关记忆，并跳过归档、过期和对话流水', () => {
  const now = Date.parse('2026-12-01T00:00:00.000Z');
  const entries = [
    entry({ id: 'gate', title: '发布门禁', content: '发布前必须跑 asaitest', importance: 5 }),
    entry({ id: 'css', title: '样式约定', content: '缩进两空格', importance: 3 }),
    entry({ id: 'old', title: '发布门禁旧档', content: '发布前必须跑 asaitest', archived: true }),
    entry({ id: 'dead', title: '发布门禁过期', content: '发布前必须跑 asaitest', expiresAt: '2020-01-01T00:00:00.000Z' }),
    entry({ id: 'chat', title: '发布门禁对话', content: '发布前必须跑 asaitest', metadata: { inject: 'skip' } }),
  ];
  const hits = rag.retrieve(entries, '发布门禁', 5, now);
  assert.deepEqual(hits.map((h) => h.entry.id), ['gate']);
  assert.equal(rag.retrieve(entries, '   ', 5, now).length, 0);
});

test('MCP 工具只返回可检索短句，空查询与未知 id 报错', () => {
  mcp.clearMemoryCache();
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aimemory-mcp-'));
  const storage = path.join(root, 'mem');
  fs.mkdirSync(storage);
  const write = (row) => fs.writeFileSync(path.join(storage, `${row.id}.json`), JSON.stringify(row));
  write(entry({ id: 'gate', title: '发布门禁', content: '发布前必须跑 asaitest', importance: 5 }));
  write(entry({ id: 'chat', title: '发布门禁对话', content: '不要注入', metadata: { inject: 'skip' } }));
  write({ id: 'gone', title: '已删', deleted: true, content: '墓碑' });
  const ctx = { root, storageRel: 'mem' };
  assert.equal(mcp.TOOLS.some((tool) => tool.name === 'memory_context'), true);
  const context = mcp.callTool('memory_context', { task: '发布门禁', files: ['src/extension.ts'] }, ctx);
  assert.equal(context.isError, undefined);
  assert.match(context.text, /gate/);
  const found = mcp.callTool('memory_search', { query: '发布门禁', limit: 5 }, ctx);
  assert.equal(found.isError, undefined);
  assert.match(found.text, /gate/);
  assert.equal(found.text.includes('不要注入'), false);
  assert.equal(found.text.includes('墓碑'), false);
  const empty = mcp.callTool('memory_search', { query: ' ' }, ctx);
  assert.equal(empty.isError, true);
  const one = mcp.callTool('memory_get', { id: 'gate' }, ctx);
  assert.match(one.text, /asaitest/);
  const missing = mcp.callTool('memory_get', { id: 'chat' }, ctx);
  assert.equal(missing.isError, true);
  fs.rmSync(root, { recursive: true, force: true });
});

test('MCP 帧可往返，tools/call 走同一检索', () => {
  const ctx = { root: fs.mkdtempSync(path.join(os.tmpdir(), 'aimemory-frame-')), storageRel: 'mem' };
  fs.mkdirSync(path.join(ctx.root, 'mem'));
  fs.writeFileSync(
    path.join(ctx.root, 'mem', 'gate.json'),
    JSON.stringify(entry({ id: 'gate', title: '发布门禁', content: '跑 asaitest', importance: 5 }))
  );
  const init = { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05' } };
  const taken = mcp.takeMessages(mcp.encodeMessage(init));
  assert.equal(taken.messages.length, 1);
  assert.equal(taken.rest.length, 0);
  const res = mcp.handleMessage(taken.messages[0], ctx);
  assert.equal(res.result.serverInfo.name, 'youmengyu-mem');
  const call = mcp.handleMessage(
    {
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: { name: 'memory_search', arguments: { query: '发布门禁', limit: 1 } },
    },
    ctx
  );
  assert.match(call.result.content[0].text, /gate/);
  assert.equal(mcp.handleMessage({ jsonrpc: '2.0', method: 'notifications/initialized' }, ctx), undefined);
  fs.rmSync(ctx.root, { recursive: true, force: true });
});

test('stdio 服务回答 initialize 与检索，且不把日志写进 stdout', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aimemory-stdio-'));
  fs.mkdirSync(path.join(root, 'mem'));
  fs.writeFileSync(
    path.join(root, 'mem', 'gate.json'),
    JSON.stringify(entry({ id: 'gate', title: '发布门禁', content: '跑 asaitest', importance: 5 }))
  );
  const child = spawn(process.execPath, [path.join(dist, 'mcp-server.js')], {
    cwd: root,
    env: { ...process.env, AIMEMORY_ROOT: root, AIMEMORY_STORAGE: 'mem' },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  let stdout = Buffer.alloc(0);
  let stderr = '';
  child.stdout.on('data', (chunk) => {
    stdout = Buffer.concat([stdout, chunk]);
  });
  child.stderr.on('data', (chunk) => {
    stderr += String(chunk);
  });
  const send = (msg) => child.stdin.write(mcp.encodeMessage(msg));
  send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05', capabilities: {} } });
  send({
    jsonrpc: '2.0',
    id: 2,
    method: 'tools/call',
    params: { name: 'memory_search', arguments: { query: '发布门禁' } },
  });
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    const taken = mcp.takeMessages(stdout);
    if (taken.messages.length >= 2) break;
    await new Promise((resolve) => setTimeout(resolve, 30));
  }
  const taken = mcp.takeMessages(stdout);
  const exited = new Promise((resolve) => {
    if (child.exitCode !== null) resolve(child.exitCode);
    else child.once('exit', resolve);
  });
  child.kill();
  await exited;
  try {
    fs.rmSync(root, { recursive: true, force: true });
  } catch {
    /* Windows 在进程刚退出时可能仍占着临时目录 */
  }
  assert.equal(taken.messages.length >= 2, true, stderr || stdout.toString('utf8'));
  assert.equal(taken.messages[0].result.capabilities.tools.listChanged, false);
  assert.match(taken.messages[1].result.content[0].text, /gate/);
  assert.equal(stdout.slice(0, 15).toString('utf8'), 'Content-Length:');
});

test('项目 MCP 配置只改本服务，坏 JSON 不覆盖，相对路径可重复安装', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aimemory-cfg-'));
  const distDir = path.join(root, 'dist');
  fs.mkdirSync(distDir);
  for (const name of cfg.MCP_RUNTIME_FILES) fs.writeFileSync(path.join(distDir, name), `// ${name}\n`);
  const cursorFile = path.join(root, '.cursor', 'mcp.json');
  fs.mkdirSync(path.dirname(cursorFile), { recursive: true });
  fs.writeFileSync(
    cursorFile,
    JSON.stringify({ mcpServers: { other: { command: 'other' } } }, null, 2)
  );
  const bad = path.join(root, '.vscode', 'mcp.json');
  fs.mkdirSync(path.dirname(bad), { recursive: true });
  fs.writeFileSync(bad, '{ this is not json');
  const first = cfg.installMemoryMcp({
    root,
    distDir,
    storageRel: '.youmengyu/memory/long-memory',
    enabled: true,
  });
  assert.ok(first.some((line) => line.includes('.cursor/mcp.json')));
  const saved = JSON.parse(fs.readFileSync(cursorFile, 'utf8'));
  assert.equal(saved.mcpServers.other.command, 'other');
  assert.deepEqual(saved.mcpServers['youmengyu-mem'].args, ['.youmengyu/.local/mcp/mcp-server.js']);
  assert.equal(saved.mcpServers['youmengyu-mem'].env.AIMEMORY_STORAGE, '.youmengyu/memory/long-memory');
  assert.equal(JSON.stringify(saved).includes(':\\'), false);
  assert.equal(fs.readFileSync(bad, 'utf8'), '{ this is not json');
  const before = fs.readFileSync(cursorFile, 'utf8');
  const second = cfg.installMemoryMcp({
    root,
    distDir,
    storageRel: '.youmengyu/memory/long-memory',
    enabled: true,
  });
  assert.equal(second.some((line) => line.includes('已注册')), false);
  assert.equal(fs.readFileSync(cursorFile, 'utf8'), before);
  assert.ok(second.some((line) => line.includes('无法解析')));
  fs.rmSync(root, { recursive: true, force: true });
});

test('MCP 运行文件闭包都在复制清单里', () => {
  const seen = new Set();
  const walk = (name) => {
    if (seen.has(name)) return;
    seen.add(name);
    assert.ok(cfg.MCP_RUNTIME_FILES.includes(name), `${name} 未列入 MCP 复制清单`);
    const text = fs.readFileSync(path.join(dist, name), 'utf8');
    for (const matched of text.matchAll(/require\((['"])(\.\/[^'"]+)\1\)/g)) {
      walk(`${matched[2].slice(2)}.js`);
    }
  };
  walk('mcp-server.js');
  assert.equal(seen.has('rank.js'), true);
});

test('整理模型的参照摘要有条数上限，且跳过对话流水', () => {
  const src = read('src/ai/organize.ts');
  assert.match(src, /digestEntries\(24\)/);
  assert.match(src, /inject !== 'skip'/);
});
