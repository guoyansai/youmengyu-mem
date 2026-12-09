/**
 * 只读记忆 MCP（stdio）。工具只有 memory_search / memory_get，每次只回少量短句。
 * 不写盘、不加载 vscode。stdout 只出协议帧，日志走 stderr。
 */
import * as fs from 'fs';
import * as path from 'path';
import { buildContextSlice, formatGet, formatSearch, RagEntry, retrieve } from './rag-react';

export interface MemoryContext {
  root: string;
  storageRel: string;
}

export interface ToolReply {
  text: string;
  isError?: boolean;
}

interface CacheSlot {
  sig: string;
  entries: RagEntry[];
}

const cache = new Map<string, CacheSlot>();

export const TOOLS = [
  {
    name: 'memory_context',
    description:
      '按当前任务和要改的文件一次取回少量必守规则、相关坑与参考（默认 ≤900 字）。优先用它替代多次 memory_search。',
    inputSchema: {
      type: 'object',
      properties: {
        task: { type: 'string', description: '当前任务关键词或一句话描述' },
        files: {
          type: 'array',
          items: { type: 'string' },
          description: '准备改动或正在读的文件、目录，用于路径命中',
        },
        budget: { type: 'number', description: '返回字符预算，300 到 1500，默认 900' },
      },
      required: ['task'],
    },
  },
  {
    name: 'memory_search',
    description: '按当前任务关键词检索本仓库的记忆，最多 5 条短句。常驻规则已够用时不要调用，不要空查询。',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: '任务关键词，如模块名、文件名或约定' },
        limit: { type: 'number', description: '1 到 5，默认 3' },
      },
      required: ['query'],
    },
  },
  {
    name: 'memory_get',
    description: '按 id 读取一条记忆，正文已截断。不要连续读取很多条。',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: '记忆 id，来自 memory_context、memory_search 或检索索引' },
      },
      required: ['id'],
    },
  },
];

export function clearMemoryCache(): void {
  cache.clear();
}

function toEntry(raw: unknown): RagEntry | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const row = raw as RagEntry;
  if (row.deleted || !row.id || !row.title) return undefined;
  return {
    id: String(row.id),
    title: String(row.title),
    content: String(row.content ?? ''),
    tags: Array.isArray(row.tags) ? row.tags.map(String) : [],
    importance: Number(row.importance) || 0,
    pinned: Boolean(row.pinned),
    facts: Array.isArray(row.facts) ? row.facts.map(String) : [],
    updatedAt: row.updatedAt ? String(row.updatedAt) : undefined,
    uses: Number(row.uses) || 0,
    source: row.source ? String(row.source) : undefined,
    metadata: row.metadata && typeof row.metadata === 'object' ? row.metadata : undefined,
    paths: Array.isArray(row.paths) ? row.paths.map(String) : undefined,
    archived: Boolean(row.archived),
    expiresAt: row.expiresAt ? String(row.expiresAt) : undefined,
  };
}

function signature(dir: string): string {
  let n = 0;
  let bytes = 0;
  let max = 0;
  for (const name of fs.readdirSync(dir)) {
    if (!name.endsWith('.json')) continue;
    const st = fs.statSync(path.join(dir, name));
    if (!st.isFile()) continue;
    n += 1;
    bytes += st.size;
    if (st.mtimeMs > max) max = st.mtimeMs;
  }
  return `${n}:${bytes}:${max}`;
}

/** 读记忆目录。目录签名没变则复用上次解析结果。 */
export function loadEntries(ctx: MemoryContext): RagEntry[] {
  const dir = path.join(ctx.root, ctx.storageRel);
  if (!fs.existsSync(dir)) return [];
  const sig = signature(dir);
  const hit = cache.get(dir);
  if (hit && hit.sig === sig) return hit.entries;
  const entries: RagEntry[] = [];
  for (const name of fs.readdirSync(dir)) {
    if (!name.endsWith('.json')) continue;
    try {
      const raw = JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8')) as unknown;
      const entry = toEntry(raw);
      if (entry) entries.push(entry);
    } catch {
      /* 单条损坏不影响检索 */
    }
  }
  cache.set(dir, { sig, entries });
  return entries;
}

