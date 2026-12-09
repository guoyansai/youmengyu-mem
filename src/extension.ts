import * as path from 'path';
import * as vscode from 'vscode';
import { AiEngine } from './ai/engine';
import { MemoryOrganizer } from './ai/organize';
import { AiSettingsController } from './ai/settings-panel';
import { startAgentMemory } from './agent-loop';
import { startChangelogSync } from './changelog-sync';
import { takeDevPanelOpen } from './dev-open';
import { startTwinRuntime } from './twin-loop';
import { ensureGitSync } from './git-sync';
import { generateInject } from './inject';
import { installMemoryMcp } from './mcp-config';
import { callTool } from './mcp-server';
import { MemoryPanel } from './panel';
import { MemoryStore } from './store';

export function activate(context: vscode.ExtensionContext): void {
  const out = vscode.window.createOutputChannel('游梦鱼·长记忆');
  context.subscriptions.push(out);
  try {
    activateImpl(context, out);
    out.appendLine('[activate] ok');
  } catch (err) {
    const detail = err instanceof Error ? err.stack || err.message : String(err);
    out.appendLine(`[activate] 失败: ${detail}`);
    void vscode.window.showErrorMessage(
      '游梦鱼·长记忆: 插件激活失败，详情见「输出」面板的「游梦鱼·长记忆」通道'
    );
  }
}

