/**
 * 存量列表接口的本地分页工具。
 *
 * 背景（后端事实，前端不做修改）：存量分页接口（各种 xxx/findPage）最终走
 * `BaseService.findPage()` → `page.setList(dao.findList(entity))`，
 * 既没有 LIMIT 也没有 setCount，因此：
 *   1) `data.list` 是**全部**匹配行，不是当前页；
 *   2) `data.count` 恒为 0，el-pagination 会显示“共 0 条”、翻页按钮不出现。
 *
 * 在不改后端的前提下，前端只能自己切页：保留后端返回的全量 list，
 * 用 pageNo/pageSize 在本地切片，并把真实总数回填给分页条。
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

export default { slicePage, applyLocalPage };
