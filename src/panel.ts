import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { listRecentCommits } from './add';
import { DEFAULT_SPACE, MemoryStore, SortMode, spaceLabel } from './store';
import { isExpired } from './clean';
import { MEMORY_TAGS, MemoryEntry, MemoryVersion, TAG_LABEL } from './types';
import { AI_SETTINGS_MSGS, AiSettingsController } from './ai/settings-panel';
import { buildFullContext, generateInject } from './inject';

type PanelTab = 'memory' | 'write' | 'more';
/** 旧标签名仍接受，统一折到三页里，避免已打开的视图或命令对不上。 */
type TabRequest = PanelTab | 'compose' | 'git' | 'profile' | 'io' | 'ai';

function asTab(v: unknown): PanelTab {
  const tab = String(v || '');
  if (tab === 'write' || tab === 'compose' || tab === 'git') return 'write';
  if (tab === 'more' || tab === 'profile' || tab === 'io' || tab === 'ai') return 'more';
  return 'memory';
}

/** Cursor 的活动栏 webview 经常是一块空白，编辑区面板才能看得见。 */
function isCursorHost(): boolean {
  return /cursor/i.test(vscode.env.appName || '');
}

interface PanelState {
  query: string;
  tag: string;
  space: string;
  sort: SortMode;
  archived: boolean;
}

const DEFAULT_STATE: PanelState = {
  query: '',
  tag: '',
  space: '',
  sort: 'relevance',
  archived: false,
};

const SORT_ITEMS: Array<{ value: SortMode; label: string }> = [
  { value: 'relevance', label: '相关度' },
  { value: 'recent', label: '最近更新' },
  { value: 'importance', label: '重要性' },
  { value: 'uses', label: '命中次数' },
];

/** 列表分页：每页条数。不用虚拟长列表，避免打包后绝对定位行把点击挡住 */
const PAGE_SIZE = 10;
/** 首屏 HTML 与分页一致，安装后第一眼就是当前页 */
const FIRST_PAINT = PAGE_SIZE;

function panelFilterKey(state: PanelState): string {
  return [state.query, state.tag, state.space, state.sort, state.archived ? '1' : '0'].join('\u0001');
}

function clampPage(page: number, total: number): number {
  const count = Math.max(1, Math.ceil(Math.max(0, total) / PAGE_SIZE) || 1);
  if (!Number.isFinite(page) || page < 1) return 1;
  return Math.min(count, Math.floor(page));
}
/** 打开面板后等侧栏视图解析的时长，超时就在编辑区打开 */
const VIEW_RESOLVE_MS = 800;

/** 面板按钮白名单。只处理这些动作，不把任意字符串交给命令系统。 */
const ACTION_COMMANDS: Record<string, string> = {
  add: 'compose',
  inject: 'inject',
  copyAll: 'copy',
  refresh: 'refresh',
  aiOrganize: 'organize',
  aiSettings: 'ai',
};

const ICONS: Record<string, string> = {
  plus: '<path d="M8 3.4v9.2M3.4 8h9.2"/>',
  search: '<circle cx="7" cy="7" r="4.2"/><path d="M10.3 10.3L14 14"/>',
  pin: '<path d="M5.6 2.5h4.8l.6 3.2 1.6 1.7H3.4l1.6-1.7z"/><path d="M8 7.4v5.3"/>',
  edit: '<path d="M11.4 2.3l2.3 2.3L5.5 12.8 2.3 13.7l.9-3.2z"/>',
  trash: '<path d="M2.8 4.4h10.4M6.2 4.4V2.7h3.6v1.7M4.5 4.4l.7 9h5.6l.7-9"/>',
  archive: '<path d="M2.4 5.6h11.2v7.8H2.4zM2 2.8h12v2.6H2zM6.4 8.6h3.2"/>',
  copy: '<rect x="5.6" y="2.6" width="7.8" height="7.8" rx="1.4"/><path d="M10.4 13.4H4.5A1.5 1.5 0 0 1 3 11.9V6"/>',
  close: '<path d="M4 4l8 8M12 4l-8 8"/>',
  star: '<path d="M8 2.4l1.7 3.6 4 .5-2.9 2.7.7 4-3.5-2-3.5 2 .7-4L2.3 6.5l4-.5z"/>',
  layers: '<path d="M8 2.6l5.8 2.9L8 8.4 2.2 5.5zM2.2 8.5L8 11.4l5.8-2.9"/>',
  clock: '<circle cx="8" cy="8" r="5.6"/><path d="M8 4.9V8l2.3 1.4"/>',
  refresh: '<path d="M13.2 8a5.2 5.2 0 1 1-1.7-3.9M13.2 2.8v3.1H10"/>',
  sparkle: '<path d="M8 1.2l1 3.8L13 6.2 9 7.4 8 11.2 7 7.4 3 6.2l4-1.2zM12.2 9.4l.4 1.5 1.5.4-1.5.4-.4 1.5-.4-1.5-1.5-.4 1.5-.4z"/>',
  gear: '<circle cx="8" cy="8" r="2.1"/><path d="M8 1.7v1.7M8 12.6v1.7M1.7 8h1.7M12.6 8h1.7M3.5 3.5l1.2 1.2M11.3 11.3l1.2 1.2M12.5 3.5l-1.2 1.2M4.7 11.3l-1.2 1.2"/>',
  book: '<path d="M2.6 3.2h4.2a1.6 1.6 0 0 1 1.6 1.6v8.4a1.4 1.4 0 0 0-1.4-1.4H2.6zM13.4 3.2H9.2a1.6 1.6 0 0 0-1.6 1.6v8.4a1.4 1.4 0 0 1 1.4-1.4h4.4z"/>',
  broom: '<path d="M12.2 2.4l1.4 1.4-4.2 4.2M9.9 5.1l1 1-5.6 5.6c-1 1-2.6 1.6-4 1.6 0-1.4.6-3 1.6-4z"/>',
  check: '<path d="M3 8.6l3.2 3.2L13 5"/>',
  db: '<ellipse cx="8" cy="3.6" rx="5.4" ry="1.8"/><path d="M2.6 3.6v8.8c0 1 2.4 1.8 5.4 1.8s5.4-.8 5.4-1.8V3.6M2.6 8c0 1 2.4 1.8 5.4 1.8s5.4-.8 5.4-1.8"/>',
};

function icon(name: string, cls = ''): string {
  return `<svg class="ic${cls ? ` ${cls}` : ''}" viewBox="0 0 16 16" aria-hidden="true">${ICONS[name] || ''}</svg>`;
}

/** 面板标题：游梦鱼·长记忆·仓库名。没有仓库名时只留品牌。 */
function panelHeading(repoName: string): string {
  return repoName ? `游梦鱼·长记忆·${repoName}` : '游梦鱼·长记忆';
}

function esc(s: unknown): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function timeAgo(iso?: string): string {
  if (!iso) return '';
  const t = new Date(iso).getTime();
  if (!Number.isFinite(t)) return '';
  const diff = Date.now() - t;
  if (diff < 60000) return '刚刚';
  if (diff < 3600000) return `${Math.floor(diff / 60000)} 分钟前`;
  if (diff < 86400000) return `${Math.floor(diff / 3600000)} 小时前`;
  if (diff < 30 * 86400000) return `${Math.floor(diff / 86400000)} 天前`;
  return iso.slice(0, 10);
}

const TAG_KEY_BY_LABEL: Record<string, string> = Object.fromEntries(
  Object.entries(TAG_LABEL).map(([id, label]) => [label, id])
);

/** 标签色点：按语义给类名，没登记的走 other */
function tagClass(tag: string): string {
  const id = (MEMORY_TAGS as readonly string[]).includes(tag) ? tag : TAG_KEY_BY_LABEL[tag] || 'other';
  return `tag t-${id}`;
}

/** 重要性徽标：P5/P4 给一点颜色，其余保持安静 */
function impBadge(importance: number): string {
  const p = Math.max(1, Math.min(5, importance || 3));
  return `<span class="imp i${p}" title="重要性 P${p}">P${p}</span>`;
}

function tagsHtml(entry: MemoryEntry, limit = 3): string {
  const tags = entry.tags?.length ? entry.tags : ['other'];
  return tags
    .slice(0, limit)
    .map((t) => `<span class="${tagClass(t)}">${esc(TAG_LABEL[t] || t)}</span>`)
    .join('');
}

function sanitizeState(raw: unknown): PanelState {
  const s = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const sort = SORT_ITEMS.some((i) => i.value === s.sort) ? (s.sort as SortMode) : 'relevance';
  const tag =
    typeof s.tag === 'string' && (MEMORY_TAGS as readonly string[]).includes(s.tag) ? s.tag : '';
  return {
    query: typeof s.query === 'string' ? s.query : '',
    tag,
    space: typeof s.space === 'string' ? s.space : '',
    sort,
    archived: Boolean(s.archived),
  };
}

/** 推给前端虚拟列表的轻量行数据（短键名，百万条目分页下也省内存） */
interface RowData {
  id: string;
  t: string;
  c: string;
  g: string[];
  p: number;
  pin: boolean;
  ar: boolean;
  ex: boolean;
  s: string;
  u: number;
  d: string;
}

function toRow(e: MemoryEntry): RowData {
  const tags = e.tags?.length ? e.tags : ['other'];
  return {
    id: e.id,
    t: e.title,
    c: e.content.length > 200 ? `${e.content.slice(0, 200)}…` : e.content,
    g: tags.slice(0, 3).map((t) => TAG_LABEL[t] || t),
    p: e.importance,
    pin: Boolean(e.pinned),
    ar: Boolean(e.archived),
    ex: isExpired(e),
    s: spaceLabel(e.space),
    u: e.uses,
    d: timeAgo(e.updatedAt),
  };
}

export class MemoryPanel implements vscode.WebviewViewProvider {
  static readonly viewId = 'aimemory.panel';

  private readonly context: vscode.ExtensionContext;
  private store: MemoryStore | undefined;
  private view: vscode.WebviewView | undefined;
  /** Cursor 里侧栏 webview 不绘制时，同一份页面开在编辑区 */
  private editor: vscode.WebviewPanel | undefined;
  private painted = new WeakSet<vscode.Webview>();
  private state: PanelState = { ...DEFAULT_STATE };
  /** 当前已渲染的仓库根（用于切换工作区时重绘） */
  private renderedRoot: string | undefined;
  /** 抽屉里正在展示的条目（用于原地刷新） */
  private openId: string | undefined;
  /** 视图还没就绪时先记下来，等 webview 首帧请求再推送 */
  private pendingDetail: string | undefined;
  /** 当前筛选结果的全量 id（虚拟列表分页 + 「全选结果」批量删除的数据源） */
  private resultIds: string[] = [];
  /** 每次推送结果 +1，前端用它丢掉过期回包 */
  private viewEpoch = 0;
  /** 列表页码，从 1 开始。筛选一变就回到第 1 页 */
  private page = 1;
  /** 当前标签页。全部页面都在这个侧边栏视图里切换 */
  private tab: PanelTab = 'memory';
  /** AI 服务设置控制器（extension.ts 装配后经 attachAi 注入） */
  private ai?: AiSettingsController;
  /** 整理由 extension 装配，避免面板去弹系统窗口 */
  private extra: {
    organize?: () => Promise<string>;
  } = {};
  private composePreset: { content: string; source: string } = { content: '', source: '' };
  /** 同一筛选下的结果缓存。翻页只切当前页，不再把全库重扫一遍 */
  private filteredEntries: MemoryEntry[] | null = null;
  /** 缓存对应的「条数 + 筛选」。只按条数会把上一次的搜索结果原样返回 */
  private filterSig = '';
  /** 后到的旧搜索请求丢掉，避免侧栏和编辑区各发一次空查询把刚输入的词盖掉 */
  private lastQueryAt = 0;
  private confirms = new Map<string, (ok: boolean) => void>();
  private pendingNote: { text: string; kind?: 'warn' } | undefined;
  private pendingFocus = false;

  constructor(context: vscode.ExtensionContext, store: MemoryStore) {
    this.context = context;
    this.store = store;
  }

  /** 注入 AI 服务设置控制器（引擎在面板之后创建，故后置装配） */
  attachAi(ai: AiSettingsController): void {
    this.ai = ai;
    const primary = this.primaryWebview();
    if (primary) ai.setView(primary);
  }

  bindExtra(extra: { organize?: () => Promise<string> }): void {
    this.extra = extra;
  }

  /** 打开「更多」里的 AI 服务设置。已经开着就只切页并推状态，避免整页重绘把设置请求丢掉 */
  showAiSettings(): void {
    this.tab = 'more';
    if (!this.alive()) void this.reveal();
    if (!this.alive()) return;
    this.post({ type: 'tabState', tab: 'more' });
    void this.afterTab('more');
  }

