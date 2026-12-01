import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { docsSchema } from '@astrojs/starlight/schema';

// 內容單一來源是 repo 的 docs/：繁中在 docs/*.md（根語系），其餘語系在 docs/{en,ja,ko}/；README.md 是各語系的首頁。
// design-system、images 等子目錄不是文件頁，glob 只收這四個語系目錄的 .md。
export const collections = {
  docs: defineCollection({
    loader: glob({
      pattern: ['*.md', '{en,ja,ko}/*.md'],
      base: '../docs',
      // 各語系的 README 是該語系首頁：根語系的 id 為 index，其餘為語系目錄名（同 Starlight 預設對 index.md 的處理）
      generateId: ({ entry }) => entry.replace(/\.md$/, '').replace(/^README$/, 'index').replace(/\/README$/, ''),
    }),
    schema: docsSchema(),
  }),
};
