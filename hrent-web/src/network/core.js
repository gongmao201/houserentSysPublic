import axios from "axios";
import {GET,POST} from './config';
import {Loading,Message} from "element-ui";
import router from '../router/index';
import {base} from "../config";

// 存量接口统一超时：原来 timeout 被注释掉，后端挂住时请求永远不返回，
// 页面只有一个关不掉的 Loading 遮罩，用户只能刷新（线上看到的「504」多半是它）。
// 60s 上限只为兜底，正常接口应在 3s 内返回；个别慢接口可在调用处覆盖。
const DEFAULT_TIMEOUT = 60000;

//创建一个axios实例 返回一个axios对象（表单提交：application/x-www-form-urlencoded）
const instance = axios.create({
  baseURL:base.baseUrl,
  timeout: DEFAULT_TIMEOUT,
  //设置axios为form-data
  headers: {'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8;multipart/form-data'},
  transformRequest:[function (data){
    // 普通对象,通过URLSearchParams传参
    let params = new URLSearchParams();
    for (let i in data) {
      if (Object.prototype.hasOwnProperty.call(data, i)) { //过滤
        params.append(i, data[i]);
      }
    }
    return params;
  }]
});

//创建一个axios实例 返回一个axios对象（JSON 提交）
const instanceJson = axios.create({
  baseURL:base.baseUrl,
  timeout: DEFAULT_TIMEOUT,
  //设置axios为form-data
  headers: {'Content-Type': 'application/json;charset=UTF-8;multipart/form-data'},
});

/**两个实例各自持有一个 loading 实例，否则并发请求会互相 close 掉对方的遮罩 */
let formLoading = null;
let jsonLoading = null;

function openLoading(which) {
  closeLoading(which);
  const overlay = Loading.service({
    lock: true,
    text: 'Loading',
    spinner: 'el-icon-loading',
    background: 'rgba(0, 0, 0, 0.5)' // color-ok: Element Loading 遮罩入参，第三方组件配置，非主题色
  });
  if (which === 'json') {
    jsonLoading = overlay;
  } else {
    formLoading = overlay;
  }
}

function closeLoading(which) {
  const target = which === 'json' ? jsonLoading : formLoading;
  if (target) {
    target.close();
    if (which === 'json') {
      jsonLoading = null;
    } else {
      formLoading = null;
    }
  }
}

/**
 * 登录态失效统一处理：存量接口约定的未登录码是 "600"（ResponseCodeCanstants.LOGOUT）。
 * 原实现判断的是 response.data == '50000'，该值后端从不返回，等于没有处理跳登录。
 */
function handleAuthCode(body) {
  if (body && (body.code === '600' || body.code === 600)) {
    localStorage.removeItem('token');
    localStorage.removeItem('loginData');
    router.push({ path: 'login' });
    return true;
  }
  // [P1-07] 403 不再静默：后端角色守卫拦截时给出明确提示
  if (body && (body.code === '403' || body.code === 403)) {
    Message.warning(body.message || '当前账号无权执行该操作');
    return true;
  }
  // [P0-01] 601：初始口令未改，后端拦截写操作/管理端点
  if (body && (body.code === '601' || body.code === 601)) {
    Message.warning(body.message || '当前为初始口令，请先修改密码后再操作');
    return true;
  }
  return false;
}

/**
 * [UI-17] 全屏 Loading 可配置：GET 视为列表/读取请求，不再全屏遮罩
 * （列表加载交给页面局部 loading/skeleton）；写操作（POST 等）保留遮罩。
 * 个别确需遮罩的 GET 可在调用处传 config 标记 noLoading:false 反悔；
 * 后台辅助查询（如抽屉里的收藏态回读）可传 noLoading:true 关掉遮罩，
 * 避免「打开详情整屏闪一下 Loading」。
 */
function shouldShowLoading(config) {
  if (config && config.noLoading === true) return false;
  if (config && config.noLoading === false) return true;
  const method = String((config && config.method) || 'get').toLowerCase();
  return method !== 'get';
}

// 表单实例：添加请求拦截器
instance.interceptors.request.use(function (config) {
  if (shouldShowLoading(config)) {
    openLoading('form');
    config.__uiLoading = true;
  }
  // 只补设备标记，不能整体替换 headers（否则冲掉实例上的 Content-Type）
  config.headers = Object.assign({}, config.headers, {DeviceType: 'H5'});
  if (localStorage.getItem('token')) {
    config.headers.token = localStorage.getItem('token');
  }
  return config;
}, function (error) {
  closeLoading('form');
  Message.error(error && error.message ? error.message : '请求失败');
  console.log("========>", error);
  return Promise.reject(error);
});

// 表单实例：添加响应拦截器
instance.interceptors.response.use(function (response) {
  if (response.config && response.config.__uiLoading) {
    closeLoading('form');
  }
  handleAuthCode(response.data);
  return response;
}, function (error) {
  if (error.config && error.config.__uiLoading) {
    closeLoading('form');
  }
  Message.error(error && error.message ? error.message : '请求失败');
  console.log("========>", error);
  return Promise.reject(error);
});

//抛出 request 方法 接收四个参数 1.请求方式 2.请求路径 3.传递的参数 4.axios 配置（可选）
// config 目前只用到 noLoading（关掉全屏遮罩），不传时行为与原来完全一致。
export function request(methods, url, params, config) {
  switch (methods) {
    case GET:
      return get(url, params, config);  //把promise对象 返回
    case POST:
      return post(url, params, config)
  }
}

//get请求
function get(url, params, config) {
  //axios 第二个参数是 config，查询参数必须放到 config.params 里，否则会被丢掉
  const cfg = config ? Object.assign({}, config, { params: params }) : { params: params };
  return instance.get(url, cfg)
}

//post请求
function post(url, params, config) {
  return instance.post(url, params, config)
}

//抛出 requestJson 方法 接收四个参数 1.请求方式 2.请求路径 3.传递的参数 4.axios 配置（可选）
export function requestJson(methods, url, params, config) {
  switch (methods) {
    case GET:
      return getJson(url, params, config);  //把promise对象 返回
    case POST:
      return postJson(url, params, config)
  }
}

//JSON数据传送

//get请求
function getJson(url, params, config) {
  const cfg = config ? Object.assign({}, config, { params: params }) : { params: params };
  return instanceJson.get(url, cfg)
}

//post请求
function postJson(url, params, config) {
  return instanceJson.post(url, params, config)
}

// JSON 实例：添加请求拦截器
// [UI-17] 与表单实例同规则：GET 不全屏遮罩，写操作保留（第一轮只改了 form 实例，此处补齐）
instanceJson.interceptors.request.use(function (config) {
  if (shouldShowLoading(config)) {
    openLoading('json');
    config.__uiLoading = true;
  }
  if (localStorage.getItem('token')) {
    config.headers.token = localStorage.getItem('token');
  }
  return config;
}, function (error) {
  closeLoading('json');
  Message.error(error && error.message ? error.message : '请求失败');
  console.log("========>", error);
  return Promise.reject(error);
});

// JSON 实例：添加响应拦截器
instanceJson.interceptors.response.use(function (response) {
  if (response.config && response.config.__uiLoading) {
    closeLoading('json');
  }
  handleAuthCode(response.data);
  return response;
}, function (error) {
  if (error.config && error.config.__uiLoading) {
    closeLoading('json');
  }
  Message.error(error && error.message ? error.message : '请求失败');
  console.log("========>", error);
  return Promise.reject(error);
});
