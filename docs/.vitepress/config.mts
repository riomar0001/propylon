import { defineConfig } from 'vitepress';

export default defineConfig({
  lang: 'en',
  title: 'Propylon',
  description: 'Feature-gated role-based access control for TypeScript and Node.js.',
  head: [
    ['link', { rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' }],
    ['meta', { name: 'theme-color', content: '#1c3f94' }],
  ],
  // The gate on the home page runs the source of `propylon/core`, which is next to this folder.
  vite: { server: { fs: { allow: ['..'] } } },
  themeConfig: {
    logo: '/favicon.svg',
    search: { provider: 'local' },
    outline: { level: [2, 3] },
    nav: [
      { text: 'Guide', link: '/guide/getting-started', activeMatch: '^/guide/' },
      { text: 'Reference', link: '/reference/configuration', activeMatch: '^/reference/' },
    ],
    sidebar: [
      {
        text: 'Start',
        items: [
          { text: 'Get started', link: '/guide/getting-started' },
          { text: 'How a decision is made', link: '/guide/decisions' },
        ],
      },
      {
        text: 'Use it in your app',
        items: [
          { text: 'Guard routes', link: '/guide/http' },
          { text: 'Manage access', link: '/guide/administration' },
          { text: 'User interface', link: '/guide/client' },
          { text: 'Jobs and live connections', link: '/guide/jobs' },
          { text: 'Many tenants', link: '/guide/tenants' },
        ],
      },
      {
        text: 'Run it',
        items: [
          { text: 'PostgreSQL', link: '/guide/postgres' },
          { text: 'Testing', link: '/guide/testing' },
          { text: 'Your own store', link: '/guide/custom-store' },
          { text: 'Before production', link: '/guide/production' },
        ],
      },
      {
        text: 'Reference',
        items: [
          { text: 'Configuration', link: '/reference/configuration' },
          { text: 'Administration methods', link: '/reference/administration' },
          { text: 'Result codes', link: '/reference/codes' },
          { text: 'Entry points', link: '/reference/entry-points' },
        ],
      },
    ],
  },
});
