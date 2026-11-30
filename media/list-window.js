/* 记忆列表的纯计算：分页窗口。
 * 不碰 DOM。浏览器里随 panel.js 拼进同一段脚本；Node 测试可 require。
 *
 * 打包后的侧栏里，绝对定位虚拟行会互相盖住，单击、置顶和「更多」都点不中。
 * 列表改成按页切片，默认每页 10 条，当前页整页绘制。
 */
var AiMemoryList = (function () {
  function pageCountOf(total, pageSize) {
    var size = Math.max(1, Number(pageSize) || 10);
    var n = Math.max(0, Number(total) || 0);
    if (!n) return 1;
    return Math.max(1, Math.ceil(n / size));
  }

  function clampPage(page, total, pageSize) {
    var count = pageCountOf(total, pageSize);
    var p = Math.floor(Number(page));
    if (!isFinite(p) || p < 1) return 1;
    if (p > count) return count;
    return p;
  }

  /** 当前页在全量结果中的切片。页码越界会夹回合法页，不会把两页拼在一起。 */
  function pageSlice(total, page, pageSize) {
    var size = Math.max(1, Number(pageSize) || 10);
    var n = Math.max(0, Number(total) || 0);
    var p = clampPage(page, n, size);
    var start = (p - 1) * size;
    var end = Math.min(n, start + size);
    return {
      page: p,
      pageSize: size,
      pageCount: pageCountOf(n, size),
      start: start,
      end: end,
    };
  }

  return { pageCountOf: pageCountOf, clampPage: clampPage, pageSlice: pageSlice };
})();

if (typeof globalThis !== 'undefined') globalThis.AiMemoryList = AiMemoryList;
if (typeof module === 'object' && module && module.exports) module.exports = AiMemoryList;