  /** 切到插件内的某个标签。视图还没创建时记下 tab，首帧 HTML 直接落在这一页 */
  openTab(tab: TabRequest, preset?: { content?: string; source?: string }): void {
    this.tab = asTab(tab);
    if (preset) this.composePreset = { content: preset.content || '', source: preset.source || '' };
    void this.reveal();
    if (!this.alive()) return;
    this.post({ type: 'tabState', tab: this.tab });
    void this.afterTab(this.tab);
  }

  focusSearch(): void {
    this.pendingFocus = true;
    this.tab = 'memory';
    if (!this.alive()) void this.reveal();
    if (!this.alive()) return;
    this.post({ type: 'tabState', tab: 'memory' });
    this.flushFocus();
  }

  note(text: string, kind?: 'warn'): void {
    if (this.alive()) this.toast(text, kind);
    else {
      this.pendingNote = { text, kind };
      void this.reveal();
    }
  }

  openEditor(id: string): void {
    this.openTab('memory');
    this.postEditor(id);
  }

  async removeWithConfirm(id: string): Promise<void> {
    const entry = this.store?.entries.find((e) => e.id === id);
    if (!entry) return;
    this.openTab('memory');
    if (!(await this.askConfirm(`删除记忆「${entry.title}」？删除后不可恢复。`, '删除'))) return;
    this.store?.remove(id);
    this.toast('已删除');
    this.push();
  }

  async injectNow(): Promise<void> {
    const store = this.store;
    if (!store?.workspaceRoot) {
      this.note('请先打开一个工作区', 'warn');
      return;
    }
    await generateInject(store, { silent: true });
    this.note('已生成注入块');
  }

  async copyAll(): Promise<void> {
    const store = this.store;
    if (!store?.ready) {
      this.note('请先打开一个工作区', 'warn');
      return;
    }
    await vscode.env.clipboard.writeText(buildFullContext(store));
    this.note('已复制全部上下文');
  }

  /** 打开记忆面板。Cursor 同时在编辑区打开同一页面，侧栏画不出来时仍能使用。 */
  show(store: MemoryStore, entryId?: string): void {
    this.store = store;
    this.pendingDetail = entryId;
    if (entryId) this.tab = 'memory';
    void this.reveal();
    if (!store.workspaceRoot) {
      this.render();
      return;
    }
    if (this.alive() && entryId && this.tab === 'memory') {
      this.post({ type: 'tabState', tab: 'memory' });
    }
    if (this.alive() && this.renderedRoot === store.workspaceRoot) {
      this.push();
      if (this.pendingDetail) {
        const pending = this.pendingDetail;
        this.pendingDetail = undefined;
        this.postDetail(pending);
      }
    } else {
      this.render();
    }
  }

  /** 工作区绑定变化后，若当前是占位页则换成正式面板 */
  notifyStoreChanged(): void {
    const root = this.store?.workspaceRoot;
    if (this.alive() && root && this.renderedRoot !== root) this.render();
  }

  /** 记忆数据变化（新增 / 提炼 / 导入 / 外部命令）后刷新视图内容 */
  refresh(): void {
    if (this.alive()) this.push();
  }

  resolveWebviewView(view: vscode.WebviewView): void {
    this.view = view;
    view.webview.options = {
      enableScripts: true,
      localResourceRoots: [this.context.extensionUri],
    };
    view.webview.onDidReceiveMessage((msg) => void this.handleMessage(msg, view.webview));
    this.ai?.setView(view.webview);
    this.ensureCursorEditor();
    const primary = this.primaryWebview();
    if (primary) this.ai?.setView(primary);
    view.onDidChangeVisibility(() => {
      if (!view.visible) return;
      this.painted.delete(view.webview);
      this.renderedRoot = undefined;
      this.render();
    });
    view.onDidDispose(() => {
      this.painted.delete(view.webview);
      this.ai?.unwatch(view.webview);
      this.view = undefined;
      this.openId = undefined;
      this.renderedRoot = undefined;
      this.filteredEntries = null;
      this.filterSig = '';
    });
    this.render();
    // Cursor 会丢掉 resolve 同一拍里设置的 html，下一拍再画一次。
    setTimeout(() => {
      this.painted.delete(view.webview);
      if (this.editor) this.painted.delete(this.editor.webview);
      this.renderedRoot = undefined;
      this.render();
    }, 0);
    void this.afterTab(this.tab);
    if (this.pendingNote) {
      const note = this.pendingNote;
      this.pendingNote = undefined;
      this.toast(note.text, note.kind);
    }
    this.flushFocus();
  }

  private flushFocus(): void {
    if (!this.pendingFocus || !this.alive()) return;
    this.pendingFocus = false;
    this.post({ type: 'focusSearch' });
  }

  private heading(): string {
    const root = this.store?.workspaceRoot;
    return panelHeading(root ? path.basename(root) : '');
  }

  private applyTitle(): void {
    const title = this.heading();
    if (this.view) this.view.title = title;
    if (this.editor) this.editor.title = title;
  }

  private surfaces(): vscode.Webview[] {
    const list: vscode.Webview[] = [];
    if (this.view) list.push(this.view.webview);
    if (this.editor) list.push(this.editor.webview);
    return list;
  }

  private alive(): boolean {
    return Boolean(this.view || this.editor);
  }

  private primaryWebview(): vscode.Webview | undefined {
    return this.editor?.webview || this.view?.webview;
  }

  private post(message: unknown): void {
    for (const webview of this.surfaces()) void webview.postMessage(message);
  }

  /** Cursor 侧栏 webview 不绘制。点开插件时在编辑区放同一页面，方便看见。 */
  private ensureCursorEditor(): void {
    if (isCursorHost()) this.ensureEditor();
  }

  /** 在编辑区打开同一页面。侧栏画不出来的宿主或工作区都走这里。 */
  private ensureEditor(): void {
    if (this.editor) {
      this.editor.reveal(vscode.ViewColumn.Active);
      return;
    }
    const panel = vscode.window.createWebviewPanel(
      'aimemory.editor',
      this.heading(),
      vscode.ViewColumn.Active,
      { enableScripts: true, localResourceRoots: [this.context.extensionUri] }
    );
    this.editor = panel;
    panel.webview.onDidReceiveMessage((msg) => void this.handleMessage(msg, panel.webview));
    this.ai?.setView(panel.webview);
    panel.onDidDispose(() => {
      this.painted.delete(panel.webview);
      this.ai?.unwatch(panel.webview);
      if (this.editor === panel) this.editor = undefined;
    });
    const primary = this.primaryWebview();
    if (primary) this.ai?.setView(primary);
    this.renderedRoot = undefined;
  }

  /**
   * 把插件栏展开并切到记忆视图。
   * Cursor 不先 focus 主侧边栏：那一步会切回 Agent 栏，记忆页又变成空白。
   * 编辑区面板同时打开，侧栏画不出来时仍能使用。
   */
  private async reveal(): Promise<void> {
    this.ensureCursorEditor();
    if (!isCursorHost()) {
      try {
        await vscode.commands.executeCommand('workbench.action.focusSideBar');
      } catch {
        /* 宿主没有侧边栏命令时继续走容器命令 */
      }
    }
    try {
      await vscode.commands.executeCommand('workbench.view.extension.aimemory');
    } catch {
      /* 部分宿主没有这条容器命令 */
    }
    try {
      await vscode.commands.executeCommand(`${MemoryPanel.viewId}.focus`);
    } catch {
      /* 视图尚未注册完成时忽略 */
    }
    // 工作区里残留的视图布局会让宿主不再解析侧栏视图（容器点开一片空白），这时改在编辑区打开。
    const fallback = !this.editor && !(await this.waitForView(VIEW_RESOLVE_MS));
    if (fallback) this.ensureEditor();
    if (this.editor) this.render();
    if (fallback) this.afterOpen();
  }

  /** 只开了编辑区页面时，补上侧栏解析时会做的标签数据、提示和聚焦 */
  private afterOpen(): void {
    void this.afterTab(this.tab);
    if (this.pendingNote) {
      const note = this.pendingNote;
      this.pendingNote = undefined;
      this.toast(note.text, note.kind);
    }
    this.flushFocus();
  }

  /** 等侧栏视图被宿主解析并可见，超时返回 false */
  private async waitForView(ms: number): Promise<boolean> {
    const until = Date.now() + ms;
    while (Date.now() < until) {
      if (this.view?.visible) return true;
      await new Promise((r) => setTimeout(r, 50));
    }
    return Boolean(this.view?.visible);
  }

  private async afterTab(tab: PanelTab): Promise<void> {
    if (tab === 'more') await this.ai?.push();
    if (tab === 'write') {
      this.postGit();
      this.post({ type: 'compose', ...this.composePreset });
    }
  }

  /** 同一仓库只渲染一次，切换仓库或首次展示时才重绘。侧栏和编辑区各画一份。 */
  private render(): void {
    const store = this.store;
    const surfaces = this.surfaces();
    if (!surfaces.length) return;
    this.applyTitle();
    const root = store?.workspaceRoot;
    try {
      if (!root) {
        for (const webview of surfaces) webview.html = renderPlaceholder();
        this.renderedRoot = undefined;
        return;
      }
      const pending = surfaces.filter((webview) => !this.painted.has(webview) || this.renderedRoot !== root);
      if (!pending.length) return;
      if (root && this.renderedRoot && this.renderedRoot !== root) this.page = 1;
      const matched = this.searchAll();
      this.resultIds = matched.map((e) => e.id);
      this.page = clampPage(this.page, matched.length);
      for (const webview of pending) {
        webview.html = renderHtml(
          webview,
          store!,
          this.state,
          this.context,
          this.tab,
          this.composePreset,
          matched,
          this.page
        );
        this.painted.add(webview);
      }
      this.renderedRoot = root;
    } catch (err) {
      this.renderedRoot = undefined;
      for (const webview of surfaces) {
        this.painted.delete(webview);
        webview.html = renderBoom(err);
      }
    }
  }

  private toast(text: string, kind?: 'warn'): void {
    this.post({ type: 'toast', text, kind });
  }

  private filteredCount = -1;

  private searchAll(): MemoryEntry[] {
    const state = this.state;
    const n = this.store!.entries.length;
    const sig = `${n}\u0001${panelFilterKey(state)}`;
    if (this.filteredEntries && this.filterSig === sig) return this.filteredEntries;
    this.filterSig = sig;
    this.filteredCount = n;
    this.filteredEntries = this.store!.search(state.query, {
      tag: state.tag || undefined,
      space: state.space || undefined,
      sort: state.sort,
      includeArchived: state.archived,
      limit: Number.POSITIVE_INFINITY,
    });
    return this.filteredEntries;
  }

  private push(sentAt = 0): void {
    this.filteredEntries = null;
    this.filterSig = '';
    const store = this.store;
    if (!this.alive() || !store?.workspaceRoot) return;
    const state = this.state;
    const entries = this.searchAll();
    this.resultIds = entries.map((e) => e.id);
    this.page = clampPage(this.page, entries.length);
    this.viewEpoch += 1;
    const filtered = Boolean(state.query || state.tag || state.space);
    const emptyKind = entries.length ? '' : store.entries.length ? (filtered ? 'filter' : 'view') : 'none';
    const start = (this.page - 1) * PAGE_SIZE;
    this.post({
      type: 'results',
      epoch: this.viewEpoch,
      sentAt,
      state,
      emptyKind,
      statsHtml: renderStats(store),
      chipsHtml: renderChips(store, state),
      spacesHtml: renderSpaceOptions(store, state),
      profileHtml: renderProfile(store),
      rows: entries.slice(start, start + PAGE_SIZE).map(toRow),
      total: entries.length,
      page: this.page,
      pageSize: PAGE_SIZE,
    });
  }

  private postEditor(id: string): void {
    const store = this.store;
    if (!store || !this.alive()) return;
    const entry = store.entries.find((e) => e.id === id);
    if (!entry) {
      this.toast('这条记忆已经不在列表里', 'warn');
      return;
    }
    this.openId = id;
    this.post({ type: 'editor', html: renderEditor(store, entry) });
  }

  private postDetail(id: string): void {
    const store = this.store;
    if (!store || !this.alive()) return;
    const entry = store.entries.find((e) => e.id === id);
    if (!entry) {
      this.toast('这条记忆已经不在列表里', 'warn');
      return;
    }
    this.openId = id;
    this.post({ type: 'detail', html: renderDetail(store, entry) });
  }

