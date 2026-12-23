import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { defineConfig, type HeadConfig } from 'vitepress';

// Canonical links, the sitemap and share images need the public address. Vercel provides
// its production domain. Set SITE_URL to use another domain or host.
const vercelDomain = process.env.VERCEL_PROJECT_PRODUCTION_URL;
const siteAddress = process.env.SITE_URL || (vercelDomain && `https://${vercelDomain}`);
const site = siteAddress ? new URL(siteAddress).origin : undefined;

export default defineConfig({
  lang: 'en',
  title: 'Propylon',
  cleanUrls: true,
  appearance: 'dark',
  markdown: {
    theme: { light: 'github-light', dark: 'github-dark-default' },
    config(md) {
      // VitePress fills imported snippet regions during rendering.
      const renderFence = md.renderer.rules.fence!;
      md.renderer.rules.fence = (...args) => {
        const [tokens, index, , env] = args;
        const block = tokens[index]!;
        // VitePress strips the title from `info` while rendering, so read it first.
        const title = block.info.match(/\[(.+)\]/)?.[1];
        const html = renderFence(...args);
        const lines = block.content.split('\n');
        const longLine = lines.find((line) => line.trimEnd().length > 74);
        if (longLine && process.env.NODE_ENV === 'production') {
          throw new Error(`${env.path}: wrap this example at 74 characters or fewer\n${longLine}`);
        }
        if (!title) return html;
        return html.replace(
          /<span class="lang">.*?<\/span>/,
          () => '<span class="snippet-title">' + md.utils.escapeHtml(title) + '</span>',
        );
      };

      // Preserve table attributes alongside VitePress's keyboard focus target.
      md.renderer.rules.table_open = (tokens, index, options, _env, renderer) => {
        tokens[index]!.attrSet('tabindex', '0');
        return renderer.renderToken(tokens, index, options);
      };
      md.core.ruler.after('inline', 'responsive-tables', ({ tokens }) => {
        const headings: string[] = [];
        let column = 0;
        for (const [index, token] of tokens.entries()) {
          if (token.type === 'table_open') {
            token.attrJoin('class', 'guide-table');
            headings.length = 0;
          } else if (token.type === 'th_open') {
            token.attrSet('scope', 'col');
            headings.push(tokens[index + 1]?.children?.map((part) => part.content).join('') ?? '');
          } else if (token.type === 'tr_open') {
            column = 0;
          } else if (token.type === 'td_open') {
            token.attrSet('data-label', headings[column++] ?? '');
          }
        }
      });
    },
  },
  srcExclude: ['parts/**'],
  description: 'Feature-gated role-based access control for Node.js and TypeScript.',
  head: [
    ['link', { rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' }],
    ['meta', { name: 'theme-color', content: '#0b0b0b' }],
  ],
  ...(site && { sitemap: { hostname: site } }),
  transformHead({ pageData, description }) {
    if (pageData.isNotFound) return [['meta', { name: 'robots', content: 'noindex' }]];

    const isHome = pageData.relativePath === 'index.md';
    const path = pageData.relativePath.replace(/(^|\/)index\.md$|\.md$/, '$1');
    const head: HeadConfig[] = [
      ['meta', { property: 'og:site_name', content: 'Propylon' }],
      ['meta', { property: 'og:type', content: isHome ? 'website' : 'article' }],
      ['meta', { property: 'og:locale', content: 'en_US' }],
      ['meta', { property: 'og:title', content: pageData.title }],
      ['meta', { property: 'og:description', content: description }],
      ['meta', { name: 'twitter:card', content: 'summary_large_image' }],
    ];
    if (!site) return head;

    const url = `${site}/${path}`;
    head.push(
      ['link', { rel: 'canonical', href: url }],
      ['meta', { property: 'og:url', content: url }],
      ['meta', { property: 'og:image', content: `${site}/og.png` }],
      ['meta', { property: 'og:image:type', content: 'image/png' }],
      ['meta', { property: 'og:image:width', content: '1200' }],
      ['meta', { property: 'og:image:height', content: '630' }],
      [
        'meta',
        {
          property: 'og:image:alt',
          content:
            'Propylon. Decide who can do what in your app. Feature-gated RBAC for Node.js. A Greek gate with an open door stands among hills.',
        },
      ],
    );
    if (isHome) {
      const project = {
        '@context': 'https://schema.org',
        '@type': 'SoftwareSourceCode',
        name: 'Propylon',
        description,
        url,
        codeRepository: 'https://github.com/riomar0001/propylon',
        programmingLanguage: 'TypeScript',
        runtimePlatform: 'Node.js',
        license: 'https://opensource.org/license/mit',
      };
      head.push(['script', { type: 'application/ld+json' }, JSON.stringify(project)]);
    }
    return head;
  },
  async buildEnd({ outDir }) {
    const sitemap = site ? `\nSitemap: ${site}/sitemap.xml\n` : '';
    await writeFile(join(outDir, 'robots.txt'), `User-agent: *\nAllow: /\n${sitemap}`);
  },
  // The demos on the home page run the source of the library, which is next to this folder.
  // three.js is one large file. Only the home page loads it, after the text is on the screen.
  vite: { server: { fs: { allow: ['..'] } }, build: { chunkSizeWarningLimit: 700 } },
  themeConfig: {
    socialLinks: [{ icon: 'github', link: 'https://github.com/riomar0001/propylon' }],
    editLink: {
      pattern: 'https://github.com/riomar0001/propylon/edit/main/docs/:path',
      text: 'Edit this page on GitHub',
    },
    logo: '/favicon.svg',
    search: { provider: 'local' },
    outline: { level: [2, 3] },
    nav: [
      { text: 'Guide', link: '/guide/getting-started', activeMatch: '^/(guide|orms)/' },
      { text: 'Frameworks', link: '/frameworks/express', activeMatch: '^/frameworks/' },
      { text: 'Reference', link: '/reference/configuration', activeMatch: '^/reference/' },
    ],
    sidebar: [
      {
        text: 'Start here',
        items: [
          { text: 'Quick start', link: '/guide/getting-started' },
          { text: 'Installation', link: '/guide/installation' },
          { text: 'Features and roles', link: '/guide/introduction' },
          { text: 'How decisions work', link: '/guide/decisions' },
          { text: 'Migrate an existing app', link: '/guide/migration' },
          { text: 'Choosing a library', link: '/guide/comparison' },
        ],
      },
      {
        text: 'Connect your server',
        items: [
          { text: 'Persistent setup', link: '/guide/setup' },
          { text: 'Route guards', link: '/guide/http' },
          { text: 'Express', link: '/frameworks/express' },
          { text: 'Fastify', link: '/frameworks/fastify' },
          { text: 'Hono', link: '/frameworks/hono' },
          { text: 'Next.js', link: '/frameworks/nextjs' },
          { text: 'NestJS', link: '/frameworks/nestjs' },
          { text: 'Web and Node.js', link: '/frameworks/other' },
        ],
      },
      {
        text: 'Authentication',
        items: [
          { text: 'Better Auth', link: '/guide/better-auth' },
          { text: 'Supabase Auth', link: '/guide/supabase' },
          { text: 'Firebase Authentication', link: '/guide/firebase' },
        ],
      },
      {
        text: 'Manage access',
        items: [
          { text: 'Users and roles', link: '/guide/administration' },
          { text: 'Audit logs', link: '/guide/audit-logs' },
          { text: 'Multiple tenants', link: '/guide/tenants' },
          { text: 'Browser controls', link: '/guide/client' },
          { text: 'Jobs and live connections', link: '/guide/jobs' },
        ],
      },
      {
        text: 'Storage and ORMs',
        items: [
          { text: 'PostgreSQL', link: '/guide/postgres' },
          { text: 'MongoDB', link: '/guide/mongodb' },
          { text: 'Prisma', link: '/orms/prisma' },
          { text: 'Drizzle', link: '/orms/drizzle' },
          { text: 'TypeORM', link: '/orms/typeorm' },
          { text: 'Custom storage', link: '/guide/custom-store' },
        ],
      },
      {
        text: 'Test and deploy',
        items: [
          { text: 'Testing access', link: '/guide/testing' },
          { text: 'Production and recovery', link: '/guide/production' },
        ],
      },
      {
        text: 'Reference',
        items: [
          { text: 'Package imports', link: '/reference/entry-points' },
          { text: 'Configuration', link: '/reference/configuration' },
          { text: 'Decision API', link: '/reference/decisions' },
          { text: 'Administration API', link: '/reference/administration' },
          { text: 'Result codes', link: '/reference/codes' },
          { text: 'llms.txt for AI tools', link: '/llms.txt', target: '_blank' },
        ],
      },
    ],
  },
});
