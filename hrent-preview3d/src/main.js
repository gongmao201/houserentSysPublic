import * as THREE from 'three';
import { createRoom, createRoomFromLayout } from './room.js';

const query = new URLSearchParams(location.search);
// [ROUND3-FIX] 小程序容器页会带 houseId；有值即读取真实户型，无值保持演示房
const houseId = (query.get('houseId') || '').trim();

const host = document.getElementById('canvas-host');
const elLoading = document.getElementById('state-loading');
const elError = document.getElementById('state-error');
const elErrorMsg = document.getElementById('error-msg');
const elRetry = document.getElementById('btn-retry');
const elControls = document.getElementById('controls');
const elFps = document.getElementById('fps');
const elBadge = document.getElementById('layout-badge');
const elAz = document.getElementById('azimuth');
const elEl = document.getElementById('elevation');
const elAzVal = document.getElementById('az-val');
const elElVal = document.getElementById('el-val');

let renderer = null;
let scene = null;
let camera = null;
let rafId = 0;

// 光照 uniform（各面材质共享引用）
const shared = {
  uDirLightPos: { value: new THREE.Vector3(0, 1, 0) },
  uAmbient: { value: 0.35 },
  uLightColor: { value: new THREE.Color(1.0, 0.97, 0.92) }
};

function detectWebGL() {
  // 验收用：?demoNowebgl 强制走无 WebGL 降级路径
  if (query.has('demoNowebgl')) return false;
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch (e) {
    return false;
  }
}

/**
 * 户型接口地址：
 *  - 小程序容器页通过 ?apiBase= 传入后端根地址（跨域/nginx 独立托管时必需）；
 *  - 同源直开时从 /hrent/web/static/preview3d/index.html 反推出 /hrent 上下文。
 * 接口 GET /api/v2/house/{id}/layout 对已上架房源公开可读，不需要 token。
 */
function layoutApiUrl(id) {
  const apiBase = query.get('apiBase');
  if (apiBase) {
    return apiBase.replace(/\/+$/, '') + '/api/v2/house/' + encodeURIComponent(id) + '/layout';
  }
  const path = location.pathname;
  const idx = path.indexOf('/web/');
  const ctx = idx >= 0 ? path.slice(0, idx) : '';
  return ctx + '/api/v2/house/' + encodeURIComponent(id) + '/layout';
}

function fetchLayout(id) {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), 8000) : null;
  return fetch(layoutApiUrl(id), {
    headers: { Accept: 'application/json' },
    signal: controller ? controller.signal : undefined
  })
    .then((res) => res.json())
    .then((body) => {
      if (!body || Number(body.code) !== 200 || !body.data) {
        throw new Error((body && body.message) || '户型接口返回异常');
      }
      return body.data;
    })
    .finally(() => {
      if (timer) clearTimeout(timer);
    });
}

// azimuth 0–360°、elevation 10–80° → uDirLightPos
function updateLightDir() {
  const az = THREE.MathUtils.degToRad(parseFloat(elAz.value));
  const el = THREE.MathUtils.degToRad(parseFloat(elEl.value));
  shared.uDirLightPos.value.set(
    Math.cos(el) * Math.sin(az),
    Math.sin(el),
    Math.cos(el) * Math.cos(az)
  );
  elAzVal.textContent = elAz.value + '°';
  elElVal.textContent = elEl.value + '°';
}

function showError(msg) {
  cancelAnimationFrame(rafId);
  elErrorMsg.textContent = msg;
  elLoading.hidden = true;
  elError.hidden = false;
  elControls.hidden = true;
  elFps.hidden = true;
  if (elBadge) elBadge.hidden = true;
}

function onResize() {
  if (!renderer || !camera) return;
  const w = window.innerWidth;
  const h = window.innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(w, h);
}

