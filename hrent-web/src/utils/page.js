/**
 * 存量列表接口的分页工具（双模式）。
 *
 * 后端事实（P1-01 之后，逐条核对 mapper）：
 *   `BaseService.findPage()` → `dao.findList(entity)` 已带 `limit #{page.start}, #{page.pageSize}`，
 *   并额外调用 `dao.findCount(entity)` 回填真实总数。
 *   ⇒ `data.list` 是「当前页」，`data.count` 是「全量条数」。
 *
 * 历史事实（更早的版本）：
 *   findPage 既没有 LIMIT 也没有 setCount，`data.list` 是全部匹配行、`data.count` 恒 0，
 *   前端只能拿全量自己做本地切片。
 *
 * [A-P1] 两套语义不能混着用：如果继续按「全量」去切已经 LIMIT 过的 list，
 * 第 2 页会变成 `list.slice(10, 20)`——而后端只给了第 2 页那 10 行，切片结果恒为空数组，
 * 表现就是「点第 2 页表格变空」。所以这里按响应形态自动判定：
 *   - count > 0 且 list.length < count  ⇒ 服务端分页，不再切片，翻页时重新请求；
 *   - count == 0（老 mapper 没有 findCount）⇒ 本地切页，行为与历史一致。
 * 未迁移到 findCount 的接口因此仍然可用，可以一张表一张表地切过去。
 */

/**把全量数组按 pageNo/pageSize 切出当前页 */
export function slicePage(all, pageNo, pageSize) {
  const rows = Array.isArray(all) ? all : [];
  const size = Number(pageSize) > 0 ? Number(pageSize) : 10;
  let no = Number(pageNo) > 0 ? Number(pageNo) : 1;
  const maxPage = Math.max(1, Math.ceil(rows.length / size));
  // 删除/搜索后总数变少时，把越界页码拉回最后一页，避免白屏
  if (no > maxPage) {
    no = maxPage;
  }
  const start = (no - 1) * size;
  return {
    total: rows.length,
    pageNo: no,
    pageSize: size,
    rows: rows.slice(start, start + size)
  };
}

/**
 * 一次性把“全量 → 当前页”写回组件：
 *   opts.all        全量数组
 *   opts.page       组件的分页对象（含 pageNo/pageSize/count）
 *   opts.listKey    组件里表格数据字段名，如 'houseList'
 * 返回切片结果，供调用方按需使用。
 */
export function applyLocalPage(vm, opts) {
  const o = opts || {};
  const page = o.page || {};
  const result = slicePage(o.all, page.pageNo, page.pageSize);
  page.pageNo = result.pageNo;
  page.pageSize = result.pageSize;
  page.count = result.total;
  if (o.listKey) {
    vm[o.listKey] = result.rows;
  }
  return result;
}

/**
 * [A-P1] 本地筛选页一次取满的行数上限。
 *
 * 有些列表的筛选条件（房源关键字、租房申请的状态/时间区间）后端没有对应分支，只能在前端过滤，
 * 而「服务端 LIMIT」与「前端过滤全量」在语义上互斥：后端只给当前页 10 行时，
 * 前端过滤就只剩这 10 行可选，结果必然漏数据。
 * 这类页面改为按 FULL_FETCH_SIZE 一次取回（与 Page.setPageSize 的 500 上限一致），
 * 再在前端过滤 + 本地切页；数据量真超过 500 时，正确解法是把筛选下沉到 SQL。
 */
export const FULL_FETCH_SIZE = 500;

/**响应是否为「服务端已分页」形态：后端给了真实总数，且本页行数少于总数 */
export function isServerPaged(rows, count) {
  const list = Array.isArray(rows) ? rows : [];
  const total = Number(count) || 0;
  return total > 0 && list.length < total;
}

/**
 * 落地一次 findPage 响应（列表加载 / 筛选后重新请求走这里）。
 * opts: { all, count, page, listKey }
 * 判定结果记在 page.serverPaged 上：页面在 currentChange / sizeChange 里读它，
 * 为 true 时必须重新请求（下一页的数据不在手上），为 false 时继续本地切页。
 */
export function applyPage(vm, opts) {
  const o = opts || {};
  const page = o.page || {};
  const rows = Array.isArray(o.all) ? o.all : [];
  const total = Number(o.count) || 0;
  const serverPaged = isServerPaged(rows, total);
  page.serverPaged = serverPaged;
  if (serverPaged) {
    // 服务端已经 LIMIT：list 就是当前页，绝不能再本地切片
    page.count = total;
    if (o.listKey) {
      vm[o.listKey] = rows.slice();
    }
    return { total, pageNo: Number(page.pageNo) || 1, pageSize: Number(page.pageSize) || 10, rows: rows.slice() };
  }
  return applyLocalPage(vm, o);
}

export default { slicePage, applyLocalPage, applyPage, isServerPaged, FULL_FETCH_SIZE };
