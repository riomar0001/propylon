---
layout: home
markdownStyles: false
title: Decide who can do what in your TypeScript app
titleTemplate: Propylon
---

<script setup>
import Landing from './.vitepress/theme/Landing.vue';
</script>

<Landing>
<template #code>
<div class="vp-doc">

::: code-group
<<< @/snippets/examples/express.js [Express]
<<< @/snippets/examples/hono.js [Hono]
<<< @/snippets/examples/fastify.js [Fastify]
<<< @/snippets/examples/next/delete-route.ts [Next.js]
:::

</div>
</template>
</Landing>
