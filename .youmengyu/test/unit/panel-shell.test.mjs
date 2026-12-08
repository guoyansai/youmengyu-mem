/**
 * 回归锁：打包安装后侧边栏要能打开，页面都在插件内切换。
 * 视图提供器必须在读盘之前注册，激活事件要带上 onView，确认和导入不再走系统弹窗。
 */
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

test('安装后打开视图：先注册提供器，激活事件包含 onView', () => {
  const ext = read('src/extension.ts');
  const pkg = JSON.parse(read('package.json'));
  assert.ok(pkg.activationEvents.includes('onView:aimemory.panel'));
  assert.match(ext, /registerWebviewViewProvider\(MemoryPanel\.viewId, panel\)/);
  assert.doesNotMatch(ext, /retainContextWhenHidden/);
  const panelSrc = read('src/panel.ts');
  assert.match(panelSrc, /isCursorHost\(\)/);
  assert.match(panelSrc, /createWebviewPanel\(\s*'aimemory\.editor'/);
  assert.match(panelSrc, /if \(!isCursorHost\(\)\)/);
  assert.equal(pkg.contributes.views.aimemory[0].visibility, 'visible');
  const registerAt = ext.indexOf('registerWebviewViewProvider');
  const bindAt = ext.indexOf('store.bindWorkspace()');
  assert.ok(registerAt > 0 && bindAt > registerAt, '读记忆必须发生在视图提供器注册之后');
  assert.match(ext, /new MemoryStore\(\{ defer: true \}\)/);
});

test('标签页都在插件里，不再用选择框、输入框或文件对话框', () => {
  const panel = read('src/panel.ts');
  const ext = read('src/extension.ts');
  const client = read('media/panel.js');
  for (const id of ['memory', 'write', 'more']) {
    assert.match(panel, new RegExp(`data-tab="${id}"`));
  }
  assert.match(panel, /id="writeapp"/);
  assert.match(panel, /id="composeform"/);
  assert.match(panel, /id="gitlist"/);
  assert.match(panel, /id="profile"/);
  assert.match(panel, /id="aiapp"/);
  assert.match(panel, /导入 JSON/);
  assert.match(panel, /id="confirm"/);
  assert.doesNotMatch(panel, /数字人记忆|导入数字人记忆/);
  assert.match(client, /function setTab/);
  assert.match(client, /writeapp/);
  assert.doesNotMatch(panel, /showQuickPick|showInputBox|showOpenDialog|showSaveDialog|showWarningMessage/);
  assert.match(panel, /createWebviewPanel\(\s*'aimemory\.editor'/);
  assert.doesNotMatch(ext, /showQuickPick|showInputBox|showOpenDialog|showSaveDialog|showWarningMessage|createWebviewPanel/);
  assert.equal(fs.existsSync(path.join(repoRoot, 'src/search.ts')), false);
});

test('首屏变轻，脚本读失败时页面仍能说明原因', () => {
  const panel = read('src/panel.ts');
  assert.match(panel, /FIRST_PAINT/);
  assert.match(panel, /readClientScript\(context\)/);
  assert.match(panel, /面板脚本没有打进安装包/);
  assert.match(panel, /localResourceRoots: \[this\.context\.extensionUri\]/);
  assert.match(panel, /filteredEntries/);
});

test('顶部工具条按钮只留一份：AI整理在工具条，···菜单不重复导航与搜索', () => {
  const panel = read('src/panel.ts');
  const pop = panel.slice(panel.indexOf('id="menupop"'), panel.indexOf('</div>\n        </div>'));
  // AI 整理只在工具条出现一次；菜单里不再有重复项和纯导航项
  assert.match(panel, /data-act="aiOrganize"[\s\S]*?AI整理/);
  assert.doesNotMatch(pop, /data-act="aiOrganize"/);
  assert.doesNotMatch(pop, /data-act="import"|data-act="export"|data-act="search"/);
  for (const act of ['scan', 'inject', 'copyAll', 'refresh']) {
    assert.match(pop, new RegExp(`data-act="${act}"`));
  }
  // 写入页与工具条去重：新建 / AI设置 按钮已去掉，功能由「写入」标签和「更多」页承载
  assert.doesNotMatch(panel, /data-act="add" title="新建记忆"/);
  assert.doesNotMatch(panel, /data-act="aiSettings"/);
  // 白名单同步收窄，死键不再放行
  const whitelist = panel.slice(panel.indexOf('ACTION_COMMANDS'), panel.indexOf('};', panel.indexOf('ACTION_COMMANDS')));
  assert.doesNotMatch(whitelist, /git:|search:|import:|export:/);
});