  /** 计算清理目标 id（all = 当前筛选结果全量，except 是全选后取消的几条；否则用前端传来的选中 id） */
  private resolveBatchIds(all: boolean, ids: string[], except: string[] = []): string[] {
    if (all) {
      if (!except.length) return [...this.resultIds];
      const skip = new Set(except);
      return this.resultIds.filter((id) => !skip.has(id));
    }
    const have = new Set(this.store?.entries.map((e) => e.id) || []);
    return ids.filter((id) => have.has(id));
  }

  private async askConfirm(text: string, okLabel = '确认'): Promise<boolean> {
    if (!this.alive()) await this.reveal();
    if (!this.alive()) return false;
    const token = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    return new Promise((resolve) => {
      const done = (ok: boolean) => {
        if (!this.confirms.has(token)) return;
        this.confirms.delete(token);
        resolve(ok);
      };
      this.confirms.set(token, done);
      this.post({ type: 'confirm', token, text, okLabel });
      setTimeout(() => done(false), 120000);
    });
  }

  private postGit(): void {
    const root = this.store?.workspaceRoot;
    if (!root || !this.alive()) return;
    try {
      const commits = listRecentCommits(root);
      this.post({ type: 'gitList', commits });
    } catch {
      this.post({ type: 'gitList', commits: [], error: '当前目录不是 Git 仓库' });
    }
  }

  private async createFrom(raw: unknown): Promise<void> {
    const store = this.store;
    if (!store?.workspaceRoot) return;
    const patch = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
    const content = String(patch.content || '');
    const title = String(patch.title || '').trim() || content.trim().split('\n')[0].slice(0, 60);
    if (!title || !content.trim()) {
      this.toast('标题与正文不能为空', 'warn');
      return;
    }
    const tags = Array.isArray(patch.tags) && patch.tags.length ? patch.tags.map(String) : ['other'];
    const r = store.add({
      title: title.slice(0, 200),
      content,
      tags,
      importance: Number(patch.importance) || 3,
      source: patch.source ? String(patch.source) : undefined,
      space: String(patch.space || DEFAULT_SPACE),
    });
    this.toast(r.merged ? `已合并更新「${r.entry.title}」` : `已保存「${r.entry.title}」`);
    this.tab = 'memory';
    this.post({ type: 'tabState', tab: 'memory' });
    this.push();
    if (vscode.workspace.getConfiguration('aimemory').get<boolean>('autoInject', true)) {
      void generateInject(store, { silent: true });
    }
  }

  private importGit(hashes: string[], space: string): void {
    const root = this.store?.workspaceRoot;
    if (!root || !this.store) return;
    let commits: Array<{ hash: string; date: string; subject: string }> = [];
    try {
      commits = listRecentCommits(root);
    } catch {
      this.toast('当前目录不是 Git 仓库', 'warn');
      return;
    }
    const want = new Set(hashes);
    let n = 0;
    for (const c of commits) {
      if (!want.has(c.hash)) continue;
      this.store.add({
        title: c.subject.slice(0, 200),
        content: `${c.subject}\n\n来源 git ${c.hash} (${c.date})`,
        tags: ['lesson'],
        importance: 3,
        source: `git ${c.hash} (${c.date})`,
        space: space || DEFAULT_SPACE,
      });
      n += 1;
    }
    if (!n) {
      this.toast('先勾选要提炼的提交', 'warn');
      return;
    }
    this.toast(`已提炼 ${n} 条提交`);
    this.tab = 'memory';
    this.post({ type: 'tabState', tab: 'memory' });
    this.push();
  }

  private async exportJson(writeFile: boolean): Promise<void> {
    const store = this.store;
    if (!store?.workspaceRoot) return;
    const text = store.toJSONString();
    if (writeFile) {
      const file = path.join(store.workspaceRoot, '.youmengyu', 'runs', 'aimemory-export.json');
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, text, 'utf8');
      this.toast('已写入 .youmengyu/runs/aimemory-export.json');
    } else {
      await vscode.env.clipboard.writeText(text);
      this.toast('JSON 已复制');
    }
    this.post({ type: 'ioText', text });
  }

  private importJsonText(text: string): void {
    if (!this.store?.workspaceRoot) return;
    try {
      const n = this.store.importJson(text);
      this.toast(`导入完成，新增 ${n} 条`);
      this.tab = 'memory';
      this.post({ type: 'tabState', tab: 'memory' });
      this.push();
    } catch (err) {
      this.toast(`导入失败 ${String(err)}`, 'warn');
    }
  }

  private importPlain(title: string, content: string, space: string): void {
    const body = content.trim();
    if (!this.store?.workspaceRoot || !body) {
      this.toast('正文不能为空', 'warn');
      return;
    }
    const name = title.trim() || body.split('\n')[0].replace(/^#+\s*/, '').slice(0, 60);
    this.store.add({ title: name, content: body, tags: ['fact'], space: space || DEFAULT_SPACE });
    this.toast('已从正文导入');
    this.tab = 'memory';
    this.post({ type: 'tabState', tab: 'memory' });
    this.push();
  }

  private async runLocalAction(actionKey: string): Promise<void> {
    if (!ACTION_COMMANDS[actionKey]) return;
    switch (actionKey) {
      case 'add':
        this.openTab('write');
        return;
      case 'inject':
        await this.injectNow();
        return;
      case 'copyAll':
        await this.copyAll();
        return;
      case 'refresh':
        this.store?.bindWorkspace();
        this.renderedRoot = undefined;
        this.render();
        this.push();
        this.toast('已刷新工作区绑定');
        return;
      case 'aiSettings':
        this.showAiSettings();
        return;
      case 'aiOrganize': {
        if (!this.extra.organize) {
          this.toast('AI 整理还没准备好', 'warn');
          return;
        }
        this.toast('正在整理…');
        this.toast(await this.extra.organize());
        this.push();
        return;
      }
      default:
        break;
    }
  }

  private async confirmBulk(label: string, count: number): Promise<boolean> {
    return this.askConfirm(
      `确认删除${label} ${count} 条记忆？删除后不可恢复。可以先到「导入」页复制 JSON 备份。`,
      '删除'
    );
  }

  private async handleMessage(msg: any, from?: vscode.Webview): Promise<void> {
    const webview = from || this.primaryWebview();
    if (!webview) return;
    const type = String(msg?.type || '');
    // AI 服务设置消息：转发给设置控制器（设置不依赖当前工作区）。回给发出消息的那一块页面。
    if (AI_SETTINGS_MSGS.includes(type)) {
      void this.ai?.handle(msg, webview);
      return;
    }
    if (type === 'confirmAnswer') {
      this.confirms.get(String(msg.token || ''))?.(Boolean(msg.ok));
      return;
    }
    if (type === 'tab') {
      this.tab = asTab(msg.tab);
      await this.afterTab(this.tab);
      return;
    }
    const store = this.store;
    if (!store?.workspaceRoot) return;
    const id = String(msg?.id || '');
    switch (type) {
      case 'query': {
        const sent = Number(msg.sentAt) || 0;
        if (sent && sent < this.lastQueryAt) break;
        if (sent) this.lastQueryAt = sent;
        const next = sanitizeState(msg.state);
        if (panelFilterKey(next) !== panelFilterKey(this.state)) this.page = 1;
        this.state = next;
        this.push(sent);
        if (this.pendingDetail) {
          const pending = this.pendingDetail;
          this.pendingDetail = undefined;
          this.postDetail(pending);
        }
        break;
      }
      case 'closed':
        this.openId = undefined;
        break;
      case 'edit':
        this.postEditor(id);
        break;
      case 'detail':
        this.postDetail(id);
        break;
      case 'page': {
        const total = this.searchAll().length;
        this.page = clampPage(Number(msg.page) || 1, total);
        this.push();
        break;
      }
      case 'copy': {
        const entry = store.entries.find((e) => e.id === id);
        if (!entry) break;
        await vscode.env.clipboard.writeText(`${entry.title}\n${entry.content}`);
        this.toast('已复制到剪贴板');
        break;
      }
      case 'pin': {
        const entry = store.entries.find((e) => e.id === id);
        if (!entry) {
          this.toast('这条记忆已经不在列表里', 'warn');
          break;
        }
        const nextPinned = !entry.pinned;
        store.update(entry.id, { pinned: nextPinned });
        this.toast(nextPinned ? '已置顶，进入仓库画像' : '已取消置顶');
        this.push();
        if (this.openId === id) this.postDetail(id);
        break;
      }
      case 'archive': {
        const entry = store.entries.find((e) => e.id === id);
        if (!entry) break;
        const nextArchived = !entry.archived;
        store.archive(entry.id, nextArchived);
        this.toast(nextArchived ? '已归档，可在「显示已归档」里找回' : '已恢复');
        this.push();
        if (this.openId === id) this.postDetail(id);
        break;
      }
      case 'delete': {
        const entry = store.entries.find((e) => e.id === id);
        if (!entry) break;
        if (!(await this.askConfirm(`删除记忆「${entry.title}」？删除后不可恢复。`, '删除'))) break;
        store.remove(entry.id);
        if (this.openId === id) {
          this.openId = undefined;
          this.post({ type: 'close' });
        }
        this.toast('已删除');
        this.push();
        break;
      }
      case 'batchDelete': {
        const ids = this.resolveBatchIds(
          Boolean(msg.all),
          Array.isArray(msg.ids) ? msg.ids.map(String) : [],
          Array.isArray(msg.except) ? msg.except.map(String) : []
        );
        if (!ids.length) {
          this.toast('没有可删除的条目', 'warn');
          break;
        }
        if (!(await this.confirmBulk('', ids.length))) break;
        const n = store.removeMany(ids);
        this.post({ type: 'deleted', count: n });
        this.toast(`已批量删除 ${n} 条`);
        this.push();
        break;
      }
      case 'scan': {
        const report = store.analyzeIssues();
        this.post({ type: 'scanReport', html: renderCleanupDrawer(report) });
        break;
      }
      case 'cleanup': {
        const kinds: string[] = Array.isArray(msg.kinds) ? msg.kinds.map(String) : [];
        const report = store.analyzeIssues();
        const idLists: Record<string, string[]> = {
          duplicate: report.duplicateIds,
          invalid: report.invalid.map((e) => e.id),
          meaningless: report.meaningless.map((e) => e.id),
          expired: report.expired.map((e) => e.id),
        };
        const ids = [...new Set(kinds.flatMap((k) => idLists[k] || []))];
        if (!ids.length) {
          this.toast('没有可清理的数据', 'warn');
          break;
        }
        if (!(await this.confirmBulk('问题数据', ids.length))) break;
        const n = store.removeMany(ids);
        this.post({ type: 'deleted', count: n });
        this.toast(`一键整理完成：清理 ${n} 条`);
        this.push();
        break;
      }
      case 'rollback': {
        const entry = store.entries.find((e) => e.id === id);
        const version = entry?.versions?.[Number(msg.index) || 0];
        if (!entry || !version) break;
        if (!(await this.askConfirm(
          `回滚「${entry.title}」到 ${(version.updatedAt || '').slice(0, 10)} 的版本？当前内容会留入版本历史。`,
          '回滚'
        ))) break;
        store.update(entry.id, {
          title: version.title,
          content: version.content,
          tags: version.tags,
          importance: version.importance,
        });
        this.toast('已回滚到该版本');
        this.push();
        this.postDetail(entry.id);
        break;
      }
      case 'update': {
        const patch = msg.patch && typeof msg.patch === 'object' ? msg.patch : {};
        const entry = store.update(id, {
          title: String(patch.title ?? '').slice(0, 200),
          content: String(patch.content ?? ''),
          importance: Number(patch.importance) || 3,
          pinned: Boolean(patch.pinned),
          tags: Array.isArray(patch.tags) && patch.tags.length ? patch.tags.map(String) : ['other'],
          space: String(patch.space || DEFAULT_SPACE),
          expiresAt: patch.expiresAt ? String(patch.expiresAt) : undefined,
          metadata:
            patch.metadata && typeof patch.metadata === 'object' ? patch.metadata : undefined,
        });
        this.post({ type: 'close' });
        this.openId = undefined;
        if (entry) this.toast('已保存');
        this.push();
        break;
      }
      case 'create':
        await this.createFrom(msg.patch);
        break;
      case 'gitLoad':
        this.postGit();
        break;
      case 'gitImport':
        this.importGit(Array.isArray(msg.hashes) ? msg.hashes.map(String) : [], String(msg.space || ''));
        break;
      case 'exportCopy':
        await this.exportJson(false);
        break;
      case 'exportWrite':
        await this.exportJson(true);
        break;
      case 'importJson':
        this.importJsonText(String(msg.text || ''));
        break;
      case 'importText':
        this.importPlain(String(msg.title || ''), String(msg.content || ''), String(msg.space || ''));
        break;
      case 'action': {
        await this.runLocalAction(String(msg.action || ''));
        break;
      }
      default:
        break;
    }
  }
}

