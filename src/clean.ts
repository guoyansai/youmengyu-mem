/**
 * 记忆清理启发式（纯函数，不依赖 vscode 运行时，可被 node --test 直接导入）。
 *
 * 五类问题数据：
 *  - 重复：归一化正文完全相同的一组条目，组内保留最优一份
 *  - 雷同反刍：深度反刍只差时间戳和「重复 N 次」，折叠成一条并跨条目合并
 *  - 无效：正文为空 / 全空白，无法作为记忆检索
 *  - 无意义：去掉符号后有效字符过少（纯符号、单字符复读、占位内容等）
 *  - 过期：expiresAt 已过（检索与注入默认已排除，可一键物理清理）
 */

import { MemoryEntry } from './types';

/** 无意义判定：正文去掉符号后，有效字符（中文/字母/数字）至少要有这么多 */
const MIN_MEANINGFUL_CHARS = 6;

/** 归一化内容用于去重比较 */
export function normalizeText(s: string): string {
  return String(s ?? '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function isExpired(entry: MemoryEntry, now = Date.now()): boolean {
  if (!entry.expiresAt) return false;
  // 只写日期时按当天 23:59:59 失效，避免"当天就过期"的反直觉
  const raw = String(entry.expiresAt);
  const t = new Date(raw.length === 10 ? `${raw}T23:59:59` : raw).getTime();
  return Number.isFinite(t) && t < now;
}

/** 找重复组：归一化正文相同即为一组（只返回 >1 条的组） */
export function findDuplicateGroups(entries: MemoryEntry[]): MemoryEntry[][] {
  const map = new Map<string, MemoryEntry[]>();
  for (const e of entries) {
    const key = normalizeText(e.content);
    if (!key) continue;
    const list = map.get(key);
    if (list) list.push(e);
    else map.set(key, [e]);
  }
  const groups: MemoryEntry[][] = [];
  for (const list of map.values()) if (list.length > 1) groups.push(list);
  return groups;
}

/** 组内保留最优一份：置顶 > 重要性 > 命中多 > 更新新 > 版本链长 */
export function pickBestOfGroup(group: MemoryEntry[]): MemoryEntry {
  return [...group].sort(
    (a, b) =>
      Number(!!b.pinned) - Number(!!a.pinned) ||
      b.importance - a.importance ||
      b.uses - a.uses ||
      b.updatedAt.localeCompare(a.updatedAt) ||
      (b.versions?.length || 0) - (a.versions?.length || 0) ||
      (a.id < b.id ? -1 : 1)
  )[0];
}

/** 无效数据：正文为空 / 全空白（标题占位也救不回来） */
export function findInvalidEntries(entries: MemoryEntry[]): MemoryEntry[] {
  return entries.filter((e) => !normalizeText(e.content));
}

/** 正文里的有效字符（中文 / 字母 / 数字） */
function meaningfulChars(content: string): number {
  return (normalizeText(content).match(/[\u4e00-\u9fa5a-z0-9]/g) || []).length;
}

/**
 * 无意义数据：有效字符过少，或纯符号/单字符复读/无意义占位。
 * 置顶条目由调用方排除——用户明确留下的不算垃圾。
 */
export function findMeaninglessEntries(entries: MemoryEntry[]): MemoryEntry[] {
  return entries.filter((e) => {
    const norm = normalizeText(e.content);
    if (!norm) return false; // 空内容归「无效」
    if (meaningfulChars(e.content) < MIN_MEANINGFUL_CHARS) return true;
    // 单一字符复读（----------、======、。。。。）
    const compact = norm.replace(/[\s\p{P}\p{S}]/gu, '');
    if (!compact) return true;
    const first = compact[0];
    if (compact.length >= 4 && [...compact].every((c) => c === first)) return true;
    return false;
  });
}

/** 把重复组列表展开成「建议删除」的条目 id（每组保留最优一份） */
export function duplicateRemoveIds(groups: MemoryEntry[][]): string[] {
  const ids: string[] = [];
  for (const g of groups) {
    const best = pickBestOfGroup(g);
    for (const e of g) if (e.id !== best.id) ids.push(e.id);
  }
  return ids;
}

export interface IssueReport {
  /** 重复组（每组保留最优一份，其余建议删除） */
  duplicateGroups: MemoryEntry[][];
  /** 建议删除的重复条目 id */
  duplicateIds: string[];
  invalid: MemoryEntry[];
  meaningless: MemoryEntry[];
  expired: MemoryEntry[];
}

/** 参与雷同合并的条目字段。置顶和 P5 不改、不删。 */
export interface SimilarEntry {
  id: string;
  title: string;
  content: string;
  importance: number;
  pinned?: boolean;
  archived?: boolean;
  uses: number;
  updatedAt: string;
  versions?: unknown[];
}

export interface SimilarMergePlan {
  updates: { id: string; title: string; content: string }[];
  removeIds: string[];
}

interface RumPayload {
  text: string;
  occurrences: number;
  latestCount: number;
  latestStamp: string;
  fromMerged: boolean;
}

interface RumInfo {
  signature: string | null;
  headings: number;
  payloads: RumPayload[];
  residue: string[];
}

const DATED_RUM_HEAD = /^##\s+(\d{4}-\d{2}-\d{2}[tT]\d{2}:\d{2})(?::\d{2}(?:\.\d+)?)?\s+深度反刍\s*$/;
const MERGED_HEAD = /^##\s*深度反刍（已合并）\s*$/;
const RAW_BULLET = /^[-*]\s*(.+?)\s*（重复\s*(\d+)\s*次）\s*$/;
const MERGED_BULLET = /^[-*]\s*(.+?)\s*（记录\s*(\d+)\s*条，最近\s*(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})\s*重复\s*(\d+)\s*次）\s*$/;

