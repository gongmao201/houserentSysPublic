<script setup lang="ts">
import { storeToRefs } from 'pinia'
import AppIcon from '../ui/AppIcon.vue'
import { useFloorplanStore } from '@/stores/floorplan'
import type { FloorplanTool } from '@/types'

const store = useFloorplanStore()
const { tool } = storeToRefs(store)

const tools: Array<{ id: FloorplanTool; label: string; icon: string; shortcut: string }> = [
  { id: 'select', label: '选择', icon: 'select', shortcut: 'V' },
  { id: 'wall', label: '墙体', icon: 'wall', shortcut: 'W' },
  { id: 'door', label: '门', icon: 'door', shortcut: 'D' },
  { id: 'window', label: '窗', icon: 'window', shortcut: 'N' },
  { id: 'furniture', label: '家具', icon: 'bed', shortcut: 'F' },
  { id: 'comment', label: '留言', icon: 'comment', shortcut: 'C' },
  { id: 'utility', label: '管线', icon: 'utility', shortcut: 'U' },
  { id: 'smart', label: '智能', icon: 'sensor', shortcut: 'S' },
  { id: 'delete', label: '删除', icon: 'trash', shortcut: 'X' },
]
</script>

<template>
  <aside class="tool-rail" aria-label="图纸工具栏">
    <div class="tool-rail__head">
      <span>TOOLS</span>
      <em class="mono">09</em>
    </div>

    <div class="tool-stack">
      <button
        v-for="item in tools"
        :key="item.id"
        type="button"
        class="tool"
        :class="{ 'is-active': tool === item.id }"
        :aria-pressed="tool === item.id"
        :title="`${item.label} (${item.shortcut})`"
        @click="store.setTool(item.id)"
      >
        <span class="tool__icon"><AppIcon :name="item.icon" :size="18" /></span>
        <span class="tool__label">{{ item.label }}</span>
        <kbd>{{ item.shortcut }}</kbd>
      </button>
    </div>

    <div class="tool-rail__bottom">
      <div class="snap-chip">
        <span class="snap-chip__glyph" aria-hidden="true"></span>
        <span>
          <strong class="mono">50</strong>
          <small>CM GRID</small>
        </span>
      </div>
      <span class="rail-version mono">2D / 01</span>
    </div>
  </aside>
</template>

<style scoped>
.tool-rail {
  display: flex;
  min-height: 0;
  flex-direction: column;
  border-right: 1px solid var(--line-soft);
  background: var(--panel);
}

.tool-rail__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 17px 13px 12px;
  color: var(--ink-35);
  font-family: var(--font-mono);
  font-size: 7px;
  font-weight: 600;
  letter-spacing: 0.11em;
}

.tool-rail__head em {
  color: var(--ink-25);
  font-size: 7px;
  font-style: normal;
}

.tool-stack {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding: 0 8px;
}

.tool {
  position: relative;
  display: flex;
  width: 100%;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  padding: 9px 3px 8px;
  border: 1px solid transparent;
  border-radius: 10px;
  color: var(--ink-55);
  transition:
    color 160ms ease,
    border-color 160ms ease,
    background-color 160ms ease,
    transform 160ms ease;
}

.tool:hover {
  border-color: var(--line-soft);
  background: var(--panel-strong);
  color: var(--ink);
}

.tool.is-active {
  border-color: rgba(231, 97, 63, 0.02);
  background: var(--ink);
  color: #fffaf0;
  box-shadow: 0 7px 16px rgba(24, 35, 30, 0.13);
}

.tool__icon {
  display: flex;
  width: 26px;
  height: 23px;
  align-items: center;
  justify-content: center;
}

.tool.is-active .tool__icon {
  color: #fad9cc;
}

.tool__label {
  font-size: 9.5px;
  font-weight: 500;
  line-height: 1;
}

.tool kbd {
  position: absolute;
  top: 5px;
  right: 6px;
  color: var(--ink-25);
  font-family: var(--font-mono);
  font-size: 6px;
}

.tool.is-active kbd {
  color: rgba(255, 250, 240, 0.35);
}

.tool-rail__bottom {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 13px;
  margin-top: auto;
  padding: 14px 8px 13px;
}

.snap-chip {
  display: flex;
  width: 100%;
  align-items: center;
  gap: 8px;
  padding: 8px 7px;
  border: 1px solid var(--line-soft);
  border-radius: 8px;
  background: var(--panel-strong);
}

.snap-chip__glyph {
  width: 13px;
  height: 13px;
  flex: none;
  border: 1px solid var(--line-strong);
  border-radius: 2px;
  background-image:
    linear-gradient(var(--line) 1px, transparent 1px),
    linear-gradient(90deg, var(--line) 1px, transparent 1px);
  background-size: 4px 4px;
}

.snap-chip > span:last-child {
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.snap-chip strong {
  color: var(--ink-65);
  font-size: 9px;
  font-weight: 600;
  line-height: 1;
}

.snap-chip small {
  color: var(--ink-35);
  font-family: var(--font-mono);
  font-size: 5.5px;
  letter-spacing: 0.07em;
}

.rail-version {
  color: var(--ink-25);
  font-size: 6.5px;
  letter-spacing: 0.06em;
}

@media (max-height: 760px) {
  .tool-rail__head {
    padding: 8px 10px 6px;
  }

  .tool-stack {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
    scrollbar-width: none;
  }

  .tool-stack::-webkit-scrollbar {
    display: none;
  }

  .tool {
    padding: 7px 3px 6px;
  }

  .snap-chip,
  .rail-version {
    display: none;
  }
}
</style>
