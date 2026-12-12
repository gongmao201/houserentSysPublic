import { Message } from 'element-ui';

/**
 * 鉴权/权限类业务码的唯一处理入口。
 * 两套请求层（network/core.js 的存量实例、network/v2.js 的 JSON 实例）都必须走这里，
 * 否则会出现「存量接口 403 有提示、v2 接口 403 静默」这类同屏不一致。
 */
const is = (code, target) => code === target || String(code) === String(target);

export function isLogoutCode(code) {
  return is(code, 600) || is(code, 401) || is(code, 50000);
}

/**
 * @returns {boolean} 是否已被拦截处理（调用方据此决定是否继续走业务分支）
 */
export function handleAuthCode(body, options) {
  if (!body || typeof body !== 'object') {
    return false;
  }
  const code = body.code;
  const opts = options || {};
  const goLogin = opts.goLogin || function () { window.location.hash = '#/login'; };

  // 登录态失效
  if (isLogoutCode(code)) {
    localStorage.removeItem('token');
    localStorage.removeItem('loginData');
    goLogin();
    return true;
  }
  // 角色越权：后端守卫拦截，必须给可见提示，不能静默空表
  if (is(code, 403)) {
    Message.warning(body.message || '当前账号无权执行该操作');
    return true;
  }
  // 初始口令未改：后端拦截写操作
  if (is(code, 601)) {
    Message.warning(body.message || '当前为初始口令，请先修改密码后再操作');
    return true;
  }
  return false;
}

export default { isLogoutCode, handleAuthCode };