/* ---------------------------------- 片段渲染 ---------------------------------- */

function renderStats(store: MemoryStore): string {
  const s = store.stats();
  return `${s.total} 条 · ${s.pinned} 条会注入`;
}

function renderChips(store: MemoryStore, state: PanelState): string {
  const counts = store.tagCounts({ includeArchived: state.archived, space: state.space || undefined });
  let total = 0;
  for (const n of counts.values()) total += n;
  const parts = [`<button class="chip${state.tag ? '' : ' on'}" data-tag="">全部 <b>${total}</b></button>`];
  for (const tag of MEMORY_TAGS) {
    const n = counts.get(tag) || 0;
    if (!n) continue;
    parts.push(
      `<button class="chip${state.tag === tag ? ' on' : ''}" data-tag="${tag}">${esc(TAG_LABEL[tag] || tag)} <b>${n}</b></button>`
    );
  }
  return parts.join('');
}

function renderSpaceOptions(store: MemoryStore, state: PanelState): string {
  const options = [`<option value="">全部空间</option>`];
  for (const [space, count] of store.spaces()) {
    options.push(
      `<option value="${esc(space)}"${state.space === space ? ' selected' : ''}>${esc(spaceLabel(space))}（${count}）</option>`
    );
  }
  return options.join('');
}

function renderProfile(store: MemoryStore): string {
  const { statics, dynamic } = store.profile();
  const items = [...statics, ...dynamic];
  const body = items.length
    ? items
        .map(
          (e) =>
            `<button class="chip${e.pinned ? ' on' : ''}" data-act="detail" data-id="${esc(e.id)}" title="${esc(e.content)}">${e.pinned ? icon('pin') : ''}<span class="profile-title">${esc(e.title)}</span></button>`
        )
        .join('')
    : `<span class="muted">把关键约定置顶或设为 P5，就会进入仓库画像，AI 第一眼就读到。</span>`;
  return `<div class="profile-head">${icon('star')} 仓库画像 <span class="muted">静态 ${statics.length} 条 · 动态 ${dynamic.length} 条</span></div><div class="profile-body">${body}</div>`;
}

/** 列表单行。普通文档流里的按钮，点击能落到详情 / 置顶 / 更多，不被下一行盖住 */
function renderRowHtml(r: RowData): string {
  const tagPills = r.g.map((t) => `<span class="${tagClass(t)}">${esc(t)}</span>`).join('');
  const flags = `${r.ar ? '<span class="pill">已归档</span>' : ''}${r.ex ? '<span class="pill warn">已过期</span>' : ''}`;
  const mid = [r.s && r.s !== '默认' ? esc(r.s) : '', r.u ? `命中 ${r.u}` : ''].filter(Boolean).join(' · ');
  return `<div class="row${r.pin ? ' pinned' : ''}${r.ar ? ' archived' : ''}" data-row="${esc(r.id)}">
    <input type="checkbox" class="row-sel" data-sel="${esc(r.id)}" title="选择">
    <button type="button" class="row-main" data-act="detail" data-id="${esc(r.id)}" title="查看详情">
      <span class="row-top">
        <span class="row-title">${esc(r.t)}</span>
        ${impBadge(r.p)}
      </span>
      <span class="row-snippet">${esc(r.c)}</span>
      <span class="row-meta">${tagPills}${flags}<span class="meta-item meta-mid">${mid}</span><span class="meta-item meta-time">${esc(r.d)}</span></span>
    </button>
    <div class="row-tools">
      <button type="button" class="icon${r.pin ? ' active' : ''}" data-act="pin" data-id="${esc(r.id)}" title="${r.pin ? '取消置顶' : '置顶'}">${icon('pin')}</button>
      <button type="button" class="icon" data-act="rowMenu" data-id="${esc(r.id)}" title="更多操作">···</button>
    </div>
  </div>`;
}

/** 首屏直出当前页。脚本接管后按同一分页重画，不再铺绝对定位行 */
function renderInitialRows(rows: RowData[]): string {
  return rows.map((r) => renderRowHtml(r)).join('');
}

function emptyHtml(store: MemoryStore, state: PanelState): string {
  if (!store.entries.length) {
    return `<div class="empty">
      <div class="empty-icon" aria-hidden="true">${icon('db')}</div>
      <div class="empty-title">还没有记忆</div>
      <p>把教训、决策和约定存进来，开工时写进 <code>AGENTS.md</code>。</p>
      <button type="button" class="btn primary" data-act="add">${icon('plus')}新建记忆</button>
    </div>`;
  }
  const filtered = Boolean(state.query || state.tag || state.space);
  return `<div class="empty">
      <div class="empty-icon" aria-hidden="true">${icon('search')}</div>
      <div class="empty-title">${filtered ? '没有匹配的记忆' : '该视图下暂无记忆'}</div>
      <p>${filtered ? '换个关键词，或清空标签 / 空间筛选再试。' : '试试关闭「显示已归档」，或新建一条记忆。'}</p>
    </div>`;
}

function renderEditor(store: MemoryStore, entry: MemoryEntry): string {
  const tagOptions = MEMORY_TAGS.map((t) => {
    const on = (entry.tags || []).includes(t);
    return `<label class="tagopt${on ? ' on' : ''}"><input type="checkbox" name="tag" value="${t}"${on ? ' checked' : ''}><span>${esc(TAG_LABEL[t] || t)}</span></label>`;
  }).join('');
  const spaceList = [...store.spaces().keys()]
    .filter((s) => s !== DEFAULT_SPACE)
    .map((s) => `<option value="${esc(s)}"></option>`)
    .join('');
  return `<form data-id="${esc(entry.id)}">
    <div class="drawer-head">
      <div>
        <div class="eyebrow">编辑记忆</div>
        <h2>${esc(entry.title)}</h2>
      </div>
      <button class="icon" type="button" data-act="close" title="关闭">${icon('close')}</button>
    </div>
    <label class="field"><span>标题</span><input name="title" value="${esc(entry.title)}"></label>
    <label class="field"><span>正文</span><textarea name="content" rows="8">${esc(entry.content)}</textarea></label>
    <div class="field-row">
      <label class="field"><span>重要性</span><span class="range-row"><input name="importance" type="range" min="1" max="5" step="1" value="${entry.importance}"><span class="range-val">P${entry.importance}</span></span></label>
      <label class="field"><span>记忆空间</span><input name="space" list="space-list" placeholder="默认" value="${entry.space && entry.space !== DEFAULT_SPACE ? esc(entry.space) : ''}"></label>
    </div>
    <datalist id="space-list">${spaceList}</datalist>
    <div class="field"><span>标签</span><div class="tagpick">${tagOptions}</div></div>
    <label class="field"><span>元数据（每行 key=value，可选）</span><textarea name="meta" rows="3">${esc(
      Object.entries(entry.metadata || {})
        .map(([k, v]) => `${k}=${v}`)
        .join('\n')
    )}</textarea></label>
    <div class="field-row">
      <label class="switch"><input name="pinned" type="checkbox"${entry.pinned ? ' checked' : ''}><span>置顶（进入仓库画像）</span></label>
      <label class="field"><span>过期日期（留空长期有效）</span><input name="expiresAt" type="date" value="${entry.expiresAt ? esc(entry.expiresAt.slice(0, 10)) : ''}"></label>
    </div>
    <div class="drawer-actions">
      <button type="button" class="btn" data-act="close">取消</button>
      <button type="button" class="btn primary" data-act="save">保存</button>
    </div>
  </form>`;
}

function versionHtml(v: MemoryVersion, index: number, entryId: string): string {
  return `<button type="button" class="detail-item" data-act="rollback" data-id="${esc(entryId)}" data-vindex="${index}" title="回滚到这一版">
      <span>v${index + 1} · ${esc(v.title)}</span>
      <span class="muted">${esc((v.updatedAt || '').slice(0, 10))}</span>
    </button>`;
}

function renderDetail(store: MemoryStore, entry: MemoryEntry): string {
  const related = store.related(entry.id, 5);
  const facts = entry.facts || [];
  const versions = entry.versions || [];
  const meta = Object.entries(entry.metadata || {});
  const relatedHtml = related.length
    ? related
        .map(
          (r) =>
            `<button class="detail-item" data-act="detail" data-id="${esc(r.entry.id)}"><span>${esc(r.entry.title)}</span><span class="muted">${Math.round(r.score * 100)}%</span></button>`
        )
        .join('')
    : '<div class="muted small">暂无明显关联的记忆</div>';
  return `<div class="drawer-head">
      <div>
        <div class="eyebrow">记忆详情</div>
        <h2>${esc(entry.title)}</h2>
      </div>
      <button class="icon" type="button" data-act="close" title="关闭">${icon('close')}</button>
    </div>
    <div class="detail-meta">
      ${tagsHtml(entry, 6)}
      ${entry.pinned ? `<span class="pill">${icon('pin')}置顶</span>` : ''}
      <span class="pill">P${entry.importance}</span>
      <span class="pill">${icon('layers')}${esc(spaceLabel(entry.space))}</span>
      <span class="pill">${icon('clock')}${esc(timeAgo(entry.updatedAt))}</span>
      <span class="pill">命中 ${entry.uses}</span>
      ${entry.archived ? '<span class="pill">已归档</span>' : ''}
      ${isExpired(entry) ? '<span class="pill warn">已过期</span>' : ''}
    </div>
    <div class="detail-body">${esc(entry.content)}</div>
    <div class="detail-section">
      <h4>事实（自动抽取）</h4>
      <div class="detail-list">${facts.length ? facts.map((f) => `<div class="detail-item static"><span class="fact-mark">›</span><span>${esc(f)}</span></div>`).join('') : '<div class="muted small">暂无</div>'}</div>
    </div>
    <div class="detail-section">
      <h4>相关记忆（关系图）</h4>
      <div class="detail-list">${relatedHtml}</div>
    </div>
    <div class="detail-section">
      <h4>版本历史（${versions.length}）</h4>
      <div class="detail-list">${versions.length ? versions.map((v, i) => versionHtml(v, i, entry.id)).join('') : '<div class="muted small">内容从未被改写</div>'}</div>
    </div>
    ${meta.length ? `<div class="detail-section"><h4>元数据</h4><div class="detail-list">${meta.map(([k, v]) => `<div class="detail-item static"><span>${esc(k)}</span><span class="muted">${esc(v)}</span></div>`).join('')}</div></div>` : ''}
    ${
      entry.source
        ? `<div class="detail-section"><h4>来源</h4><div class="muted small">${esc(entry.source)}</div></div>`
        : ''
    }
    <div class="drawer-actions">
      <button type="button" class="btn" data-act="copy" data-id="${esc(entry.id)}">${icon('copy')}复制</button>
      <button type="button" class="btn" data-act="edit" data-id="${esc(entry.id)}">${icon('edit')}编辑</button>
      <button type="button" class="btn" data-act="archive" data-id="${esc(entry.id)}">${icon('archive')}${entry.archived ? '恢复' : '归档'}</button>
      <button type="button" class="btn warn" data-act="delete" data-id="${esc(entry.id)}">${icon('trash')}删除</button>
    </div>`;
}

/** 一键整理抽屉：四类问题数据 + 分类清理按钮 */
function renderCleanupDrawer(report: {
  duplicateGroups: MemoryEntry[][];
  duplicateIds: string[];
  invalid: MemoryEntry[];
  meaningless: MemoryEntry[];
  expired: MemoryEntry[];
}): string {
  const section = (
    kind: string,
    title: string,
    desc: string,
    count: number,
    samples: MemoryEntry[]
  ): string => {
    const list = samples
      .slice(0, 8)
      .map(
        (e) =>
          `<div class="detail-item static"><span>${esc(e.title)}</span><span class="muted">${esc(timeAgo(e.updatedAt))}</span></div>`
      )
      .join('');
    const more = count > 8 ? `<div class="muted small">…等共 ${count} 条</div>` : '';
    const action = count
      ? `<button type="button" class="btn warn" data-act="cleanup" data-kind="${kind}">${icon('trash')}清理这 ${count} 条</button>`
      : '<span class="pill">没有此类问题</span>';
    return `<div class="detail-section">
      <h4>${esc(title)} <span class="issue-count${count ? '' : ' zero'}">${count}</span></h4>
      <div class="muted small">${esc(desc)}</div>
      <div class="detail-list">${list}${more}</div>
      <div class="cleanup-action">${action}</div>
    </div>`;
  };
  const dupTotal = report.duplicateIds.length;
  const anyIssue =
    dupTotal + report.invalid.length + report.meaningless.length + report.expired.length > 0;
  return `<div class="drawer-head">
      <div>
        <div class="eyebrow">记忆管理</div>
        <h2>${icon('broom')} 一键整理</h2>
      </div>
      <button class="icon" type="button" data-act="close" title="关闭">${icon('close')}</button>
    </div>
    <p class="muted small">扫描重复、无效、无意义与已过期的记忆，确认后批量清理。置顶条目不会被自动判定为垃圾。</p>
    ${section('duplicate', '重复数据', '归一化正文完全相同的副本，每组自动保留最完整的一份。时间戳不同的深度反刍会在打开记忆库时自动合并。', dupTotal, report.duplicateGroups.map((g) => g[0]))}
    ${section('invalid', '无效数据', '正文为空或全空白的条目，无法参与检索与注入。', report.invalid.length, report.invalid)}
    ${section('meaningless', '无意义数据', '有效字符过少、纯符号或占位内容（置顶条目除外）。', report.meaningless.length, report.meaningless)}
    ${section('expired', '已过期数据', '超过过期日期的条目，检索与注入早已跳过，可物理删除腾地方。', report.expired.length, report.expired)}
    <div class="drawer-actions">
      <button type="button" class="btn" data-act="close">取消</button>
      <button type="button" class="btn danger-broad" data-act="cleanup" data-kind="all"${anyIssue ? '' : ' disabled'}>${icon('broom')}清理全部问题数据</button>
    </div>`;
}

