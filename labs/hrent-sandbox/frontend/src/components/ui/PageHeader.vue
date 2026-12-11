<script setup lang="ts">
defineProps<{
  index: string
  eyebrow: string
  title: string
  subtitle: string
}>()
</script>

<template>
  <header class="page-header">
    <div class="page-header__copy">
      <div class="eyebrow">
        <span class="eyebrow__index">{{ index }}</span>
        <span>{{ eyebrow }}</span>
        <span class="eyebrow__rule"></span>
        <span class="eyebrow__live"><i></i> LIVE SANDBOX</span>
      </div>
      <div class="page-header__title-row">
        <h1>{{ title }}</h1>
        <span class="build-tag">PROTOTYPE / v1.0</span>
      </div>
      <p>{{ subtitle }}</p>
    </div>
    <div class="page-header__actions">
      <slot name="actions" />
    </div>
  </header>
</template>

<style scoped>
.page-header {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 32px;
  padding: 2px 2px 0;
}

.page-header__copy {
  min-width: 0;
}

.eyebrow {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 10px;
  color: var(--ink-50);
  font-family: var(--font-mono);
  font-size: 9px;
  font-weight: 600;
  letter-spacing: 0.14em;
  text-transform: uppercase;
}

.eyebrow__index {
  color: var(--accent);
}

.eyebrow__rule {
  width: 34px;
  height: 1px;
  background: var(--line-strong);
}

.eyebrow__live {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--ink-40);
}

.eyebrow__live i {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--sage);
  box-shadow: 0 0 0 3px rgba(94, 124, 103, 0.12);
}

.page-header__title-row {
  display: flex;
  align-items: baseline;
  gap: 16px;
}

h1 {
  margin: 0;
  color: var(--ink);
  font-family: var(--font-display);
  font-size: clamp(30px, 3.1vw, 42px);
  font-weight: 500;
  letter-spacing: -0.04em;
  line-height: 1;
}

.build-tag {
  color: var(--ink-35);
  font-family: var(--font-mono);
  font-size: 8px;
  font-weight: 500;
  letter-spacing: 0.12em;
}

.page-header p {
  max-width: 660px;
  margin: 10px 0 0;
  color: var(--ink-55);
  font-size: 12px;
  line-height: 1.75;
}

.page-header__actions {
  display: flex;
  flex: none;
  align-items: center;
  gap: 8px;
  padding-bottom: 2px;
}

@media (max-width: 1080px) {
  .page-header {
    align-items: flex-start;
    flex-direction: column;
    gap: 14px;
  }

  .page-header__actions {
    width: 100%;
  }
}
</style>