function isJunkPayload(text: string): boolean {
  const compact = text.replace(/[\s\p{P}\p{S}]/gu, '');
  return compact.length < 2;
}

function rememberPayload(stats: Map<string, RumPayload>, payload: RumPayload): void {
  const key = normalizeText(payload.text);
  const prev = stats.get(key);
  if (!prev) {
    stats.set(key, payload);
    return;
  }
  if (payload.fromMerged || prev.fromMerged) {
    prev.fromMerged = true;
    prev.occurrences = Math.max(prev.occurrences, payload.occurrences);
  } else {
    prev.occurrences += payload.occurrences;
  }
  if (payload.latestStamp >= prev.latestStamp) {
    prev.latestStamp = payload.latestStamp;
    prev.latestCount = payload.latestCount;
  }
  if (payload.text.length > prev.text.length) prev.text = payload.text;
}

/** 识别深度反刍流水。普通教训没有这个签名，不会被当成雷同。 */
export function inspectRumination(raw: string): RumInfo {
  const stats = new Map<string, RumPayload>();
  const residue: string[] = [];
  const residueSeen = new Set<string>();
  let headings = 0;
  let stamp = '';
  for (const line of String(raw ?? '').replace(/\r\n/g, '\n').split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || MERGED_HEAD.test(trimmed)) continue;
    const head = trimmed.match(DATED_RUM_HEAD);
    if (head) {
      headings += 1;
      stamp = head[1].replace('t', 'T');
      continue;
    }
    const merged = trimmed.match(MERGED_BULLET);
    if (merged) {
      const text = merged[1].trim();
      if (isJunkPayload(text)) continue;
      rememberPayload(stats, {
        text,
        occurrences: Number(merged[2]),
        latestStamp: merged[3],
        latestCount: Number(merged[4]),
        fromMerged: true,
      });
      continue;
    }
    const bullet = trimmed.match(RAW_BULLET);
    if (bullet) {
      const text = bullet[1].trim();
      if (isJunkPayload(text)) continue;
      rememberPayload(stats, {
        text,
        occurrences: 1,
        latestStamp: stamp,
        latestCount: Number(bullet[2]),
        fromMerged: false,
      });
      continue;
    }
    const key = normalizeText(trimmed);
    if (!key || residueSeen.has(key)) continue;
    residueSeen.add(key);
    residue.push(trimmed);
  }
  const payloads = [...stats.values()];
  if (!payloads.length) return { signature: null, headings, payloads, residue };
  const payloadPart = payloads.map((p) => normalizeText(p.text)).sort().join('|');
  const residuePart = residue.map((line) => normalizeText(line)).sort().join('|');
  return { signature: `${payloadPart}||${residuePart}`, headings, payloads, residue };
}

