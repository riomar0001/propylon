<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from 'vue';
import type { Handle, SceneName } from './scenes.ts';

const { name, dotSize = 1, value = 0 } = defineProps<{ name: SceneName; dotSize?: number; value?: number }>();

const canvas = useTemplateRef<HTMLCanvasElement>('canvas');
const state = ref<'loading' | 'ready' | 'failed'>('loading');
let handle: Handle | undefined;
let isGone = false;

function stop(): void {
  handle?.dispose();
  handle = undefined;
}

async function start(): Promise<void> {
  try {
    const { mountScene } = await import('./scenes.ts');
    if (isGone || !canvas.value) return;
    handle = mountScene(canvas.value, name, dotSize, () => {
      stop();
      state.value = 'failed';
    });
    handle.setValue(value);
    state.value = 'ready';
  } catch (error) {
    // Without WebGL the page shows the flat picture from the slot, and nothing else is missing.
    console.warn('propylon docs: the 3D scene did not start', error);
    state.value = 'failed';
  }
}

// Each scene starts shortly before it scrolls into view, so the page itself loads first.
let near: IntersectionObserver | undefined;
onMounted(() => {
  if (!canvas.value) return;
  near = new IntersectionObserver(
    ([entry]) => {
      if (!entry?.isIntersecting) return;
      near?.disconnect();
      void start();
    },
    { rootMargin: '600px' },
  );
  near.observe(canvas.value);
});

watch(
  () => value,
  (next) => handle?.setValue(next),
);

onBeforeUnmount(() => {
  isGone = true;
  near?.disconnect();
  stop();
});
</script>

<template>
  <div v-if="state !== 'failed' || $slots.default" class="scene3d" aria-hidden="true">
    <slot v-if="state === 'failed'" />
    <canvas v-else ref="canvas" :class="{ ready: state === 'ready' }" />
  </div>
</template>

<style scoped>
canvas {
  display: block;
  width: 100%;
  height: 100%;
  opacity: 0;
  image-rendering: pixelated;
}

canvas.ready {
  opacity: 1;
}

@media (prefers-reduced-motion: no-preference) {
  canvas {
    transition: opacity 700ms ease-out;
  }
}
</style>
