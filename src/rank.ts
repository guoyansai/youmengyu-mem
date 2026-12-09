/** 分词与重叠度。无 vscode 依赖，注入预算与 MCP 检索共用。 */

/** 分词：拉丁词 + 中文二元组，零依赖的轻量语义近似 */
export function tokenize(text: string): string[] {
  const lower = String(text ?? '').toLowerCase();
  const latin = lower.match(/[a-z0-9_$.-]{2,}/g) || [];
  const cjkChunks = lower.match(/[\u4e00-\u9fa5]+/g) || [];
  const grams: string[] = [];
  for (const chunk of cjkChunks) {
    if (chunk.length === 1) {
      grams.push(chunk);
      continue;
    }
    for (let i = 0; i < chunk.length - 1; i += 1) grams.push(chunk.slice(i, i + 2));
  }
  return [...latin, ...grams];
}

/** 集合重叠度（余弦近似），用于检索重排与关系发现 */
export function overlap(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0;
  let inter = 0;
  for (const t of a) if (b.has(t)) inter += 1;
  return inter / Math.sqrt(a.size * b.size);
}

export function similarity(a: string, b: string): number {
  return overlap(new Set(tokenize(a)), new Set(tokenize(b)));
}

/** BM25 参数：k1 控制词频饱和，b 控制文档长度惩罚 */
export const BM25_K1 = 1.2;
export const BM25_B = 0.75;

/**
 * BM25 打分。docs 传入已分词文档（调用方通常有缓存），queryTokens 传入已分词查询。
 * 返回与 docs 等长的分数，完全未命中为 0。
 */
export function bm25(queryTokens: string[], docs: string[][]): number[] {
  const n = docs.length;
  if (!n) return [];
  const df = new Map<string, number>();
  const freqs: Map<string, number>[] = [];
  let totalLen = 0;
  for (const doc of docs) {
    totalLen += doc.length;
    const tf = new Map<string, number>();
    for (const token of doc) {
      if (!tf.has(token)) df.set(token, (df.get(token) || 0) + 1);
      tf.set(token, (tf.get(token) || 0) + 1);
    }
    freqs.push(tf);
  }
  const avgdl = totalLen / n || 1;
  const uniq = [...new Set(queryTokens)];
  return docs.map((doc, i) => {
    const tf = freqs[i];
    let score = 0;
    for (const term of uniq) {
      const f = tf.get(term);
      if (!f) continue;
      const dfi = df.get(term) || 0;
      const idf = Math.log(1 + (n - dfi + 0.5) / (dfi + 0.5));
      const norm = f + BM25_K1 * (1 - BM25_B + (BM25_B * doc.length) / avgdl);
      score += idf * ((f * (BM25_K1 + 1)) / norm);
    }
    return score;
  });
}

export interface HybridSignals {
  /** 本条 BM25 原始分 */
  bm25: number;
  /** 本批最高 BM25 分，用于归一化 */
  maxBm25: number;
  /** 查询命中来源路径 / 元数据里的文件 */
  pathHit?: boolean;
  /** 查询命中条目标签 */
  tagHit?: boolean;
  /** 距上次更新天数 */
  ageDays?: number;
  /** 历史命中次数 */
  uses?: number;
  pinned?: boolean;
  importance?: number;
  /** Agent 对话留档，降权避免聊天挤掉规则 */
  session?: boolean;
}

/** 多信号权重：检索为主，路径次之，避免单一路径或置顶压过相关性 */
export const HYBRID_WEIGHTS = {
  bm25: 0.55,
  path: 0.2,
  tag: 0.1,
  recency: 0.1,
  uses: 0.05,
  pinned: 0.05,
  importance: 0.05,
};

/** 对话留档降权系数 */
export const SESSION_FACTOR = 0.6;

/** 统一混合打分：BM25 归一化 + 路径 + 标签 + 新鲜度 + 命中率 + 置顶 + 重要性 */
export function hybridScore(signals: HybridSignals): number {
  const norm = signals.maxBm25 > 0 ? Math.min(1, Math.max(0, signals.bm25) / signals.maxBm25) : 0;
  let score = norm * HYBRID_WEIGHTS.bm25;
  if (signals.pathHit) score += HYBRID_WEIGHTS.path;
  if (signals.tagHit) score += HYBRID_WEIGHTS.tag;
  score += Math.max(0, 1 - (signals.ageDays ?? 0) / 90) * HYBRID_WEIGHTS.recency;
  score += Math.min(1, (signals.uses ?? 0) / 10) * HYBRID_WEIGHTS.uses;
  if (signals.pinned) score += HYBRID_WEIGHTS.pinned;
  score += Math.min(1, Math.max(0, (signals.importance ?? 3) / 5)) * HYBRID_WEIGHTS.importance;
  if (signals.session) score *= SESSION_FACTOR;
  return score;
}
