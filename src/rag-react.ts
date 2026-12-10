/**
 * 常驻记忆 + 按需检索。
 * 常驻块只留最高优先短句（类似核心记忆）；其余只给 id 索引。
 * Agent 按 ReAct：先看常驻规则，缺了再 memory_search / memory_get，拿到就停。
 */
import * as path from 'node:path';
import { bm25, hybridScore, similarity, tokenize, overlap } from './rank';

/** 画像 + 动态正文的字符预算。超出的条目改走检索索引。 */
export const RAG_RESIDENT_BUDGET = 1600;
/** 检索索引最多条数，只含 id 与标题。 */
export const RAG_INDEX_LIMIT = 12;
/** 常驻画像单条正文上限。 */
export const RAG_PROFILE_CLIP = 80;
/** 动态画像单条正文上限。 */
export const RAG_DYNAMIC_CLIP = 56;
/** 动态画像最多条数。 */
export const RAG_DYNAMIC_MAX = 3;
/** 按任务取上下文时的单次字符预算。 */
export const RAG_CONTEXT_BUDGET = 900;
/** 按任务取上下文时每段最多条数。 */
export const RAG_CONTEXT_PER_SECTION = 3;
/** 显式复制全部上下文时的单条上限，与注入短句一致。 */
export const RAG_BODY_CLIP = 160;
/** 检索结果单条正文上限。 */
export const RAG_SEARCH_CLIP = 180;
/** 按 id 读取时的正文上限。 */
export const RAG_GET_CLIP = 600;

export const REACT_PROTOCOL = [
  '## 执行协议',
  '',
  '1. 常驻已够 → 直接做，不复述记忆。',
  '2. 缺约定 → memory_context（带任务与改动文件）；没有它再用 memory_search，仍缺正文 memory_get 一条。',
  '3. 没有 MCP 时只打开索引里的一个 id 文件，不要列目录。够用即停。',
].join('\n');

export interface RagEntry {
  id: string;
  title: string;
  content: string;
  tags?: string[];
  importance: number;
  pinned?: boolean;
  facts?: string[];
  updatedAt?: string;
  uses?: number;
  /** 来源：file:line / commit hash / manual */
  source?: string;
  metadata?: Record<string, string>;
  /** 该记忆适用的文件或目录 glob，用于路径检索 */
  paths?: string[];
  archived?: boolean;
  expiresAt?: string;
  deleted?: boolean;
}

export interface RagSections {
  profile: RagEntry[];
  dynamic: RagEntry[];
  rest: RagEntry[];
}

export interface RagLayout {
  profile: RagEntry[];
  dynamic: RagEntry[];
  rest: RagEntry[];
  index: RagEntry[];
}

export interface RankedHit {
  entry: RagEntry;
  score: number;
}

export function clipText(text: string, max: number): string {
  const flat = String(text ?? '')
    .replace(/\r?\n/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (flat.length <= max) return flat;
  return `${flat.slice(0, max)}…`;
}

export function isLive(entry: RagEntry, now = Date.now()): boolean {
  if (!entry || entry.deleted || entry.archived) return false;
  if (!entry.id || !entry.title) return false;
  if (entry.metadata?.inject === 'skip') return false;
  if (entry.expiresAt) {
    const at = Date.parse(entry.expiresAt);
    if (Number.isFinite(at) && at <= now) return false;
  }
  return true;
}

function byPriority(a: RagEntry, b: RagEntry): number {
  const pin = Number(!!b.pinned) - Number(!!a.pinned);
  if (pin) return pin;
  const imp = (b.importance || 0) - (a.importance || 0);
  if (imp) return imp;
  return String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''));
}

function fingerprint(entry: RagEntry): string {
  return `${entry.title || ''}\n${entry.content || ''}`
    .toLowerCase()
    .replace(/[^\u4e00-\u9fa5a-z0-9]+/g, '')
    .slice(0, 48);
}

/** 注入前合并雷同条：同标题、同开头、标题高度相似只留更重要的一条。库内原文不动。 */
export function dedupeEntries(entries: RagEntry[]): RagEntry[] {
  const ranked = [...(entries || [])].filter((e) => e && e.id).sort(byPriority);
  const kept: RagEntry[] = [];
  const prints: string[] = [];
  for (const entry of ranked) {
    const title = entry.title.trim();
    if (title.length >= 4 && kept.some((k) => k.title.trim() === title)) continue;
    const print = fingerprint(entry);
    if (print.length >= 16 && prints.includes(print)) continue;
    if (
      title.length >= 12 &&
      kept.some((k) => k.title.trim().length >= 12 && similarity(k.title, entry.title) >= 0.78)
    ) {
      continue;
    }
    kept.push(entry);
    prints.push(print);
  }
  return kept;
}

