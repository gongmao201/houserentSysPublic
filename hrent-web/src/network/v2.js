import axios from 'axios';
import { base } from '../config';

/**
 * v2 专用请求层（与存量 network/core.js 完全隔离）。
 * 四件事：注入 token、统一解包 {code,message,data,traceId}、600 跳登录、300ms 内同请求合并。
 * baseURL 复用存量 config.js，不新增第二处硬编码地址（待定 T-01/T-08）。
 */
const service = axios.create({
  baseURL: base.baseUrl + '/api/v2',
  timeout: 15000,
  headers: { 'Content-Type': 'application/json;charset=UTF-8' }
});

const DEDUPE_MS = 300;
const inflight = new Map();

service.interceptors.request.use(function (config) {
  const token = localStorage.getItem('token');
  if (token) {
    config.headers.token = token;
  }
  return config;
}, function (err) {
  return Promise.reject(err);
});

/**把后端统一响应体转成 Error，保留 code/traceId 供页面展示 */
function toError(body) {
  const e = new Error((body && body.message) || '请求失败');
  e.code = body ? body.code : undefined;
  e.traceId = body ? body.traceId : undefined;
  return e;
}

service.interceptors.response.use(function (res) {
  const body = res.data;
  if (!body || typeof body.code === 'undefined') {
    return Promise.reject(new Error('v2 响应格式异常'));
  }
  if (body.code === 200 || body.code === '200') {
    // 后端在特殊场景（如 AI 放宽预算）用顶层 message 给提示，透传到 data 供页面展示
    if (body.message && body.message !== 'ok' && body.data && typeof body.data === 'object' && !Array.isArray(body.data)) {
      body.data._notice = body.message;
    }
    return body.data;
  }
  if (body.code === 600 || body.code === '600') {
    localStorage.removeItem('token');
    localStorage.removeItem('loginData');
    window.location.hash = '#/login';
  }
  return Promise.reject(toError(body));
}, function (err) {
  return Promise.reject(err);
});

function call(method, url, payload, options) {
  const isGet = method === 'get';
  const cfg = { method: method, url: url, timeout: 15000 };
  if (options) {
    Object.keys(options).forEach(function (k) {
      cfg[k] = options[k];
    });
  }
  if (isGet) {
    cfg.params = payload;
  } else {
    cfg.data = payload || {};
  }
  const key = method + '|' + url + '|' + JSON.stringify(payload || {});
  const now = Date.now();
  const hit = inflight.get(key);
  if (hit && now - hit.at < DEDUPE_MS) {
    return hit.promise;
  }
  const promise = service.request(cfg);
  inflight.set(key, { at: now, promise: promise });
  setTimeout(function () {
    const cur = inflight.get(key);
    if (cur && cur.promise === promise) {
      inflight.delete(key);
    }
  }, DEDUPE_MS);
  return promise;
}

function uuid() {
  return 'xxxxxxxxxxxx4xxxyxxxxxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
    const r = Math.random() * 16 | 0;
    return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16);
  });
}

// 报修幂等键缓存：{ fp, key }，同一表单内容在提交结束前复用同一键
let repairIdem = null;