// 帧率统计
let frames = 0;
let lastFpsAt = 0;
function tick(now) {
  rafId = requestAnimationFrame(tick);
  renderer.render(scene, camera);
  frames += 1;
  if (now - lastFpsAt >= 500) {
    const fps = Math.round((frames * 1000) / (now - lastFpsAt));
    elFps.textContent = fps + ' fps';
    frames = 0;
    lastFpsAt = now;
  }
}

async function init() {
  if (!detectWebGL()) {
    showError('当前环境不支持 WebGL，无法显示 3D 预览。请更换浏览器或开启硬件加速后重试。');
    return;
  }
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(window.innerWidth, window.innerHeight);
    host.appendChild(renderer.domElement);

    scene = new THREE.Scene();
    scene.background = new THREE.Color('#1c1a17');

    camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.1, 50);

    // [ROUND3-FIX] 有 houseId 时读取真实户型；失败显式报错，不静默退回演示房
    let layoutData = null;
    let layoutFallback = false;
    if (houseId) {
      const loadingText = elLoading.querySelector('p');
      if (loadingText) loadingText.textContent = '正在读取户型…';
      try {
        layoutData = await fetchLayout(houseId);
        if (!layoutData.layout) {
          // 房源存在但未保存户型：显式标注“演示房”，不冒充真实户型
          layoutFallback = true;
          layoutData = null;
        }
      } catch (e) {
        showError('户型加载失败：' + (e && e.message ? e.message : e)
          + '（房源 ' + houseId + '）。请确认户型开关已开启、房源已上架。');
        return;
      }
    }

    const group = layoutData ? createRoomFromLayout(layoutData.layout, shared) : createRoom(shared);
    scene.add(group);

    if (layoutData) {
      // 按户型外接盒自动取景（演示房仍保持固定机位）
      const box = new THREE.Box3().setFromObject(group);
      const size = box.getSize(new THREE.Vector3());
      const center = box.getCenter(new THREE.Vector3());
      const maxDim = Math.max(size.x, size.z, 2.8);
      camera.far = Math.max(50, maxDim * 8);
      camera.updateProjectionMatrix();
      // 站在房间外侧上方俯视，保证整间房入镜且不被外墙挡住
      camera.position.set(
        center.x + maxDim * 0.8,
        Math.max(maxDim * 1.55, 3.2),
        center.z + maxDim * 1.05
      );
      camera.lookAt(center.x, Math.max(size.y * 0.35, 0.8), center.z);
      if (elBadge) {
        elBadge.textContent = '真实户型 ' + houseId + ' · v' + (layoutData.version == null ? 0 : layoutData.version);
        elBadge.hidden = false;
      }
    } else {
      // 固定机位：房间内东南角朝西北看
      camera.position.set(1.7, 1.55, 1.3);
      camera.lookAt(-0.7, 1.0, -0.7);
      if (elBadge && layoutFallback) {
        elBadge.textContent = '房源 ' + houseId + ' 未保存户型 · 当前为演示房';
        elBadge.hidden = false;
      }
    }

    updateLightDir();

    renderer.domElement.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      showError('WebGL 上下文丢失，请点击重试。');
    });

    elLoading.hidden = true;
    elError.hidden = true;
    elControls.hidden = false;
    elFps.hidden = false;

    cancelAnimationFrame(rafId);
    frames = 0;
    lastFpsAt = performance.now();
    rafId = requestAnimationFrame(tick);
  } catch (e) {
    showError('3D 初始化失败：' + (e && e.message ? e.message : e));
  }
}

elAz.addEventListener('input', updateLightDir);
elEl.addEventListener('input', updateLightDir);
window.addEventListener('resize', onResize);
elRetry.addEventListener('click', () => {
  if (renderer) {
    renderer.dispose();
    host.innerHTML = '';
    renderer = null;
  }
  elError.hidden = true;
  elLoading.hidden = false;
  // 稍作延迟让重试反馈可见
  setTimeout(init, 300);
});

init();
