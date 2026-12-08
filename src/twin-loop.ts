/**
 * 激活后在当前仓库做一轮记忆维护：身份/目标只补缺，风格/简报/叙事按内容变化才写，
 * 守则与焦点进入长记忆并注入。提交说明命令写入草稿文件和 Git 提交框，不执行提交。
 */
import { execFile } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { generateInject } from './inject';
import type { MemoryStore } from './store';
import { disposableMemoryIds } from './agent-learn';
import {
  draftCommitMessage,
  LEGACY_LOCAL_FILES,
  mergeCommitDraft,
  parseGitStatus,
  planTwin,
  type TwinMemory,
} from './twin-local';

const RETIRE_CAP = 2;

const BEAT_MS = 30 * 60 * 1000;
const START_DELAY_MS = 4000;

export function startTwinRuntime(
  store: MemoryStore,
  out?: (line: string) => void,
  notify?: (text: string) => void
): { stop: () => void; beatNow: () => Promise<void>; rebind: () => Promise<void>; draftCommit: () => Promise<string> } {
  let timer: ReturnType<typeof setInterval> | undefined;
  let starter: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  let running = false;

  const enabled = () => vscode.workspace.getConfiguration('aimemory').get<boolean>('localTwin', true);

  const beat = async (manual = false) => {
    if (stopped || running) return;
    if (!store.ready || !store.workspaceRoot) return;
    if (!manual && !enabled()) return;
    running = true;
    try {
      const root = store.workspaceRoot;
      const goalsText = readText(path.join(root, '.youmengyu', 'memory', 'core', 'goals.md'));
      const branch = (await git(root, ['rev-parse', '--abbrev-ref', 'HEAD'])).trim();
      const plan = planTwin({
        day: new Date().toISOString().slice(0, 10),
        hasIdentity: fs.existsSync(path.join(root, '.youmengyu', 'memory', 'core', 'identity.md')),
        hasGoals: fs.existsSync(path.join(root, '.youmengyu', 'memory', 'core', 'goals.md')),
        goalsText,
        samples: collectSamples(root),
        branch: branch === 'HEAD' ? '' : branch,
        sessionTitles: store.entries
          .filter((e) => !e.archived && e.metadata?.kind === 'session')
          .slice(0, 8)
          .map((e) => e.title),
        ruleTitles: store.entries
          .filter(
            (e) =>
              !e.archived &&
              e.metadata?.inject !== 'skip' &&
              e.metadata?.kind !== 'charter' &&
              (e.pinned || e.importance >= 5)
          )
          .slice(0, 5)
          .map((e) => e.title),
        entries: store.entries.map((e) => ({
          id: e.id,
          content: e.content,
          pinned: e.pinned,
          archived: e.archived,
          importance: e.importance,
          uses: e.uses,
          updatedAt: e.updatedAt,
          versionCount: e.versions?.length || 0,
        })),
      });
      let changed = 0;
      for (const file of plan.files) {
        const abs = path.join(root, file.rel);
        if (file.ifMissing && fs.existsSync(abs)) continue;
        if (readText(abs) === file.content) continue;
        fs.mkdirSync(path.dirname(abs), { recursive: true });
        fs.writeFileSync(abs, file.content, 'utf8');
        changed += 1;
      }
      for (const rel of LEGACY_LOCAL_FILES) {
        const abs = path.join(root, rel);
        if (fs.existsSync(abs)) fs.rmSync(abs, { force: true });
      }
      for (const mem of plan.memories) {
        if (upsertKind(store, mem)) changed += 1;
      }
      for (const id of retireIds(plan.archiveIds, store)) {
        store.archive(id, true);
        changed += 1;
      }
      if (changed > 0 && vscode.workspace.getConfiguration('aimemory').get<boolean>('autoInject', true)) {
        await generateInject(store, { silent: !manual });
      }
      out?.(`[twin] 插件记忆维护完成，变更 ${changed}`);
      if (manual) notify?.(`插件记忆维护完成，更新 ${changed} 处`);
    } catch (err) {
      out?.(`[twin] 插件记忆维护失败: ${String(err)}`);
      if (manual) notify?.(`插件记忆维护失败 ${String(err)}`);
    } finally {
      running = false;
    }
  };

  const draftCommit = () => {
    const root = store.workspaceRoot;
    if (!root || !store.ready) {
      notify?.('请先打开一个工作区');
      return Promise.resolve('');
    }
    return writeCommitDraft(root, { notify, out });
  };

  starter = setTimeout(() => void beat(false), START_DELAY_MS);
  timer = setInterval(() => void beat(false), BEAT_MS);
  out?.('[twin] 插件记忆维护完成：守则、焦点、风格、简报、叙事、提交说明');

  return {
    stop() {
      stopped = true;
      if (starter) clearTimeout(starter);
      if (timer) clearInterval(timer);
    },
    beatNow: () => beat(true),
    rebind: () => beat(false),
    draftCommit,
  };
}

