import { defineConfig } from 'vitepress';

export default defineConfig({
  lang: 'en',
  title: 'Propylon',
  appearance: 'dark',
  markdown: { theme: { light: 'github-light', dark: 'github-dark-default' } },
  srcExclude: ['parts/**'],
  description: 'A TypeScript library that decides who may do what on your server.',
  head: [
    ['link', { rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' }],
    ['meta', { name: 'theme-color', content: '#0b0b0b' }],
  ],
  // The demos on the home page run the source of the library, which is next to this folder.
  // three.js is one large file. Only the home page loads it, after the text is on the screen.
  vite: { server: { fs: { allow: ['..'] } }, build: { chunkSizeWarningLimit: 700 } },
  themeConfig: {
    logo: '/favicon.svg',
    search: { provider: 'local' },
    outline: { level: [2, 3] },
    nav: [
      { text: 'Guide', link: '/guide/installation', activeMatch: '^/(guide|orms)/' },
      { text: 'Frameworks', link: '/frameworks/express', activeMatch: '^/frameworks/' },
      { text: 'Reference', link: '/reference/configuration', activeMatch: '^/reference/' },
    ],
    sidebar: [
      {
        text: 'Start here',
        items: [
          { text: 'Installation', link: '/guide/installation' },
          { text: 'Quick start', link: '/guide/getting-started' },
          { text: 'Compare with other libraries', link: '/guide/comparison' },
        ],
      },
      {
        text: 'Your framework',
        items: [
          { text: 'Express', link: '/frameworks/express' },
          { text: 'Next.js', link: '/frameworks/nextjs' },
          { text: 'Hono', link: '/frameworks/hono' },
          { text: 'Fastify', link: '/frameworks/fastify' },
          { text: 'NestJS', link: '/frameworks/nestjs' },
          { text: 'Another framework', link: '/frameworks/other' },
        ],
      },
      {
        text: 'Your ORM',
        items: [
          { text: 'Prisma', link: '/orms/prisma' },
          { text: 'Drizzle', link: '/orms/drizzle' },
          { text: 'TypeORM', link: '/orms/typeorm' },
        ],
      },
      {
        text: 'Learn more',
        items: [
          { text: 'The basic words', link: '/guide/introduction' },
          { text: 'How Propylon decides', link: '/guide/decisions' },
          { text: 'Manage users and roles', link: '/guide/administration' },
          { text: 'More about guards', link: '/guide/http' },
          { text: 'Show and hide buttons', link: '/guide/client' },
          { text: 'Background jobs and WebSockets', link: '/guide/jobs' },
          { text: 'Several customers in one app', link: '/guide/tenants' },
        ],
      },
      {
        text: 'Go live',
        items: [
          { text: 'Store data in PostgreSQL', link: '/guide/postgres' },
          { text: 'Store data in MongoDB', link: '/guide/mongodb' },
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