function tighten(entry: RagEntry, max: number, facts: number): RagEntry {
  return {
    ...entry,
    content: clipText(entry.content, max),
    facts: (entry.facts || []).slice(0, facts).map((f) => clipText(f, 64)),
  };
}

function weight(entry: RagEntry, withFacts: boolean): number {
  let n = entry.title.length + entry.content.length + 24;
  if (withFacts) {
    for (const fact of entry.facts || []) n += fact.length + 8;
  }
  return n;
}

/**
 * 组装常驻块。indexRest 为真时，预算外和其余条目只留空正文索引。
 * 为假时保留去重后的正文，供「复制全部」使用。
 */
export function layoutRag(sections: RagSections, budget = RAG_RESIDENT_BUDGET, indexRest = true): RagLayout {
  const safeBudget = Number.isFinite(budget) ? Math.max(0, budget) : RAG_RESIDENT_BUDGET;
  const profileIn = dedupeEntries(sections.profile || []);
  const profileIds = new Set(profileIn.map((e) => e.id));
  const dynamicIn = dedupeEntries(sections.dynamic || []).filter((e) => !profileIds.has(e.id));
  const shown = new Set<string>([...profileIds, ...dynamicIn.map((e) => e.id)]);
  const restIn = dedupeEntries(sections.rest || []).filter((e) => !shown.has(e.id));

  if (!indexRest) {
    return {
      profile: profileIn.map((e) => tighten(e, RAG_BODY_CLIP, 1)),
      dynamic: dynamicIn.map((e) => tighten(e, RAG_BODY_CLIP, 0)),
      rest: restIn.map((e) => tighten(e, RAG_BODY_CLIP, 0)),
      index: [],
    };
  }

  const profile: RagEntry[] = [];
  const dynamic: RagEntry[] = [];
  const overflow: RagEntry[] = [];
  let used = 0;
  for (const entry of profileIn) {
    const next = tighten(entry, RAG_PROFILE_CLIP, 1);
    const w = weight(next, true);
    if (profile.length >= 1 && used + w > safeBudget) {
      overflow.push(entry);
      continue;
    }
    profile.push(next);
    used += w;
  }
  for (const entry of dynamicIn) {
    if (dynamic.length >= RAG_DYNAMIC_MAX) {
      overflow.push(entry);
      continue;
    }
    const next = tighten(entry, RAG_DYNAMIC_CLIP, 0);
    const w = weight(next, false);
    if (used + w > safeBudget) {
      overflow.push(entry);
      continue;
    }
    dynamic.push(next);
    used += w;
  }

  const index: RagEntry[] = [];
  const seen = new Set([...profile, ...dynamic].map((e) => e.id));
  for (const entry of [...overflow, ...restIn]) {
    if (seen.has(entry.id)) continue;
    seen.add(entry.id);
    index.push({
      id: entry.id,
      title: entry.title,
      content: '',
      tags: entry.tags,
      importance: entry.importance,
      pinned: entry.pinned,
    });
    if (index.length >= RAG_INDEX_LIMIT) break;
  }
  return { profile, dynamic, rest: [], index };
}

export interface PathableEntry {
  id: string;
  title: string;
  content?: string;
  tags?: string[];
  pinned?: boolean;
  importance?: number;
  uses?: number;
  updatedAt?: string;
  metadata?: Record<string, string>;
  paths?: string[];
  expiresAt?: string;
  source?: string;
}

/** 路径线索：metadata.paths + 正文中的相对路径 + source 字段 */
export function extractPathHints(entry: PathableEntry): string[] {
  const meta = entry.metadata || {};
  const parts = new Set<string>();
  (entry.paths || []).forEach((p) => parts.add(p));
  if (meta.paths) String(meta.paths).split(',').forEach((p) => parts.add(p.trim()));
  if (meta.file) parts.add(String(meta.file));
  if (meta.module) parts.add(String(meta.module));
  if (entry.source) {
    const m = entry.source.match(/(\.\/[^,;\s]+|[A-Za-z][\w\-/.]+(?:\.ts|\.js|\.json|\.md|\.html))/g);
    if (m) m.forEach((s) => parts.add(s));
  }
  const text = `${entry.title} ${entry.content}`;
  const paths = text.match(/(?:src|media|assets|scripts|\.vscode|\.cursor|\.youmengyu|node_modules)?\/[A-Za-z0-9_\-.]+(?:\/[A-Za-z0-9_\-.]+)*\.(?:ts|js|json|md|html|css|mjs|sh|yml|yaml|toml|lock)/g);
  if (paths) paths.forEach((p) => parts.add(p));
  return [...parts];
}

