import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';
import remarkDocs from './src/plugins/remark-docs.mjs';

// 文件站掛在 https://devhub.vantist.dev/docs/，首頁（site/）在根目錄；build:site 之後再建置，輸出到 ../public/docs。
// 語系與首頁一致：zh-TW 為根、en、ja、ko。缺譯的頁面由 Starlight 退回預設語系並標示。
export default defineConfig({
  site: 'https://devhub.vantist.dev',
  base: '/docs',
  outDir: process.env.DOCS_OUT_DIR ?? '../public/docs',
  markdown: { remarkPlugins: [remarkDocs] },
  integrations: [
    starlight({
      title: 'devhub',
      description: '給 AI agent 驅動開發用的本機開發工具',
      favicon: 'https://devhub.vantist.dev/icon.svg',
      logo: { src: '../site/icon.svg' },
      defaultLocale: 'root',
      locales: {
        root: { label: '繁體中文', lang: 'zh-TW' },
        en: { label: 'English', lang: 'en' },
        ja: { label: '日本語', lang: 'ja' },
        ko: { label: '한국어', lang: 'ko' },
      },
      editLink: { baseUrl: 'https://github.com/vantist/DevHub/edit/main/docs-site/' },
      components: { SocialIcons: './src/components/SiteLinks.astro' },
      customCss: ['../src/ui/tokens.css', './src/styles/theme.css'],
      sidebar: [
        { label: '開始使用', translations: { en: 'Get started', ja: 'はじめに', ko: '시작하기' }, items: ['index', 'getting-started'] },
        { label: '使用指南', translations: { en: 'Guides', ja: 'ガイド', ko: '가이드' }, items: ['usage', 'containers', 'https-proxy', 'windows'] },
        { label: '給 agent', translations: { en: 'For agents', ja: 'エージェント向け', ko: '에이전트용' }, items: ['agents'] },
        { label: '參考', translations: { en: 'Reference', ja: 'リファレンス', ko: '레퍼런스' }, items: ['configuration', 'cli-parity', 'limitations', 'glossary'] },
        { label: '維護', translations: { en: 'Maintenance', ja: 'メンテナンス', ko: '유지보수' }, items: ['troubleshooting', 'development', 'windows-acceptance'] },
      ],
    }),
  ],
});