export const v2 = {
  // ---- 认证 ----
  /**退出登录：把 token 写入后端吊销名单（Redis 不可用时后端返回 revoked=false） */
  logout: function () { return call('post', '/auth/logout', {}); },

  // ---- 评分 ----
  submitReview: function (data) { return call('post', '/rating/submit', data); },
  houseRating: function (id) { return call('get', '/rating/house/' + encodeURIComponent(id)); },
  landlordRating: function (id) { return call('get', '/rating/landlord/' + encodeURIComponent(id)); },
  replyReview: function (id, data) { return call('post', '/rating/' + encodeURIComponent(id) + '/reply', data); },
  appealReview: function (id, data) { return call('post', '/rating/' + encodeURIComponent(id) + '/appeal', data); },
  auditHouse: function (data) { return call('post', '/rating/audit', data); },
  /**核验结果回读：房东本人或管理员 */
  houseAudit: function (houseId) { return call('get', '/rating/house/' + encodeURIComponent(houseId) + '/audit'); },

  // ---- 租约 ----
  leaseDetail: function (id) { return call('get', '/lease/' + encodeURIComponent(id)); },
  myLeases: function (params) { return call('get', '/lease/mine', params); },
  terminateLease: function (id, data) { return call('post', '/lease/' + encodeURIComponent(id) + '/terminate', data); },
  /**到期：生效中 → 已到期（仅房东/管理员） */
  expireLease: function (id, data) { return call('post', '/lease/' + encodeURIComponent(id) + '/expire', data || {}); },
  /**解约：生效中 → 已解约（必须写原因） */
  cancelLease: function (id, data) { return call('post', '/lease/' + encodeURIComponent(id) + '/cancel', data); },

  // ---- 报修 ----
  createRepair: function (data) {
    // 幂等键按表单内容生成稳定键：内容不变的重复点击（含超过 300ms 的）复用同一键，
    // 由后端 idem_key 去重；内容变化或本次提交结束后重新生成，保证不同次提交是新键
    const fp = JSON.stringify(data || {});
    if (!repairIdem || repairIdem.fp !== fp) {
      repairIdem = { fp: fp, key: uuid() };
    }
    const entry = repairIdem;
    const done = function () {
      if (repairIdem === entry) { repairIdem = null; }
    };
    return call('post', '/repair', data, { headers: { 'Idempotency-Key': entry.key } })
      .then(function (res) { done(); return res; }, function (err) {
        // 只有拿到后端业务码才换新键；网络错误/超时保留原键，避免“已落库但超时”重试变成重复工单
        if (err && err.code !== undefined) { done(); }
        return Promise.reject(err);
      });
  },
  myRepairs: function (params) { return call('get', '/repair/mine', params); },
  repairDetail: function (id) { return call('get', '/repair/' + encodeURIComponent(id)); },
  repairAction: function (id, action, data) {
    return call('post', '/repair/' + encodeURIComponent(id) + '/' + action, data || {});
  },

  // ---- 账单 ----
  generateBill: function (data) { return call('post', '/bill/generate', data); },
  myBills: function (params) { return call('get', '/bill/mine', params); },
  pendingBills: function (params) { return call('get', '/bill/pending', params); },
  billDetail: function (id) { return call('get', '/bill/' + encodeURIComponent(id)); },
  markPaid: function (id, data) { return call('post', '/bill/' + encodeURIComponent(id) + '/mark-paid', data); },
  confirmBill: function (id) { return call('post', '/bill/' + encodeURIComponent(id) + '/confirm', {}); },
  /**追加费用明细（WATER/ELECTRIC/PROPERTY/OTHER），仅房东/管理员在待缴、逾期阶段可用 */
  addBillItem: function (id, data) { return call('post', '/bill/' + encodeURIComponent(id) + '/items', data); },
  /**管理员手动触发月结 + 逾期扫描 */
  runBillScheduler: function (data) { return call('post', '/bill/scheduler/run', data || {}, { timeout: 60000 }); },

  // ---- AI ----
  recommend: function (data) { return call('post', '/ai/recommend', data, { timeout: 20000 }); },
  aiReason: function (data) { return call('post', '/ai/reason', data); },
  aiFeedback: function (data) { return call('post', '/ai/feedback', data); },
  /**
   * SSE 理由增强（POST /ai/reason/stream）。EventSource 不支持 POST，
   * 这里用 fetch + ReadableStream 手工解析 SSE 帧。
   * handlers.onEvent(name, data) 逐帧回调；返回 Promise，在 done 帧或流结束时 resolve。
   */
  reasonStream: function (body, handlers) {
    const h = handlers || {};
    const url = base.baseUrl + '/api/v2/ai/reason/stream';
    const headers = { 'Content-Type': 'application/json;charset=UTF-8' };
    const token = localStorage.getItem('token');
    if (token) { headers.token = token; }
    if (typeof fetch !== 'function' || typeof TextDecoder === 'undefined') {
      return Promise.reject(new Error('当前浏览器不支持流式读取，请使用 Chrome/Edge 最新版'));
    }
    return fetch(url, {
      method: 'POST',
      headers: headers,
      body: JSON.stringify(body || {})
    }).then(function (res) {
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (ct.indexOf('text/event-stream') < 0) {
        // 校验失败等场景后端返回统一 JSON 体，解包后抛出
        return res.json().then(function (json) {
          if (json && (json.code === 600 || json.code === '600')) {
            localStorage.removeItem('token');
            window.location.hash = '#/login';
          }
          throw toError(json);
        });
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let buffer = '';
      let last = {};

      function dispatch(frame) {
        let name = 'message';
        const dataLines = [];
        frame.split('\n').forEach(function (line) {
          if (line.indexOf('event:') === 0) {
            name = line.slice(6).trim();
          } else if (line.indexOf('data:') === 0) {
            dataLines.push(line.slice(5).replace(/^ /, ''));
          }
        });
        if (!dataLines.length) { return; }
        let payload;
        try {
          payload = JSON.parse(dataLines.join('\n'));
        } catch (e) {
          return;
        }
        last = { name: name, data: payload };
        if (h.onEvent) { h.onEvent(name, payload); }
      }

      function pump() {
        return reader.read().then(function (chunk) {
          if (chunk.done) {
            return last;
          }
          buffer += decoder.decode(chunk.value, { stream: true });
          buffer = buffer.replace(/\r\n/g, '\n');
          let idx;
          while ((idx = buffer.indexOf('\n\n')) >= 0) {
            const frame = buffer.slice(0, idx);
            buffer = buffer.slice(idx + 2);
            if (frame.trim()) { dispatch(frame); }
          }
          return pump();
        });
      }
      return pump();
    });
  },

  // ---- 文件 ----
  upload: function (file) {
    const form = new FormData();
    form.append('file', file);
    // 不手动设置 Content-Type，让 axios/浏览器补 multipart boundary
    return service.request({ method: 'post', url: '/file/upload', data: form, timeout: 60000 });
  }
};

/**金额展示：分 → 元，保留两位；禁止在业务代码里到处 *100 */
export function fen2yuan(fen) {
  if (fen === null || fen === undefined || fen === '') {
    return '0.00';
  }
  return (Number(fen) / 100).toFixed(2);
}

/**金额入参：元 → 分（整数） */
export function yuan2fen(yuan) {
  const n = Number(yuan);
  if (isNaN(n) || n < 0) {
    throw new Error('金额必须是非负数');
  }
  return Math.round(n * 100);
}

export default v2;