/**
 * 路径路由表：从 paths/metadata.paths/正文中抽取的 glob → 代表 id 映射。
 * 每桶最多 1 条（P5 置顶优先，其次最高命中），避免常驻块再次膨胀。
 * 目标：让 Agent 打开某个文件时直接命中相关规则，无需关键词猜测。
 */
export function buildPathRoutes(entries: PathableEntry[], limit = 8): string {
  const buckets = new Map<string, PathableEntry[]>();
  for (const entry of entries) {
    if (entry.pinned && (entry.importance || 0) >= 5) continue; // P5 置顶已经在画像里，路由表让给 P4/P3 的路径规则
    const hints = extractPathHints(entry);
    for (const hint of hints) {
      // 把 hint 归到「按目录前缀」桶，例如 src/rag-react.ts → src/
      const parts = hint.split('/').filter(Boolean);
      if (parts.length < 2) continue;
      const bucket = `${parts[0]}/`;
      if (!buckets.has(bucket)) buckets.set(bucket, []);
      buckets.get(bucket)!.push(entry);
    }
  }
  // 每桶保留一个代表：P4+ 置顶 → 命中最高 → 最近
  const routes: string[] = [];
  const sortedBuckets = [...buckets.entries()].sort((a, b) => b[1].length - a[1].length);
  for (const [prefix, list] of sortedBuckets) {
    if (routes.length >= limit) break;
    list.sort((a, b) =>
      Number(!!b.pinned) - Number(!!a.pinned) ||
      (b.importance || 0) - (a.importance || 0) ||
      (b.uses || 0) - (a.uses || 0) ||
      String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''))
    );
    const rep = list[0];
    routes.push(`- \`${prefix}*\` → \`${rep.id}\` ${clipText(rep.title, 22)}`);
  }
  return routes.join('\n');
}

/**
 * 时效性校验：条目里引用的文件是否还存在。
 * 返回 fresh / stale / missing 三档；调用方决定要不要降级。
 */
export type Staleness = 'fresh' | 'stale' | 'missing';
export function computeStaleness(entry: PathableEntry, fsRoot?: string): Staleness {
  const ver = entry.metadata?.lastVerifiedAt;
  if (ver && Date.now() - Date.parse(ver) < 7 * 86400000) return 'fresh'; // 最近 7 天人工验过
  // 过期规则
  if (entry.expiresAt && Date.parse(entry.expiresAt) < Date.now()) return 'missing';
  // 文件路径漂移——没有 fsRoot 就只能靠时间
  if (!fsRoot) {
    const age = Date.now() - Date.parse(String(entry.updatedAt || ''));
    if (age > 180 * 86400000 && (entry.importance || 0) < 5) return 'stale';
    return 'fresh';
  }
  const hints = extractPathHints(entry).slice(0, 5);
  if (!hints.length) return 'fresh';
  let missing = 0;
  for (const hint of hints) {
    try {
      const target = hint.startsWith('.') ? hint : hint;
      // 仅校验 src/ scripts/ media/ package.json 这些高频路径
      const ok = hint.match(/^(src|media|scripts|\.vscode|\.cursor|\.youmengyu|package\.json|README)/);
      if (!ok) continue;
      const full = path.join(fsRoot, target);
      try {
        // eslint-disable-next-line @typescript-eslint/no-var-requires
        const fsMod = require('node:fs') as typeof import('node:fs');
        if (!fsMod.existsSync(full)) missing++;
      } catch {
        /* ignore */
      }
    } catch {
      /* ignore */
    }
  }
  if (missing === 0) return 'fresh';
  if (missing >= Math.ceil(hints.length / 2)) return 'missing';
  return 'stale';
}

/**
 * 注入块里渲染路径路由：直接让 Agent "改 src/* 就先看 id1"。
 * 和主题桶索引二选一或并排，取决于字符预算。
 */
export function renderPathRoutes(entries: PathableEntry[], limit = 8): string {
  const text = buildPathRoutes(entries, limit);
  if (!text) return '';
  return `## 路径路由（改文件自动命中）\n${text}`;
}
const INDEX_TOPICS: { tag: string; label: string }[] = [
  { tag: 'lesson', label: '教训' },
  { tag: 'decision', label: '决策' },
  { tag: 'workflow', label: '流程/发布' },
  { tag: 'preference', label: '偏好' },
  { tag: 'architecture', label: '架构' },
  { tag: 'bug', label: 'Bug' },
  { tag: 'fact', label: '事实' },
  { tag: 'other', label: '其他' },
];

