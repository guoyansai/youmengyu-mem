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
