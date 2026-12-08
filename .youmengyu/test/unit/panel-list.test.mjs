/**
 * 回归锁：记忆面板分页 + 行点击路由 + AI 整理按钮外形。
 *
 * 打包后的侧栏曾经用绝对定位虚拟行。下一行盖住置顶和「更多」，单击也打不开详情。
 * 滚动加载还会把旧页拼进新结果。现在按页替换，默认每页 10 条。
 * 空列表把高度写成 0 时，空状态会被裁掉。
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { test } from 'node:test';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const listApi = require(path.join(repoRoot, 'media', 'list-window.js'));
const panelJs = fs.readFileSync(path.join(repoRoot, 'media', 'panel.js'), 'utf8');
const panelTs = fs.readFileSync(path.join(repoRoot, 'src', 'panel.ts'), 'utf8');
const pkg = JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8'));

const row = (id) => ({
  id,
  t: '标题' + id,
  c: '正文' + id,
  g: ['事实'],
  p: 3,
  pin: false,
  ar: false,
  ex: false,
  s: '默认',
  u: 1,
  d: '刚刚',
});

test('分页默认每页 10 条，越界页码夹回合法页，不把两页拼在一起', () => {
  const first = listApi.pageSlice(25, 1, 10);
  assert.equal(first.page, 1);
  assert.equal(first.pageSize, 10);
  assert.equal(first.pageCount, 3);
  assert.equal(first.start, 0);
  assert.equal(first.end, 10);

  const mid = listApi.pageSlice(25, 2, 10);
  assert.equal(mid.start, 10);
  assert.equal(mid.end, 20);

  const last = listApi.pageSlice(25, 3, 10);
  assert.equal(last.start, 20);
  assert.equal(last.end, 25);

  const clamped = listApi.pageSlice(25, 9, 10);
  assert.equal(clamped.page, 3);
  assert.equal(clamped.start, 20);
  assert.notEqual(clamped.start, 0, '不能退回把后面的页追加到第一页');

  assert.equal(listApi.pageSlice(0, 1, 10).end, 0);
  assert.equal(listApi.pageSlice(10, 1, 10).pageCount, 1);
  assert.equal(listApi.clampPage(0, 25, 10), 1);
  assert.equal(listApi.pageCountOf(11, 10), 2);
});

test('AI 整理按钮与刷新不是同一套外形', () => {
  const cmd = (id) => pkg.contributes.commands.find((c) => c.command === id);
  const organize = cmd('aimemory.ai.organize');
  const refresh = cmd('aimemory.refresh');
  assert.equal(organize.icon, '$(sparkle)');
  assert.equal(refresh.icon, '$(refresh)');
  assert.notEqual(organize.icon, refresh.icon);
  assert.equal(organize.title, 'AI 立即整理记忆');
  assert.match(panelTs, /class="btn ai-organize"/);
  assert.match(panelTs, /data-act="aiOrganize"/);
  // 2026-12 合并顶部按钮：AI 整理只在工具条出现一次，···菜单不再重复
  const popSlice = panelTs.slice(panelTs.indexOf('id="menupop"'), panelTs.indexOf('</div>\n        </div>'));
  assert.doesNotMatch(popSlice, /data-act="aiOrganize"/);
  assert.doesNotMatch(popSlice, /data-act="import"|data-act="export"|data-act="search"/);
  // 2026-12 去重：AI设置按钮并入「更多」页，工具条不再放第二份入口
  assert.doesNotMatch(panelTs, /data-act="aiSettings"/);
  assert.doesNotMatch(panelTs, /icon\('gear'\)\}AI设置/);
  assert.match(panelTs, /icon\('sparkle'\)\}AI整理/);
  assert.match(panelTs, /游梦鱼·长记忆·\$\{repoName\}/);
  assert.match(panelTs, /id="q" type="text"/);
  assert.doesNotMatch(panelTs, /<h1>长记忆/);
  assert.match(panelJs, /sentAt: Date\.now\(\)/);
  assert.match(panelJs, /addEventListener\('keyup', askSoon\)/);
  assert.match(panelJs, /curTab === 'more'/);
  assert.match(panelTs, /data-act="refresh">\$\{icon\('refresh'\)\}刷新/);
  assert.match(panelTs, /\.btn\.ai-organize\s*\{[^}]*border-radius:\s*999px/);
  assert.match(panelTs, /#0b8f86/);
  assert.match(panelJs, /class="btn ai-organize" id="runConsolidateBtn"/);
  assert.match(panelJs, /AI 立即整理记忆/);
  assert.doesNotMatch(panelJs, /id="runConsolidateBtn">立即整理</);
  assert.match(panelTs, /list-window\.js/);
  assert.match(panelTs, /viewEpoch/);
  assert.match(panelTs, /PAGE_SIZE = 10/);
  assert.match(panelTs, /case 'page'/);
  assert.match(panelTs, /data-act="rowMenu"/);
  assert.match(panelTs, /type="button" class="row-main"/);
  assert.match(panelTs, /\.row \{[^}]*position: relative/);
  assert.doesNotMatch(panelTs, /\.row \{[^}]*position: absolute/);
  assert.doesNotMatch(panelTs, /case 'loadMore'/);
  assert.match(panelJs, /AiMemoryList\.pageSlice/);
  assert.match(panelJs, /data-act="rowMenu"/);
  assert.match(panelJs, /type="button" class="row-main"/);
  assert.match(panelJs, /type: 'page'/);
  assert.doesNotMatch(panelJs, /type: 'loadMore'/);
  assert.doesNotMatch(panelJs, /style="top:/);
  assert.match(panelTs, /\.row-tools \{ opacity: 1;/);
  assert.match(panelTs, /class="batchbar off" id="batchbar"/);
  assert.doesNotMatch(panelTs, /数字人记忆|导入数字人记忆/);
  const storeSrc = fs.readFileSync(path.join(repoRoot, 'src', 'store.ts'), 'utf8');
  const injectSrc = fs.readFileSync(path.join(repoRoot, 'src', 'inject.ts'), 'utf8');
  assert.match(storeSrc, /readFileSync\(file, 'utf-8'\) === data/);
  assert.match(storeSrc, /reloadOne\(file: string\)/);
  assert.match(injectSrc, /clipInject\(e\.content\)/);
  assert.match(fs.readFileSync(path.join(repoRoot, 'src', 'memory-merge.ts'), 'utf8'), /INJECT_CLIP = 160/);
});

function matchSel(el, sel) {
  if (!el || !sel) return false;
  if (sel.endsWith(':checked')) return !!el.checked && matchSel(el, sel.slice(0, -8));
  const named = /^\[name=([^\]]+)\]$/.exec(sel);
  if (named) return el.name === named[1];
  const inputNamed = /^input\[name=([^\]]+)\]$/.exec(sel);
  if (inputNamed) return el.tagName === 'INPUT' && el.name === inputNamed[1];
  const data = /^\[data-([a-zA-Z0-9_-]+)\]$/.exec(sel);
  if (data) return Object.prototype.hasOwnProperty.call(el.dataset, data[1]);
  if (sel === '.tab.on') return el.classList.contains('tab') && el.classList.contains('on');
  if (sel.startsWith('.')) return el.classList.contains(sel.slice(1));
  if (/^[a-z0-9]+$/i.test(sel)) return el.tagName === sel.toUpperCase();
  return false;
}

function queryAll(root, sel) {
  const out = [];
  const walk = (n) => {
    for (const c of n.children || []) {
      if (matchSel(c, sel)) out.push(c);
      walk(c);
    }
  };
  walk(root);
  return out;
}

function boot(opts = {}) {
  const messages = [];
  const ids = {};
  const listDocTop = opts.listDocTop == null ? 800 : opts.listDocTop;

  function applyAttrs(node, attrs) {
    const idm = /(?:^|\s)id="([^"]*)"/.exec(attrs);
    if (idm) {
      node.id = idm[1];
      ids[node.id] = node;
    }
    const cm = /(?:^|\s)class="([^"]*)"/.exec(attrs);
    if (cm) cm[1].split(/\s+/).forEach((c) => c && node.classList.add(c));
    const dm = /data-([a-zA-Z0-9_-]+)="([^"]*)"/g;
    let d;
    while ((d = dm.exec(attrs))) node.dataset[d[1]] = d[2];
    const nm = /(?:^|\s)name="([^"]*)"/.exec(attrs);
    if (nm) node.name = nm[1];
    const vm = /(?:^|\s)value="([^"]*)"/.exec(attrs);
    if (vm) node.value = vm[1];
    if (/(?:^|\s)checked(?:\s|=|$)/.test(attrs)) node.checked = true;
  }

  function makeEl(tag) {
    const el = {
      tagName: String(tag || 'div').toUpperCase(),
      id: '',
      name: '',
      children: [],
      parent: null,
      dataset: {},
      style: {},
      value: '',
      checked: false,
      textContent: '',
      className: '',
      _html: '',
      _listeners: {},
    };
    el.classList = {
      add(...cs) { cs.forEach((c) => c && this._set.add(c)); },
      remove(...cs) { cs.forEach((c) => this._set.delete(c)); },
      toggle(c, on) {
        if (on === undefined) {
          if (this._set.has(c)) { this._set.delete(c); return false; }
          this._set.add(c);
          return true;
        }
        if (on) this._set.add(c);
        else this._set.delete(c);
        return this._set.has(c);
      },
      contains: (c) => el.classList._set.has(c),
      _set: new Set(),
    };
    el.addEventListener = (type, fn) => { (el._listeners[type] ||= []).push(fn); };
    el.dispatch = (type, ev = {}) => {
      const e = { preventDefault() {}, ...ev };
      if (!e.target) e.target = el;
      for (const fn of el._listeners[type] || []) fn(e);
    };
    el.querySelector = (sel) => queryAll(el, sel)[0] || null;
    el.querySelectorAll = (sel) => queryAll(el, sel);
    el.closest = (sel) => {
      let n = el;
      while (n) {
        if (matchSel(n, sel)) return n;
        n = n.parent;
      }
      return null;
    };
    el.matches = (sel) => matchSel(el, sel);
    el.focus = () => { document.activeElement = el; };
    el.getBoundingClientRect = () => ({ top: 0, left: 0, width: 10, height: 10 });
    Object.defineProperty(el, 'innerHTML', {
      get() { return el._html; },
      set(h) {
        el._html = String(h ?? '');
        el.children = [];
        parseInto(el._html, el);
      },
    });
    return el;
  }

  const voidTags = new Set(['input', 'br', 'img', 'path', 'meta', 'link', 'hr', 'source']);
  function parseInto(html, parent) {
    const stack = [parent];
    const re = /<\/?([a-zA-Z0-9]+)([^>]*)>/g;
    let m;
    while ((m = re.exec(html))) {
      const tag = m[1].toLowerCase();
      const raw = m[0];
      if (raw.startsWith('</')) {
        for (let i = stack.length - 1; i > 0; i -= 1) {
          if (stack[i].tagName.toLowerCase() === tag) {
            stack.length = i;
            break;
          }
        }
        continue;
      }
      const node = makeEl(tag);
      applyAttrs(node, m[2] || '');
      const host = stack[stack.length - 1];
      node.parent = host;
      host.children.push(node);
      const selfClose = /\/>$/.test(raw) || voidTags.has(tag);
      if (!selfClose) stack.push(node);
    }
  }

  const document = {
    activeElement: null,
    _listeners: {},
    documentElement: null,
    addEventListener(type, fn) { (this._listeners[type] ||= []).push(fn); },
    dispatch(type, ev = {}) {
      const e = { preventDefault() {}, ...ev };
      if (!e.target) e.target = document;
      for (const fn of this._listeners[type] || []) fn(e);
    },
    getElementById: (id) => ids[id] || null,
    querySelector: () => null,
    querySelectorAll: () => [],
  };
  document.documentElement = makeEl('html');

  function register(id, tag) {
    const el = makeEl(tag || 'div');
    el.id = id;
    ids[id] = el;
    return el;
  }

  const q = register('q', 'input');
  const sort = register('sort', 'select');
  sort.value = 'relevance';
  const space = register('space', 'select');
  const archived = register('archived', 'input');
  const list = register('list', 'div');
  const listbox = register('listbox', 'main');
  const pager = register('pager', 'nav');
  const pageprev = register('pageprev', 'button');
  pageprev.dataset.act = 'pagePrev';
  const pagenext = register('pagenext', 'button');
  pagenext.dataset.act = 'pageNext';
  const pagecur = register('pagecur', 'b');
  const pagemax = register('pagemax', 'b');
  const rowmenu = register('rowmenu', 'div');
  rowmenu.classList.add('row-menu', 'off');
  rowmenu.innerHTML = [
    '<button type="button" class="menu-item" data-act="edit" data-id=""></button>',
    '<button type="button" class="menu-item" data-act="archive" data-id=""></button>',
    '<button type="button" class="menu-item danger" data-act="delete" data-id=""></button>',
  ].join('');
  const chips = register('chips', 'section');
  const stats = register('stats', 'section');
  const profile = register('profile', 'section');
  const overlay = register('overlay', 'div');
  const drawer = register('drawer', 'aside');
  const toastEl = register('toast', 'div');
  const totalEl = register('total', 'b');
  const selcountEl = register('selcount', 'b');
  const selmaster = register('selmaster', 'input');
  const selAllBtn = register('selallbtn', 'button');
  const selNoneBtn = register('selnone', 'button');
  const batchDelBtn = register('batchdel', 'button');
  const menubtn = register('menubtn', 'button');
  menubtn.dataset.act = 'menuToggle';
  const menupop = register('menupop', 'div');
  menupop.classList.add('menu-pop', 'off');
  menupop.offsetWidth = 196;
  menupop.offsetHeight = 120;
  const qclear = register('qclear', 'button');
  qclear.dataset.act = 'searchClear';
  const tabs = register('tabs', 'nav');
  const memapp = register('memapp', 'div');
  const aiapp = register('aiapp', 'section');
  const tabMem = makeEl('button');
  tabMem.classList.add('tab', 'on');
  tabMem.dataset.tab = 'memory';
  tabMem.parent = tabs;
  tabs.children.push(tabMem);
  const tabAi = makeEl('button');
  tabAi.classList.add('tab');
  tabAi.dataset.tab = 'ai';
  tabAi.parent = tabs;
  tabs.children.push(tabAi);

  list.getBoundingClientRect = () => ({
    top: listDocTop - (global.scrollY || 0),
    left: 0,
    width: 300,
    height: 400,
  });

  const windowListeners = {};
  global.window = global;
  global.document = document;
  global.scrollY = 0;
  global.innerHeight = opts.viewportH || 600;
  global.scrollTo = (x, y) => {
    global.scrollY = typeof x === 'object' && x ? (x.top || 0) : (y || 0);
  };
  global.requestAnimationFrame = (fn) => { fn(); return 1; };
  global.getComputedStyle = () => ({ getPropertyValue: (p) => (p === '--row-h' ? '76px' : '') });
  global.addEventListener = (type, fn) => { (windowListeners[type] ||= []).push(fn); };
  global.dispatch = (type, ev) => {
    for (const fn of windowListeners[type] || []) fn(ev);
  };
  global.acquireVsCodeApi = () => ({ postMessage: (m) => messages.push(JSON.parse(JSON.stringify(m))) });
  if (opts.boot) global.__AIMEM_BOOT = opts.boot;
  else delete global.__AIMEM_BOOT;

  try {
    vm.runInThisContext(panelJs, { filename: 'panel.js' });
  } finally {
    delete global.__AIMEM_BOOT;
  }

  function send(msg) { global.dispatch('message', { data: msg }); }
  function click(node) { document.dispatch('click', { target: node }); }
  function acts(type) { return messages.filter((m) => m.type === type); }

  return {
    messages, q, sort, space, archived, list, listbox, chips, drawer, toastEl, totalEl, selcountEl,
    selmaster, selAllBtn, selNoneBtn, batchDelBtn,
    tabs, memapp, aiapp, overlay, tabAi, pager, pageprev, pagenext, pagecur, pagemax, rowmenu,
    menubtn, menupop, qclear,
    send, click, acts, document,
  };
}

function resultMsg(over = {}) {
  const rows = over.rows || [row('r0'), row('r1'), row('r2')];
  return {
    type: 'results',
    epoch: over.epoch == null ? 1 : over.epoch,
    state: { query: '', tag: '', space: '', sort: 'relevance', archived: false, ...(over.state || {}) },
    emptyKind: over.emptyKind || (rows.length ? '' : 'filter'),
    statsHtml: '<div class="stat">1</div>',
    chipsHtml: '<button class="chip on" data-tag="">全部</button><button class="chip" data-tag="fact">事实</button>',
    spacesHtml: '<option value="">全部空间</option>',
    profileHtml: '<span class="muted">画像</span>',
    rows,
    total: over.total == null ? rows.length : over.total,
    page: over.page == null ? 1 : over.page,
    pageSize: over.pageSize == null ? 10 : over.pageSize,
  };
}

test('当前页整页绘制，翻页替换而不是滚动拼接', () => {
  const ui = boot();
  ui.messages.length = 0;
  const page1 = Array.from({ length: 10 }, (_, i) => row('r' + i));
  ui.send(resultMsg({ rows: page1, total: 25, page: 1, pageSize: 10 }));
  assert.match(ui.list.innerHTML, /data-row="r0"/);
  assert.match(ui.list.innerHTML, /data-row="r9"/);
  assert.doesNotMatch(ui.list.innerHTML, /data-row="r10"/);
  assert.doesNotMatch(ui.list.innerHTML, /style="top:/);
  assert.match(ui.list.innerHTML, /type="button"/);
  assert.match(ui.list.innerHTML, /data-act="rowMenu"/);
  assert.equal(ui.pagecur.textContent, '1');
  assert.equal(ui.pagemax.textContent, '3');
  assert.equal(ui.pageprev.disabled, true);
  assert.equal(ui.pagenext.disabled, false);
  ui.listbox.scrollTop = 400;
  ui.listbox.dispatch('scroll', {});
  assert.match(ui.list.innerHTML, /data-row="r0"/, '滚动不能把当前页拆掉或拼上下一页');

  ui.messages.length = 0;
  ui.click(ui.pagenext);
  assert.equal(ui.acts('page')[0].page, 2);
  const page2 = Array.from({ length: 10 }, (_, i) => row('r' + (i + 10)));
  ui.send(resultMsg({ rows: page2, total: 25, page: 2, pageSize: 10, epoch: 2 }));
  assert.doesNotMatch(ui.list.innerHTML, /data-row="r0"/);
  assert.match(ui.list.innerHTML, /data-row="r10"/);
  assert.equal((ui.list.innerHTML.match(/data-row="r10"/g) || []).length, 1);
  assert.equal(ui.pagecur.textContent, '2');
  assert.equal(ui.listbox.scrollTop, 400, '同一筛选翻页不把滚动清掉');
});

test('统计还没接管时，滚动不能把已画出的列表清成空状态', () => {
  const ui = boot();
  ui.list.innerHTML = '<div class="row" data-row="keep">保留</div>';
  global.dispatch('scroll', {});
  assert.match(ui.list.innerHTML, /data-row="keep"/);
  assert.equal(ui.totalEl.textContent, '');
});

test('首屏引导带上真实条数，全选按总数计，取消一条只减一条', () => {
  const state = { query: '', tag: '', space: '', sort: 'relevance', archived: false };
  const ui = boot({
    listDocTop: 0,
    boot: {
      total: 5,
      rows: [row('a'), row('b'), row('c')],
      emptyKind: '',
      state,
    },
  });
  assert.equal(ui.totalEl.textContent, '5');
  assert.equal(ui.selcountEl.textContent, '0');
  assert.equal(ui.batchDelBtn.disabled, true);
  assert.equal(ui.selNoneBtn.disabled, true);

  const selAll = { dataset: { act: 'selAll' }, closest: (s) => (s === '[data-act]' ? selAll : null) };
  ui.click(selAll);
  assert.equal(ui.selcountEl.textContent, '5');
  assert.equal(ui.selmaster.checked, true);
  assert.equal(ui.selmaster.indeterminate, false);
  assert.equal(ui.batchDelBtn.disabled, false);
  assert.equal(ui.selAllBtn.classList.contains('on'), true);
  assert.match(ui.list.innerHTML, /data-sel="a"[^>]*checked/);

  const box = ui.list.querySelectorAll('[data-sel]')[0];
  box.checked = false;
  ui.document.dispatch('change', { target: box });
  assert.equal(ui.selcountEl.textContent, '4');
  assert.equal(ui.selmaster.checked, false);
  assert.equal(ui.selmaster.indeterminate, true);

  ui.messages.length = 0;
  ui.send(resultMsg({ rows: [row('a'), row('b'), row('c')], total: 5, epoch: 1, state }));
  assert.equal(ui.selcountEl.textContent, '4', '同一筛选的回包不能把已选清掉');

  const batch = { dataset: { act: 'batchDelete' }, closest: (s) => (s === '[data-act]' ? batch : null) };
  ui.messages.length = 0;
  ui.click(batch);
  const msg = ui.acts('batchDelete')[0];
  assert.equal(msg.all, true);
  assert.deepEqual(msg.ids, []);
  assert.deepEqual(msg.except, ['a']);

  const selNone = { dataset: { act: 'selNone' }, closest: (s) => (s === '[data-act]' ? selNone : null) };
  ui.click({ nodeType: 3, parentElement: selNone });
  assert.equal(ui.selcountEl.textContent, '0');

  ui.selmaster.checked = true;
  ui.document.dispatch('change', { target: ui.selmaster });
  assert.equal(ui.selcountEl.textContent, '5');
  ui.selmaster.checked = false;
  ui.document.dispatch('change', { target: ui.selmaster });
  assert.equal(ui.selcountEl.textContent, '0');
  assert.equal(ui.batchDelBtn.disabled, true);
});

test('批量条的条数来自筛选结果，不再写死 0', () => {
  assert.match(panelTs, /window\.__AIMEM_BOOT=/);
  assert.match(panelTs, /id="total">\$\{matched\.length\}/);
  assert.match(panelTs, /id="selmaster"/);
  assert.match(panelTs, /id="batchdel"/);
  assert.match(panelTs, /msg\.except/);
  assert.doesNotMatch(panelTs, /id="total">0</);
  assert.match(panelJs, /if \(!live \|\| !list\) return/);
  assert.match(panelJs, /exceptCount/);
});

test('空列表保持可看见的空状态，不再把高度打成 0', () => {
  const ui = boot();
  ui.send(resultMsg({ rows: [], total: 0, emptyKind: 'none' }));
  assert.equal(ui.list.style.height, 'auto');
  assert.equal(ui.listbox.classList.contains('is-empty'), true);
  assert.match(ui.list.innerHTML, /还没有记忆/);
  assert.notEqual(ui.list.style.height, '0px');
});

test('筛选不变不抢滚动；筛选一变就回顶并清掉勾选', () => {
  const ui = boot();
  ui.send(resultMsg());
  ui.listbox.scrollTop = 400;
  ui.send(resultMsg({ epoch: 2 }));
  assert.equal(ui.listbox.scrollTop, 400);
  ui.listbox.scrollTop = 0;
  ui.listbox.dispatch('scroll', {});
  const box = ui.list.querySelectorAll('[data-sel]')[0];
  box.checked = true;
  ui.document.dispatch('change', { target: box });
  assert.equal(ui.selcountEl.textContent, '1');
  ui.send(resultMsg({ epoch: 3, state: { query: '鱼' } }));
  assert.equal(ui.listbox.scrollTop, 0);
  assert.equal(ui.selcountEl.textContent, '0');
});

test('重复回包和翻页都按当前页替换，不会把行加倍', () => {
  const ui = boot({ listDocTop: 0 });
  ui.send(resultMsg({ rows: [row('a'), row('b')], total: 4, page: 1, pageSize: 2, epoch: 4 }));
  assert.equal(ui.acts('page').length, 0, '当前页已满额展示时不再自动要下一页');
  ui.send(resultMsg({ rows: [row('a'), row('b')], total: 4, page: 1, pageSize: 2, epoch: 4 }));
  assert.equal((ui.list.innerHTML.match(/data-row="a"/g) || []).length, 1);
  ui.send(resultMsg({ rows: [row('c'), row('d')], total: 4, page: 2, pageSize: 2, epoch: 5 }));
  assert.doesNotMatch(ui.list.innerHTML, /data-row="a"/);
  assert.equal((ui.list.innerHTML.match(/data-row="c"/g) || []).length, 1);
});

test('列表与抽屉上的交互都会发到对应消息', async () => {
  const ui = boot({ listDocTop: 0 });
  ui.messages.length = 0;
  ui.send(resultMsg({ rows: [row('e1'), row('e2'), row('e3')], total: 3 }));
  ui.messages.length = 0;

  const findAct = (act) => ui.list.querySelectorAll('[data-act]').find((n) => n.dataset.act === act);
  ui.click(findAct('detail'));
  ui.click(findAct('pin'));
  ui.click(findAct('rowMenu'));
  assert.equal(ui.rowmenu.classList.contains('off'), false, '更多菜单要浮出，不能被行裁掉');
  const menuAct = (act) => ui.rowmenu.querySelectorAll('[data-act]').find((n) => n.dataset.act === act);
  assert.equal(menuAct('edit').dataset.id, 'e1');
  ui.click(menuAct('edit'));
  ui.click(findAct('rowMenu'));
  ui.click(menuAct('archive'));
  ui.click(findAct('rowMenu'));
  ui.click(menuAct('delete'));
  assert.deepEqual(ui.acts('detail').map((m) => m.id), ['e1']);
  assert.deepEqual(ui.acts('pin').map((m) => m.id), ['e1']);
  assert.deepEqual(ui.acts('edit').map((m) => m.id), ['e1']);
  assert.deepEqual(ui.acts('archive').map((m) => m.id), ['e1']);
  assert.deepEqual(ui.acts('delete').map((m) => m.id), ['e1']);

  const box = ui.list.querySelectorAll('[data-sel]')[0];
  ui.messages.length = 0;
  ui.click(box);
  assert.equal(ui.acts('detail').length, 0, '勾选框不能误开详情');
  box.checked = true;
  ui.document.dispatch('change', { target: box });
  assert.equal(ui.selcountEl.textContent, '1');

  const selAll = { dataset: { act: 'selAll' }, closest: (s) => (s === '[data-act]' ? selAll : null) };
  ui.click(selAll);
  assert.equal(ui.selcountEl.textContent, '3');
  const selNone = { dataset: { act: 'selNone' }, closest: (s) => (s === '[data-act]' ? selNone : null) };
  ui.click(selNone);
  assert.equal(ui.selcountEl.textContent, '0');
  const batch = { dataset: { act: 'batchDelete' }, closest: (s) => (s === '[data-act]' ? batch : null) };
  ui.click(batch);
  assert.match(ui.toastEl.textContent, /先勾选/);
  ui.click(selAll);
  ui.messages.length = 0;
  ui.click(batch);
  assert.equal(ui.acts('batchDelete')[0].all, true);

  const scan = { dataset: { act: 'scan' }, closest: (s) => (s === '[data-act]' ? scan : null) };
  const cleanup = { dataset: { act: 'cleanup', kind: 'duplicate' }, closest: (s) => (s === '[data-act]' ? cleanup : null) };
  const refresh = { dataset: { act: 'refresh' }, closest: (s) => (s === '[data-act]' ? refresh : null) };
  const ai = { dataset: { act: 'aiOrganize' }, closest: (s) => (s === '[data-act]' ? ai : null) };
  const rollback = { dataset: { act: 'rollback', id: 'e1', vindex: '2' }, closest: (s) => (s === '[data-act]' ? rollback : null) };
  ui.messages.length = 0;
  ui.click(scan);
  ui.click(cleanup);
  ui.click(refresh);
  ui.click(ai);
  ui.click(rollback);
  assert.equal(ui.acts('scan').length, 1);
  assert.deepEqual(ui.acts('cleanup')[0].kinds, ['duplicate']);
  assert.equal(ui.acts('action').find((m) => m.action === 'refresh').action, 'refresh');
  assert.equal(ui.acts('action').find((m) => m.action === 'aiOrganize').action, 'aiOrganize');
  assert.equal(ui.acts('rollback')[0].index, 2);

  ui.chips.dispatch('click', { target: ui.chips.querySelectorAll('[data-tag]').find((n) => n.dataset.tag === 'fact') });
  assert.equal(ui.acts('query').at(-1).state.tag, 'fact');

  ui.sort.value = 'recent';
  ui.sort.dispatch('change', {});
  assert.equal(ui.acts('query').at(-1).state.sort, 'recent');
  ui.space.value = 'notes';
  ui.space.dispatch('change', {});
  assert.equal(ui.acts('query').at(-1).state.space, 'notes');
  ui.archived.checked = true;
  ui.archived.dispatch('change', {});
  assert.equal(ui.acts('query').at(-1).state.archived, true);

  ui.q.value = '游梦';
  ui.q.dispatch('input', {});
  await new Promise((r) => setTimeout(r, 250));
  assert.equal(ui.acts('query').at(-1).state.query, '游梦');
  assert.equal(typeof ui.acts('query').at(-1).sentAt, 'number');

  ui.messages.length = 0;
  ui.q.value = '立即';
  ui.q.dispatch('keydown', { key: 'Enter' });
  assert.equal(ui.acts('query').at(-1).state.query, '立即');

  ui.messages.length = 0;
  ui.q.value = '键起';
  ui.q.dispatch('keyup', {});
  await new Promise((r) => setTimeout(r, 250));
  assert.equal(ui.acts('query').at(-1).state.query, '键起');

  const settingsBtn = { dataset: { act: 'aiSettings' }, closest: (s) => (s === '[data-act]' ? settingsBtn : null) };
  ui.messages.length = 0;
  ui.click(settingsBtn);
  assert.equal(ui.acts('action').find((m) => m.action === 'aiSettings').action, 'aiSettings');

  ui.messages.length = 0;
  ui.document.dispatch('keydown', { key: '/' });
  assert.equal(ui.document.activeElement, ui.q);
  ui.document.dispatch('keydown', { key: 'Escape' });
  assert.equal(ui.acts('closed').length, 1);

  ui.send({
    type: 'editor',
    html: `<form data-id="e1">
      <input name="title" value="标题">
      <input name="content" value="正文">
      <input name="importance" value="4">
      <input name="space" value="demo">
      <input name="pinned" type="checkbox" checked>
      <input name="expiresAt" value="">
      <input name="meta" value="k=v">
      <input name="tag" type="checkbox" value="fact" checked>
      <button type="button" data-act="save">保存</button>
    </form>`,
  });
  assert.equal(ui.overlay.classList.contains('show'), true);
  ui.messages.length = 0;
  ui.click(ui.drawer.querySelector('[data-act]'));
  const saved = ui.acts('update')[0];
  assert.equal(saved.id, 'e1');
  assert.equal(saved.patch.title, '标题');
  assert.equal(saved.patch.content, '正文');
  assert.equal(saved.patch.importance, 4);
  assert.equal(saved.patch.space, 'demo');
  assert.equal(saved.patch.pinned, true);
  assert.deepEqual(saved.patch.tags, ['fact']);
  assert.deepEqual(saved.patch.metadata, { k: 'v' });

  ui.tabs.dispatch('click', { target: ui.tabAi });
  assert.equal(ui.acts('tab')[0].tab, 'ai');
  assert.equal(ui.memapp.classList.contains('off'), true);

  ui.send({
    type: 'aiState',
    prefs: {
      lane: 'free', offlineId: '', onlineId: '', freeId: '',
      autoRecord: true, autoConsolidate: true, consolidateHours: 24,
      maxAutoEntries: 5, freeTimeoutSec: 20, freeFailover: true, chatWatchPatterns: [],
    },
    providers: [], presets: [], protocols: [{ id: 'openai', label: 'OpenAI' }],
    lanes: [{ id: 'free', label: '免费' }], log: [], presetDetails: [],
  });
  const btn = ui.document.getElementById('runConsolidateBtn');
  assert.ok(btn, '设置页应渲染 AI 整理按钮');
  assert.equal(btn.classList.contains('ai-organize'), true);
  assert.equal(btn.classList.contains('btn'), true);
  assert.match(ui.aiapp.innerHTML, /AI 立即整理记忆/);
  ui.messages.length = 0;
  btn.dispatch('click', {});
  assert.equal(ui.acts('runConsolidate').length, 1);

  ui.send({ type: 'toast', text: '已置顶', kind: '' });
  assert.match(ui.toastEl.textContent, /已置顶/);
  ui.send({ type: 'scanReport', html: '<button data-act="close">关闭</button>' });
  assert.equal(ui.overlay.classList.contains('show'), true);
  ui.click(ui.drawer.querySelector('[data-act]'));
  assert.equal(ui.overlay.classList.contains('show'), false);
});

test('更多菜单用固定定位，靠底时翻到按钮上方，滚动列表就收起', () => {
  assert.match(panelTs, /\.menu-pop\s*\{[^}]*position:\s*fixed/);
  assert.match(panelTs, /z-index:\s*50/);
  assert.match(panelJs, /function placeMenu/);
  assert.match(panelTs, /id="memtools"/);
  assert.match(panelTs, /class="foot-bit"/);
  assert.match(panelTs, /id="total">\$\{matched\.length\}/);

  const ui = boot({ viewportH: 200 });
  ui.menubtn.getBoundingClientRect = () => ({ top: 160, bottom: 184, left: 240, right: 268, width: 28, height: 24 });
  ui.click(ui.menubtn);
  assert.equal(ui.menupop.classList.contains('off'), false);
  const top = parseFloat(ui.menupop.style.top);
  assert.ok(top < 160, '靠近底部时菜单应翻到按钮上方，避免被列表挡住');
  ui.listbox.dispatch('scroll', {});
  assert.equal(ui.menupop.classList.contains('off'), true);
});

test('搜索可一键清空，结果数留在搜索框', () => {
  assert.match(panelTs, /id="qclear"/);
  assert.match(panelTs, /class="search-count"/);
  assert.match(panelJs, /searchClear/);
  const ui = boot();
  assert.equal(ui.qclear.classList.contains('off'), true);
  ui.q.value = '仓库';
  ui.q.dispatch('input', {});
  assert.equal(ui.qclear.classList.contains('off'), false);
  ui.messages.length = 0;
  ui.click(ui.qclear);
  assert.equal(ui.q.value, '');
  assert.equal(ui.qclear.classList.contains('off'), true);
  assert.equal(ui.acts('query').at(-1).state.query, '');
});