/**
 * 检索索引按主题桶渲染：每桶只给条数与一个代表 id。
 * 桶长度固定，条目再多也不拉长常驻块；其余条目靠 memory_search 取回。
 */
export function renderIndex(entries: RagEntry[]): string {
  const groups = new Map<string, RagEntry[]>();
  for (const topic of INDEX_TOPICS) groups.set(topic.tag, []);
  for (const entry of entries) {
    const tag = (entry.tags || []).find((t) => groups.has(t)) || 'other';
    groups.get(tag)!.push(entry);
  }
  const lines: string[] = [];
  for (const topic of INDEX_TOPICS) {
    const list = groups.get(topic.tag) || [];
    if (!list.length) continue;
    const head = list[0];
    lines.push(`- ${topic.label}（${list.length}）: \`${head.id}\` ${clipText(head.title, 22)}`);
  }
  return lines.join('\n');
}

/** 条目的路径线索：来源 file:line、元数据里的路径与显式 paths */
function pathHaystack(entry: RagEntry): string {
  const meta = entry.metadata || {};
  const parts = [
    entry.source,
    ...(entry.paths || []),
    meta.paths,
    meta.path,
    meta.file,
    meta.module,
  ];
  return parts.filter(Boolean).join(' ').toLowerCase();
}

/** 统一排序：BM25 + 路径 + 标签 + 新鲜度 + 命中率，对话留档降权 */
function rankEntries(entries: RagEntry[], query: string, limit: number, now: number): RankedHit[] {
  const q = String(query ?? '').trim().toLowerCase();
  if (!q) return [];
  const terms = q.split(/\s+/).filter((t) => t.length >= 2 || /[\u4e00-\u9fa5]/.test(t));
  const queryTokens = tokenize(q);
  if (!queryTokens.length) return [];
  const uniqueQuery = [...new Set(queryTokens)];
  const qSet = new Set(queryTokens);
  /** 长查询至少命中两个不同词项，避免只靠「修复」这类通用词被召回 */
  const minMatched = uniqueQuery.length >= 6 ? 2 : 1;
  const live = entries.filter((entry) => isLive(entry, now));
  const docs = live.map((entry) =>
    tokenize(
      `${entry.title} ${entry.content} ${(entry.tags || []).join(' ')} ${(entry.facts || []).join(' ')}`
    )
  );
  const scores = bm25(queryTokens, docs);
  const maxBm25 = scores.reduce((max, n) => Math.max(max, n), 0);
  const out: RankedHit[] = [];
  live.forEach((entry, i) => {
    const docSet = new Set(docs[i]);
    const matched = uniqueQuery.filter((token) => docSet.has(token)).length;
    const sim = overlap(qSet, docSet);
    const hit = (scores[i] > 0 && matched >= minMatched) || sim > 0.12;
    if (!hit) return;
    const path = pathHaystack(entry);
    const pathHit = Boolean(path) && (terms.some((t) => path.includes(t)) || path.includes(q));
    const tagHit = (entry.tags || []).some((t) => q.includes(t.toLowerCase()));
    const ageDays = (now - new Date(entry.updatedAt || 0).getTime()) / 86400000;
    const score = hybridScore({
      bm25: scores[i],
      maxBm25,
      pathHit,
      tagHit,
      ageDays: Number.isFinite(ageDays) ? ageDays : 0,
      uses: entry.uses,
      pinned: entry.pinned,
      importance: entry.importance,
      session: entry.metadata?.kind === 'session',
    });
    out.push({ entry, score });
  });
  out.sort((a, b) => b.score - a.score || String(b.entry.updatedAt || '').localeCompare(String(a.entry.updatedAt || '')));
  return out.slice(0, Math.max(1, Math.min(20, Math.round(limit) || 3)));
}

/** 按任务关键词取少量记忆。空查询不扫全库；单次最多 5 条。 */
export function retrieve(entries: RagEntry[], query: string, limit = 3, now = Date.now()): RankedHit[] {
  return rankEntries(entries, query, Math.min(5, limit), now);
}

export interface ContextInput {
  /** 当前任务关键词或自然语言描述 */
  task: string;
  /** 准备改动的文件 / 目录，用于路径命中 */
  files?: string[];
  /** 返回文本的字符预算，默认 900 */
  budget?: number;
}

export interface ContextSlice {
  rules: RagEntry[];
  pitfalls: RagEntry[];
  refs: RagEntry[];
  text: string;
  chars: number;
}