export function callTool(name: string, args: Record<string, unknown>, ctx: MemoryContext): ToolReply {
  const entries = loadEntries(ctx);
  if (name === 'memory_context') {
    const task = String(args.task ?? '').trim();
    const files = Array.isArray(args.files) ? args.files.map(String) : [];
    if (!task && !files.length) {
      return { text: '需要 task 或 files。用当前任务关键词再取一次，不要空查全库。', isError: true };
    }
    const budget = Math.round(Number(args.budget) || 0) || undefined;
    return { text: buildContextSlice(entries, { task, files, budget }).text };
  }
  if (name === 'memory_search') {
    const query = String(args.query ?? '').trim();
    if (!query) return { text: '需要 query。用当前任务的关键词，不要空查全库。', isError: true };
    const limit = Math.min(5, Math.max(1, Math.round(Number(args.limit) || 3)));
    return { text: formatSearch(query, retrieve(entries, query, limit)) };
  }
  if (name === 'memory_get') {
    const id = String(args.id ?? '').trim();
    if (!id) return { text: '需要 id。', isError: true };
    return formatGet(entries.find((e) => e.id === id));
  }
  return { text: `未知工具 ${name}`, isError: true };
}

export function contextFromEnv(env: NodeJS.ProcessEnv = process.env, cwd = process.cwd()): MemoryContext {
  const storageRel = env.AIMEMORY_STORAGE || '.youmengyu/memory/long-memory';
  const hinted = env.AIMEMORY_ROOT && env.AIMEMORY_ROOT !== '.' ? path.resolve(env.AIMEMORY_ROOT) : '';
  const candidates = [hinted, cwd, path.resolve(cwd, '..')].filter(Boolean);
  for (const root of candidates) {
    if (fs.existsSync(path.join(root, storageRel))) return { root, storageRel };
  }
  return { root: hinted || cwd, storageRel };
}

interface RpcMessage {
  jsonrpc?: string;
  id?: number | string | null;
  method?: string;
  params?: { name?: string; arguments?: Record<string, unknown>; protocolVersion?: string };
}

export function handleMessage(msg: RpcMessage, ctx: MemoryContext): Record<string, unknown> | undefined {
  if (!msg || typeof msg !== 'object') return undefined;
  const id = msg.id;
  const method = msg.method || '';
  if (id === undefined || id === null) return undefined;
  if (method === 'initialize') {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: msg.params?.protocolVersion || '2024-11-05',
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'youmengyu-mem', version: '0.17.1' },
      },
    };
  }
  if (method === 'ping') return { jsonrpc: '2.0', id, result: {} };
  if (method === 'tools/list') return { jsonrpc: '2.0', id, result: { tools: TOOLS } };
  if (method === 'tools/call') {
    const name = String(msg.params?.name || '');
    const reply = callTool(name, msg.params?.arguments || {}, ctx);
    return {
      jsonrpc: '2.0',
      id,
      result: {
        content: [{ type: 'text', text: reply.text }],
        isError: Boolean(reply.isError),
      },
    };
  }
  return { jsonrpc: '2.0', id, error: { code: -32601, message: `未实现 ${method}` } };
}

export function takeMessages(buf: Buffer): { messages: RpcMessage[]; rest: Buffer } {
  const messages: RpcMessage[] = [];
  let rest = buf;
  while (rest.length) {
    const headerEnd = rest.indexOf('\r\n\r\n');
    if (headerEnd < 0) break;
    const header = rest.slice(0, headerEnd).toString('utf8');
    const matched = /Content-Length:\s*(\d+)/i.exec(header);
    if (!matched) {
      rest = rest.slice(headerEnd + 4);
      continue;
    }
    const len = Number(matched[1]);
    const start = headerEnd + 4;
    if (rest.length < start + len) break;
    const body = rest.slice(start, start + len).toString('utf8');
    rest = rest.slice(start + len);
    try {
      messages.push(JSON.parse(body) as RpcMessage);
    } catch {
      /* 坏帧丢掉 */
    }
  }
  return { messages, rest };
}

export function encodeMessage(msg: unknown): Buffer {
  const body = Buffer.from(JSON.stringify(msg), 'utf8');
  const head = Buffer.from(`Content-Length: ${body.length}\r\n\r\n`, 'utf8');
  return Buffer.concat([head, body]);
}

function serve(): void {
  const ctx = contextFromEnv();
  let buf = Buffer.alloc(0);
  process.stdin.on('data', (chunk: Buffer) => {
    buf = Buffer.concat([buf, chunk]);
    const taken = takeMessages(buf);
    buf = Buffer.from(taken.rest);
    for (const msg of taken.messages) {
      const res = handleMessage(msg, ctx);
      if (res) process.stdout.write(encodeMessage(res));
    }
  });
  process.stdin.on('error', (err) => {
    process.stderr.write(`youmengyu-mem mcp stdin ${String(err)}\n`);
  });
}

if (require.main === module) serve();
