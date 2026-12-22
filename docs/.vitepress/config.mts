import { defineConfig } from 'vitepress';

export default defineConfig({
  lang: 'en',
  title: 'Propylon',
  description: 'A TypeScript library that decides who may do what on your server.',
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
      { text: 'Guide', link: '/guide/introduction', activeMatch: '^/guide/' },
      { text: 'Reference', link: '/reference/configuration', activeMatch: '^/reference/' },
    ],
    sidebar: [
      {
        text: 'Start here',
        items: [
          { text: 'What is Propylon?', link: '/guide/introduction' },
          { text: 'Your first check', link: '/guide/getting-started' },
          { text: 'How Propylon decides', link: '/guide/decisions' },
        ],
      },
      {
        text: 'Build your app',
        items: [
          { text: 'Protect your routes', link: '/guide/http' },
          { text: 'Manage users and roles', link: '/guide/administration' },
          { text: 'Show and hide buttons', link: '/guide/client' },
          { text: 'Background jobs and WebSockets', link: '/guide/jobs' },
          { text: 'Several customers in one app', link: '/guide/tenants' },
        ],
      },
      {
        text: 'Go live',
        items: [
          { text: 'Store data in PostgreSQL', link: '/guide/postgres' },
          { text: 'Test your access rules', link: '/guide/testing' },
          { text: 'Before you go live', link: '/guide/production' },
          { text: 'Use another database', link: '/guide/custom-store' },
        ],
      },
      {
        text: 'Reference',
        items: [
          { text: 'Settings', link: '/reference/configuration' },
          { text: 'Administration methods', link: '/reference/administration' },
          { text: 'Result codes', link: '/reference/codes' },
          { text: 'What to import from where', link: '/reference/entry-points' },
        ],
      },
    ],
  },
});