/**
 * 整理当前改动的提交说明，递增合并写入 Git 提交框和草稿文件，不执行提交。
 * 已有说明（含主人手写）保留，新说明追加；无未提交改动时跳过。返回写入的完整文本，跳过时为空串。
 */
export async function writeCommitDraft(
  root: string,
  io?: { notify?: (text: string) => void; out?: (line: string) => void }
): Promise<string> {
  const porcelain = await git(root, ['status', '--porcelain']);
  if (!porcelain.trim()) {
    io?.notify?.('工作区没有未提交的改动，跳过提交说明');
    return '';
  }
  const draft = draftCommitMessage(parseGitStatus(porcelain));
  const file = path.join(root, '.youmengyu', 'runs', 'scm-commit-msg.txt');
  const box = await gitInputBox(root, io?.out);
  const base = (box?.value ?? '').trim().length >= readText(file).trim().length ? box?.value ?? '' : readText(file);
  const merged = mergeCommitDraft(base, draft);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, merged, 'utf8');
  // 宿主（如 Trae）会在仓库状态刷新时把提交框重置回模板，AI 生成流程还带瞬态层。
  // 所以写完必须回读验证：失败先重试，再走宿主的 setValueWithTransient 通道，最后延时补写一次。
  let applied = false;
  if (box) {
    applied = await applyInputBox(box, merged, io?.out);
    if (!applied) {
      await delay(2500);
      applied = await applyInputBox(box, merged, io?.out);
    }
    io?.out?.(`[twin] 提交框写入${applied ? '成功' : '未生效（改走草稿文件）'}`);
  }
  io?.notify?.(
    applied
      ? '提交说明已写入 Changes 框，请按本次原因改一句再提交'
      : box
        ? '提交说明已写入草稿文件（提交框被宿主占用），需要时从 .youmengyu/runs/scm-commit-msg.txt 复制'
        : '提交说明已写入 .youmengyu/runs/scm-commit-msg.txt'
  );
  io?.out?.('[twin] 已起草提交说明');
  return merged;
}

/** 写入提交框并回读验证；普通 value 不生效时尝试宿主扩展的 setValueWithTransient（Trae AI 提交同款通道）。 */
async function applyInputBox(
  box: { value: string },
  text: string,
  out?: (line: string) => void
): Promise<boolean> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      box.value = text;
    } catch (err) {
      out?.(`[twin] 提交框 value 写入失败: ${String(err)}`);
    }
    await delay(300);
    if ((box.value ?? '').trim() === text.trim()) return true;
    const anyBox = box as { setValueWithTransient?: (v: string, flag: boolean) => void };
    if (typeof anyBox.setValueWithTransient === 'function') {
      try {
        anyBox.setValueWithTransient(text, true);
        await delay(300);
        if ((box.value ?? '').trim() === text.trim()) {
          out?.('[twin] 经 setValueWithTransient 通道写入');
          return true;
        }
      } catch (err) {
        out?.(`[twin] setValueWithTransient 写入失败: ${String(err)}`);
      }
    }
  }
  return false;
}