/* ---------------------------------- 页面骨架 ---------------------------------- */

let cachedClientScript: string | undefined;

/** 读取打包进插件的前端脚本（读不到时页面仍有服务端直出的内容） */
function readClientScript(context: vscode.ExtensionContext): string {
  if (cachedClientScript !== undefined) return cachedClientScript;
  try {
    const dir = path.join(context.extensionPath, 'media');
    cachedClientScript = ['list-window.js', 'panel.js']
      .map((name) => fs.readFileSync(path.join(dir, name), 'utf-8'))
      .join('\n')
      .replace(/<\/script/gi, '<\\/script');
  } catch {
    cachedClientScript = '';
  }
  return cachedClientScript;
}

/** 没打开工作区时的侧边栏占位页 */
function renderPlaceholder(): string {
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<style>
  body {
    margin: 0; padding: 28px 16px; font-size: 12.5px; color: var(--vscode-foreground, #d4d4d8);
    font-family: var(--vscode-font-family, system-ui, sans-serif);
    background: var(--vscode-sideBar-background, #1f1f24); text-align: center;
  }
  .icon { font-size: 28px; margin-bottom: 10px; }
  h2 { margin: 0 0 8px; font-size: 14px; }
  p { margin: 4px 0; color: var(--vscode-descriptionForeground, #8b8b93); line-height: 1.7; }
  code { background: rgba(128,128,128,.16); border-radius: 5px; padding: 1px 6px; font-size: 11.5px; }
</style>
</head>
<body>
  <div class="empty-icon" aria-hidden="true"></div>
  <h2>游梦鱼·长记忆</h2>
  <p>请先打开一个工作区（文件夹）。</p>
  <p>记忆写在当前仓库里，提交后团队和 AI 助手用同一份。</p>
</body>
</html>`;
}

function renderBoom(err: unknown): string {
  const detail = esc(err instanceof Error ? err.message : err);
  return `<!DOCTYPE html><html lang="zh-CN"><body style="font-family:sans-serif;padding:16px">
    <h2>游梦鱼·长记忆打不开这一页</h2>
    <p>${detail}</p>
    <p>请从命令面板再执行一次「打开记忆面板」。</p>
  </body></html>`;
}

function renderTagPicks(): string {
  return MEMORY_TAGS.map((t) => {
    const on = t === 'lesson';
    return `<label class="tagopt"><input type="checkbox" name="ctag" value="${t}"${on ? ' checked' : ''}><span>${esc(TAG_LABEL[t] || t)}</span></label>`;
  }).join('');
}

/** 导出仅供测试 harness 渲染真实面板 HTML（npm run asaitest / 浏览器点按测试用） */
export function renderHtml(
  webview: vscode.Webview,
  store: MemoryStore,
  state: PanelState,
  context: vscode.ExtensionContext,
  tab: PanelTab = 'memory',
  preset: { content: string; source: string } = { content: '', source: '' },
  matched: MemoryEntry[] = [],
  pageNum = 1
): string {
  const nonce = Math.random().toString(36).slice(2) + Date.now().toString(36);
  const clientScript = readClientScript(context);
  const on = (id: PanelTab) => (tab === id ? ' on' : '');
  const page = (id: PanelTab) => (tab === id ? '' : ' off');
  const csp = `default-src 'none'; style-src ${webview.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}';`;
  const repoName = store.workspaceRoot ? path.basename(store.workspaceRoot) : '';
  // 首屏直出当前页。统计条用全量条数，不能写死 0，否则全选只能选中 0 条。
  const safePage = clampPage(pageNum, matched.length);
  const pageStart = (safePage - 1) * PAGE_SIZE;
  const initialRows = matched.slice(pageStart, pageStart + FIRST_PAINT).map(toRow);
  const pageCount = Math.max(1, Math.ceil(matched.length / PAGE_SIZE) || 1);
  const initial = initialRows.length ? renderInitialRows(initialRows) : emptyHtml(store, state);
  const filteredOn = Boolean(state.query || state.tag || state.space);
  const emptyKind = matched.length ? '' : store.entries.length ? (filteredOn ? 'filter' : 'view') : 'none';
  const bootJson = JSON.stringify({
    total: matched.length,
    rows: initialRows,
    emptyKind,
    state,
    page: safePage,
    pageSize: PAGE_SIZE,
  })
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
  const sortOptions = SORT_ITEMS.map(
    (i) => `<option value="${i.value}"${state.sort === i.value ? ' selected' : ''}>${i.label}</option>`
  ).join('');
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>游梦鱼·长记忆</title>
<style>
  /* ---------- 设计令牌：一套间距 / 圆角 / 层级色，所有页面共用 ---------- */
  :root {
    --bg: var(--vscode-sideBar-background, var(--vscode-editor-background, #1b1c20));
    --surface: var(--vscode-editorWidget-background, #24262c);
    --surface-2: rgba(128,128,128,.06);
    --surface-3: rgba(128,128,128,.12);
    --fg: var(--vscode-foreground, #d6d8dd);
    --muted: var(--vscode-descriptionForeground, #8b909a);
    --line: rgba(128,128,128,.16);
    --line-strong: rgba(128,128,128,.30);
    --accent: var(--vscode-focusBorder, #4c9aff);
    --accent-soft: rgba(77,156,247,.12);
    --accent-fg: var(--vscode-button-foreground, #ffffff);
    --btn: var(--vscode-button-background, #3b78d8);
    --danger: var(--vscode-errorForeground, #f48771);
    --warn: var(--vscode-editorWarning-foreground, #e2b93d);
    --ok: var(--vscode-testing-iconPassed, #73c991);
    --hover: rgba(128,128,128,.08);
    --r-lg: 12px;
    --r-md: 9px;
    --r-sm: 7px;
    --tier: side;           /* narrow | side | wide — 由 JS 或媒体查询覆写 */
    --maxw: 680px;          /* 内容宽 */
    --drawer-w: 540px;      /* 抽屉宽 */
  }
  * { box-sizing: border-box; }
  html, body { height: 100%; }
  body {
    margin: 0; font-size: 12.5px; line-height: 1.5; color: var(--fg);
    font-family: var(--vscode-font-family, system-ui, sans-serif);
    background: var(--bg);
    height: 100%; min-height: 100%; overflow: hidden; display: flex; flex-direction: column;
  }

  /* ---------- 顶部导航：整宽分段控件，只做页面切换 ---------- */
  .tabs {
    flex: none; display: flex; align-items: center; width: 100%;
    padding: 8px 10px 7px; border-bottom: 1px solid var(--line);
    position: relative; z-index: 12;
  }
  .tab-group {
    display: flex; gap: 2px; flex: 1; max-width: 380px; margin: 0 auto; padding: 2px;
    background: var(--surface-2); border: 1px solid var(--line); border-radius: var(--r-md);
  }
  .tab {
    flex: 1; border: none; background: transparent; color: var(--muted);
    border-radius: 7px; padding: 5px 6px; font-size: 12px; font-family: inherit; cursor: pointer;
    display: inline-flex; align-items: center; justify-content: center; gap: 5px;
    transition: color .15s ease, background .15s ease, box-shadow .15s ease;
  }
  .tab:hover { color: var(--fg); }
  .tab.on { background: var(--surface); color: var(--fg); font-weight: 600; box-shadow: 0 1px 3px rgba(0,0,0,.25); }
  .tab .ic { width: 13px; height: 13px; opacity: .85; }

  /* ---------- 页面骨架：响应式，宽面板也不散架 ---------- */
  .app, .page {
    flex: 1; min-height: 0; overflow: auto; width: 100%; max-width: var(--maxw);
    margin: 0 auto; padding: 0 10px 14px;
  }
  .app { display: flex; flex-direction: column; padding-bottom: 10px; }
  .off { display: none !important; }
  .grow { flex: 1; }
  .muted { color: var(--muted); }
  .small { font-size: 11px; }
  .mono { font-family: var(--vscode-editor-font-family, monospace); }

  /* ---------- 页头：仓库名 + 统计胶囊 ---------- */
  .topbar { display: flex; align-items: center; gap: 8px; flex: none; padding: 12px 2px 8px; min-width: 0; }
  .topbar h1 {
    margin: 0; font-size: 13px; font-weight: 650; letter-spacing: .1px; min-width: 0; flex: 1;
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }
  .summary { margin: 0; flex: none; color: var(--muted); font-size: 10.5px; white-space: nowrap; }
  .summary #stats {
    display: inline-flex; align-items: center; padding: 2px 8px; border-radius: 999px;
    background: var(--surface-2); border: 1px solid var(--line);
  }

  /* ---------- 记忆页工具条：搜索独占一行，动作收在第二行 ---------- */
  .mem-tools { display: flex; flex-direction: column; gap: 7px; flex: none; padding: 0 0 9px; }
  .tool-row { display: flex; align-items: center; gap: 6px; min-width: 0; }

  /* ---------- 按钮：低噪默认态，语义只给主按钮和危险色 ---------- */
  .btn {
    display: inline-flex; align-items: center; justify-content: center; gap: 5px; flex: none;
    border: 1px solid var(--line); background: var(--surface-2); color: var(--fg);
    padding: 4px 10px; border-radius: var(--r-sm); font-size: 11.5px; cursor: pointer; font-family: inherit;
    line-height: 1.45; white-space: nowrap;
    transition: background .15s ease, border-color .15s ease, color .15s ease, filter .15s ease;
  }
  .btn:hover { background: var(--surface-3); border-color: var(--line-strong); }
  .btn:disabled { opacity: .45; cursor: not-allowed; }
  .btn.on { background: var(--accent-soft); border-color: rgba(77,156,247,.55); color: var(--fg); }
  .btn.primary { background: var(--btn); border-color: transparent; color: var(--accent-fg); font-weight: 600; }
  .btn.primary:hover { background: var(--btn); filter: brightness(1.1); }
  .btn.warn:hover { color: var(--danger); border-color: rgba(244,135,113,.45); }
  .btn.danger { background: rgba(244,135,113,.10); border-color: rgba(244,135,113,.28); color: var(--danger); }
  .btn.danger:hover { background: rgba(244,135,113,.18); color: var(--danger); }
  .btn.sm { padding: 2px 9px; font-size: 11px; }
  /* AI 整理：渐变描边胶囊，安静但有品牌感；和灰色方钮区分 */
  .btn.ai-organize {
    border-radius: 999px; border: 1px solid transparent; color: var(--fg); font-weight: 600;
    background:
      linear-gradient(var(--surface), var(--surface)) padding-box,
      linear-gradient(135deg, #0b8f86 0%, #1a6fd4 100%) border-box;
    box-shadow: none; padding: 4px 12px 4px 11px;
  }
  .btn.ai-organize:hover {
    background:
      linear-gradient(var(--surface-3), var(--surface-3)) padding-box,
      linear-gradient(135deg, #0b8f86 0%, #1a6fd4 100%) border-box;
  }
  .btn.ai-organize .ic { color: #2fb3a6; }
  .btn:disabled.ai-organize, .btn.ai-organize:disabled { opacity: .5; }
  .danger-broad { background: rgba(244,135,113,.12); border-color: rgba(244,135,113,.35); color: var(--danger); }
  .danger-broad:hover { background: rgba(244,135,113,.2); }

  /* ---------- 搜索框：整行，结果数常驻右侧 ---------- */
  .search {
    flex: 1; min-width: 0; display: flex; align-items: center; gap: 7px;
    background: var(--surface-2); border: 1px solid var(--line); border-radius: var(--r-md);
    padding: 0 6px 0 9px; height: 32px;
    transition: border-color .15s, box-shadow .15s, background .15s;
  }
  .search:focus-within, .search.has-query { border-color: rgba(77,156,247,.55); background: var(--surface); }
  .search:focus-within { box-shadow: 0 0 0 2px var(--accent-soft); }
  .search .ic { color: var(--muted); pointer-events: none; flex: none; }
  .search input { flex: 1; min-width: 0; border: none; outline: none; background: transparent; color: var(--fg); font-size: 12px; height: 100%; font-family: inherit; }
  .search input::placeholder { color: var(--muted); opacity: .8; }
  .search-clear {
    flex: none; width: 18px; height: 18px; border: none; border-radius: 50%; padding: 0;
    background: transparent; color: var(--muted); cursor: pointer; font: inherit; line-height: 1;
    display: inline-grid; place-items: center;
  }
  .search-clear:hover { background: var(--surface-3); color: var(--fg); }
  .search-count {
    flex: none; min-width: 20px; height: 18px; padding: 0 6px; border-radius: 999px;
    background: var(--accent-soft); color: var(--fg); font-size: 10px; font-weight: 600;
    display: inline-grid; place-items: center;
  }

  /* ---------- 快捷标签筛选：单行横滑，右缘渐隐提示 ---------- */
  .chips {
    flex: none; display: flex; gap: 6px; flex-wrap: nowrap; overflow-x: auto;
    padding: 0 2px 9px; scrollbar-width: none;
    -webkit-mask-image: linear-gradient(90deg, #000 calc(100% - 16px), transparent 100%);
    mask-image: linear-gradient(90deg, #000 calc(100% - 16px), transparent 100%);
  }
  .chips::-webkit-scrollbar { display: none; }
  .chip {
    flex: none; border: 1px solid var(--line); background: transparent; color: var(--muted); border-radius: 999px;
    padding: 3px 10px; font-size: 11px; cursor: pointer; font-family: inherit;
    transition: color .15s ease, background .15s ease, border-color .15s ease;
  }
  .chip:hover { color: var(--fg); border-color: var(--line-strong); }
  .chip.on { background: var(--accent); border-color: var(--accent); color: var(--accent-fg); font-weight: 600; }
  .chip b { font-weight: 600; opacity: .65; margin-left: 2px; }

  /* ---------- 进阶筛选（点「筛选」展开） ---------- */
  .filters { flex: none; display: flex; flex-direction: column; gap: 6px; padding: 0 0 9px; }
  .filters-row { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; }
  .select {
    flex: 1 1 auto; height: 28px; background: var(--surface-2); color: var(--fg); border: 1px solid var(--line);
    border-radius: var(--r-sm); padding: 0 8px; font-size: 11.5px; font-family: inherit; outline: none; cursor: pointer;
  }
  .select:focus { border-color: rgba(77,156,247,.55); }
  .switch {
    display: inline-flex; align-items: center; gap: 6px; height: 28px; padding: 0 10px; border: 1px solid var(--line);
    border-radius: var(--r-sm); background: var(--surface-2); color: var(--muted); font-size: 11px; cursor: pointer; user-select: none;
  }
  .switch input { accent-color: var(--accent); margin: 0; }

  /* ---------- 批量管理条 ---------- */
  .batchbar {
    flex: none; display: flex; gap: 8px; align-items: center; flex-wrap: wrap; margin: 0 0 9px; padding: 6px 9px;
    border: 1px solid rgba(77,156,247,.35); border-radius: var(--r-md); background: var(--accent-soft); font-size: 11.5px;
  }
  .batchbar .grow { flex: 1; }
  .batchbar .btn { padding: 2px 9px; font-size: 11px; }
  .batchbar .btn:disabled, .sel-master input:disabled { opacity: .4; cursor: default; }
  .sel-master { display: inline-flex; align-items: center; gap: 6px; margin: 0; cursor: pointer; user-select: none; color: var(--fg); }
  .sel-master input { width: 13px; height: 13px; margin: 0; accent-color: var(--accent); cursor: pointer; }
  .sel-info { color: var(--muted); }
  .sel-info b { color: var(--fg); font-weight: 600; }

  /* ---------- 列表：一张安静的面板，行内做三级信息 ---------- */
  .listbox {
    flex: 1; min-height: 120px; position: relative; z-index: 1;
    border: 1px solid var(--line); border-radius: var(--r-md); background: var(--surface);
    overflow: auto;
  }
  .listbox.is-empty { flex: 0 0 auto; background: transparent; border-color: transparent; }
  #list { position: relative; width: 100%; height: auto; }
  .row {
    position: relative; display: flex; align-items: center; gap: 7px; padding: 0 5px;
    border-bottom: 1px solid var(--line);
  }
  .row:last-child { border-bottom: none; }
  .row:hover { background: var(--hover); }
  .row.picked, .row.picked:hover { background: var(--accent-soft); }
  .row.pinned { box-shadow: inset 2px 0 0 var(--accent); }
  .row.pinned:hover { background: var(--hover); }
  .row.archived { opacity: .55; }
  .row-sel { flex: none; width: 13px; height: 13px; accent-color: var(--accent); cursor: pointer; margin: 0; opacity: .5; }
  .row:hover .row-sel, .row.picked .row-sel { opacity: 1; }
  button.row-main {
    flex: 1; min-width: 0; cursor: pointer; display: flex; flex-direction: column; gap: 3px;
    align-items: stretch; border: none; background: transparent; color: inherit; font: inherit;
    text-align: left; padding: 9px 0; margin: 0;
  }
  .row-top { display: flex; align-items: center; gap: 6px; min-width: 0; }
  .row-title {
    flex: 1; min-width: 0; font-size: 12.5px; font-weight: 600; line-height: 1.45;
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }
  .imp {
    flex: none; font-size: 9.5px; font-weight: 700; letter-spacing: .2px; line-height: 1.5;
    padding: 0 5px; border-radius: 4px; color: var(--muted); background: var(--surface-3);
  }
  .imp.i5 { color: #efc469; background: rgba(239,196,105,.14); }
  .imp.i4 { color: #85b4ff; background: rgba(133,180,255,.14); }
  .row-snippet {
    display: block; color: var(--muted); font-size: 11.5px; line-height: 1.5;
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }
  .row-meta { display: flex; align-items: center; gap: 5px; min-width: 0; overflow: hidden; margin-top: 1px; }
  .tag {
    flex: none; display: inline-flex; align-items: center; gap: 4px;
    font-size: 9.5px; line-height: 1.5; padding: 0 7px 0 6px; border-radius: 999px;
    background: var(--surface-2); border: 1px solid var(--line); color: var(--muted); white-space: nowrap;
  }
  .tag::before { content: ''; width: 5px; height: 5px; border-radius: 50%; background: var(--tag, var(--muted)); flex: none; }
  .tag.t-lesson { --tag: #e0b25a; }
  .tag.t-decision { --tag: #6aa8ff; }
  .tag.t-architecture { --tag: #b08cff; }
  .tag.t-preference { --tag: #56c8b8; }
  .tag.t-bug { --tag: #f08a7a; }
  .tag.t-workflow { --tag: #7fc98b; }
  .tag.t-fact { --tag: #97a1b3; }
  .tag.t-other { --tag: #808793; }
  .meta-item { color: var(--muted); font-size: 10px; white-space: nowrap; display: inline-flex; align-items: center; gap: 5px; }
  .meta-mid { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
  .meta-time { margin-left: auto; flex: none; opacity: .9; }
  .row-tools { opacity: 1; display: flex; gap: 0; flex: none; align-items: center; position: relative; z-index: 2; }
  .row-tools .icon { width: 22px; height: 22px; }
  .row-tools .ic { width: 12px; height: 12px; opacity: .62; }
  .row-tools .icon:hover .ic { opacity: 1; }
  .row-tools .icon.active { color: var(--accent); }
  .row-tools .icon.active .ic { opacity: 1; }
  .row-menu {
    position: fixed; z-index: 40; display: flex; flex-direction: column; gap: 2px; min-width: 128px; padding: 5px;
    background: var(--surface); border: 1px solid var(--line); border-radius: var(--r-md);
    box-shadow: 0 12px 28px rgba(0,0,0,.3);
  }
  .row-menu .menu-item {
    display: flex; width: 100%; border: none; background: transparent; color: var(--fg);
    border-radius: 6px; padding: 6px 9px; font: inherit; font-size: 11.5px; text-align: left; cursor: pointer;
  }
  .row-menu .menu-item:hover { background: var(--hover); }
  .row-menu .menu-item.danger { color: var(--danger); }

  /* ---------- 分页与页脚 ---------- */
  .pager {
    flex: none; display: flex; align-items: center; justify-content: center; gap: 8px; flex-wrap: wrap;
    padding: 9px 0 2px;
  }
  .pager .btn { padding: 2px 10px; font-size: 11px; background: transparent; color: var(--muted); }
  .pager .btn:hover { color: var(--fg); }
  .pager .btn:disabled { opacity: .35; }
  .pager-info { color: var(--muted); font-size: 10.5px; }
  .pager-info b { color: var(--fg); font-weight: 600; }
  .foot {
    flex: none; display: flex; flex-wrap: wrap; justify-content: center; align-items: center; gap: 1px 9px;
    padding: 5px 0 8px; color: var(--muted); font-size: 10px; line-height: 1.4; text-align: center; opacity: .85;
  }
  .foot-bit { white-space: nowrap; }
  .foot-bit.path { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
  .foot code, .foot kbd { font-size: 9.5px; background: transparent; padding: 0; }

  /* ---------- 图标按钮 ---------- */
  .icon {
    display: inline-grid; place-items: center; width: 24px; height: 24px; border: none; background: transparent;
    color: var(--muted); border-radius: 6px; cursor: pointer; padding: 0; transition: background .15s, color .15s;
  }
  .icon:hover { background: var(--surface-3); color: var(--fg); }
  .icon.active { color: var(--accent); }
  .icon.danger:hover { color: var(--danger); }
  .ic { width: 14px; height: 14px; fill: none; stroke: currentColor; stroke-width: 1.4; stroke-linecap: round; stroke-linejoin: round; }
  .overflow { position: relative; flex: none; }
  .overflow > .btn { min-width: 28px; padding-left: 7px; padding-right: 7px; letter-spacing: 1px; }

  /* 下拉必须脱离文档流，用 fixed 避免被列表盖住 */
  .menu-pop {
    position: fixed; z-index: 50; left: 0; top: 0;
    display: flex; flex-direction: column; gap: 2px; min-width: 190px; padding: 5px;
    max-height: min(320px, calc(100vh - 16px)); overflow: auto;
    background: var(--surface); border: 1px solid var(--line); border-radius: var(--r-md);
    box-shadow: 0 12px 28px rgba(0,0,0,.32);
  }
  .menu-pop.off { display: none; }
  .menu-pop .btn { justify-content: flex-start; background: transparent; border-color: transparent; border-radius: 6px; }
  .menu-pop .btn:hover { background: var(--hover); }

  /* ---------- 空状态 ---------- */
  .empty {
    text-align: center; padding: 34px 18px; margin: 4px 0;
    border: 1px dashed var(--line); border-radius: var(--r-lg);
  }
  .empty-icon {
    width: 44px; height: 44px; margin: 0 auto 12px; border-radius: 12px;
    border: 1px solid var(--line);
    background: linear-gradient(135deg, var(--surface-3), transparent 70%);
    display: grid; place-items: center; color: var(--muted); opacity: .85;
  }
  .empty-icon .ic { width: 20px; height: 20px; }
  .empty-title { font-size: 13px; font-weight: 650; margin-bottom: 6px; }
  .empty p { color: var(--muted); margin: 6px 0; font-size: 11.5px; line-height: 1.7; }
  .empty .btn { margin-top: 8px; }
  kbd { background: var(--surface-3); border: 1px solid var(--line); border-radius: 4px; padding: 1px 6px; font-size: 10.5px; }
  code { background: var(--surface-3); border-radius: 4px; padding: 1px 6px; font-size: 11px; }
  .pill {
    display: inline-flex; align-items: center; gap: 4px; font-size: 10px; line-height: 1.7; padding: 0 7px; border-radius: 999px;
    border: 1px solid var(--line); color: var(--muted); white-space: nowrap;
  }
  .pill .ic { width: 11px; height: 11px; }
  .pill.warn { color: var(--warn); border-color: rgba(226,185,61,.4); }

  /* ---------- 子页面：标题 + 区块卡片 + 统一节头 ---------- */
  .page-title { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; padding: 12px 2px 10px; }
  .page-title h1 { margin: 0; font-size: 14px; font-weight: 650; letter-spacing: .1px; }
  .page-title span { color: var(--muted); font-size: 10.5px; }
  .page h2 {
    display: flex; align-items: center; gap: 7px; font-size: 12.5px; font-weight: 600;
    margin: 0 0 10px; letter-spacing: .1px;
  }
  .page h2 .ic { color: var(--accent); flex: none; }
  .sec {
    flex: none; background: var(--surface); border: 1px solid var(--line); border-radius: var(--r-md);
    padding: 12px 13px; margin-bottom: 10px;
  }
  .sec-head { display: flex; align-items: flex-start; gap: 8px; margin-bottom: 10px; }
  .sec-icon {
    flex: none; display: grid; place-items: center; width: 23px; height: 23px; border-radius: 6px;
    background: var(--surface-3); color: var(--accent);
  }
  .sec-icon .ic { width: 13px; height: 13px; }
  .sec-head h2 { margin: 0; font-size: 12px; font-weight: 650; line-height: 1.4; }
  .sec-head p { margin: 2px 0 0; color: var(--muted); font-size: 10.5px; line-height: 1.5; }
  .sec .drawer-actions { margin-top: 12px; }
  .subsec { margin-top: 14px; padding-top: 12px; border-top: 1px solid var(--line); }
  .subsec-title { display: flex; align-items: center; gap: 6px; margin: 0 0 9px; font-size: 10.5px; font-weight: 600; color: var(--muted); letter-spacing: .2px; }
  .subsec-title .ic { width: 12px; height: 12px; color: var(--accent); }
  .git-row { display: flex; gap: 8px; align-items: flex-start; padding: 7px 6px; margin: 0 -6px; border-radius: var(--r-sm); font-size: 11.5px; }
  .git-row:hover { background: var(--hover); }
  .git-row input { margin: 2px 0 0; accent-color: var(--accent); flex: none; }
  .git-row b { font-weight: 600; }
  .confirm {
    position: sticky; bottom: 0; display: flex; gap: 8px; align-items: center; flex-wrap: wrap;
    margin: 8px 10px 10px; padding: 10px 12px; border: 1px solid var(--line); border-radius: var(--r-md);
    background: var(--surface); z-index: 25; box-shadow: 0 -8px 22px rgba(0,0,0,.26);
  }
  .confirm p { margin: 0; flex: 1; min-width: 140px; font-size: 12px; }

  /* ---------- AI 服务（更多页里的设置卡片） ---------- */
  #aiapp { width: 100%; margin: 0; padding: 0; }
  #aiapp h2 {
    display: flex; align-items: center; gap: 7px; font-size: 11.5px; font-weight: 650;
    margin: 16px 0 8px; padding-left: 8px; border-left: 2px solid var(--accent);
  }
  #aiapp h2:first-child { margin-top: 0; }
  #aiapp p.muted { margin: 6px 0; font-size: 11px; line-height: 1.6; }
  #aiapp h3.sub { font-size: 10.5px; color: var(--muted); margin: 12px 0 6px; letter-spacing: .4px; font-weight: 600; }
  #aiapp .card { background: var(--surface-2); border: 1px solid var(--line); border-radius: var(--r-sm); padding: 10px 11px; margin-bottom: 8px; }
  #aiapp .card.on { border-color: rgba(77,156,247,.5); background: var(--accent-soft); }
  #aiapp .lanes { display: flex; gap: 7px; flex-wrap: wrap; }
  #aiapp .lanes .lane { flex: 1 1 200px; margin-bottom: 0; }
  #aiapp .lane-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 7px; }
  #aiapp .lane-head label { display: inline-flex; align-items: center; gap: 6px; cursor: pointer; font-size: 11.5px; }
  #aiapp .lane-head input { accent-color: var(--accent); margin: 0; }
  #aiapp .count { color: var(--muted); font-size: 10.5px; }
  #aiapp select, #aiapp input, #aiapp textarea {
    width: 100%; box-sizing: border-box; background: var(--bg); color: var(--fg);
    border: 1px solid var(--line); border-radius: var(--r-sm); padding: 5px 8px; font: inherit; font-size: 11.5px;
    margin-top: 3px; outline: none;
  }
  #aiapp select:focus, #aiapp input:focus, #aiapp textarea:focus { border-color: rgba(77,156,247,.55); }
  #aiapp input[type=checkbox], #aiapp input[type=radio] { width: auto; margin: 0 6px 0 0; accent-color: var(--accent); }
  #aiapp .chk { display: flex; align-items: baseline; gap: 6px; margin: 8px 0; font-size: 11.5px; }
  #aiapp .chk b { font-weight: 600; }
  #aiapp .chk .muted { font-size: 10.5px; }
  #aiapp .lbl { display: flex; flex-direction: column; gap: 3px; margin: 8px 0; font-size: 10.5px; color: var(--muted); }
  #aiapp .lbl input, #aiapp .lbl select { margin-top: 0; }
  #aiapp .mono { font-family: var(--vscode-editor-font-family, monospace); font-size: 10.5px; word-break: break-all; }
  #aiapp .btns { display: flex; gap: 7px; flex-wrap: wrap; margin-top: 10px; }
  #aiapp .btn.danger { background: rgba(244,135,113,.1); color: var(--danger); }
  #aiapp .tag.ok { background: rgba(115,201,145,.14); color: var(--ok); border-color: rgba(115,201,145,.3); }
  #aiapp .tag::before { display: none; }
  #aiapp .prov { margin-bottom: 8px; }
  #aiapp .prov-head { display: flex; align-items: center; gap: 5px; margin-bottom: 4px; font-size: 11.5px; }
  #aiapp .sm-note { margin-top: 6px; font-size: 11px; }
  #aiapp .log { font-size: 11px; }
  #aiapp .log-row { display: flex; gap: 8px; padding: 5px 0; border-bottom: 1px solid var(--line); align-items: baseline; }
  #aiapp .log-row:last-child { border-bottom: none; }
  #aiapp .err { color: var(--danger); }

  /* ---------- 抽屉：详情 / 编辑 / 整理报告共用 ---------- */
  .overlay {
    position: fixed; inset: 0; background: rgba(0,0,0,.42); display: flex; justify-content: flex-end;
    opacity: 0; pointer-events: none; transition: opacity .18s ease; z-index: 20;
  }
  .overlay.show { opacity: 1; pointer-events: auto; }
  .drawer {
    width: min(var(--drawer-w), 100%); height: 100%; overflow: auto; background: var(--surface);
    border-left: 1px solid var(--line); border-radius: 0;
    padding: 15px 17px 26px; transform: translateX(18px); transition: transform .22s ease;
    box-shadow: -18px 0 40px rgba(0,0,0,.3);
  }
  .overlay.show .drawer { transform: none; }

  /* ====== 窄侧栏：抽屉改底部 sheet ====== */
  body.tier-narrow .overlay { justify-content: stretch; align-items: flex-end; }
  body.tier-narrow .drawer {
    width: 100%; max-width: 100%; height: min(86vh, 640px); border-radius: 14px 14px 0 0;
    border-left: none; border-top: 1px solid var(--line); transform: translateY(22px);
    box-shadow: 0 -12px 34px rgba(0,0,0,.32);
  }
  body.tier-narrow .overlay.show .drawer { transform: none; }
  .drawer-head {
    display: flex; align-items: flex-start; justify-content: space-between; gap: 12px;
    margin-bottom: 13px; padding-bottom: 11px; border-bottom: 1px solid var(--line);
  }
  .drawer-head h2 { display: inline-flex; align-items: center; gap: 8px; }
  .eyebrow { color: var(--accent); font-size: 9.5px; font-weight: 600; letter-spacing: .9px; text-transform: uppercase; }
  .drawer h2 { margin: 3px 0 0; font-size: 14.5px; line-height: 1.45; word-break: break-word; }
  .field { display: flex; flex-direction: column; gap: 4px; margin-bottom: 9px; flex: 1; min-width: 0; }
  .field > span { color: var(--muted); font-size: 10.5px; font-weight: 500; letter-spacing: .1px; }
  .field input, .field textarea {
    background: var(--bg); border: 1px solid var(--line); border-radius: var(--r-sm); color: var(--fg);
    padding: 6px 9px; font-size: 12px; font-family: inherit; outline: none; width: 100%; line-height: 1.55;
  }
  .field input:focus, .field textarea:focus { border-color: rgba(77,156,247,.55); box-shadow: 0 0 0 2px var(--accent-soft); }
  .field textarea { resize: vertical; min-height: 100px; }
  .field-row { display: flex; gap: 10px; align-items: flex-start; flex-wrap: wrap; }
  .range-row { display: flex; align-items: center; gap: 10px; padding-top: 4px; }
  .range-row input[type=range] { flex: 1; accent-color: var(--accent); padding: 0; }
  .range-val { font-size: 11px; min-width: 26px; color: var(--muted); }
  .tagpick { display: flex; gap: 6px; flex-wrap: wrap; }
  .tagopt {
    display: inline-flex; align-items: center; gap: 5px; border: 1px solid var(--line); border-radius: 999px;
    padding: 3px 10px; font-size: 11px; color: var(--muted); cursor: pointer; background: var(--surface-2);
    transition: background .15s, border-color .15s, color .15s;
  }
  .tagopt:hover { border-color: var(--line-strong); color: var(--fg); }
  .tagopt:has(input:checked) { border-color: var(--accent); background: var(--accent); color: var(--accent-fg); }
  .tagopt input { display: none; }
  .drawer-actions {
    display: flex; gap: 7px; justify-content: flex-end; margin-top: 14px; padding-top: 12px;
    border-top: 1px solid var(--line); flex-wrap: wrap;
  }
  .drawer-actions.wide .btn.primary { flex: 1; }
  .detail-meta { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; margin-bottom: 12px; }
  .detail-body {
    white-space: pre-wrap; word-break: break-word; line-height: 1.7; font-size: 12px;
    background: var(--bg); border: 1px solid var(--line); border-radius: var(--r-md); padding: 11px 12px;
  }
  .detail-section { margin: 14px 0; }
  .detail-section h4 { margin: 0 0 8px; font-size: 10.5px; color: var(--muted); font-weight: 600; letter-spacing: .5px; display: flex; align-items: center; gap: 8px; }
  .issue-count {
    display: inline-grid; place-items: center; min-width: 20px; height: 17px; padding: 0 6px; border-radius: 999px;
    background: rgba(244,135,113,.16); color: var(--danger); font-size: 10.5px; font-weight: 600;
  }
  .issue-count.zero { background: rgba(115,201,145,.14); color: var(--ok); }
  .cleanup-action { margin-top: 10px; }
  .detail-list { display: flex; flex-direction: column; gap: 6px; }
  .detail-item {
    display: flex; gap: 8px; align-items: center; border: 1px solid var(--line); border-radius: var(--r-sm);
    padding: 7px 10px; background: var(--surface-2); color: var(--fg); text-align: left; font-family: inherit;
    font-size: 11.5px; cursor: pointer; line-height: 1.55;
  }
  .detail-item.static { cursor: default; }
  button.detail-item:hover { border-color: rgba(77,156,247,.5); background: var(--surface-3); }
  .detail-item .muted { margin-left: auto; font-size: 10.5px; white-space: nowrap; }
  .fact-mark { color: var(--accent); font-weight: 600; }

  /* ---------- 仓库画像 ---------- */
  .profile { background: var(--bg); border: 1px solid var(--line); border-radius: var(--r-sm); padding: 9px 10px; }
  .profile-head { display: flex; align-items: center; gap: 6px; font-size: 11px; font-weight: 600; margin-bottom: 8px; }
  .profile-head .ic { color: var(--warn); }
  .profile-head .muted { font-weight: 400; margin-left: 4px; }
  .profile-body { display: flex; flex-direction: column; gap: 4px; align-items: stretch; }
  .profile-body .chip {
    display: flex; align-items: center; gap: 6px; width: 100%; text-align: left;
    font-size: 11px; padding: 5px 8px; border-radius: 6px; border: 1px solid var(--line);
    background: var(--surface-2); color: var(--fg);
  }
  .profile-body .chip:hover { border-color: var(--line-strong); background: var(--surface-3); }
  .profile-body .chip.on { background: var(--accent-soft); border-color: rgba(77,156,247,.38); }
  .profile-body .chip .ic { width: 11px; height: 11px; flex: none; color: var(--accent); }
  .profile-body .profile-title { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

  /* ---------- 提示与滚动条 ---------- */
  .toast {
    position: fixed; left: 50%; bottom: 24px; transform: translate(-50%, 14px); background: var(--surface);
    border: 1px solid var(--line); color: var(--fg); padding: 8px 16px; border-radius: 999px; font-size: 11.5px;
    box-shadow: 0 10px 26px rgba(0,0,0,.3); opacity: 0; pointer-events: none; transition: all .2s ease;
    z-index: 30; max-width: 80vw;
  }
  .toast.show { opacity: 1; transform: translate(-50%, 0); }
  .toast.warn { border-color: rgba(226,185,61,.5); }
  ::-webkit-scrollbar { width: 7px; height: 7px; }
  ::-webkit-scrollbar-thumb { background: rgba(128,128,128,.24); border-radius: 4px; }
  ::-webkit-scrollbar-thumb:hover { background: rgba(128,128,128,.4); }

  /* ====== 响应式三档：tier-narrow（<380px）/ tier-side（380-820px）/ tier-wide（>820px） ====== */
  @media (max-width: 379px) {
    :root { --maxw: 100%; --drawer-w: 100%; }
    .app, .page { padding: 0 6px 12px; }
    .tabs { padding: 6px 6px 5px; }
    .tab-group { max-width: 100%; }
    .topbar { padding: 8px 0 6px; gap: 5px; }
    .topbar h1 { font-size: 12px; letter-spacing: 0; }
    .summary { font-size: 10px; }
    .mem-tools { gap: 5px; }
    .btn { padding: 3px 7px; font-size: 11px; }
    .ai-organize { padding: 3px 9px !important; }
    .search { height: 28px; padding: 0 5px 0 7px; }
    .chips { gap: 5px; padding-bottom: 8px; }
    .chip { padding: 3px 8px; font-size: 10.5px; }
    .sec { padding: 9px 10px; }
    .row { gap: 5px; padding: 0 3px; }
    .row-title { font-size: 12px; }
    .row-snippet { font-size: 11px; }
    .row-meta .meta-time { display: none; }
    .row-meta .meta-item.meta-mid { flex: 1; }
    .row-tools .icon { width: 20px; height: 20px; }
    .foot { font-size: 9.5px; gap: 6px; }
    .foot-bit.hint { display: none; }
    .page h2 { font-size: 11.5px; }
    .page-title h1 { font-size: 12.5px; }
  }
  /* narrow 时 tier-narrow 由 JS 自动添加 body class，让底部 sheet 生效 */

  @media (min-width: 380px) and (max-width: 820px) {
    /* tier-side：设计令牌默认值，不改 */
  }

  @media (min-width: 821px) {
    :root { --maxw: 920px; --drawer-w: 640px; }
    .app, .page { padding: 0 14px 18px; }
    .topbar { padding-top: 14px; }
    .topbar h1 { font-size: 14px; }
    .search { height: 34px; }
    .chips { padding-bottom: 10px; }
    .btn { padding: 5px 12px; font-size: 12px; }
    .row { padding: 0 10px; }
    .row-title { font-size: 13px; }
    .row-snippet { font-size: 12px; }
    .row-meta { margin-top: 2px; }
    .row-meta .meta-mid { flex: 1; }
    .foot { font-size: 10.5px; }
    .foot-bit.hint { display: inline-flex; }
    .page-title { padding-top: 14px; }
    .page-title h1 { font-size: 15px; }
    .page h2 { font-size: 13px; }
    .sec { padding: 14px 15px; margin-bottom: 12px; }
  }
</style>
</head>
<body>
  <nav class="tabs" id="tabs">
    <div class="tab-group">
      <button class="tab${on('memory')}" data-tab="memory">${icon('db')}记忆</button>
      <button class="tab${on('write')}" data-tab="write">${icon('plus')}写入</button>
      <button class="tab${on('more')}" data-tab="more">${icon('layers')}更多</button>
    </div>
  </nav>

  <div class="app${page('memory')}" id="memapp">
    <header class="topbar">
      <h1>${esc(panelHeading(repoName))}</h1>
      <p class="summary"><span id="stats">${renderStats(store)}</span></p>
    </header>

    <div class="mem-tools${page('memory')}" id="memtools">
      <div class="search${state.query ? ' has-query' : ''}">
        ${icon('search')}
        <input id="q" type="text" placeholder="搜索标题、正文、标签" value="${esc(state.query)}" autocomplete="off" enterkeyhint="search" aria-label="搜索记忆" title="按 / 聚焦">
        <button type="button" class="search-clear${state.query ? '' : ' off'}" id="qclear" data-act="searchClear" title="清除搜索" aria-label="清除搜索">×</button>
        <span class="search-count" title="当前结果"><b id="total">${matched.length}</b></span>
      </div>
      <div class="tool-row">
        <button type="button" class="btn ai-organize" data-act="aiOrganize" title="用已配置的 AI 通路立即记录并整理记忆，不占用开发 Agent 的 token；AI 通路在「更多」页设置">${icon('sparkle')}AI整理</button>
        <span class="grow"></span>
        <button type="button" class="btn" id="filterbtn" data-act="filterToggle" title="排序、空间、已归档">筛选</button>
        <div class="overflow">
          <button type="button" class="btn" data-act="menuToggle" id="menubtn" title="更多操作">···</button>
          <div class="menu-pop off" id="menupop">
            <button type="button" class="btn" data-act="scan" title="扫描并清理重复 / 无效 / 无意义 / 过期数据">${icon('broom')}一键整理</button>
            <button type="button" class="btn" data-act="inject">${icon('star')}生成注入块</button>
            <button type="button" class="btn" data-act="copyAll">${icon('copy')}复制全部上下文</button>
            <button type="button" class="btn" data-act="refresh">${icon('refresh')}刷新</button>
          </div>
        </div>
      </div>
    </div>

    <section class="chips" id="chips" data-tag="${esc(state.tag)}">${renderChips(store, state)}</section>

    <section class="filters off" id="filters">
      <div class="filters-row">
        <select id="sort" class="select" title="排序方式">${sortOptions}</select>
        <select id="space" class="select" title="记忆空间">${renderSpaceOptions(store, state)}</select>
        <label class="switch" title="包含已归档记忆"><input id="archived" type="checkbox"${state.archived ? ' checked' : ''}><span>显示已归档</span></label>
      </div>
    </section>

    <section class="batchbar off" id="batchbar">
      <label class="sel-master" title="选中当前筛选结果的全部条目">
        <input type="checkbox" id="selmaster"${matched.length ? '' : ' disabled'}>
        <span>全选</span>
      </label>
      <span class="sel-info">已选 <b id="selcount">0</b> 条</span>
      <span class="grow"></span>
      <button type="button" class="btn" id="selnone" data-act="selNone" disabled>清除选择</button>
      <button type="button" class="btn danger" id="batchdel" data-act="batchDelete" title="删除所选（批量）" disabled>${icon('trash')}删除所选</button>
    </section>

    <main class="listbox${matched.length ? '' : ' is-empty'}" id="listbox">
      <div id="list">${initial}</div>
    </main>
    <nav class="pager${matched.length ? '' : ' off'}" id="pager" aria-label="记忆分页">
      <button type="button" class="btn" id="pageprev" data-act="pagePrev"${safePage <= 1 ? ' disabled' : ''}>上一页</button>
      <span class="pager-info">第 <b id="pagecur">${safePage}</b> / <b id="pagemax">${pageCount}</b> 页</span>
      <button type="button" class="btn" id="pagenext" data-act="pageNext"${safePage >= pageCount ? ' disabled' : ''}>下一页</button>
    </nav>

    <footer class="foot">
      <span class="foot-bit path" title=".youmengyu/memory/long-memory">保存在 <code>.youmengyu/memory/long-memory</code></span>
      <span class="foot-bit">每页 ${PAGE_SIZE} 条</span>
      <span class="foot-bit hint"><kbd>Esc</kbd> 关闭抽屉 · <kbd>/</kbd> 搜索</span>
    </footer>
  </div>

  <section id="writeapp" class="page${page('write')}">
    <div class="page-title"><h1>写入记忆</h1><span>存进本仓库，随 Git 共享</span></div>
    <div class="sec">
      <div class="sec-head">
        <span class="sec-icon">${icon('plus')}</span>
        <div><h2>新建记忆</h2><p>把一条教训、决策或约定写下来。</p></div>
      </div>
      <form id="composeform">
        <label class="field"><span>标题</span><input name="title" placeholder="留空则用正文首行"></label>
        <label class="field"><span>正文</span><textarea name="content" id="ccontent" rows="6">${esc(preset.content)}</textarea></label>
        <div class="field-row">
          <label class="field"><span>重要性</span><span class="range-row"><input name="importance" type="range" min="1" max="5" step="1" value="3"><span class="range-val">P3</span></span></label>
          <label class="field"><span>记忆空间</span><input name="space" placeholder="默认"></label>
        </div>
        <label class="field"><span>来源（可选）</span><input name="source" id="csource" value="${esc(preset.source)}"></label>
        <div class="field"><span>标签</span><div class="tagpick">${renderTagPicks()}</div></div>
        <div class="drawer-actions wide"><button type="button" class="btn primary" data-act="create">保存到本仓库</button></div>
      </form>
    </div>
    <div class="sec">
      <div class="sec-head">
        <span class="sec-icon">${icon('book')}</span>
        <div><h2>从 Git 提交提炼</h2><p>勾选踩坑或重大变更，直接写成记忆。</p></div>
      </div>
      <label class="field"><span>写入空间</span><input id="gitspace" placeholder="默认"></label>
      <div id="gitlist"><p class="muted">打开这一页时读取最近 30 条提交…</p></div>
      <div class="drawer-actions">
        <button type="button" class="btn" data-act="gitReload">重新读取</button>
        <button type="button" class="btn primary" data-act="gitImport">提炼所选</button>
      </div>
    </div>
  </section>

  <section id="moreapp" class="page${page('more')}">
    <div class="page-title"><h1>更多</h1><span>画像 · 数据 · AI</span></div>
    <div class="sec">
      <div class="sec-head">
        <span class="sec-icon">${icon('star')}</span>
        <div><h2>仓库画像</h2><p>置顶和 P5 进入常驻画像；其余只留检索索引，需要时再按条取回，少占 token。</p></div>
      </div>
      <div class="profile" id="profile">${renderProfile(store)}</div>
    </div>
    <div class="sec">
      <div class="sec-head">
        <span class="sec-icon">${icon('layers')}</span>
        <div><h2>导入 / 导出</h2><p>JSON 备份，或粘贴一段正文。</p></div>
      </div>
      <label class="field"><span>JSON 数据（可粘贴导入）</span><textarea id="iojson" rows="4" placeholder="点「复制 JSON」把当前记忆填进来"></textarea></label>
      <div class="drawer-actions">
        <button type="button" class="btn" data-act="exportCopy">复制 JSON</button>
        <button type="button" class="btn" data-act="exportWrite">写入仓库文件</button>
        <button type="button" class="btn primary" data-act="importJson">导入 JSON</button>
      </div>
      <div class="subsec">
        <h3 class="subsec-title">${icon('plus')}粘贴正文（md / txt）</h3>
        <label class="field"><span>标题</span><input id="iotitle" placeholder="留空用首行"></label>
        <label class="field"><span>正文</span><textarea id="iomd" rows="4" placeholder="把一段教训或约定贴在这里"></textarea></label>
        <label class="field"><span>空间</span><input id="iospace" placeholder="默认"></label>
        <div class="drawer-actions"><button type="button" class="btn primary" data-act="importText">导入这条正文</button></div>
      </div>
    </div>
    <div class="sec">
      <div class="sec-head">
        <span class="sec-icon">${icon('sparkle')}</span>
        <div><h2>AI 服务</h2><p>记忆提炼走独立通路，不占用开发 Agent 的 token。</p></div>
      </div>
      <section id="aiapp"><p class="muted">正在加载 AI 服务设置…</p></section>
    </div>
  </section>
  ${clientScript ? '' : '<p class="empty-title">面板脚本没有打进安装包。页面能看，按钮暂时不会动。请重新打包安装。</p>'}

  <div class="row-menu off" id="rowmenu" role="menu">
    <button type="button" class="menu-item" data-act="edit" data-id="">编辑</button>
    <button type="button" class="menu-item" data-act="archive" data-id="">归档</button>
    <button type="button" class="menu-item danger" data-act="delete" data-id="">删除</button>
  </div>
  <div class="confirm off" id="confirm">
    <p id="confirmtext"></p>
    <button type="button" class="btn danger" id="confirmok" data-act="confirmYes">确认</button>
    <button type="button" class="btn" data-act="confirmNo">取消</button>
  </div>
  <div class="overlay" id="overlay"><aside class="drawer" id="drawer"></aside></div>
  <div class="toast" id="toast"></div>

<script nonce="${nonce}">window.__AIMEM_BOOT=${bootJson};</script>
<script nonce="${nonce}">${clientScript}</script>
</body>
</html>`;
}
