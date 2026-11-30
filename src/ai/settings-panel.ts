/**
 * AI 服务设置控制器：不再独立开编辑器面板，而是嵌入侧边栏记忆面板的「AI 服务」标签页。
 * 三通路选择（离线/在线/免费）、服务源增删改查与测试连接、自动记录/整理开关、运行日志。
 * 密钥输入只单向写进 SecretStorage，回显只给末 4 位。
 * 消息协议：aiState/toast/testResult 下行；savePrefs/selectProvider/saveProvider/
 * deleteProvider/testProvider/runRecord/runConsolidate/captureEditor 上行（由 MemoryPanel 转发）。
 */
import * as vscode from 'vscode';
import { AI_LANES, type ChatLane } from './core';
import type { AiEngine, Provider } from './engine';
import { PRESETS } from './presets';
import type { MemoryOrganizer } from './organize';

const LANE_LABEL: Record<ChatLane, string> = { offline: '离线', online: '在线', free: '免费' };
const PROTOCOL_LABEL: Record<string, string> = {
  openai: 'OpenAI 兼容',
  azure: 'Azure',
  anthropic: 'Anthropic',
  gemini: 'Gemini',
  ollama: 'Ollama',
  'text-get': 'Text GET（Pollinations）',
};

type SettingsDeps = {
  engine: AiEngine;
  organizer: MemoryOrganizer;
};

/** 设置页上行消息类型（panel.ts 据此转发给控制器） */
export const AI_SETTINGS_MSGS: readonly string[] = [
  'savePrefs',
  'selectProvider',
  'saveProvider',
  'deleteProvider',
  'testProvider',
  'runRecord',
  'runConsolidate',
  'captureEditor',
];

export class AiSettingsController {
  /** 侧栏和编辑区各有一块页面，设置状态要同时推到每一块，不能只留给后打开的那块 */
  private views = new Set<vscode.Webview>();

  constructor(
    private deps: SettingsDeps,
    context: vscode.ExtensionContext
  ) {
    context.subscriptions.push(
      deps.engine.onChange(() => {
        void this.push();
      })
    );
  }

  /** 记忆面板的 webview 创建时登记。销毁走 unwatch，避免把另一块页面也清掉 */
  setView(view?: vscode.Webview): void {
    if (view) this.views.add(view);
  }

  unwatch(view: vscode.Webview): void {
    this.views.delete(view);
  }

  private notify(text: string, kind: string | undefined, origin?: vscode.Webview): void {
    const msg = { type: 'toast', text, kind };
    const seen = new Set<vscode.Webview>();
    const send = (view?: vscode.Webview) => {
      if (!view || seen.has(view)) return;
      seen.add(view);
      void view.postMessage(msg);
    };
    send(origin);
    for (const view of this.views) send(view);
  }

  private async pushTo(webview: vscode.Webview): Promise<void> {
    const engine = this.deps.engine;
    const providers = await Promise.all(
      engine.providers.map(async (p) => ({
        ...p,
        keyHint: p.keyless ? '（免密钥）' : await engine.keyHint(p.id),
      }))
    );
    await webview.postMessage({
      type: 'aiState',
      prefs: engine.prefs,
      providers,
      presets: PRESETS.map((p) => ({ id: p.id, name: p.name, lane: p.lane, needsKey: p.needsKey, protocol: p.protocol ?? 'openai' })),
      presetDetails: PRESETS.map((p) => ({ id: p.id, baseUrl: p.baseUrl, model: p.model })),
      protocols: Object.entries(PROTOCOL_LABEL).map(([id, label]) => ({ id, label })),
      lanes: AI_LANES.map((l) => ({ id: l, label: LANE_LABEL[l] })),
      log: this.deps.organizer.getLog().slice(0, 12),
    });
  }

  /** 推送当前设置状态（切到 AI 标签页 / 引擎配置变化时调用） */
  async push(): Promise<void> {
    for (const view of this.views) {
      try {
        await this.pushTo(view);
      } catch {
        this.views.delete(view);
      }
    }
  }

  /** 处理设置页上行消息（MemoryPanel 转发） */
  async handle(msg: { type: string; [k: string]: unknown }, webview: vscode.Webview): Promise<void> {
    this.setView(webview);
    const engine = this.deps.engine;
    const organizer = this.deps.organizer;
    const toast = (text: string, kind?: string) => this.notify(text, kind, webview);
    switch (msg.type) {
      case 'savePrefs': {
        engine.savePrefs((msg.prefs ?? {}) as Record<string, never>);
        organizer.restart();
        toast('已保存偏好');
        return;
      }
      case 'selectProvider': {
        const prefs = engine.selectProvider(String(msg.id));
        // 切通路后同步整组偏好到 organizer
        organizer.restart();
        toast(`当前通路：${LANE_LABEL[prefs.lane]}`, 'ok');
        return;
      }
      case 'saveProvider': {
        const p = (msg.provider ?? {}) as Partial<Provider> & { lane?: string };
        if (!p.name || !p.baseUrl || !p.model || !p.lane) {
          toast('名称、地址、模型不能为空', 'err');
          return;
        }
        const row = engine.upsertProvider({
          id: p.id,
          name: p.name,
          baseUrl: p.baseUrl,
          model: p.model,
          protocol: (p.protocol as Provider['protocol']) || undefined,
          apiVersion: p.apiVersion || undefined,
          lane: p.lane as ChatLane,
          keyless: Boolean(p.keyless),
        });
        if (typeof msg.key === 'string' && msg.key) await engine.setKey(row.id, msg.key.trim());
        engine.selectProvider(row.id);
        organizer.restart();
        toast(`已保存服务源「${row.name}」并设为当前通路`);
        return;
      }
      case 'deleteProvider': {
        const ok = engine.removeProvider(String(msg.id));
        toast(ok ? '已删除' : '内置免费源不能删除', ok ? 'ok' : 'err');
        return;
      }
      case 'testProvider': {
        toast('正在测试连接…');
        const r = await engine.testProvider(String(msg.id));
        const result = { type: 'testResult', id: String(msg.id), ...r };
        void webview.postMessage(result);
        for (const view of this.views) {
          if (view !== webview) void view.postMessage(result);
        }
        return;
      }
      case 'runRecord': {
        toast('正在运行主动记录…');
        const entry = await organizer.flush('record');
        toast(entry.error ? `记录失败：${entry.error}` : entry.detail, entry.error ? 'err' : 'ok');
        return;
      }
      case 'runConsolidate': {
        toast('正在运行整理…');
        const entry = await organizer.consolidate();
        toast(entry.error ? `整理失败：${entry.error}` : entry.detail, entry.error ? 'err' : 'ok');
        return;
      }
      case 'captureEditor': {
        const text = organizer.captureActiveEditor();
        toast(text, text.indexOf('没有') === 0 ? 'err' : 'ok');
        return;
      }
      default:
        return;
    }
  }
}
