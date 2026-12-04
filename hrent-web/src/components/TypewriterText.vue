<template>
  <span class="typewriter" @click="finish">
    <span>{{ shown }}</span><span v-if="!done" class="typewriter__cursor">|</span>
  </span>
</template>

<script>
/**
 * 打字机文本：按 speed（默认 30ms/字）逐字渲染 text。
 *
 * 设计文档 3.7「打字机默认 + 模板兜底」：推荐理由一次性返回后前端逐字输出，
 * 不依赖 SSE（真流式作为增强保留在 AiRecommend 的「AI 理由增强」按钮里）。
 * text 变化（如 SSE 增强写回 reason）时重新播放；点击可立即显示全文。
 */
export default {
  name: 'TypewriterText',
  props: {
    text: { type: String, default: '' },
    /**每字间隔（毫秒） */
    speed: { type: Number, default: 30 }
  },
  data() {
    return {
      shown: '',
      done: false,
      timer: null
    };
  },
  watch: {
    text: {
      immediate: true,
      handler() {
        this.restart();
      }
    }
  },
  methods: {
    restart() {
      this.clear();
      const full = String(this.text || '');
      if (!full) {
        this.shown = '';
        this.done = true;
        return;
      }
      this.shown = '';
      this.done = false;
      this.timer = setInterval(() => {
        if (this.shown.length >= full.length) {
          this.finish();
          return;
        }
        this.shown = full.slice(0, this.shown.length + 1);
      }, this.speed);
    },
    /**立即显示全文（点击跳过动画） */
    finish() {
      this.clear();
      this.shown = String(this.text || '');
      this.done = true;
    },
    clear() {
      if (this.timer) {
        clearInterval(this.timer);
        this.timer = null;
      }
    }
  },
  beforeDestroy() {
    this.clear();
  }
};
</script>

<style scoped>
.typewriter {
  cursor: pointer;
}
.typewriter__cursor {
  margin-left: 1px;
  color: var(--brand-primary);
  animation: typewriter-blink 1s steps(2, start) infinite;
}
@keyframes typewriter-blink {
  to {
    visibility: hidden;
  }
}
</style>