function activateImpl(context: vscode.ExtensionContext, out: vscode.OutputChannel): void {
  // 先注册视图，再读记忆。安装后恢复侧边栏时，若读盘阻塞在注册之前，视图会停在「没有数据提供程序」。
  const store = new MemoryStore({ defer: true });
  const panel = new MemoryPanel(context, store);
  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider(MemoryPanel.viewId, panel),
    vscode.workspace.onDidChangeWorkspaceFolders(() => {
      panel.notifyStoreChanged();
    })
  );
  store.bindWorkspace();
  panel.notifyStoreChanged();
  registerMemoryTools(context, store, out);
  out.appendLine(
    `[store] root=${store.workspaceRoot ?? '(未打开工作区)'} ready=${store.ready} entries=${store.entries.length}`
  );

  // 状态栏：记忆数量
  const statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 10);
  statusBar.command = 'aimemory.openPanel';
  statusBar.tooltip = '游梦鱼·长记忆：打开记忆面板';
  const updateStatus = () => {
    if (!store.ready) {
      statusBar.hide();
      return;
    }
    statusBar.text = `$(bookmark) ${store.entries.length}`;
    statusBar.show();
  };
  store.onChange(updateStatus);
  updateStatus();
  context.subscriptions.push(statusBar);

  const reg = (cmd: string, fn: (...a: any[]) => any) =>
    context.subscriptions.push(vscode.commands.registerCommand(cmd, fn));

  reg('aimemory.add', (presetContent?: string, presetSource?: string) =>
    panel.openTab('write', { content: presetContent, source: presetSource }));
  reg('aimemory.search', () => panel.focusSearch());
  reg('aimemory.openPanel', () => panel.show(store));
  reg('aimemory.inject.generate', () => panel.injectNow());
  reg('aimemory.inject.copyAll', () => panel.copyAll());
  reg('aimemory.git.lessons', () => panel.openTab('write'));
  reg('aimemory.refresh', () => {
    store.bindWorkspace();
    panel.notifyStoreChanged();
    panel.refresh();
  });
  reg('aimemory.entry.edit', async (nodeOrId: any) => {
    const entry = await resolveEntry(store, nodeOrId);
    if (entry) panel.openEditor(entry.id);
  });
  reg('aimemory.entry.delete', async (nodeOrId: any) => {
    const entry = await resolveEntry(store, nodeOrId);
    if (entry) await panel.removeWithConfirm(entry.id);
  });
  reg('aimemory.entry.copy', async (nodeOrId: any) => {
    const entry = await resolveEntry(store, nodeOrId);
    if (!entry) return;
    await vscode.env.clipboard.writeText(`${entry.title}\n${entry.content}`);
    panel.note('已复制');
  });
  reg('aimemory.entry.pin', async (nodeOrId: any) => {
    const entry = await resolveEntry(store, nodeOrId);
    if (!entry) return;
    store.update(entry.id, { pinned: !entry.pinned });
    panel.note(entry.pinned ? '已取消置顶' : '已置顶');
    panel.refresh();
  });
  reg('aimemory.entry.forget', async (nodeOrId: any) => {
    const entry = await resolveEntry(store, nodeOrId);
    if (!entry) return;
    const nextArchived = !entry.archived;
    store.archive(entry.id, nextArchived);
    panel.note(nextArchived ? '已归档，可在记忆页勾选「显示已归档」找回' : '已恢复');
    panel.refresh();
  });
  reg('aimemory.entry.space', async (nodeOrId: any) => {
    const entry = await resolveEntry(store, nodeOrId);
    if (entry) panel.openEditor(entry.id);
  });
  reg('aimemory.entry.detail', async (nodeOrId: any) => {
    const entry = await resolveEntry(store, nodeOrId);
    panel.show(store, entry?.id);
  });
  reg('aimemory.profile', () => panel.openTab('more'));
  reg('aimemory.export', () => panel.openTab('more'));
  reg('aimemory.import.files', () => panel.openTab('more'));
  reg('aimemory.import', () => panel.openTab('more'));

  // AI 服务引擎：离线/在线/免费三通路，密钥进 SecretStorage
  const aiEngine = new AiEngine(context, (line) => out.appendLine(line));
  // 记忆自动引擎：AI 主动记录（git 提交 + AI 聊天捕获）与定期整理，降低辅助 Agent token 用量
  const organizer = new MemoryOrganizer(aiEngine, store, context, (line) => out.appendLine(line));
  // 免费源 429 / quota 报错翻成人话，避免整段 JSON 糊在提示里
  const quotaHint = (err?: string) =>
    err && /429|insufficient_quota|quota/i.test(err)
      ? '（免费源额度已用尽：等 1 分钟重试，或到 AI 设置里换免费源 / 通路）'
      : '';
  const aiSettings = new AiSettingsController({ engine: aiEngine, organizer }, context);
  panel.attachAi(aiSettings);
  panel.bindExtra({
    organize: async () => {
      const rec = await organizer.flush('record');
      const cons = await organizer.consolidate();
      const parts = [rec.detail, cons.detail].filter((d) => d && d !== '没有新来源');
      const err = rec.error || cons.error;
      return `AI 记录与整理完成${parts.length ? ` — ${parts.join('；')}` : ''}${err ? `（错误: ${err}）${quotaHint(err)}` : ''}`;
    },
  });
  organizer.start();
  context.subscriptions.push(aiEngine.onChange(() => organizer.restart()), { dispose: () => organizer.stop() });

  reg('aimemory.ai.settings', () => panel.showAiSettings());
  reg('aimemory.ai.organize', async () => {
    if (!store.ready) {
      panel.note('请先打开一个工作区', 'warn');
      return;
    }
    panel.note('正在整理…');
    const rec = await organizer.flush('record');
    const cons = await organizer.consolidate();
    const parts = [rec.detail, cons.detail].filter((d) => d && d !== '没有新来源');
    const err = rec.error || cons.error;
    panel.note(`AI 记录与整理完成${parts.length ? ` — ${parts.join('；')}` : ''}${err ? `（错误: ${err}）${quotaHint(err)}` : ''}`, err ? 'warn' : undefined);
    panel.refresh();
  });
  reg('aimemory.ai.capture', () => {
    if (!store.ready) {
      panel.note('请先打开一个工作区', 'warn');
      return;
    }
    const text = organizer.captureActiveEditor();
    panel.note(text, text.indexOf('没有') === 0 ? 'warn' : undefined);
  });

  // 多用户多终端 Git 同步：运行态不入库、记忆走字段级合并驱动，拉取后自动重读并刷新注入块
  if (store.ready && store.workspaceRoot) {
    const root = store.workspaceRoot;
    const cfg = vscode.workspace.getConfiguration('aimemory');
    try {
      const r = ensureGitSync({
        root,
        storageRel: store.storageFileRel,
        injectTargets: cfg.get<string[]>('injectTargets', ['AGENTS.md']),
        driverSrcDir: path.join(context.extensionPath, 'dist'),
        registerDriver: cfg.get<boolean>('gitMergeDriver', true),
      });
      if (r.changed.length || r.driver === 'registered') {
        out.appendLine(`[git-sync] 规则 ${r.changed.join('、') || '无变化'}，合并驱动 ${r.driver}`);
      }
    } catch (err) {
      out.appendLine(`[git-sync] 初始化失败: ${String(err)}`);
    }
    if (store.healed) out.appendLine(`[git-sync] 已按字段合并修复 ${store.healed} 个带冲突标记的记忆文件`);
    try {
      const notes = installMemoryMcp({
        root,
        distDir: path.join(context.extensionPath, 'dist'),
        storageRel: store.storageFileRel,
        enabled: cfg.get<boolean>('mcp', true),
      });
      if (notes.length) out.appendLine(`[mcp] ${notes.join('；')}`);
    } catch (err) {
      out.appendLine(`[mcp] 注册失败: ${String(err)}`);
    }
    let reloadTimer: ReturnType<typeof setTimeout> | undefined;
    const watcher = vscode.workspace.createFileSystemWatcher(
      new vscode.RelativePattern(root, `${store.storageFileRel}/*.json`)
    );
    const onDisk = (uri: vscode.Uri) => {
      if (reloadTimer) clearTimeout(reloadTimer);
      const file = uri.fsPath;
      reloadTimer = setTimeout(() => {
        reloadTimer = undefined;
        if (!store.reloadOne(file)) return;
        if (store.healed) out.appendLine(`[git-sync] 已按字段合并修复 ${store.healed} 个带冲突标记的记忆文件`);
        panel.refresh();
        if (vscode.workspace.getConfiguration('aimemory').get<boolean>('autoInject', true)) {
          void generateInject(store, { silent: true });
        }
      }, 1500);
    };
    watcher.onDidCreate(onDisk);
    watcher.onDidChange(onDisk);
    watcher.onDidDelete(onDisk);
    context.subscriptions.push(watcher, { dispose: () => reloadTimer && clearTimeout(reloadTimer) });
  }

  // 安装即记住当前 Agent 对话，并把长记忆写进 AGENTS.md，助手开工就能用上项目规则
  if (store.ready) {
    const agentMemory = startAgentMemory(store, context, (line) => out.appendLine(line));
    const twin = startTwinRuntime(store, (line) => out.appendLine(line), (text) => panel.note(text));
    context.subscriptions.push(
      { dispose: () => agentMemory.stop() },
      { dispose: () => twin.stop() },
      vscode.workspace.onDidChangeWorkspaceFolders(() => {
        agentMemory.rebind();
        void twin.rebind();
      }),
      vscode.workspace.onDidChangeConfiguration((e) => {
        if (e.affectsConfiguration('aimemory')) {
          agentMemory.rebind();
          void twin.rebind();
        }
      })
    );
    reg('aimemory.twin.beat', () => twin.beatNow());
    reg('aimemory.commit.draft', () => twin.draftCommit());
    const later = setTimeout(() => {
      if (vscode.workspace.getConfiguration('aimemory').get<boolean>('autoInject', true)) {
        void generateInject(store, { silent: true });
      }
    }, 1200);
    context.subscriptions.push({ dispose: () => clearTimeout(later) });
  } else {
    const needWorkspace = () => {
      panel.note('请先打开一个工作区', 'warn');
    };
    reg('aimemory.twin.beat', needWorkspace);
    reg('aimemory.commit.draft', needWorkspace);
  }

  // 编辑器右键 / 命令面板带选中文本进入
  reg('aimemory.addSelection', () => {
    const editor = vscode.window.activeTextEditor;
    const sel = editor?.selection;
    const text = sel && !sel.isEmpty ? editor!.document.getText(sel) : undefined;
    const source = editor ? `${path.basename(editor.document.uri.fsPath)}:${sel?.start.line! + 1}` : undefined;
    panel.openTab('write', { content: text, source });
  });

  // 按 git 用户把 AI 工作和个人更新按小时写进 CHANGELOG.md / CHANGELOG+用户名.md
  if (store.workspaceRoot) {
    const changelog = startChangelogSync(store.workspaceRoot, (line) => out.appendLine(line));
    context.subscriptions.push({ dispose: () => changelog.stop() });
  }

  updateStatus();

  // npm run dev 留下的标记只在开发宿主里生效，激活后打开记忆面板供点击测试。
  const openForDev = takeDevPanelOpen(
    context.extensionPath,
    context.extensionMode === vscode.ExtensionMode.Development,
    process.env.AIMEMORY_DEV
  );
  if (openForDev) {
    const timer = setTimeout(() => panel.show(store), 500);
    context.subscriptions.push({ dispose: () => clearTimeout(timer) });
  }
}

