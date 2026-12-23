---
layout: home
markdownStyles: false
title: Feature-gated RBAC for Node.js
description: Open-source feature-gated role-based access control for Node.js. Combine feature switches, roles and permissions in Express, Fastify, Hono, Next.js or NestJS.
titleTemplate: ':title | Propylon'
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
