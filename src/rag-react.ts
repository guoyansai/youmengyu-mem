/**
 * 常驻记忆 + 按需检索。
 * 常驻块只留最高优先短句（类似核心记忆）；其余只给 id 索引。
 * Agent 按 ReAct：先看常驻规则，缺了再 memory_search / memory_get，拿到就停。
 */
import { similarity, tokenize, overlap } from './rank';

/** 画像 + 动态正文的字符预算。超出的条目改走检索索引。 */
export const RAG_RESIDENT_BUDGET = 1600;
/** 检索索引最多条数，只含 id 与标题。 */
export const RAG_INDEX_LIMIT = 12;
/** 常驻画像单条正文上限。 */
export const RAG_PROFILE_CLIP = 96;
/** 动态画像单条正文上限。 */
export const RAG_DYNAMIC_CLIP = 72;
/** 动态画像最多条数。 */
export const RAG_DYNAMIC_MAX = 4;
/** 显式复制全部上下文时的单条上限，与注入短句一致。 */
export const RAG_BODY_CLIP = 160;
/** 检索结果单条正文上限。 */
export const RAG_SEARCH_CLIP = 180;
/** 按 id 读取时的正文上限。 */
export const RAG_GET_CLIP = 600;

export const REACT_PROTOCOL = [
  '## 执行协议（ReAct）',
  '',
  '下面只有常驻短规则。缺一条再检索，拿到就执行，不要把记忆原文写回对话。',
  '1. 想：这一步要的约定是否已在「仓库画像」或「近期动态画像」？在就直接做。',
  '2. 做：不在则调用 MCP 工具 memory_search（query 用任务关键词，limit≤5）。还缺正文再 memory_get 一条。没有 MCP 时，只打开检索索引中的一个 id 文件（`.youmengyu/memory/long-memory/<id>.json`），不要列目录。',
  '3. 看：只用返回的短句继续工作。够用即停。',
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
  metadata?: Record<string, string>;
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

export function renderIndex(entries: RagEntry[]): string {
  return entries
    .map((e) => `- \`${e.id}\` ${e.pinned ? '⭐ ' : ''}**${e.title}**（P${e.importance || 0}）`)
    .join('\n');
}

/** 按任务关键词取少量记忆。空查询不扫全库。 */
export function retrieve(entries: RagEntry[], query: string, limit = 3, now = Date.now()): RankedHit[] {
  const q = String(query ?? '').trim().toLowerCase();
  if (!q) return [];
  const terms = q.split(/\s+/).filter((t) => t.length >= 2 || /[\u4e00-\u9fa5]/.test(t));
  const qTokens = new Set(tokenize(q));
  const cap = Math.min(5, Math.max(1, Math.round(limit) || 3));
  const scored: RankedHit[] = [];
  for (const entry of entries) {
    if (!isLive(entry, now)) continue;
    const hay = `${entry.title} ${entry.content} ${(entry.tags || []).join(' ')} ${(entry.facts || []).join(' ')}`.toLowerCase();
    let score = 0;
    let hit = false;
    for (const term of terms) {
      if (!hay.includes(term)) continue;
      hit = true;
      score += 4;
      if (entry.title.toLowerCase().includes(term)) score += 3;
    }
    const sim = overlap(qTokens, new Set(tokenize(`${entry.title} ${entry.content} ${(entry.facts || []).join(' ')}`)));
    if (sim > 0.12) hit = true;
    score += sim * 12;
    if (entry.pinned) score += 5;
    score += entry.importance || 0;
    if (hit) scored.push({ entry, score });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, cap);
}

export function formatSearch(query: string, hits: RankedHit[]): string {
  if (!hits.length) return `没有与「${query}」相关的记忆。按常驻画像继续，不要扩大检索。`;
  const lines = [`检索「${query}」${hits.length} 条：`];
  for (const hit of hits) {
    const e = hit.entry;
    lines.push(`- \`${e.id}\` **${e.title}**（P${e.importance || 0}） ${clipText(e.content, RAG_SEARCH_CLIP)}`);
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
