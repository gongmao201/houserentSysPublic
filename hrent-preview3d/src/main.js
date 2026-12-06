import * as THREE from 'three';
import { createRoom } from './room.js';

const host = document.getElementById('canvas-host');
const elLoading = document.getElementById('state-loading');
const elError = document.getElementById('state-error');
const elErrorMsg = document.getElementById('error-msg');
const elRetry = document.getElementById('btn-retry');
const elControls = document.getElementById('controls');
const elFps = document.getElementById('fps');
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
  if (new URLSearchParams(location.search).has('demoNowebgl')) return false;
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch (e) {
    return false;
  }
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

function init() {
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

    // 固定机位：房间内东南角朝西北看
    camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.1, 50);
    camera.position.set(1.7, 1.55, 1.3);
    camera.lookAt(-0.7, 1.0, -0.7);

    scene.add(createRoom(shared));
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