function isPitfall(entry: RagEntry): boolean {
  return (entry.tags || []).some((t) => t === 'lesson' || t === 'bug');
}

/** 上下文切片单行正文：优先第一条有内容的原子事实，跳过标题和列表符号 */
function contextBody(entry: RagEntry, max = 64): string {
  const candidates = [...(entry.facts || []), ...String(entry.content || '').split(/\n+/)];
  const first = candidates
    .map((s) => String(s).replace(/^[\s>*\-+•·#]+/, '').trim())
    .find((s) => s.length >= 12);
  return clipText(first || entry.content, max);
}

/**
 * 一次取回当前任务真正需要的少量记忆：必守规则、相关坑、参考。
 * 只返回短句和 id，正文交给 memory_get；一次调用替代多轮 memory_search。
 */
export function buildContextSlice(entries: RagEntry[], input: ContextInput, now = Date.now()): ContextSlice {
  const task = String(input.task ?? '').trim();
  const files = (input.files || []).map((f) => String(f).trim()).filter(Boolean);
  const budget = Math.min(1500, Math.max(300, Math.round(Number(input.budget) || RAG_CONTEXT_BUDGET)));
  if (!task && !files.length) {
    const text = '需要 task 或 files：用当前任务关键词再取一次。';
    return { rules: [], pitfalls: [], refs: [], text, chars: text.length };
  }
  const query = [task, ...files].filter(Boolean).join(' ');
  const ranked = rankEntries(entries, query, 20, now).map((hit) => hit.entry);
  const used = new Set<string>();
  const pick = (predicate: (entry: RagEntry) => boolean, cap = RAG_CONTEXT_PER_SECTION): RagEntry[] => {
    const out: RagEntry[] = [];
    for (const entry of ranked) {
      if (out.length >= cap) break;
      if (used.has(entry.id) || !predicate(entry)) continue;
      used.add(entry.id);
      out.push(entry);
    }
    return out;
  };

  const rules = pick((entry) => !isPitfall(entry) && (entry.pinned || (entry.importance || 0) >= 4));
  const pitfalls = pick(isPitfall);
  const refs = pick(() => true);

  const lines: string[] = [];
  const joined = () => lines.join('\n');
  const fits = (line: string) => (lines.length ? joined().length + 1 + line.length : line.length) <= budget;
  const push = (line: string) => {
    if (!fits(line)) return false;
    lines.push(line);
    return true;
  };
  const section = (label: string, list: RagEntry[]) => {
    if (!list.length) return;
    const rows = list.map((entry) => `- \`${entry.id}\` ${clipText(entry.title, 24)}：${contextBody(entry)}`);
    if (!fits(`【${label}】\n${rows[0]}`)) return;
    push(`【${label}】`);
    for (const row of rows) if (!push(row)) return;
  };
  section('必守规则', rules);
  section('相关坑', pitfalls);
  section('参考', refs);

  const tail = '够用即停。';
  while (lines.length && joined().length + 1 + tail.length > budget) lines.pop();
  while (lines.length && lines[lines.length - 1].startsWith('【')) lines.pop();
  if (!lines.length) {
    const text = '没有与当前任务直接相关的记忆。按常驻画像继续，不要扩大检索。';
    return { rules, pitfalls, refs, text, chars: text.length };
  }
  const text = `${joined()}\n${tail}`;
  return { rules, pitfalls, refs, text, chars: text.length };
}

export function formatSearch(query: string, hits: RankedHit[]): string {
  if (!hits.length) return `没有与「${query}」相关的记忆。按常驻画像继续，不要扩大检索。`;
  const lines = [`检索「${query}」${hits.length} 条：`];
  for (const hit of hits) {
    const e = hit.entry;
    const body = (e.facts || [])[0] ? clipText((e.facts || [])[0], 120) : clipText(e.content, RAG_SEARCH_CLIP);
    lines.push(`- \`${e.id}\` **${e.title}**（P${e.importance || 0}） ${body}`);
  }
  lines.push('够用即停。还要正文再 memory_get 一条。');
  return lines.join('\n');
}

export function formatGet(entry: RagEntry | undefined): { text: string; isError?: boolean } {
  if (!entry || !isLive(entry)) return { text: '没有这条可检索的记忆。', isError: true };
  const lines = [`\`${entry.id}\` **${entry.title}**（P${entry.importance || 0}）`, clipText(entry.content, RAG_GET_CLIP)];
  for (const fact of (entry.facts || []).slice(0, 2)) lines.push(`- ${clipText(fact, 80)}`);
  return { text: lines.join('\n') };
}