async function resolveEntry(store: MemoryStore, nodeOrId: any) {
  if (!nodeOrId) return undefined;
  const id = typeof nodeOrId === 'string' ? nodeOrId : nodeOrId?.entry?.id ?? nodeOrId?.id;
  if (!id) return undefined;
  return store.entries.find((e) => e.id === id);
}

export function deactivate(): void {
  // 无常驻资源
}

/** 宿主语言模型工具。与 MCP 共用只读检索，失败不影响插件激活。 */
function registerMemoryTools(
  context: vscode.ExtensionContext,
  store: MemoryStore,
  out: vscode.OutputChannel
): void {
  try {
    const answer = (name: 'memory_context' | 'memory_search' | 'memory_get', input: Record<string, unknown>) => {
      if (!store.ready || !store.workspaceRoot) return '请先打开一个工作区。';
      return callTool(name, input, { root: store.workspaceRoot, storageRel: store.storageFileRel }).text;
    };
    context.subscriptions.push(
      vscode.lm.registerTool('youmengyu_memory_context', {
        prepareInvocation() {
          return { invocationMessage: '按任务取仓库记忆' };
        },
        invoke(options) {
          const text = answer('memory_context', (options.input || {}) as Record<string, unknown>);
          return new vscode.LanguageModelToolResult([new vscode.LanguageModelTextPart(text)]);
        },
      }),
      vscode.lm.registerTool('youmengyu_memory_search', {
        prepareInvocation() {
          return { invocationMessage: '检索仓库记忆' };
        },
        invoke(options) {
          const text = answer('memory_search', (options.input || {}) as Record<string, unknown>);
          return new vscode.LanguageModelToolResult([new vscode.LanguageModelTextPart(text)]);
        },
      }),
      vscode.lm.registerTool('youmengyu_memory_get', {
        prepareInvocation() {
          return { invocationMessage: '读取一条仓库记忆' };
        },
        invoke(options) {
          const text = answer('memory_get', (options.input || {}) as Record<string, unknown>);
          return new vscode.LanguageModelToolResult([new vscode.LanguageModelTextPart(text)]);
        },
      })
    );
  } catch (err) {
    out.appendLine(`[mcp] 语言模型工具未注册: ${String(err)}`);
  }
}
