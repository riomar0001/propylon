<script setup lang="ts">
defineProps<{ title: string }>();
</script>

<template>
  <div class="window">
    <div class="bar">
      <span class="dots" aria-hidden="true"><i /><i /><i /></span>
      <span class="title">{{ title }}</span>
      <slot name="status" />
    </div>
    <slot />
  </div>
</template>

<style scoped>
.window {
  min-width: 0;
  background: var(--panel);
  border: 1px solid var(--line);
}

.bar {
  display: flex;
  gap: 14px;
  align-items: center;
  min-height: 48px;
  padding: 8px 16px;
  border-bottom: 1px solid var(--line);
}

.dots {
  display: flex;
  flex: none;
  gap: 5px;
}

.dots i {
  width: 8px;
  height: 8px;
  background: #d6d6d6;
  border-radius: 50%;
}

.title {
  flex: 1;
  color: var(--soft);
  font-family: var(--vp-font-family-mono);
  font-size: 0.8125rem;
  line-height: 1.4;
}
</style>
