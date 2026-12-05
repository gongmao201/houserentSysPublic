/**
 * [P1-09] 提交防重：同一组件上的同一个 key 只允许一次在途请求。
 *
 * 用法：
 *   submitOnce(this, 'approve', () => this.$network.approveRentApply(id))
 *
 * 说明：不加 window 级全局锁，避免两个不同表单互相阻塞；key 用业务动作名即可。
 * 不使用 Promise.finally，兼容未 polyfill 的老浏览器。
 */
export function submitOnce(vm, key, fn) {
  if (!vm.__submitLocks) {
    vm.__submitLocks = {};
  }
  if (vm.__submitLocks[key]) {
    return Promise.resolve(null);
  }
  vm.__submitLocks[key] = true;
  let result;
  try {
    result = fn();
  } catch (e) {
    vm.__submitLocks[key] = false;
    return Promise.reject(e);
  }
  if (!result || typeof result.then !== 'function') {
    vm.__submitLocks[key] = false;
    return Promise.resolve(result);
  }
  return result.then(
    res => {
      vm.__submitLocks[key] = false;
      return res;
    },
    err => {
      vm.__submitLocks[key] = false;
      return Promise.reject(err);
    }
  );
}

export function isSubmitting(vm, key) {
  return !!(vm.__submitLocks && vm.__submitLocks[key]);
}

export default { submitOnce, isSubmitting };
