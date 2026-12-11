import type { FloorplanViewer } from './SceneViewer'

/**
 * Three.js 实例不能作为 Vue 组件状态暴露给 Devtools：
 * Scene/Camera/WebGLRenderer 都不是可结构化克隆的对象，Devtools
 * 检查组件状态时可能抛出 DataCloneError。这里用 WeakMap 把实例
 * 挂在宿主 DOM 元素上，组件 setupState 里只保留普通函数。
 */
const viewerInstances = new WeakMap<HTMLElement, FloorplanViewer>()

export function getViewerInstance(host: HTMLElement | null): FloorplanViewer | null {
  if (!host) return null
  return viewerInstances.get(host) ?? null
}

export function setViewerInstance(host: HTMLElement | null, viewer: FloorplanViewer | null): void {
  if (!host) return
  if (viewer) {
    viewerInstances.set(host, viewer)
  } else {
    viewerInstances.delete(host)
  }
}