function mergePayload(list: RumPayload[]): RumPayload {
  const dumps = list.filter((p) => p.fromMerged || p.occurrences > 1);
  const singles = list.filter((p) => !p.fromMerged && p.occurrences <= 1);
  const text = [...list].sort((a, b) => b.occurrences - a.occurrences || b.text.length - a.text.length)[0].text;
  if (dumps.length && !singles.length) {
    const fullest = [...dumps].sort(
      (a, b) => b.occurrences - a.occurrences || b.latestStamp.localeCompare(a.latestStamp)
    )[0];
    const newest = [...dumps].sort(
      (a, b) => b.latestStamp.localeCompare(a.latestStamp) || b.latestCount - a.latestCount
    )[0];
    return {
      text,
      occurrences: fullest.occurrences,
      latestCount: newest.latestCount,
      latestStamp: newest.latestStamp || fullest.latestStamp,
      fromMerged: true,
    };
  }
  if (!dumps.length) {
    const newest = [...singles].sort(
      (a, b) => b.latestStamp.localeCompare(a.latestStamp) || b.latestCount - a.latestCount
    )[0];
    return {
      text,
      occurrences: singles.length,
      latestCount: newest.latestCount,
      latestStamp: newest.latestStamp,
      fromMerged: singles.length > 1,
    };
  }
  const dump = [...dumps].sort(
    (a, b) => b.latestStamp.localeCompare(a.latestStamp) || b.occurrences - a.occurrences
  )[0];
  const baseOcc = Math.max(...dumps.map((item) => item.occurrences));
  const extra = singles.filter((item) => item.latestStamp > (dump.latestStamp || ''));
  const newest = [...extra].sort((a, b) => b.latestStamp.localeCompare(a.latestStamp))[0] || dump;
  return {
    text,
    occurrences: baseOcc + extra.length,
    latestCount: newest.latestCount,
    latestStamp: newest.latestStamp || dump.latestStamp,
    fromMerged: true,
  };
}

function aggregate(infos: RumInfo[]): { payloads: RumPayload[]; residue: string[] } {
  const groups = new Map<string, RumPayload[]>();
  const residue: string[] = [];
  const seen = new Set<string>();
  for (const info of infos) {
    for (const payload of info.payloads) {
      const key = normalizeText(payload.text);
      const list = groups.get(key) || [];
      list.push(payload);
      groups.set(key, list);
    }
    for (const line of info.residue) {
      const key = normalizeText(line);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      residue.push(line);
    }
  }
  return { payloads: [...groups.values()].map((list) => mergePayload(list)), residue };
}

function renderRum(payloads: RumPayload[], residue: string[]): string {
  const ranked = [...payloads].sort(
    (a, b) => b.occurrences - a.occurrences || a.text.localeCompare(b.text, 'zh')
  );
  const lines = ['## 深度反刍（已合并）'];
  for (const payload of ranked) {
    const stamp = payload.latestStamp || '1970-01-01T00:00';
    lines.push(`- ${payload.text}（记录 ${payload.occurrences} 条，最近 ${stamp} 重复 ${payload.latestCount} 次）`);
  }
  if (residue.length) {
    lines.push('');
    lines.push(...residue);
  }
  return lines.join('\n');
}

