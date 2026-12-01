/**
 * 把只读记忆 MCP 装到当前仓库。
 * 服务脚本放进已忽略的 .youmengyu/.local/mcp/，配置用相对路径，不写本机绝对路径。
 */
import * as fs from 'fs';
import * as path from 'path';

export const MCP_RUNTIME_FILES = ['mcp-server.js', 'rag-react.js', 'rank.js'];
export const MCP_SERVER_NAME = 'youmengyu-mem';

export interface McpSpec {
  command: string;
  args: string[];
  env: Record<string, string>;
}

export function cursorEntry(spec: McpSpec): Record<string, unknown> {
  return { command: spec.command, args: spec.args, env: spec.env };
}

export function vscodeEntry(spec: McpSpec): Record<string, unknown> {
  return { type: 'stdio', command: spec.command, args: spec.args, env: spec.env };
}

/** 只改本服务这一项。JSON 解析失败则不覆盖原文件。 */
export function mergeMcpJson(
  raw: string | null,
  bucket: 'mcpServers' | 'servers',
  name: string,
  entry: Record<string, unknown>
): { text: string; changed: boolean; error?: string } {
  let doc: Record<string, unknown> = {};
  if (raw && raw.trim()) {
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return { text: raw, changed: false, error: 'mcp 配置不是对象，已跳过' };
      }
      doc = parsed as Record<string, unknown>;
    } catch {
      return { text: raw, changed: false, error: 'mcp 配置无法解析，已跳过' };
    }
  }
  const prevBucket = doc[bucket];
  const servers =
    prevBucket && typeof prevBucket === 'object' && !Array.isArray(prevBucket)
      ? { ...(prevBucket as Record<string, unknown>) }
      : {};
  const prev = servers[name];
  if (JSON.stringify(prev) === JSON.stringify(entry)) {
    return { text: raw && raw.trim() ? raw : `${JSON.stringify(doc, null, 2)}\n`, changed: false };
  }
  servers[name] = entry;
  doc[bucket] = servers;
  return { text: `${JSON.stringify(doc, null, 2)}\n`, changed: true };
}

function readText(file: string): string | null {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

function writeIfChanged(file: string, next: string): boolean {
  if (readText(file) === next) return false;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, next, 'utf8');
  return true;
}

/** 复制编译产物。缺文件返回 missing；内容相同不写盘。 */
export function copyRuntime(distDir: string, destDir: string): 'updated' | 'unchanged' | 'missing' {
  for (const name of MCP_RUNTIME_FILES) {
    if (!fs.existsSync(path.join(distDir, name))) return 'missing';
  }
  let updated = false;
  fs.mkdirSync(destDir, { recursive: true });
  for (const name of MCP_RUNTIME_FILES) {
    const text = fs.readFileSync(path.join(distDir, name), 'utf8');
    if (writeIfChanged(path.join(destDir, name), text)) updated = true;
  }
  return updated ? 'updated' : 'unchanged';
}

export interface InstallMcpOptions {
  root: string;
  distDir: string;
  storageRel: string;
  enabled: boolean;
}

/** 注册 Cursor 与 VS Code 的项目级 MCP。关闭时不删用户已有配置。 */
export function installMemoryMcp(opts: InstallMcpOptions): string[] {
  if (!opts.enabled) return [];
  const notes: string[] = [];
  const runtimeDir = path.join(opts.root, '.youmengyu', '.local', 'mcp');
  const copied = copyRuntime(opts.distDir, runtimeDir);
  if (copied === 'missing') return ['MCP 运行文件还没编译，跳过注册'];
  if (copied === 'updated') notes.push('已更新本机 MCP 服务');
  const spec: McpSpec = {
    command: 'node',
    args: ['.youmengyu/.local/mcp/mcp-server.js'],
    env: { AIMEMORY_STORAGE: opts.storageRel.replace(/\\/g, '/') },
  };
  const targets: Array<{ file: string; bucket: 'mcpServers' | 'servers'; entry: Record<string, unknown> }> = [
    { file: path.join(opts.root, '.cursor', 'mcp.json'), bucket: 'mcpServers', entry: cursorEntry(spec) },
    { file: path.join(opts.root, '.vscode', 'mcp.json'), bucket: 'servers', entry: vscodeEntry(spec) },
  ];
  for (const target of targets) {
    const merged = mergeMcpJson(readText(target.file), target.bucket, MCP_SERVER_NAME, target.entry);
    if (merged.error) {
      notes.push(`${path.basename(path.dirname(target.file))}/${path.basename(target.file)} ${merged.error}`);
      continue;
    }
    if (merged.changed && writeIfChanged(target.file, merged.text)) {
      notes.push(`已注册 ${path.basename(path.dirname(target.file))}/${path.basename(target.file)}`);
    }
  }
  return notes;
}
