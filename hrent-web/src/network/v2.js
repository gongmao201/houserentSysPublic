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

/**
 * 超时分级（docs/13 §2.9）：查询 10s / 写 15s / AI 20s / 上传 60s。
 * 调用处显式传 options.timeout 时以调用处为准。
 */
const TIMEOUT_QUERY = 10000;
const TIMEOUT_WRITE = 15000;
const TIMEOUT_AI = 20000;
const TIMEOUT_UPLOAD = 60000;

function defaultTimeout(method, url) {
  if (String(url).indexOf('/ai/') === 0) {
    return TIMEOUT_AI;
  }
  return method === 'get' ? TIMEOUT_QUERY : TIMEOUT_WRITE;
}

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
  // 409（乐观锁/状态冲突）：页面统一「Toast + 自动刷新详情与列表」
  e.conflict = e.code === 409 || e.code === '409';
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
  const cfg = { method: method, url: url, timeout: defaultTimeout(method, url) };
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

// 幂等键缓存：fp（表单内容指纹）→ { fp, key }
// 同一表单内容在本次提交结束前复用同一键，由后端 idem_key 去重；
// 内容变化或本次提交结束（拿到业务码）后重新生成，保证不同次提交是新键。
const idemCache = new Map();

/**
 * 写接口幂等键通用挂载。
 * @param {string} fp 表单内容指纹（需带端点前缀，避免不同端点同内容撞键）
 * @param {function(string):Promise} request 接收幂等键、返回请求 Promise
 */
function withIdempotency(fp, request) {
  let entry = idemCache.get(fp);
  if (!entry) {
    entry = { fp: fp, key: uuid() };
    idemCache.set(fp, entry);
  }
  const current = entry;
  const done = function () {
    if (idemCache.get(fp) === current) { idemCache.delete(fp); }
  };
  return request(current.key).then(function (res) {
    done();
    return res;
  }, function (err) {
    // 只有拿到后端业务码才换新键；网络错误/超时保留原键，
    // 避免「已落库但超时」重试变成重复数据
    if (err && err.code !== undefined) { done(); }
    return Promise.reject(err);
  });
}