function delay(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

function retireIds(archiveIds: string[], store: MemoryStore): string[] {
  const ids: string[] = [];
  const push = (id: string) => {
    if (!id || ids.length >= RETIRE_CAP || ids.includes(id)) return;
    ids.push(id);
  };
  for (const id of archiveIds) push(id);
  if (ids.length >= RETIRE_CAP) return ids;
  const extra = disposableMemoryIds(
    store.entries.map((entry) => ({
      id: entry.id,
      title: entry.title,
      content: entry.content,
      importance: entry.importance,
      pinned: entry.pinned,
      archived: entry.archived,
      source: entry.source,
      metadata: entry.metadata,
      updatedAt: entry.updatedAt,
    })),
    RETIRE_CAP
  );
  for (const id of extra) push(id);
  return ids;
}

function upsertKind(store: MemoryStore, mem: TwinMemory): boolean {
  const prev = store.entries.find((e) => !e.archived && e.metadata?.twin === 'local' && e.metadata?.kind === mem.kind);
  if (!prev) {
    const r = store.add({
      title: mem.title,
      content: mem.content,
      tags: mem.tags,
      importance: mem.importance,
      pinned: mem.pinned,
      space: mem.space,
      source: 'twin-local',
      metadata: mem.metadata,
    });
    return !r.merged;
  }
  if (
    prev.content === mem.content &&
    prev.title === mem.title &&
    prev.importance === mem.importance &&
    Boolean(prev.pinned) === Boolean(mem.pinned)
  ) {
    return false;
  }
  store.update(prev.id, {
    title: mem.title,
    content: mem.content,
    tags: mem.tags,
    importance: mem.importance,
    pinned: mem.pinned,
    space: mem.space,
    metadata: { ...prev.metadata, ...mem.metadata },
  });
  return true;
}

function readText(file: string): string {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return '';
  }
}

function collectSamples(root: string): { name: string; text: string }[] {
  const skip = new Set(['node_modules', 'dist', '.git', '.youmengyu', 'coverage', 'out', 'media', '.vscode']);
  const ok = /\.(ts|tsx|js|mjs|vue)$/;
  const samples: { name: string; text: string }[] = [];
  const queue = [root];
  while (queue.length && samples.length < 8) {
    const dir = queue.shift()!;
    let names: string[] = [];
    try {
      names = fs.readdirSync(dir);
    } catch {
      continue;
    }
    for (const name of names) {
      if (samples.length >= 8) break;
      const abs = path.join(dir, name);
      let st: fs.Stats;
      try {
        st = fs.statSync(abs);
      } catch {
        continue;
      }
      if (st.isDirectory()) {
        if (skip.has(name) || name.startsWith('.')) continue;
        const depth = abs.split(path.sep).length - root.split(path.sep).length;
        if (depth > 4) continue;
        queue.push(abs);
      } else if (ok.test(name) && st.size > 0 && st.size < 200_000) {
        try {
          samples.push({ name, text: fs.readFileSync(abs, 'utf8').slice(0, 6000) });
        } catch {
          /* 单文件读失败跳过 */
        }
      }
    }
  }
  return samples;
}

function git(root: string, args: string[]): Promise<string> {
  return new Promise((resolve) => {
    execFile('git', args, { cwd: root, timeout: 8000, windowsHide: true, maxBuffer: 1_000_000 }, (err, stdout) => {
      resolve(err ? '' : String(stdout ?? ''));
    });
  });
}

async function gitInputBox(root: string, out?: (line: string) => void): Promise<{ value: string } | undefined> {
  const want = path.resolve(root);
  // git 扩展激活和仓库枚举都可能晚于首次调用，最多等 3 轮
  for (let round = 0; round < 3; round += 1) {
    try {
      const ext = vscode.extensions.getExtension('vscode.git');
      if (ext && !ext.isActive) await ext.activate();
      const api = ext?.exports?.getAPI?.(1) as
        | { repositories?: { rootUri?: { fsPath?: string }; inputBox?: { value: string } }[] }
        | undefined;
      const repos = api?.repositories ?? [];
      const repo =
        repos.find((r) => r.rootUri?.fsPath && path.resolve(r.rootUri.fsPath) === want) ?? repos[0];
      if (repo?.inputBox && typeof repo.inputBox.value === 'string') {
        if (round) out?.(`[twin] 第 ${round + 1} 轮才拿到 git 提交框`);
        return repo.inputBox;
      }
      out?.(`[twin] git 提交框未就绪（repos=${repos.length}）`);
    } catch (err) {
      out?.(`[twin] git API 读取失败: ${String(err)}`);
    }
    await delay(1500);
  }
  return undefined;
}