function rumTitle(payloads: RumPayload[]): string {
  const top = [...payloads].sort(
    (a, b) => b.occurrences - a.occurrences || a.text.localeCompare(b.text, 'zh')
  )[0];
  const title = `深度反刍：${top?.text || '已合并'}`;
  return title.length > 60 ? `${title.slice(0, 59)}…` : title;
}

function isProtected(entry: SimilarEntry): boolean {
  return Boolean(entry.pinned) || entry.importance >= 5;
}

/**
 * 把「同一失败、不同时间戳和次数」的深度反刍收成一组。
 * 组内留最优一条，正文改成合并后的摘要；单条里堆了多段的也会折叠。
 * 再跑一次得到的正文相同，避免每次打开都改文件。
 */
export function planSimilarMerge(entries: SimilarEntry[]): SimilarMergePlan {
  const buckets = new Map<string, { entry: SimilarEntry; info: RumInfo }[]>();
  for (const entry of entries) {
    if (isProtected(entry)) continue;
    const info = inspectRumination(entry.content);
    if (!info.signature) continue;
    const list = buckets.get(info.signature) || [];
    list.push({ entry, info });
    buckets.set(info.signature, list);
  }
  const updates: SimilarMergePlan['updates'] = [];
  const removeIds: string[] = [];
  for (const group of buckets.values()) {
    const active = group.filter((item) => !item.entry.archived);
    const pool = active.length ? active : group;
    const repeated = pool.some(
      (item) => item.info.headings >= 2 || item.info.payloads.some((payload) => payload.occurrences >= 2 || payload.fromMerged)
    );
    if (pool.length < 2 && !repeated) continue;
    const keeper = pickBestOfGroup(pool.map((item) => item.entry as MemoryEntry));
    const folded = aggregate(pool.map((item) => item.info));
    const content = renderRum(folded.payloads, folded.residue);
    const title = rumTitle(folded.payloads);
    const current = pool.find((item) => item.entry.id === keeper.id);
    if (!current) continue;
    if (normalizeText(current.entry.content) !== normalizeText(content) || current.entry.title !== title) {
      updates.push({ id: keeper.id, title, content });
    }
    for (const item of group) if (item.entry.id !== keeper.id) removeIds.push(item.entry.id);
  }
  return { updates, removeIds };
}

/**
 * 新写入的反刍若与已有条目同签名，并进那一条，不再新增列表行。
 * 没有可并的对象、且自身就是一大段重复流水时，返回折叠后的正文供调用方直接入库。
 */
export function absorbRumination(
  entries: SimilarEntry[],
  incoming: { title: string; content: string }
): { keeperId: string; title: string; content: string; removeIds: string[] } | null {
  const incomingInfo = inspectRumination(incoming.content);
  if (!incomingInfo.signature) return null;
  const peers: { entry: SimilarEntry; info: RumInfo }[] = [];
  for (const entry of entries) {
    if (isProtected(entry) || entry.archived) continue;
    const info = inspectRumination(entry.content);
    if (info.signature === incomingInfo.signature) peers.push({ entry, info });
  }
  const incomingRepeated = incomingInfo.headings >= 2 || incomingInfo.payloads.some((payload) => payload.occurrences >= 2);
  if (!peers.length && !incomingRepeated) return null;
  const folded = aggregate([...peers.map((item) => item.info), incomingInfo]);
  const content = renderRum(folded.payloads, folded.residue);
  const title = rumTitle(folded.payloads);
  if (!peers.length) return { keeperId: '', title, content, removeIds: [] };
  const keeper = pickBestOfGroup(peers.map((item) => item.entry as MemoryEntry));
  return {
    keeperId: keeper.id,
    title,
    content,
    removeIds: peers.filter((item) => item.entry.id !== keeper.id).map((item) => item.entry.id),
  };
}