export const v2 = {
  // ---- 认证 ----
  /**退出登录：把 token 写入后端吊销名单（Redis 不可用时后端返回 revoked=false） */
  logout: function () { return call('post', '/auth/logout', {}); },

  // ---- 评分 ----
  submitReview: function (data) {
    const fp = 'rating-submit|' + JSON.stringify(data || {});
    return withIdempotency(fp, function (key) {
      return call('post', '/rating/submit', data, { headers: { 'Idempotency-Key': key } });
    });
  },
  houseRating: function (id) { return call('get', '/rating/house/' + encodeURIComponent(id)); },
  // [P2-03] 列表页批量取评分徽章（一次 HTTP 取代「每行一个请求」），返回数组
  houseRatings: function (ids) {
    const list = (ids || []).filter(Boolean).slice(0, 50);
    if (!list.length) { return Promise.resolve([]); }
    return call('get', '/rating/houses?ids=' + encodeURIComponent(list.join(',')));
  },
  landlordRating: function (id) { return call('get', '/rating/landlord/' + encodeURIComponent(id)); },
  replyReview: function (id, data) { return call('post', '/rating/' + encodeURIComponent(id) + '/reply', data); },
  appealReview: function (id, data) { return call('post', '/rating/' + encodeURIComponent(id) + '/appeal', data); },
  auditHouse: function (data) { return call('post', '/rating/audit', data); },
  /**核验结果回读：房东本人或管理员 */
  houseAudit: function (houseId) { return call('get', '/rating/house/' + encodeURIComponent(houseId) + '/audit'); },

  // ---- 房源热度榜（创新点：收藏×3 + 看房×2 + 申请×5） ----
  hotHouses: function (limit) { return call('get', '/house/hot', { limit: limit || 10 }); },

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
    // 幂等键按表单内容生成稳定键：内容不变的重复点击（含超过 300ms 的）复用同一键
    const fp = 'repair-create|' + JSON.stringify(data || {});
    return withIdempotency(fp, function (key) {
      return call('post', '/repair', data, { headers: { 'Idempotency-Key': key } });
    });
  },
  myRepairs: function (params) { return call('get', '/repair/mine', params); },
  repairDetail: function (id) { return call('get', '/repair/' + encodeURIComponent(id)); },
  repairAction: function (id, action, data) {
    return call('post', '/repair/' + encodeURIComponent(id) + '/' + action, data || {});
  },

  // ---- 账单 ----
  generateBill: function (data) {
    const fp = 'bill-generate|' + JSON.stringify(data || {});
    return withIdempotency(fp, function (key) {
      return call('post', '/bill/generate', data, { headers: { 'Idempotency-Key': key } });
    });
  },
  myBills: function (params) { return call('get', '/bill/mine', params); },
  pendingBills: function (params) { return call('get', '/bill/pending', params); },
  billDetail: function (id) { return call('get', '/bill/' + encodeURIComponent(id)); },
  markPaid: function (id, data) {
    const fp = 'bill-mark-paid|' + id + '|' + JSON.stringify(data || {});
    return withIdempotency(fp, function (key) {
      return call('post', '/bill/' + encodeURIComponent(id) + '/mark-paid', data, { headers: { 'Idempotency-Key': key } });
    });
  },
  confirmBill: function (id) { return call('post', '/bill/' + encodeURIComponent(id) + '/confirm', {}); },
  /**追加费用明细（WATER/ELECTRIC/PROPERTY/OTHER），仅房东/管理员在待缴、逾期阶段可用 */
  addBillItem: function (id, data) { return call('post', '/bill/' + encodeURIComponent(id) + '/items', data); },
  /**管理员手动触发月结 + 逾期扫描 */
  runBillScheduler: function (data) { return call('post', '/bill/scheduler/run', data || {}, { timeout: 60000 }); },

  // ---- AI ----
  recommend: function (data) { return call('post', '/ai/recommend', data, { timeout: 20000 }); },
  aiReason: function (data) { return call('post', '/ai/reason', data); },
  aiFeedback: function (data) { return call('post', '/ai/feedback', data); },
  /**房源文案：只返回建议，不写房源 */
  listingCopy: function (data) { return call('post', '/ai/listing/copy', data, { timeout: 20000 }); },
  /**催缴话术：账单必须未结清 */
  collectionScript: function (data) { return call('post', '/ai/bill/collection-script', data, { timeout: 20000 }); },
  /**报修分诊：repairId 或 description 二选一 */
  repairTriage: function (data) { return call('post', '/ai/repair/triage', data, { timeout: 20000 }); },
  /**经营洞察：仅管理员 */
  dashboardInsight: function (data) { return call('post', '/ai/dashboard/insight', data || {}, { timeout: 20000 }); },
  /**AI 用量账本：仅管理员 */
  aiUsage: function (params) { return call('get', '/ai/usage', params); },
  /**AI 服务运行时配置状态：仅管理员，Key 只回传掩码 */
  aiRuntime: function () { return call('get', '/ai/runtime'); },
  /**启动 AI 服务：地址 + Key 先做真实连通测试，成功才切流 */
  startAiRuntime: function (data) { return call('post', '/ai/runtime/start', data, { timeout: 30000 }); },
  /**停止运行时覆盖，恢复 .env 配置 */
  stopAiRuntime: function () { return call('post', '/ai/runtime/stop', {}, { timeout: 15000 }); },
  /**更新 AI 控制参数（总开关/温度/max_tokens/重试/降级），立即生效 */
  updateRuntimeControls: function (data) { return call('post', '/ai/runtime/controls', data, { timeout: 15000 }); },

  // ---- 统计（多时间粒度）----
  /**时间趋势：metric=apply/message/repair，granularity=hour/day/month/year，range 白名单 */
  statsTrend: function (params) { return call('get', '/stats/trend', params); },
  /**消息分类统计 */
  statsMessageCategories: function () { return call('get', '/stats/message/categories'); },
  /**工作台待办计数 */
  statsTodos: function () { return call('get', '/stats/todos'); },
  /**[docs61-2.3] 数据看板 KPI 聚合（房源/空置率按生效租约/均分/成交环比） */
  statsDashboard: function () { return call('get', '/stats/dashboard'); },
  /**[docs61-2.6] 小区热度榜：按 biz_area 聚合的套数/均价/平均核验分 */
  statsAreas: function () { return call('get', '/stats/areas'); },

  // ---- 押金 ----
  depositLedger: function (leaseId) { return call('get', '/deposit/ledgers/' + encodeURIComponent(leaseId)); },
  createDeduction: function (ledgerId, data) { return call('post', '/deposit/ledgers/' + encodeURIComponent(ledgerId) + '/deductions', data); },
  confirmDeduction: function (id, decision) { return call('post', '/deposit/deductions/' + encodeURIComponent(id) + '/confirm', { decision: decision }); },
  settleDeposit: function (ledgerId, data) { return call('post', '/deposit/ledgers/' + encodeURIComponent(ledgerId) + '/settle', data || {}); },
  mockRefundDeposit: function (ledgerId, data) { return call('post', '/deposit/ledgers/' + encodeURIComponent(ledgerId) + '/mock-refund', data || {}); },

  // ---- 支付 ----
  createPaymentOrder: function (data) { return call('post', '/payment/orders', data); },
  mockPay: function (data) { return call('post', '/payment/mock/pay', data); },
  paymentOrder: function (id) { return call('get', '/payment/orders/' + encodeURIComponent(id)); },
  paymentOrders: function (params) { return call('get', '/payment/orders', params); },
  refundPayment: function (id, data) { return call('post', '/payment/orders/' + encodeURIComponent(id) + '/refund', data); },

  // ---- 电子签 ----
  createESign: function (data) { return call('post', '/esign/tasks', data); },
  mockSignESign: function (data) { return call('post', '/esign/mock/sign', data); },
  getESign: function (id) { return call('get', '/esign/tasks/' + encodeURIComponent(id)); },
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
  },

  // ---- 聊天审核（chat-mvp）----
  /**纠纷队列：被标记消息 + 各自 ±5 条上下文（仅管理员） */
  chatDisputes: function (params) { return call('get', '/admin/chat/disputes', params); },
  /**哈希链校验：逐条重算，篡改记录 id 列在 tamperedIds */
  chatVerify: function (convId) { return call('get', '/admin/chat/' + encodeURIComponent(convId) + '/verify'); },
  /**警告/禁言/解禁/关闭：action=WARN|MUTE|UNMUTE|CLOSE，MUTE 需 targetRole=TENANT|LANDLORD */
  chatModerate: function (convId, data) {
    return call('post', '/admin/chat/' + encodeURIComponent(convId) + '/moderate', data || {});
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
