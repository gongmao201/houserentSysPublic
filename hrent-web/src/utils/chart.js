/**
 * 图表统一出口。
 *
 * [docs65-2.0.0] 之前每个页面各写一遍「init → setOption → resize → dispose」，
 * 还各自踩过「骨架刚撤、容器宽高为 0 → 画布塌成 0 高不自愈」的坑
 * （docs/60 FIX-trend-blank）。这里把四件事收成两个函数：
 *
 *   renderChart(target, option, store, key)  渲染（内部处理 0 宽高重试 / DOM 重建 / resize）
 *   disposeCharts(store)                     销毁（页面 beforeDestroy 调一次）
 *   resizeCharts(store)                      窗口变化时统一 resize
 *
 * 页面只允许通过这里创建图表，禁止直接 import echarts。
 */
import echarts from './echarts';
import { buildHrentTheme } from './chartTheme';

const THEME_NAME = 'hrent';

function ensureTheme() {
  // 每次渲染前重新注册：主题颜色来自「当前」CSS 变量，不能在模块加载时冻结
  try {
    echarts.registerTheme(THEME_NAME, buildHrentTheme());
    return THEME_NAME;
  } catch (e) {
    // 极端情况下（core 被裁剪掉 registerTheme）退化成无主题，也不让页面白屏
    return undefined;
  }
}

function resolveDom(target) {
  if (!target) {
    return null;
  }
  if (typeof target === 'string') {
    return document.getElementById(target);
  }
  return target;
}

/**
 * 渲染（或更新）一个图表。
 * @param {HTMLElement|string} target 容器节点或元素 id
 * @param {Object} option ECharts option（不要再写 canvas 内标题 / 平滑曲线 / 硬编码色）
 * @param {Object} store 页面里的图表实例表（如 this.charts）
 * @param {string} key   实例键名
 * @returns {Object|null} ECharts 实例；容器不存在或仍为 0 宽高时返回 null
 */
export function renderChart(target, option, store, key) {
  const dom = resolveDom(target);
  if (!dom || !store) {
    return null;
  }

  // 宽高为 0（骨架刚撤 / 容器还没展开）时延后一帧重试一次，避免 0 高画布不自愈
  if (!dom.clientWidth || !dom.clientHeight) {
    if (dom.dataset && dom.dataset.hrentRetried) {
      return null;
    }
    if (dom.dataset) {
      dom.dataset.hrentRetried = '1';
    }
    window.requestAnimationFrame(function () {
      renderChart(dom, option, store, key);
    });
    return null;
  }

  const old = store[key];
  // 容器被 v-if 重建后，旧实例绑的是已销毁的 DOM，必须先 dispose
  if (old && old.getDom && old.getDom() !== dom) {
    old.dispose();
    delete store[key];
  }

  if (!store[key]) {
    const theme = ensureTheme();
    try {
      store[key] = theme ? echarts.init(dom, theme) : echarts.init(dom);
    } catch (e) {
      store[key] = echarts.init(dom);
    }
  }

  store[key].setOption(option, true);
  store[key].resize();
  return store[key];
}

/** 窗口变化时统一 resize（页面把 window resize 监听指向这里即可） */
export function resizeCharts(store) {
  if (!store) {
    return;
  }
  Object.keys(store).forEach(function (k) {
    const inst = store[k];
    if (inst && inst.resize && !inst.isDisposed()) {
      inst.resize();
    }
  });
}

/** 页面销毁时统一释放，避免 resize 监听与实例泄漏 */
export function disposeCharts(store) {
  if (!store) {
    return;
  }
  Object.keys(store).forEach(function (k) {
    const inst = store[k];
    if (inst && inst.dispose && !inst.isDisposed()) {
      inst.dispose();
    }
    delete store[k];
  });
}
