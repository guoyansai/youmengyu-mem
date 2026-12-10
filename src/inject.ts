import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { clipInject } from './memory-merge';
import { buildPathRoutes, layoutRag, RAG_RESIDENT_BUDGET, REACT_PROTOCOL, renderIndex } from './rag-react';
import { MemoryStore } from './store';
import { MemoryEntry, TAG_LABEL } from './types';

const MARK_START = '<!-- aimemory:start -->';
const MARK_END = '<!-- aimemory:end -->';

function tagText(e: { tags?: string[] }): string {
  return (e.tags || []).map((t) => TAG_LABEL[t] || t).join('/');
}

type Renderable = {
  title: string;
  content: string;
  tags?: string[];
  importance: number;
  pinned?: boolean;
  facts?: string[];
};

/** 把记忆条目渲染为 Markdown 文本块；画像里的条目优先用第一条原子事实，正文截短 */
export function renderEntries(entries: Renderable[], options: { facts?: boolean } = {}): string {
  const lines: string[] = [];
  for (const e of entries) {
    const star = e.pinned ? '⭐ ' : '';
    const body =
      options.facts && e.facts?.length ? clipInject(e.facts[0], 88) : clipInject(e.content);
    lines.push(`- ${star}**${e.title}**（${tagText(e)}·P${e.importance}）: ${body}`);
  }
  return lines.join('\n');
}

export interface InjectSections {
  /** 静态画像：置顶 + P5，整段注入，替代逐条检索 */
  profile: MemoryEntry[];
  /** 动态画像：近期改动 / 高命中的上下文 */
  dynamic: MemoryEntry[];
  /** 其余长期记忆条目 */
  rest: MemoryEntry[];
}

/**
 * 生成注入块。默认按字符预算写常驻短句，其余只留检索索引。
 * indexRest 为 false 时保留去重后的正文，供「复制全部记忆上下文」使用。
 */
export function buildInjectBlock(
  sections: InjectSections,
  repoName: string,
  budget = RAG_RESIDENT_BUDGET,
  indexRest = true
): string {
  const laid = layoutRag(sections, budget, indexRest);
  const has = laid.profile.length + laid.dynamic.length + laid.rest.length + laid.index.length > 0;
  const head = [
    MARK_START,
    '',
    `# 游梦鱼·长记忆 · ${repoName}`,
    '',
    '> 本区块由插件自动维护，勿手改标记对之间内容。能从记忆确定的事直接做。',
  ];
  if (has && indexRest) {
    head.push('> 常驻只留最高优先短句，其余在索引按需取回。', '', REACT_PROTOCOL, '');
  } else {
    head.push('');
  }
  const body: string[] = [];
  if (laid.profile.length) {
    body.push('## 仓库画像（最高优先）', '', renderEntries(laid.profile, { facts: true }), '');
  }
  if (laid.dynamic.length) {
    body.push('## 近期动态画像', '', renderEntries(laid.dynamic), '');
  }
  if (laid.rest.length) {
    body.push('## 长期记忆条目', '', renderEntries(laid.rest), '');
  } else if (laid.index.length) {
    body.push(
      '## 长期记忆条目',
      '',
      '检索索引（按主题分桶，只给代表 id。缺规则用 memory_context 或 memory_search）：',
      '',
      renderIndex(laid.index),
      ''
    );
  }
  if (!has) body.push('（暂无记忆条目）');
  let block = [...head, ...body, MARK_END].join('\n');
  // 在预算有余量时追加路径路由表——让 Agent 打开文件直接命中相关规则
  if (indexRest && block.length < budget + 200) {
    const allEntries = [...laid.profile, ...laid.dynamic, ...laid.rest, ...laid.index];
    const routes = buildPathRoutes(allEntries, 6);
    if (routes && routes.length > 40) {
      const routeSection = `\n## 路径路由（改文件自动命中）\n${routes}\n`;
      if (block.length + routeSection.length < budget + 300) {
        block = [...head, ...body.slice(0, -1), routeSection.trim(), MARK_END].join('\n');
      }
    }
  }
  return block;
}

/** 在目标文件中更新标记对之间的内容，保留其余部分。内容没变则不写盘 */
function upsertBlock(filePath: string, block: string): 'created' | 'updated' | 'unchanged' {
  const exists = fs.existsSync(filePath);
  if (!exists) {
    fs.writeFileSync(filePath, `${block}\n`, 'utf-8');
    return 'created';
  }
  const content = fs.readFileSync(filePath, 'utf-8');
  const startIdx = content.indexOf(MARK_START);
  const endIdx = content.indexOf(MARK_END);
  if (startIdx >= 0 && endIdx > startIdx) {
    const current = content.slice(startIdx, endIdx + MARK_END.length);
    if (current === block) return 'unchanged';
    const next = content.slice(0, startIdx) + block + content.slice(endIdx + MARK_END.length);
    fs.writeFileSync(filePath, next, 'utf-8');
    return 'updated';
  }
  // 无标记对：追加到文件末尾
  const sep = content.endsWith('\n') || content === '' ? '' : '\n';
  fs.writeFileSync(filePath, `${content}${sep}\n${block}\n`, 'utf-8');
  return 'updated';
}

/** 按 画像 + 其余条目 组装注入章节，保证不超过条数上限 */
export function collectSections(store: MemoryStore, limit: number): InjectSections {
  const { statics, dynamic } = store.profile();
  const shown = new Set([...statics, ...dynamic].map((e) => e.id));
  const budget = Math.max(0, limit - statics.length - dynamic.length);
  const rest = store.injectEntries(limit).filter((e) => !shown.has(e.id)).slice(0, budget);
  return { profile: statics, dynamic, rest };
}

export async function generateInject(store: MemoryStore, opts?: { silent?: boolean }): Promise<void> {
  const root = store.workspaceRoot;
  if (!root || !store.ready) return;
  const cfg = vscode.workspace.getConfiguration('aimemory');
  const targets = cfg.get<string[]>('injectTargets', ['AGENTS.md']);
  const limit = cfg.get<number>('maxInjectEntries', 60);
  const budgetRaw = cfg.get<number>('injectBudget', RAG_RESIDENT_BUDGET);
  const budget = Number.isFinite(budgetRaw) ? Math.max(400, budgetRaw) : RAG_RESIDENT_BUDGET;
  const repoName = path.basename(root);
  const block = buildInjectBlock(collectSections(store, limit), repoName, budget, true);
  const results: string[] = [];
  for (const rel of targets) {
    const abs = path.join(root, rel);
    try {
      const r = upsertBlock(abs, block);
      if (r !== 'unchanged') results.push(`${rel}（${r === 'created' ? '新建' : '更新'}）`);
    } catch (err) {
      void vscode.window.showErrorMessage(`游梦鱼·长记忆: 写入 ${rel} 失败: ${String(err)}`);
    }
  }
  if (!opts?.silent) {
    void vscode.window.showInformationMessage(
      results.length ? `游梦鱼·长记忆: 已写入 ${results.join('、')}` : '游梦鱼·长记忆: 注入块已是最新'
    );
  }
}

/** 全量上下文文本（复制到剪贴板用） */
export function buildFullContext(store: MemoryStore): string {
  const limit = vscode.workspace.getConfiguration('aimemory').get<number>('maxInjectEntries', 60);
  const repoName = store.workspaceRoot ? path.basename(store.workspaceRoot) : 'repo';
  return buildInjectBlock(collectSections(store, limit), repoName, RAG_RESIDENT_BUDGET, false);
}
