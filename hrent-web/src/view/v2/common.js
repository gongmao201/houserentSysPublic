/**
 * v2 页面（评分/账单/报修/AI 推荐/租约）的公共逻辑抽取：
 * onErr / loadList / enumLabel 不再逐字重复，各页面以薄封装方法引用，
 * 模板与调用处的方法名保持不变。
 */

/**
 * 统一错误提示；el-prompt 主动取消（'cancel'/'close'）不作为接口错误弹出。
 * 409（err.conflict，由 network/v2.js 打标）走「警告 Toast + 自动刷新」：
 * 页面提供 reloadAfterConflict() 时自动调用，刷新当前列表/详情。
 */
export function onErr(vm, err, tag) {
  if (err === 'cancel' || err === 'close') { return; }
  console.error('[v2 ' + (tag || 'page') + ']', err);
  if (err && err.conflict) {
    vm.$message.warning((err.message || '状态已变更') + '，已自动刷新');
    if (typeof vm.reloadAfterConflict === 'function') { vm.reloadAfterConflict(); }
    return;
  }
  vm.$message.error((err && err.message ? err.message : '请求失败') +
    (err && err.traceId ? '（traceId: ' + err.traceId + '）' : ''));
}

/**枚举 → 中文标签；list 为 [{value,label}]，无匹配时原样返回 */
export function enumLabel(list, value) {
  const hit = (list || []).filter(function (x) { return x.value === value; });
  return hit.length ? hit[0].label : value;
}

/**
 * 列表统一加载：置 loading → 回填 list/count → 结束后复位 loading。
 * 失败时把错误对象写到 vm.loadErr，供 ListState 渲染错误条 + 重试 + traceId。
 */
export function fetchList(vm, api, params) {
  vm.loading = true;
  vm.loadErr = null;
  return api(params).then(function (res) {
    vm.list = res.list || [];
    vm.page.count = res.count || 0;
  }).catch(function (err) {
    vm.loadErr = (err === 'cancel' || err === 'close') ? null : err;
    vm.onError(err);
  }).then(function () {
    vm.loading = false;
  });
}
