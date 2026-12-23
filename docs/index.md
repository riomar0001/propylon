---
layout: home
markdownStyles: false
title: Role-based access control for Node.js
description: Propylon is an open-source TypeScript library for roles, permissions and audit logs in Node.js. Works with Express, Fastify, Hono, Next.js and NestJS.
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
