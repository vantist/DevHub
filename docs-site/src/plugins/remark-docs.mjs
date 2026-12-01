// 讓同一份 Markdown 同時能在 GitHub 閱讀、也能在文件站呈現（內容單一來源在 ../docs）：
// 1. 移除每頁開頭給 GitHub 用的導覽列與 H1（Starlight 以 frontmatter 的 title 當標題與側欄）、「目錄：」行（Starlight 有自己的目錄）。
// 2. 把 `其他頁.md#錨點` 這類相對連結改成站內網址；指向 docs/ 以外的檔案（README、CHANGELOG 等）改連 GitHub。
import { dirname, relative, resolve, sep, posix } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const DOCS = resolve(ROOT, 'docs');
const BASE = '/docs';
const BLOB = 'https://github.com/vantist/DevHub/blob/main/';
const LOCALES = new Set(['en', 'ja', 'ko']);
/** 文件頁：docs/*.md 與 docs/{en,ja,ko}/*.md（與 content.config.ts 的 glob 一致），其餘檔案（原始碼、design-system）連 GitHub。 */
const PAGE = /^((en|ja|ko)\/)?[^/]+\.md$/;
const TOC_LABEL = /^(目錄|Contents|目次|목차)[:：]/;

const textOf = (n) => (n.value ?? '') + (n.children ?? []).map(textOf).join('');

/** docs/ 底下的 .md 路徑 → 站內網址（zh 在根，其餘語系在 /en、/ja、/ko；README 是各語系的首頁）。 */
export function pageUrl(relFromDocs) {
  const parts = relFromDocs.split(sep).join('/').replace(/\.md$/, '').split('/');
  const locale = LOCALES.has(parts[0]) ? parts.shift() : null;
  if (parts.at(-1) === 'README') parts.pop();
  return posix.join(BASE, locale ?? '', ...parts) + '/';
}

export default function remarkDocs() {
  return (tree, file) => {
    const from = file.path;
    // 開頭：導覽列段落、H1、目錄段落
    tree.children = tree.children.filter((n, i) => {
      if (n.type === 'heading' && n.depth === 1) return false;
      if (n.type === 'paragraph' && i < 12) {
        const t = textOf(n);
        if (/^\[?←/.test(t) || t.startsWith('← ') || TOC_LABEL.test(t)) return false;
      }
      return true;
    });
    (function walk(n) {
      if (n.type === 'link' && /^[^#:/][^:]*$|^[^#:/]*#/.test(n.url) && !n.url.startsWith('#')) {
        const [path, frag] = n.url.split('#');
        const abs = resolve(dirname(from), decodeURI(path));
        const rel = relative(DOCS, abs);
        n.url = PAGE.test(rel.split(sep).join('/'))
          ? pageUrl(rel) + (frag ? `#${frag}` : '')
          : BLOB + relative(ROOT, abs).split(sep).join('/') + (frag ? `#${frag}` : '');
      }
      n.children?.forEach(walk);
    })(tree);
  };
}
