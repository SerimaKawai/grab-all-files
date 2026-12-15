/* build-locales.mjs — generate per-locale static pages (/ja/, /es/, …) so each
 * language has a real self-canonical URL with reciprocal hreflang (the ?lang=
 * client switch cannot be indexed per-locale).
 *
 * Source of truth = the English root files. This script REGENERATES the
 * /<locale>/ copies and rewrites the hreflang block on the English root files.
 * Re-run whenever the content of a covered page changes:  node build-locales.mjs
 * It is idempotent (overwrites each run).
 *
 * COVERAGE: index.html + security.html + use-cases/*.html, all 10 locales.
 *
 * HOMEPAGE SOURCE = _src/index.html (all ten languages inline; Jekyll does not
 * publish _src/). The published /index.html is GENERATED from it, English only,
 * like every /<L>/index.html. Edit _src/index.html, never /index.html: the build
 * refuses to overwrite a hand-edited /index.html (see assertNotHandEdited).
 * security.html and use-cases render content AND build nav via JS; their nav was
 * refactored so LOCALIZED targets stay relative (resolve in-tree, e.g. "../" from
 * /ja/use-cases/ = /ja/) while SHARED targets are absolute (security.html
 * BASE_LINKS contact/privacy/terms/legal -> "/…"; use-case.js "/purchase/",
 * "/icon-512.png"). __FORCE_LANG__ (set per generated page) drives their JS i18n.
 *
 * SEO baking (added 2026-07-28):
 *  - use-case pages ship their body, title/description and JSON-LD as STATIC
 *    HTML via prerender-cases.mjs, so crawlers that do not execute JavaScript
 *    (most AI answer engines, which robots.txt + llms.txt explicitly invite)
 *    see the real content instead of a bare hero. use-case.js still runs and
 *    re-renders the same markup, so client behaviour is unchanged.
 *  - locale homepages get their <title>/<meta description>/og/twitter text from
 *    index.html's own META map, so the indexable metadata is in the page's own
 *    language rather than English-swapped-later-by-JS.
 *  - sitemap <lastmod> reflects the day the pages were actually generated.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import { renderAll, getTables, CASE_IDS } from './prerender-cases.mjs';
import { renderAll as renderSecurity } from './prerender-security.mjs';

// The folder this script lives in (a git worktree copy builds itself, not the main checkout).
const ROOT = path.dirname(fileURLToPath(import.meta.url)).split(path.sep).join('/');
const BASE = 'https://grab-all-files.app';

const LOCALES = ['ja', 'es', 'fr', 'de', 'it', 'ko', 'pt_BR', 'zh_CN', 'zh_TW']; // non-English
const ALL = ['en', ...LOCALES];
const BCP47 = { en: 'en', ja: 'ja', es: 'es', fr: 'fr', de: 'de', it: 'it', ko: 'ko', pt_BR: 'pt-BR', zh_CN: 'zh-CN', zh_TW: 'zh-TW' };
const OG = { en: 'en_US', ja: 'ja_JP', es: 'es_ES', fr: 'fr_FR', de: 'de_DE', it: 'it_IT', ko: 'ko_KR', pt_BR: 'pt_BR', zh_CN: 'zh_CN', zh_TW: 'zh_TW' };
// Screen-reader labels the English sources hard-code in attributes, so every
// locale copy used to announce them in English. Same wording as use-case.js UI.
const THEME_LABEL = { en: 'Toggle dark mode', ja: '表示テーマを切り替え', es: 'Cambiar tema', fr: 'Changer de thème', de: 'Darstellung wechseln', it: 'Cambia tema', ko: '테마 전환', pt_BR: 'Alternar tema', zh_CN: '切换主题', zh_TW: '切換主題' };
const HOME_LABEL = { en: 'Grab All Files home', ja: 'Grab All Files ホーム', es: 'Inicio de Grab All Files', fr: 'Accueil Grab All Files', de: 'Grab All Files Startseite', it: 'Home di Grab All Files', ko: 'Grab All Files 홈', pt_BR: 'Início do Grab All Files', zh_CN: 'Grab All Files 首页', zh_TW: 'Grab All Files 首頁' };
function localizeChromeLabels(h, L) {
  h = h.replace(/(<button\b(?=[^>]*\bid="theme-toggle")[^>]*)>/, (m, open) =>
    open.replace(/\b(aria-label|title)="[^"]*"/g, (mm, attr) => `${attr}="${attrEsc(THEME_LABEL[L])}"`) + '>');
  h = h.replace(/(<a class="brand"[^>]*\baria-label=")[^"]*(")/, (m, a, b) => a + attrEsc(HOME_LABEL[L]) + b);
  return h;
}

const PAGES = [
  { src: 'index.html', rel: '', source: '_src/index.html' },
  { src: 'security.html', rel: 'security.html' },
  { src: 'use-cases/index.html', rel: 'use-cases/' },
  { src: 'use-cases/download-product-catalogs-and-datasheets.html', rel: 'use-cases/download-product-catalogs-and-datasheets.html' },
  { src: 'use-cases/download-ir-and-financial-report-pdfs.html', rel: 'use-cases/download-ir-and-financial-report-pdfs.html' },
  { src: 'use-cases/download-tender-and-application-documents.html', rel: 'use-cases/download-tender-and-application-documents.html' },
  { src: 'use-cases/export-file-links-to-csv.html', rel: 'use-cases/export-file-links-to-csv.html' },
  { src: 'use-cases/download-sds-and-technical-documents.html', rel: 'use-cases/download-sds-and-technical-documents.html' },
  { src: 'use-cases/download-arxiv-pdfs-and-research-files.html', rel: 'use-cases/download-arxiv-pdfs-and-research-files.html' },
  { src: 'use-cases/web-tables-to-csv-for-excel-ai.html', rel: 'use-cases/web-tables-to-csv-for-excel-ai.html' },
  { src: 'use-cases/save-and-compare-document-revisions.html', rel: 'use-cases/save-and-compare-document-revisions.html' },
  { src: 'use-cases/rename-and-organize-bulk-pdf-downloads.html', rel: 'use-cases/rename-and-organize-bulk-pdf-downloads.html' },
  { src: 'use-cases/collect-public-government-documents.html', rel: 'use-cases/collect-public-government-documents.html' },
  { src: 'use-cases/save-web-pages-as-markdown.html', rel: 'use-cases/save-web-pages-as-markdown.html' },
  { src: 'use-cases/save-online-manuals-and-knowledge-pages.html', rel: 'use-cases/save-online-manuals-and-knowledge-pages.html' },
  { src: 'use-cases/web-pages-for-reading-and-ai-analysis.html', rel: 'use-cases/web-pages-for-reading-and-ai-analysis.html' },
  { src: 'use-cases/collect-and-analyze-web-comments.html', rel: 'use-cases/collect-and-analyze-web-comments.html' },
  { src: 'use-cases/combine-web-pages-into-one-html.html', rel: 'use-cases/combine-web-pages-into-one-html.html' },
  { src: 'use-cases/combine-local-html-files-into-one.html', rel: 'use-cases/combine-local-html-files-into-one.html' },
  { src: 'use-cases/save-web-pages-with-original-design.html', rel: 'use-cases/save-web-pages-with-original-design.html' },
  { src: 'use-cases/bulk-download-images.html', rel: 'use-cases/bulk-download-images.html' },
  { src: 'use-cases/download-all-pdfs.html', rel: 'use-cases/download-all-pdfs.html' },
  { src: 'use-cases/download-files-from-webpage.html', rel: 'use-cases/download-files-from-webpage.html' },
  { src: 'use-cases/internal-portal-downloads.html', rel: 'use-cases/internal-portal-downloads.html' },
  { src: 'use-cases/merge-pdfs-locally.html', rel: 'use-cases/merge-pdfs-locally.html' },
  // NEWCASES-BEGIN
  { src: 'use-cases/save-entire-website.html', rel: 'use-cases/save-entire-website.html' },
  { src: 'use-cases/website-to-notebooklm-chatgpt-claude.html', rel: 'use-cases/website-to-notebooklm-chatgpt-claude.html' },
  { src: 'use-cases/save-all-blog-and-news-articles.html', rel: 'use-cases/save-all-blog-and-news-articles.html' },
  { src: 'use-cases/archive-website-before-it-closes.html', rel: 'use-cases/archive-website-before-it-closes.html' },
  { src: 'use-cases/save-pages-and-files-behind-login.html', rel: 'use-cases/save-pages-and-files-behind-login.html' },
  { src: 'use-cases/bulk-download-word-excel-powerpoint.html', rel: 'use-cases/bulk-download-word-excel-powerpoint.html' },
  { src: 'use-cases/follow-next-page-links-and-collect.html', rel: 'use-cases/follow-next-page-links-and-collect.html' },
  { src: 'use-cases/save-infinite-scroll-pages.html', rel: 'use-cases/save-infinite-scroll-pages.html' },
  { src: 'use-cases/download-multiple-files-as-zip.html', rel: 'use-cases/download-multiple-files-as-zip.html' },
  { src: 'use-cases/download-linked-video-and-audio-files.html', rel: 'use-cases/download-linked-video-and-audio-files.html' },
  { src: 'use-cases/save-pages-with-source-url-and-date.html', rel: 'use-cases/save-pages-with-source-url-and-date.html' },
  { src: 'use-cases/download-insurance-policy-documents.html', rel: 'use-cases/download-insurance-policy-documents.html' },
  { src: 'use-cases/collect-law-case-and-patent-pdfs.html', rel: 'use-cases/collect-law-case-and-patent-pdfs.html' },
  { src: 'use-cases/save-course-materials-and-syllabi.html', rel: 'use-cases/save-course-materials-and-syllabi.html' },
  { src: 'use-cases/collect-real-estate-and-drawing-pdfs.html', rel: 'use-cases/collect-real-estate-and-drawing-pdfs.html' },
  { src: 'use-cases/track-competitor-prices-and-product-pages.html', rel: 'use-cases/track-competitor-prices-and-product-pages.html' },
  { src: 'use-cases/what-grab-all-files-can-and-cannot-do.html', rel: 'use-cases/what-grab-all-files-can-and-cannot-do.html' },
  { src: 'use-cases/crawler-vs-page-saver-vs-download-manager.html', rel: 'use-cases/crawler-vs-page-saver-vs-download-manager.html' },
  { src: 'use-cases/bulk-download-extension-for-firefox-and-edge.html', rel: 'use-cases/bulk-download-extension-for-firefox-and-edge.html' },
  { src: 'use-cases/grab-all-files-faq.html', rel: 'use-cases/grab-all-files-faq.html' },
  // NEWCASES-END
];

// absolute root paths that HAVE per-locale versions (localized cross-links get /<L>/ prefix).
// NOTE: use-case.js and use-cases/style.css are SHARED (not per-locale) and stay at /use-cases/.
const LOCALIZED = new Set([
  '/', '/security.html', '/use-cases/',
  '/use-cases/download-product-catalogs-and-datasheets.html',
  '/use-cases/download-ir-and-financial-report-pdfs.html',
  '/use-cases/download-tender-and-application-documents.html',
  '/use-cases/export-file-links-to-csv.html',
  '/use-cases/download-sds-and-technical-documents.html',
  '/use-cases/download-arxiv-pdfs-and-research-files.html',
  '/use-cases/web-tables-to-csv-for-excel-ai.html',
  '/use-cases/save-and-compare-document-revisions.html',
  '/use-cases/rename-and-organize-bulk-pdf-downloads.html',
  '/use-cases/collect-public-government-documents.html',
  '/use-cases/save-web-pages-as-markdown.html',
  '/use-cases/save-online-manuals-and-knowledge-pages.html',
  '/use-cases/web-pages-for-reading-and-ai-analysis.html',
  '/use-cases/collect-and-analyze-web-comments.html',
  '/use-cases/combine-web-pages-into-one-html.html',
  '/use-cases/combine-local-html-files-into-one.html',
  '/use-cases/save-web-pages-with-original-design.html',
  '/use-cases/bulk-download-images.html', '/use-cases/download-all-pdfs.html',
  '/use-cases/download-files-from-webpage.html', '/use-cases/internal-portal-downloads.html',
  '/use-cases/merge-pdfs-locally.html',
  // NEWCASES-LOC-BEGIN
  '/use-cases/save-entire-website.html',
  '/use-cases/website-to-notebooklm-chatgpt-claude.html',
  '/use-cases/save-all-blog-and-news-articles.html',
  '/use-cases/archive-website-before-it-closes.html',
  '/use-cases/save-pages-and-files-behind-login.html',
  '/use-cases/bulk-download-word-excel-powerpoint.html',
  '/use-cases/follow-next-page-links-and-collect.html',
  '/use-cases/save-infinite-scroll-pages.html',
  '/use-cases/download-multiple-files-as-zip.html',
  '/use-cases/download-linked-video-and-audio-files.html',
  '/use-cases/save-pages-with-source-url-and-date.html',
  '/use-cases/download-insurance-policy-documents.html',
  '/use-cases/collect-law-case-and-patent-pdfs.html',
  '/use-cases/save-course-materials-and-syllabi.html',
  '/use-cases/collect-real-estate-and-drawing-pdfs.html',
  '/use-cases/track-competitor-prices-and-product-pages.html',
  '/use-cases/what-grab-all-files-can-and-cannot-do.html',
  '/use-cases/crawler-vs-page-saver-vs-download-manager.html',
  '/use-cases/bulk-download-extension-for-firefox-and-edge.html',
  '/use-cases/grab-all-files-faq.html',
  // NEWCASES-LOC-END
]);

const url = (loc, rel) => loc === 'en' ? `${BASE}/${rel}` : `${BASE}/${loc}/${rel}`;

// NUL is used as the stash delimiter: it can never occur in real HTML source.
const NUL = '\u0000';

function hreflangBlock(rel) {
  const line = (code, loc) => `  <link rel="alternate" hreflang="${code}" href="${url(loc, rel)}">`;
  return [line('x-default', 'en'), ...ALL.map((l) => line(BCP47[l], l))].join('\n');
}

// Rewrite href/src paths to absolute root, localized targets prefixed /<L>/.
// Stashes only the *inner* content of <script>/<style> so inline JS/CSS is never
// touched, while the opening tag stays visible — an external <script src="…"> must
// still be made absolute, otherwise /<L>/use-cases/ pages resolve it against their
// own directory and 404 (which silently emptied every locale use-case page).
// Query strings and #fragments are split off before the LOCALIZED lookup, so
// "/#pricing" localizes to "/<L>/#pricing" instead of pointing back at English.
function rewritePaths(html, srcDir, L) {
  const stash = [];
  html = html.replace(/(<(script|style)\b[^>]*>)([\s\S]*?)(<\/\2>)/gi, (m, open, tag, body, close) => {
    stash.push(body);
    return `${open}${NUL}B${stash.length - 1}${NUL}${close}`;
  });
  html = html.replace(/(?<![-\w])((?:href|src)=)"([^"]*)"/g, (m, attr, v, offset, full) => {
    if (v === '' || /^(https?:|\/\/|#|mailto:|tel:|data:|javascript:)/i.test(v)) return m;
    // Preserve explicit root-English links in the 10-language footer nav (data-keep-root="1").
    if (v === '/' && full.slice(offset, offset + 80).includes('data-keep-root="1"')) return m;
    const cut = v.search(/[?#]/);
    const pathPart = cut >= 0 ? v.slice(0, cut) : v;
    const suffix = cut >= 0 ? v.slice(cut) : '';
    if (pathPart === '') return m;
    const abs = pathPart.startsWith('/') ? pathPart : path.posix.normalize('/' + (srcDir ? srcDir + '/' : '') + pathPart);
    const loc = abs === '/index.html' ? '/' : abs;
    const out = LOCALIZED.has(loc) ? `/${L}${loc === '/' ? '/' : loc}` : abs;
    return `${attr}"${out}${suffix}"`;
  });
  // <source srcset="…"> is neither href nor src, so the loop above never saw it:
  // the locale copies kept a relative asset path, resolved it against /<L>/ and
  // 404-ed every WebP screenshot. srcset may hold a candidate list, so rewrite
  // each URL and keep its descriptor.
  html = html.replace(/(?<![-\w])(srcset=)"([^"]*)"/g, (m, attr, v) => {
    const out = v.split(',').map((part) => {
      const seg = part.trim();
      if (!seg) return '';
      const bits = seg.split(/\s+/);
      const u = bits[0];
      if (!u || /^(https?:|\/\/|data:)/i.test(u) || u.startsWith('/')) return seg;
      return [path.posix.normalize('/' + (srcDir ? srcDir + '/' : '') + u), ...bits.slice(1)].join(' ');
    }).filter(Boolean).join(', ');
    return `${attr}"${out}"`;
  });
  return html.replace(new RegExp(NUL + 'B(\\d+)' + NUL, 'g'), (m, i) => stash[+i]);
}

/* ---------- static content baking ---------- */

const attrEsc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const textEsc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
// "</script>" inside JSON-LD would close the block early; \u003c keeps it inert.
const jsonForScript = (s) => String(s).replace(/</g, '\\u003c');

// Always replace via a FUNCTION: baked copy contains "$19.99", and a string
// replacement would interpret "$1" as a capture-group reference and corrupt it.
function setMetaContent(html, selectorAttr, name, value) {
  const re = new RegExp(`(<meta ${selectorAttr}="${name}" content=")([^"]*)(">)`);
  return html.replace(re, (m, a, _old, c) => a + attrEsc(value) + c);
}

function localizeUseCaseChrome(html, ui) {
  let h = html;
  h = h.replace(/(<a class="skip-link"[^>]*>)[\s\S]*?(<\/a>)/, (m, a, b) => a + textEsc(ui.skip) + b);
  h = h.replace(/(<nav class="nav-links" aria-label=")[^"]*(")/, (m, a, b) => a + attrEsc(ui.primaryNav) + b);
  h = h.replace(/(<button\b(?=[^>]*\bid="theme-toggle")[^>]*\baria-label=")[^"]*(")/, (m, a, b) => a + attrEsc(ui.themeToggle) + b);
  h = h.replace(/(<select\b(?=[^>]*\bid="lang-sel")[^>]*\baria-label=")[^"]*(")/, (m, a, b) => a + attrEsc(ui.languageLabel) + b);
  return setMetaContent(h, 'property', 'og:image:alt', 'Grab All Files');
}

/* 2026-12-02: guide pages no longer download use-case.js (3.5 MB, ~990 KB gzip)
 * just to re-render the body that is already baked into #case-root. What the
 * runtime still did — theme init/toggle, the selected language in the menu and
 * the checkout link's ?lang= — is baked here or done by a ~0.6 KB inline script.
 * use-case.js stays in the repo as the build-time source for prerender-cases.mjs.
 * Idempotent: the English guide files are rewritten in place and reused as the base. */
const CASE_RUNTIME = '<script id="case-runtime">(function(){var d=document.documentElement,K="gaf-theme",M=window.matchMedia&&matchMedia("(prefers-color-scheme: dark)");'
  + 'function s(){try{var t=localStorage.getItem(K);if(t==="light"||t==="dark")return t}catch(_){}return null}'
  + 'function g(){return s()||(M&&M.matches?"dark":"light")}d.setAttribute("data-theme",g());'
  + 'try{M.addEventListener("change",function(){if(!s())d.setAttribute("data-theme",g())})}catch(_){}'
  + 'var b=document.getElementById("theme-toggle");if(b)b.addEventListener("click",function(){var t=g()==="dark"?"light":"dark";d.setAttribute("data-theme",t);try{localStorage.setItem(K,t)}catch(_){}})})();</script>';
function staticCaseRuntime(html, L) {
  let h = html.replace(/<script defer src="\/use-cases\/use-case\.js[^"]*"><\/script>/, CASE_RUNTIME);
  if (!h.includes('id="case-runtime"')) throw new Error('guide page: neither use-case.js nor the inline runtime found');
  h = h.replace(/(<select id="lang-sel"[^>]*>)([\s\S]*?)(<\/select>)/, (m, a, opts, c) =>
    a + opts.replace(/ selected(?=[ >])/g, '').replace(`<option value="${L}">`, `<option value="${L}" selected>`) + c);
  h = h.replace(/href="(?:\.\.)?\/purchase\/(?:\?lang=[A-Za-z_]+)?" data-lang-href="purchase"/g, `href="/purchase/?lang=${L}" data-lang-href="purchase"`);
  return h;
}

function bakeCase(html, data, L, ui) {
  let h = html;
  h = h.replace(/<title>[\s\S]*?<\/title>/, () => `<title>${textEsc(data.title)}</title>`);
  h = setMetaContent(h, 'name', 'description', data.desc);
  h = setMetaContent(h, 'property', 'og:title', data.title);
  h = setMetaContent(h, 'property', 'og:description', data.desc);
  h = setMetaContent(h, 'name', 'twitter:title', data.title);
  h = setMetaContent(h, 'name', 'twitter:description', data.desc);

  // BreadcrumbList URLs are emitted against the English tree; point them at this locale.
  let breadcrumb = data.breadcrumb;
  if (L !== 'en') {
    breadcrumb = breadcrumb
      .split(`"${BASE}/use-cases/`).join(`"${BASE}/${L}/use-cases/`)
      .split(`"${BASE}/#use-cases"`).join(`"${BASE}/${L}/#use-cases"`)
      .split(`"${BASE}/"`).join(`"${BASE}/${L}/"`);
  }
  h = h.replace(/(<script id="case-breadcrumb-schema" type="application\/ld\+json">)[\s\S]*?(<\/script>)/,
    (m, a, b) => a + jsonForScript(breadcrumb) + b);
  h = h.replace(/(<script id="case-faq-schema" type="application\/ld\+json">)[\s\S]*?(<\/script>)/,
    (m, a, b) => a + jsonForScript(data.faq) + b);

  h = h.replace(/(<main id="case-root">)[\s\S]*?(<\/main>)/, (m, a, b) => a + '\n' + data.body + '\n  ' + b);

  // The topbar/footer/CTA chrome lives OUTSIDE #case-root and is localized at
  // runtime through [data-ui]. Bake those strings too, or a JS-less crawler gets
  // a Japanese <main> wrapped in an English shell under <html lang="ja">.
  for (const [key, text] of Object.entries(data.ui || {})) {
    const re = new RegExp(`(<[^<>]*\\sdata-ui="${key}"[^<>]*>)([^<]*)`, 'g');
    h = h.replace(re, (m, open) => open + textEsc(text));
  }
  return staticCaseRuntime(localizeUseCaseChrome(h, ui), L);
}

/* security.html renders its body through #security-root.innerHTML and swaps the
 * chrome via [data-ui], so every locale copy used to ship the whole English page
 * under <html lang="xx">. Bake the locale's own text in, exactly as bakeCase does
 * for the use-case pages, and fill the BreadcrumbList (the page carried no
 * structured data at all before). */
function bakeSecurity(html, data, L) {
  let h = html;
  h = h.replace(/<title>[\s\S]*?<\/title>/, () => `<title>${textEsc(data.title)}</title>`);
  h = setMetaContent(h, 'name', 'description', data.desc);
  h = setMetaContent(h, 'property', 'og:title', data.title);
  h = setMetaContent(h, 'property', 'og:description', data.desc);
  h = setMetaContent(h, 'name', 'twitter:title', data.title);
  h = setMetaContent(h, 'name', 'twitter:description', data.desc);

  const site = L === 'en' ? `${BASE}/` : `${BASE}/${L}/`;
  const breadcrumb = JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Grab All Files', item: site },
      { '@type': 'ListItem', position: 2, name: data.title.split('|')[0].trim(), item: `${site}security.html` },
    ],
  });
  h = h.replace(/(<script id="security-breadcrumb-schema" type="application\/ld\+json">)[\s\S]*?(<\/script>)/,
    (m, a, b) => a + jsonForScript(breadcrumb) + b);

  h = h.replace(/(<main id="security-root">)[\s\S]*?(<\/main>)/, (m, a, b) => a + '\n' + data.body + '\n  ' + b);

  for (const [key, text] of Object.entries(data.ui || {})) {
    const re = new RegExp(`(<[^<>]*\\sdata-ui="${key}"[^<>]*>)([^<]*)`, 'g');
    h = h.replace(re, (m, open) => open + textEsc(text));
  }
  if (data.footer) {
    h = h.replace(/(<p id="footer-copy">)([^<]*)/, (m, open) => open + textEsc(data.footer));
  }
  if (L !== 'en') h = staticSecurityRuntime(h, L);
  return localizeChromeLabels(h, L);
}

/* 2026-12-02: the /<L>/security.html copies are fully baked, so they no longer ship
 * the ~69 KB ten-language render script. Kept: theme toggle (inline runtime), the
 * selected language, and ?lang= on the shared pages it used to add at runtime.
 * The English /security.html keeps the script: it is the source prerender-security.mjs reads. */
function staticSecurityRuntime(html, L) {
  let h = html.replace(/<script>\s*\(function\(\) \{\s*var SUPPORTED = \[[\s\S]*?<\/script>/,
    CASE_RUNTIME.replace('id="case-runtime"', 'id="security-runtime"'));
  if (!h.includes('id="security-runtime"')) throw new Error('security.html: render script not found');
  h = h.replace(/(<select id="lang-sel"[^>]*>)([\s\S]*?)(<\/select>)/, (m, a, opts, c) =>
    a + opts.replace(/ selected(?=[ >])/g, '').replace(`<option value="${L}">`, `<option value="${L}" selected>`) + c);
  h = h.replace(/href="(\/(?:contact\/|privacy-policy\.html|terms\.html|legal\.html))(?:\?lang=[A-Za-z_]+)?" data-href="(contact|privacy|terms|legal)"/g,
    (m, p, k) => `href="${p}?lang=${L}" data-href="${k}"`);
  return h;
}

/* The /use-cases/ hub: a real parent page for the use-case guides, which previously
 * had no parent at all (their breadcrumb pointed at a "#use-cases" anchor on the
 * homepage). Fully generated — every string comes from use-case.js's own tables
 * and the prerendered per-case metadata, so no new translations are invented. */
// The language-selector script is stripped and re-added on every bake. Guarding
// with an "already present?" check is what let it accumulate once (the probe
// string was case-sensitive and never matched getElementById); removing first is
// unconditional and keeps the build idempotent.
const LANG_NAV_RE = /(?:\r*\n)?<script>\(function\(\)\{var s=document\.getElementById\('lang-sel'\);[\s\S]*?<\/script>\r*(?=\n|$)/g;
const FORCE_LANG_RE = /(?:\r*\n)?[ \t]*<script>window\.__FORCE_LANG__="[^"]+";<\/script>\r*(?=\n|$)/g;
const localeNavScript = (rel) => `<script>(function(){var s=document.getElementById('lang-sel');if(!s)return;var R=${JSON.stringify(rel)};var q=new URLSearchParams(location.search||'');var requested=q.get('lang');if(${JSON.stringify(ALL)}.indexOf(requested)>=0){q.delete('lang');var destination=(requested==='en'?'/':'/'+requested+'/')+R;var query=q.toString();if(destination!==location.pathname){location.replace(destination+(query?'?'+query:'')+location.hash);return;}}s.addEventListener('change',function(e){e.stopImmediatePropagation();var c=e.target.value;try{localStorage.setItem('gaf-lang',c);}catch(_){}location.href=(c==='en'?'/':'/'+c+'/')+R+location.hash;},true);})();</script>`;

// /use-cases/ hub groups. Every guide not listed here belongs to the file tool.
const HUB_PAGE_GUIDES = [
  'web-tables-to-csv-for-excel-ai', 'save-and-compare-document-revisions', 'save-web-pages-as-markdown',
  'save-online-manuals-and-knowledge-pages', 'web-pages-for-reading-and-ai-analysis', 'collect-and-analyze-web-comments',
  'combine-web-pages-into-one-html', 'combine-local-html-files-into-one', 'save-web-pages-with-original-design',
];
// NEWCASES-HUB-BEGIN
const HUB_NEW_GROUPS = {"save-entire-website":"pages","website-to-notebooklm-chatgpt-claude":"pages","save-all-blog-and-news-articles":"pages","archive-website-before-it-closes":"pages","save-pages-and-files-behind-login":"pages","bulk-download-word-excel-powerpoint":"files","follow-next-page-links-and-collect":"files","save-infinite-scroll-pages":"pages","download-multiple-files-as-zip":"files","download-linked-video-and-audio-files":"files","save-pages-with-source-url-and-date":"pages","download-insurance-policy-documents":"files","collect-law-case-and-patent-pdfs":"files","save-course-materials-and-syllabi":"files","collect-real-estate-and-drawing-pdfs":"files","track-competitor-prices-and-product-pages":"pages","what-grab-all-files-can-and-cannot-do":"info","crawler-vs-page-saver-vs-download-manager":"info","bulk-download-extension-for-firefox-and-edge":"info","grab-all-files-faq":"info"};
// NEWCASES-HUB-END
// Third hub group (2026-11): guides that help choose the right tool rather than describe one task.
const HUB_INFO_NAMES = {
  en: 'Choosing the right tool', ja: '向き・不向きと選び方', es: 'Cómo elegir la herramienta', fr: 'Choisir le bon outil', de: 'Das passende Werkzeug wählen',
  it: 'Scegliere lo strumento giusto', ko: '알맞은 도구 고르기', pt_BR: 'Como escolher a ferramenta', zh_CN: '如何选择合适的工具', zh_TW: '如何選擇合適的工具',
};
const HUB_GROUP_NAMES = {
  en: { files: 'File downloader', pages: 'Combine pages into HTML' },
  ja: { files: 'ファイル一括ダウンロード', pages: 'ページをHTMLにまとめる' },
  es: { files: 'Descargador de archivos', pages: 'Combinar páginas en HTML' },
  fr: { files: 'Téléchargeur de fichiers', pages: 'Regrouper les pages en HTML' },
  de: { files: 'Datei-Downloader', pages: 'Seiten als HTML bündeln' },
  it: { files: 'Downloader di file', pages: 'Unisci pagine in HTML' },
  ko: { files: '파일 일괄 다운로드', pages: '페이지를 HTML로 합치기' },
  pt_BR: { files: 'Baixador de arquivos', pages: 'Juntar páginas em HTML' },
  zh_CN: { files: '文件批量下载', pages: '将网页合并为 HTML' },
  zh_TW: { files: '檔案批次下載', pages: '將網頁合併為 HTML' },
};

function bakeHub(html, lang, tables, cases) {
  const ui = tables.UI[lang] || tables.UI.en;
  const labels = tables.GUIDE_LABELS[lang] || tables.GUIDE_LABELS.en;
  const order = tables.GUIDE_ORDER;
  // ui.useCases はナビ用の短いラベルで、es/pt_BR ("Casos de uso") と
  // zh_CN/zh_TW ("用途") が衝突し、別URLに同一 title が生まれていた。
  // ハブ専用の title があればそれを優先する。
  const title = `${ui.useCasesTitle || ui.useCases} | Grab All Files`;
  const desc = ui.useCasesDesc || order.map((id) => labels[id]).join(' · ');
  const guideUrl = (id) => `/use-cases/${id}.html`;

  let h = html.replace(LANG_NAV_RE, '');
  h = h.replace(/<title>[\s\S]*?<\/title>/, () => `<title>${textEsc(title)}</title>`);
  h = setMetaContent(h, 'name', 'description', desc);
  h = setMetaContent(h, 'property', 'og:title', title);
  h = setMetaContent(h, 'property', 'og:description', desc);
  h = setMetaContent(h, 'name', 'twitter:title', title);
  h = setMetaContent(h, 'name', 'twitter:description', desc);

  const site = lang === 'en' ? `${BASE}/` : `${BASE}/${lang}/`;
  const hubUrl = `${site}use-cases/`;
  const breadcrumb = JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Grab All Files', item: site },
      { '@type': 'ListItem', position: 2, name: ui.useCases, item: hubUrl },
    ],
  });
  const itemList = JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    name: ui.useCases,
    inLanguage: lang.replace('_', '-'),
    itemListElement: order.map((id, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: labels[id],
      url: `${site}use-cases/${id}.html`,
    })),
  });
  h = h.replace(/(<script id="hub-breadcrumb-schema" type="application\/ld\+json">)[\s\S]*?(<\/script>)/, (m, a, b) => a + jsonForScript(breadcrumb) + b);
  h = h.replace(/(<script id="hub-itemlist-schema" type="application\/ld\+json">)[\s\S]*?(<\/script>)/, (m, a, b) => a + jsonForScript(itemList) + b);

  // Guides are grouped by the extension tool they use. The group names are the
  // extension's own tool names (filescanner/_locales/<L>/messages.json:
  // collectorSwitchToScanner / collectorOpen), copied verbatim, not new copy.
  const pageIds = new Set(HUB_PAGE_GUIDES);
  const card = (id) => {
    const meta = cases[id] && cases[id][lang];
    const blurb = meta ? meta.desc : '';
    return `          <section class="section-card hub-card"><h3><a href="${guideUrl(id)}">${textEsc(labels[id])}</a></h3><p>${textEsc(blurb)}</p></section>`;
  };
  const groupOf = (id) => HUB_NEW_GROUPS[id] || (pageIds.has(id) ? 'pages' : 'files');
  const cards = ['files', 'pages', 'info'].filter((g) => order.some((id) => groupOf(id) === g)).map((g) => {
    const ids = order.filter((id) => groupOf(id) === g);
    const name = g === 'info' ? (HUB_INFO_NAMES[lang] || HUB_INFO_NAMES.en) : (HUB_GROUP_NAMES[lang] || HUB_GROUP_NAMES.en)[g];
    return [
      `      <section class="hub-group" aria-labelledby="hub-${g}">`,
      `        <h2 class="hub-group-title" id="hub-${g}">${textEsc(name)} <span class="hub-group-count">${ids.length}</span></h2>`,
      '        <div class="two-col">',
      ids.map(card).join('\n'),
      '        </div>',
      '      </section>',
    ].join('\n');
  }).join('\n');

  const body = [
    '    <section class="case-hero">',
    '      <div>',
    `        <a class="breadcrumb" href="/">← ${textEsc(ui.home)}</a>`,
    `        <h1>${textEsc(ui.useCases)}</h1>`,
    `        <p class="lead">${textEsc(ui.useCasesIntro || desc)}</p>`,
    '      </div>',
    '    </section>',
    '    <div class="section-stack">',
    cards,
    '    </div>',
    `    <section class="final-cta"><h2>${textEsc(ui.ctaTitle)}</h2><p>${textEsc(ui.ctaText)}</p><div class="final-dl">` +
      `<a class="store-btn" href="${tables.STORE.chrome}" target="_blank" rel="noopener">${textEsc(ui.dlChrome)}</a>` +
      `<a class="store-btn" href="${tables.STORE.edge}" target="_blank" rel="noopener">${textEsc(ui.dlEdge)}</a>` +
      `<a class="store-btn" href="${tables.STORE.firefox}" target="_blank" rel="noopener">${textEsc(ui.dlFirefox)}</a>` +
      '</div></section>',
  ].join('\n');
  h = h.replace(/(<main id="hub-root">)[\s\S]*?(<\/main>)/, (m, a, b) => `${a}\n${body}\n  ${b}`);

  for (const [key, text] of Object.entries(ui)) {
    const re = new RegExp(`(<[^<>]*\\sdata-ui="${key}"[^<>]*>)([^<]*)`, 'g');
    h = h.replace(re, (m, open) => open + textEsc(text));
  }
  // The hub has no client-side i18n script to sync the selector, so mark the
  // current locale statically — otherwise /ja/use-cases/ shows "English".
  h = h.replace(/<option value="([^"]*)"( selected)?>/g, (m, v) => `<option value="${v}"${v === lang ? ' selected' : ''}>`);
  return localizeUseCaseChrome(h, ui);
}

// Locale homepages carried English <title>/<meta description> in the raw HTML and
// only swapped them in JS. Bake the page's own language in instead.
function localizeIndexMeta(html, L, META) {
  const m = META[L];
  if (!m) return html;
  let h = html.replace(/<title>[\s\S]*?<\/title>/, () => `<title>${textEsc(m.title)}</title>`);
  h = setMetaContent(h, 'name', 'description', m.desc);
  h = setMetaContent(h, 'property', 'og:title', m.title);
  h = setMetaContent(h, 'property', 'og:description', m.desc);
  h = setMetaContent(h, 'name', 'twitter:title', m.title);
  h = setMetaContent(h, 'name', 'twitter:description', m.desc);
  return h;
}

function extractIndexMeta(indexHtml) {
  const m = indexHtml.match(/var META = (\{[\s\S]*?\});\s*\n\s*var STORE_LINKS/);
  if (!m) throw new Error('could not extract the META map from index.html');
  return vm.runInNewContext('(' + m[1] + ')');
}

/* index.html carries all ten languages inline as <span|div data-lang="xx"> and
 * hides the inactive nine with CSS. On a /<L>/ page the other nine are dead
 * weight: ~268KB per document, ten <h1> elements, and ten languages of body copy
 * on a URL whose hreflang promises one. Strip them.
 *
 * Safe because the markup was checked first: only span/div carry data-lang, none
 * are void or self-closing, and no data-lang element contains another. Scripts,
 * styles and comments are stashed so their contents can't be mistaken for tags.
 * The English root is stripped the same way: it forces English
 * (__FORCE_LANG__="en") and its selector / "?lang=" links navigate to /<L>/,
 * so the other nine were never shown there either. Every page forces its own
 * language (__FORCE_LANG__ outranks ?lang=), so none needs the other nine.
 */
const VOID_TAGS = new Set(['img', 'br', 'input', 'meta', 'link', 'hr', 'source', 'area', 'col', 'embed', 'track', 'wbr']);

function stripOtherLanguages(html, L) {
  const stash = [];
  const h = html.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>|<!--[\s\S]*?-->/gi, (m) => {
    stash.push(m);
    return `${NUL}S${stash.length - 1}${NUL}`;
  });

  // Tag-agnostic: hardcoding span|div silently skipped the <figure data-lang="…">
  // screenshots added later, so every locale page kept all ten of them.
  const openRe = /<([a-zA-Z][\w-]*)\b[^>]*\sdata-lang="([^"]+)"[^>]*>/i;
  let out = '';
  let rest = h;
  let guard = 0;
  for (;;) {
    const m = rest.match(openRe);
    if (!m) { out += rest; break; }
    if (++guard > 5000) throw new Error('stripOtherLanguages: runaway scan');
    const tag = m[1].toLowerCase();
    // The depth scan below assumes a real closing tag. Fail loudly rather than
    // corrupt the document if a void element ever carries data-lang.
    if (VOID_TAGS.has(tag)) throw new Error(`stripOtherLanguages: <${tag}> is a void element and cannot carry data-lang`);
    const scan = new RegExp(`<${tag}\\b[^>]*>|</${tag}\\s*>`, 'gi');
    scan.lastIndex = m.index;
    let depth = 0, end = -1, s;
    while ((s = scan.exec(rest))) {
      if (s[0][1] === '/') { depth--; if (depth === 0) { end = s.index + s[0].length; break; } }
      else depth++;
    }
    if (end < 0) throw new Error(`stripOtherLanguages: unbalanced <${tag} data-lang="${m[2]}">`);
    out += m[2] === L ? rest.slice(0, end) : rest.slice(0, m.index);
    rest = rest.slice(end);
  }
  return out.replace(new RegExp(NUL + 'S(\\d+)' + NUL, 'g'), (mm, i) => stash[+i]);
}

/* ---------- per-locale page generation ---------- */

/* The homepage's JSON-LD is written once, in English, in index.html. Copied
 * verbatim onto /<L>/ it described a page in another language and marked up FAQ
 * questions that are not on that page (Google requires FAQ markup to match the
 * visible FAQ). On a locale homepage:
 *  - FAQPage is rebuilt from that page's own visible FAQ (<details> in #faq),
 *  - each HowTo is rebuilt from the page's own "How it works" workflow
 *    (h3.workflow-title + .steps), in the same order as the English source,
 *  - "English / 日本語" strings keep only the half in the page's language
 *    (Japanese half on /ja/, English half elsewhere). */
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', mdash: '\u2014', ndash: '\u2013', hellip: '\u2026', rsquo: '\u2019', lsquo: '\u2018', ldquo: '\u201c', rdquo: '\u201d' };
function htmlToText(s) {
  return String(s)
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/&#x([0-9a-f]+);/gi, (m, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (m, d) => String.fromCodePoint(+d))
    .replace(/&([a-z]+);/gi, (m, n) => (n.toLowerCase() in ENTITIES ? ENTITIES[n.toLowerCase()] : m))
    .replace(/\s+/g, ' ')
    .trim();
}
function visibleFaq(html) {
  const sec = html.match(/<section\b[^>]*\bid="faq"[^>]*>([\s\S]*?)<\/section>/);
  if (!sec) throw new Error('localizeIndexJsonLd: #faq section not found');
  const items = [];
  const re = /<details\b[^>]*>\s*<summary\b[^>]*>([\s\S]*?)<\/summary>([\s\S]*?)<\/details>/g;
  let m;
  while ((m = re.exec(sec[1]))) items.push({ q: htmlToText(m[1]), a: htmlToText(m[2]) });
  if (!items.length) throw new Error('localizeIndexJsonLd: no <details> FAQ items found');
  return items;
}
function visibleWorkflows(html) {
  const flows = [];
  const re = /<h3 class="workflow-title">([\s\S]*?)<\/h3>\s*<div class="steps">([\s\S]*?)<\/div>\s*(?=<h3 class="workflow-title">|<\/div>)/g;
  let m;
  while ((m = re.exec(html))) {
    const steps = [];
    const sre = /<div class="step">[\s\S]*?<h3>([\s\S]*?)<\/h3>\s*<p>([\s\S]*?)<\/p>/g;
    let sm;
    while ((sm = sre.exec(m[2]))) steps.push({ name: htmlToText(sm[1]), text: htmlToText(sm[2]) });
    if (steps.length) flows.push({ title: htmlToText(m[1]), steps });
  }
  return flows;
}
const JA_RE = /[\u3040-\u30ff]/;
function pickLangHalf(v, L) {
  if (typeof v === 'string') {
    const i = v.indexOf(' / ');
    if (i > 0 && JA_RE.test(v.slice(i + 3)) && !JA_RE.test(v.slice(0, i))) return L === 'ja' ? v.slice(i + 3) : v.slice(0, i);
    return v;
  }
  if (Array.isArray(v)) return v.map((x) => pickLangHalf(x, L));
  if (v && typeof v === 'object') {
    const o = {};
    for (const [k, x] of Object.entries(v)) o[k] = pickLangHalf(x, L);
    return o;
  }
  return v;
}
function localizeIndexJsonLd(html, L) {
  const faq = visibleFaq(html);
  const flows = visibleWorkflows(html);
  let howto = 0;
  return html.replace(/[ \t]*<script type="application\/ld\+json">([\s\S]*?)<\/script>\n?/g, (m, body) => {
    const data = JSON.parse(body);
    const type = data['@type'];
    let out;
    if (type === 'HowTo') {
      const flow = flows[howto++];
      if (!flow) throw new Error(`localizeIndexJsonLd: no visible workflow for HowTo #${howto} on /${L}/`);
      out = {
        ...data,
        name: flow.title,
        description: flow.steps.map((x) => x.name).join(' → '),
        inLanguage: BCP47[L],
        step: flow.steps.map((x, i) => ({ '@type': 'HowToStep', position: i + 1, name: x.name, text: x.text })),
      };
      delete out.tool;
    } else
    if (type === 'FAQPage') {
      out = { ...data, inLanguage: BCP47[L], mainEntity: faq.map(({ q, a }) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) };
    } else {
      out = pickLangHalf(data, L);
      // The visible page's own one-line description (META, baked into <meta>) is
      // the localized summary; use it instead of the English app description.
      if (type === 'SoftwareApplication' && META[L] && META[L].desc) out = { ...out, description: META[L].desc, inLanguage: BCP47[L] };
    }
    const json = JSON.stringify(out, null, 2).replace(/</g, '\\u003c').split('\n').map((x) => '  ' + x).join('\n');
    return `  <script type="application/ld+json">\n${json}\n  </script>\n`;
  });
}

function genLocale(srcHtml, page, L) {
  let h = srcHtml.replace(FORCE_LANG_RE, '').replace(LANG_NAV_RE, '');
  const self = url(L, page.rel);
  h = h.replace(/<html lang="en">/, () => `<html lang="${BCP47[L]}">`);
  h = h.replace(/<head>/, () => `<head>\n  <script>window.__FORCE_LANG__=${JSON.stringify(L)};</script>`);
  h = h.replace(/<link rel="canonical"[^>]*>/, () => `<link rel="canonical" href="${self}">`);
  h = h.replace(/[ \t]*<link rel="alternate" hreflang="x-default"[\s\S]*?<link rel="alternate" hreflang="zh-TW"[^>]*>/, () => hreflangBlock(page.rel));
  h = h.replace(/<meta property="og:url"[^>]*>/, () => `<meta property="og:url" content="${self}">`);
  h = localizeChromeLabels(h, L);
  h = h.replace(/<meta property="og:locale" content="en_US">/, () => `<meta property="og:locale" content="${OG[L]}">`);
  if (!/property="og:locale"/.test(h)) h = h.replace(/(<meta property="og:image"[^>]*>)/, (m, a) => `${a}\n  <meta property="og:locale" content="${OG[L]}">`);
  // og:locale:alternate must list the OTHER locales. The English source lists the
  // nine non-English ones; copying that run verbatim made /ja/ advertise ja_JP as
  // its own alternate while omitting en_US. Rebuild it as ALL minus this locale.
  if (/og:locale:alternate/.test(h)) {
    const alts = ALL.filter((x) => x !== L).map((x) => `  <meta property="og:locale:alternate" content="${OG[x]}">`).join('\n');
    h = h.replace(/[ \t]*<meta property="og:locale:alternate"[^>]*>(?:\s*<meta property="og:locale:alternate"[^>]*>)*/, () => alts);
  }
  // drop the nine other languages (index.html is the only page built this way)
  // GAF_NO_STRIP=1 builds the unstripped page, so you can capture a locale's
  // document.body.innerText in a browser and prove the strip changed nothing
  // visible. Verified that way for ja, de and ko.
  if (!process.env.GAF_NO_STRIP && /\sdata-lang="/.test(h)) h = stripOtherLanguages(h, L);
  // move static .active from en -> L (no-JS crawlers) — protect scripts
  const stash = [];
  h = h.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, (m) => { stash.push(m); return `${NUL}A${stash.length - 1}${NUL}`; });
  // Set .active per element rather than pattern-matching `data-lang="x" class=`.
  // The old form only looked FORWARD for a class attribute, so markup where class
  // comes first (<figure class="product-shot" data-lang="ja">) got a SECOND class
  // attribute appended — invalid HTML, and browsers keep the first, leaving the
  // locale's own figure hidden while the English one stayed visible.
  h = h.replace(/<([a-zA-Z][\w-]*)\b([^>]*\sdata-lang="([^"]+)"[^>]*)>/g, (m, tag, attrs, lang) => {
    let a = attrs.replace(/\sclass="([^"]*)"/g, (mm, cls) => {
      const kept = cls.split(/\s+/).filter((c) => c && c !== 'active');
      return kept.length ? ` class="${kept.join(' ')}"` : '';
    });
    if (lang === L) {
      a = /\sclass="/.test(a)
        ? a.replace(/\sclass="([^"]*)"/, (mm, cls) => ` class="${cls} active"`)
        : `${a} class="active"`;
    }
    return `<${tag}${a}>`;
  });
  h = h.replace(new RegExp(NUL + 'A(\\d+)' + NUL, 'g'), (m, i) => stash[+i]);
  if (page.src === 'index.html') h = localizeIndexJsonLd(h, L);
  // rewrite paths (own script/style protection)
  const srcDir = path.posix.dirname('/' + page.src).replace(/^\//, '');
  h = rewritePaths(h, srcDir === '.' ? '' : srcDir, L);
  // selector navigates to sibling locale URLs
  h = h.replace(/<\/body>/, () => localeNavScript(page.rel) + '\n</body>');
  return h;
}

/* ---------- run ---------- */

const CASE_ID_BY_SRC = {};
for (const page of PAGES) {
  const m = page.src.match(/^use-cases\/(.+)\.html$/);
  // use-cases/index.html is the hub, not a case — it has no entry in CASE_IDS.
  if (m && CASE_IDS.includes(m[1])) CASE_ID_BY_SRC[page.src] = m[1];
}
const HUB_SRC = 'use-cases/index.html';
const SEC_SRC = 'security.html';
const prerendered = renderAll(ALL);
const prerenderedSecurity = renderSecurity(ALL);
const tables = getTables();
const META = extractIndexMeta(fs.readFileSync(path.join(ROOT, '_src/index.html'), 'utf8'));

// Previous <lastmod> per URL, read back from the sitemap we wrote last time.
// A page keeps its old date unless its bytes actually changed — stamping all 70
// URLs with the build date on every run is a freshness signal Google discounts.
function previousLastmod() {
  const map = new Map();
  try {
    const xml = fs.readFileSync(path.join(ROOT, 'sitemap.xml'), 'utf8');
    for (const m of xml.matchAll(/<loc>([^<]*)<\/loc>\s*<lastmod>([^<]*)<\/lastmod>/g)) map.set(m[1], m[2]);
  } catch (_) { /* first run */ }
  return map;
}
const PREV = previousLastmod();
const now = new Date();
const TODAY = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
const lastmodFor = new Map();

// The English root pages are their own sources: a hand edit to index.html or
// security.html made before the build leaves the rebuilt file byte-identical,
// so "changed this run" never fired and their lastmod lagged behind every
// locale copy. Date an English page by its source instead: TODAY while it has
// uncommitted edits, else its last commit date (never earlier than before).
function sourceDate(rel) {
  try {
    const dirty = execFileSync('git', ['status', '--porcelain', '--', rel], { cwd: ROOT, encoding: 'utf8' }).trim();
    if (dirty) return TODAY;
    return execFileSync('git', ['log', '-1', '--format=%cs', '--', rel], { cwd: ROOT, encoding: 'utf8' }).trim() || null;
  } catch (_) { return null; }
}
const laterDate = (a, b) => (!a ? b : !b ? a : a > b ? a : b);

// Present the same language in the header and footer before the runtime loads.
function markHomeLanguage(html, L) {
  const label = attrEsc(tables.UI[L].languageLabel);
  const option = '<option value="' + L + '">';
  html = html.replace(/(<select id="lang-sel"[^>]*>)([\s\S]*?)(<\/select>)/, (m, a, opts, c) => {
    const items = opts.replace(/ selected(?=[ >])/g, '');
    if (!items.includes(option)) throw new Error('Missing homepage language: ' + L);
    return a.replace(/aria-label="[^"]*"/, () => 'aria-label="' + label + '"') +
      items.replace(option, '<option value="' + L + '" selected>') + c;
  });
  return html.replace(/(<nav class="wrap footer-langs"[^>]*>)([\s\S]*?)(<\/nav>)/, (m, o, body, c) => {
    const want = BCP47[L] || L;
    body = body.replace(/ aria-current="page"/g, '').replace(new RegExp('(<a [^>]*\\slang="' + want + '")'), '$1 aria-current="page"');
    return o + body + c;
  });
}
function writeIfChanged(dest, content, { repairLineEndings = false } = {}) {
  // Older CRLF templates could leave orphaned CRs when generated scripts were
  // removed and reinserted. Clean generated output while preserving existing
  // pages whose only difference is their historical line-ending format.
  let old = null;
  try { old = fs.readFileSync(dest, 'utf8'); } catch (_) { /* new file */ }
  if (old === null || repairLineEndings) {
    content = content.replace(/\r{2,}(?=\n)/g, '\r');
  } else {
    // A meaningful edit elsewhere must not also rewrite an old template's
    // unchanged script lines. Keep their historical endings until that page
    // is explicitly selected for repair; new pages always get clean output.
    const oldLines = old.split('\n');
    const keys = new Set(oldLines.filter((line) => /\r{2,}$/.test(line)).map((line) => line.replace(/\r+$/, '')));
    const historical = new Map([...keys].map((key) => [key, []]));
    for (const line of oldLines) {
      const text = line.replace(/\r+$/, '');
      if (historical.has(text)) historical.get(text).push((line.match(/\r*$/) || [''])[0]);
    }
    content = content.split('\n').map((line) => {
      const text = line.replace(/\r+$/, '');
      const endings = historical.get(text);
      return endings && endings.length ? text + endings.shift() : line;
    }).join('\n');
  }
  // A cache-key change makes the case asset line part of the current edit.
  // Normalize that line without touching older, unchanged script endings.
  const caseAssetEnding = /(<script[^\n]*src="[^"\n]*use-case\.js\?[^"\n]+"[^\n]*)\r{2,}(?=\n)/g;
  const repairCaseAsset = old !== null && caseAssetEnding.test(old);
  caseAssetEnding.lastIndex = 0;
  content = content.replace(caseAssetEnding, (_, line) => line.replace(/\r+$/, '') + '\r');
  if (old === content) return false;
  if (!repairLineEndings && !repairCaseAsset && old !== null &&
      old.replace(/\r+(?=\n)/g, '') === content.replace(/\r+(?=\n)/g, '')) return false;
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, content);
  return true;
}

// A page built from a separate source (the homepage) carries a stamp with the
// hash of its own content. If the published file no longer matches its stamp,
// someone edited the generated copy by hand; overwriting it would silently drop
// that edit, so stop and say where the edit belongs instead.
const GEN_STAMP_RE = /^<!-- generated from (\S+) by build-locales\.mjs; edit that file, not this one; sha256:([0-9a-f]{64}) -->\r*\n/m;
const genHash = (html) => crypto.createHash('sha256').update(html.replace(GEN_STAMP_RE, '').replace(/\r/g, '')).digest('hex');
function stampGenerated(html, sourceRel) {
  const body = html.replace(GEN_STAMP_RE, '');
  const stamp = `<!-- generated from ${sourceRel} by build-locales.mjs; edit that file, not this one; sha256:${genHash(body)} -->`;
  const eol = /\r\n/.test(body) ? '\r\n' : '\n';
  const m = body.match(/^<!DOCTYPE html>\r*\n/i);
  return m ? m[0] + stamp + eol + body.slice(m[0].length) : stamp + eol + body;
}
function assertNotHandEdited(destRel, sourceRel) {
  if (process.env.GAF_ALLOW_ROOT_OVERWRITE) return;
  let old;
  try { old = fs.readFileSync(path.join(ROOT, destRel), 'utf8'); } catch (_) { return; }
  const m = old.match(GEN_STAMP_RE);
  if (!m) return; // never stamped (first build after the move)
  if (genHash(old) !== m[2]) {
    throw new Error(`${destRel} was edited by hand after it was generated. Move that edit into ${sourceRel} ` +
      `(see: git diff -- ${destRel}), then run: git checkout -- ${destRel} && node build-locales.mjs ` +
      `(or GAF_ALLOW_ROOT_OVERWRITE=1 to discard the hand edit).`);
  }
}

let genCount = 0, rootCount = 0, bakedCount = 0, changedCount = 0, hubCount = 0, secCount = 0;
for (const page of PAGES) {
  const readRel = page.source || page.src;
  const srcHtml = fs.readFileSync(path.join(ROOT, readRel), 'utf8');
  const outPath = path.join(ROOT, page.src);
  const caseId = CASE_ID_BY_SRC[page.src];
  const repairLineEndings = [
    'use-cases/download-product-catalogs-and-datasheets.html',
    'use-cases/download-ir-and-financial-report-pdfs.html',
    'use-cases/download-tender-and-application-documents.html',
    'use-cases/export-file-links-to-csv.html',
    'use-cases/download-sds-and-technical-documents.html',
    'use-cases/download-arxiv-pdfs-and-research-files.html',
    'use-cases/web-tables-to-csv-for-excel-ai.html',
    'use-cases/save-and-compare-document-revisions.html',
    'use-cases/rename-and-organize-bulk-pdf-downloads.html',
    'use-cases/collect-public-government-documents.html',
    'use-cases/save-web-pages-as-markdown.html',
    'use-cases/web-pages-for-reading-and-ai-analysis.html',
    'use-cases/collect-and-analyze-web-comments.html',
    'use-cases/save-online-manuals-and-knowledge-pages.html',
    'use-cases/combine-local-html-files-into-one.html',
    'use-cases/save-web-pages-with-original-design.html',
  ].includes(page.src);
  for (const L of LOCALES) {
    let base = srcHtml;
    if (caseId) { base = bakeCase(base, prerendered[caseId][L], L, tables.UI[L]); bakedCount++; }
    if (page.src === HUB_SRC) { base = bakeHub(base, L, tables, prerendered); hubCount++; }
    if (page.src === SEC_SRC) { base = bakeSecurity(base, prerenderedSecurity[L], L); secCount++; }
    let out = genLocale(base, page, L);
    // Shared (non-localized) pages linked from security.html still need the language
    // its removed render script used to append (genLocale writes the final paths).
    if (page.src === SEC_SRC) out = out.replace(/href="(\/(?:contact\/|privacy-policy\.html|terms\.html|legal\.html))(?:\?lang=[A-Za-z_]+)?" data-href="(contact|privacy|terms|legal)"/g,
      (m, p, k) => `href="${p}?lang=${L}" data-href="${k}"`);
    if (page.rel === '') out = localizeIndexMeta(out, L, META);
    if (page.rel === '') out = markHomeLanguage(out, L);
    const dest = path.join(ROOT, L, page.src);
    const changed = writeIfChanged(dest, out, { repairLineEndings });
    const u = url(L, page.rel);
    lastmodFor.set(u, changed ? TODAY : (PREV.get(u) || TODAY));
    if (changed) changedCount++;
    genCount++;
  }
  let en = srcHtml
    .replace(FORCE_LANG_RE, '')
    .replace(LANG_NAV_RE, '')
    .replace(/[ \t]*<link rel="alternate" hreflang="x-default"[\s\S]*?<link rel="alternate" hreflang="zh-TW"[^>]*>/, () => hreflangBlock(page.rel));
  if (caseId) { en = bakeCase(en, prerendered[caseId].en, 'en', tables.UI.en); bakedCount++; }
  if (page.src === SEC_SRC) { en = bakeSecurity(en, prerenderedSecurity.en, 'en'); secCount++; }
  if (page.src === HUB_SRC) {
    en = bakeHub(en, 'en', tables, prerendered); hubCount++;
    // genLocale adds this for the /<L>/ copies; the English hub needs its own.
    en = en.replace(/<\/body>/, () => localeNavScript('use-cases/') + '\n</body>');
  }
  // English case/security URLs are self-canonical English pages. Keep their
  // rendered language fixed and navigate the selector to the matching locale
  // URL, instead of swapping only the body while leaving English SEO metadata.
  if (caseId || page.src === SEC_SRC || page.rel === '') {
    en = en.replace(/<head>/, () => '<head>\n  <script>window.__FORCE_LANG__="en";</script>');
    en = en.replace(/<\/body>/, () => localeNavScript(page.rel) + '\n</body>');
  }
  if (page.source) {
    // Generated English root: same nine-language strip as the /<L>/ copies.
    if (!process.env.GAF_NO_STRIP) en = stripOtherLanguages(en, 'en');
    if (page.rel === '') en = markHomeLanguage(en, 'en');
    assertNotHandEdited(page.src, page.source);
    en = stampGenerated(en, page.source);
  }
  const enChanged = writeIfChanged(outPath, en, { repairLineEndings });
  const enUrl = url('en', page.rel);
  lastmodFor.set(enUrl, enChanged ? TODAY : (laterDate(PREV.get(enUrl), sourceDate(readRel)) || TODAY));
  if (enChanged) changedCount++;
  rootCount++;
}
console.log(`Generated ${genCount} per-locale pages; updated ${rootCount} English root page(s)' hreflang.`);
console.log(`Baked static body + JSON-LD into ${bakedCount} use-case page(s); generated ${hubCount} hub page(s); localized ${secCount} security page(s).`);

/* Sample pages (samples/<L>/<slug>/index.html) are written by separate packaging
 * scripts. Every build re-adds the site header (home + back to the guide) and the
 * gaf-theme hook if a regenerated page lost them, so the site's chrome and the
 * visitor's light/dark choice survive re-packaging. Idempotent. */
{
  const SAMPLES = path.join(ROOT, 'samples');
  const VARS = '--bg:#1a1922;--card:#24232e;--ink:#ece8e1;--muted:#b9b1a6;--line:#3b3946;--accent:#a9b4f3';
  const OS_ONLY = `@media (prefers-color-scheme:dark){:root{${VARS}}}`;
  const THEMED = `:root[data-theme=dark]{${VARS}}\n@media (prefers-color-scheme:dark){:root:not([data-theme=light]){${VARS}}}\n` +
    '.site-bar{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px 16px;max-width:880px;margin:0 auto;padding:14px 16px 0;font-size:.95rem}\n' +
    '.site-bar a{text-decoration:none;font-weight:600}.site-bar .brand{color:var(--ink);display:inline-flex;align-items:center;gap:8px}.site-bar img{width:24px;height:24px}';
  const THEME_JS = "<script>(function(){try{var t=localStorage.getItem('gaf-theme');if(t==='light'||t==='dark')document.documentElement.setAttribute('data-theme',t);}catch(_){}})();</script>";
  const SAMPLE_UI = 'main>p,main dd,main li{max-width:66ch}.site-bar a{display:inline-flex;align-items:center;min-height:44px}';
  let sampleCount = 0;
  for (const L of fs.existsSync(SAMPLES) ? fs.readdirSync(SAMPLES) : []) {
    if (L === 'source' || !ALL.includes(L)) continue;
    for (const slug of fs.readdirSync(path.join(SAMPLES, L))) {
      const file = path.join(SAMPLES, L, slug, 'index.html');
      if (!fs.existsSync(file)) continue;
      let s = fs.readFileSync(file, 'utf8');
      const nl = s.includes('\r\n') ? '\r\n' : '\n';
      // UI audit 2026-11-28: prose keeps a readable line length; header links get a 44px tap height.
      if (!s.includes(SAMPLE_UI) && s.includes(`</style>${nl}`)) {
        s = s.replace(`</style>${nl}`, `${SAMPLE_UI}${nl}</style>${nl}`);
        fs.writeFileSync(file, s);
        sampleCount++;
      }
      if (s.includes('class="site-bar"')) continue;
      const guide = [...s.matchAll(/<a href="(\/(?:[a-zA-Z_]+\/)?use-cases\/[^"]+)">([^<]+)<\/a>/g)].pop();
      if (!s.includes(OS_ONLY) || !guide || !s.includes(`</style>${nl}`) || !s.includes(`<body>${nl}`)) {
        throw new Error(`${path.relative(ROOT, file)}: unexpected sample layout; add the site header by hand`);
      }
      const home = L === 'en' ? '/' : `/${L}/`;
      const bar = `<header class="site-bar"><a class="brand" href="${home}"><img src="/favicon-128.png" alt="" width="24" height="24">Grab All Files</a><a href="${guide[1]}">← ${guide[2]}</a></header>`;
      s = s.replace(OS_ONLY, THEMED.replace(/\n/g, nl))
        .replace(`</style>${nl}`, `</style>${nl}${THEME_JS}${nl}`)
        .replace(`<body>${nl}`, `<body>${nl}${bar}${nl}`);
      fs.writeFileSync(file, s);
      sampleCount++;
    }
  }
  if (sampleCount) console.log(`Updated the site header or styles on ${sampleCount} sample page(s).`);
}
console.log(`${changedCount} page(s) changed this run (their sitemap lastmod becomes ${TODAY}).`);

// Regenerate sitemap.xml — every page-version as its own <url> with the full
// xhtml:link alternate set (Google's recommended hreflang-sitemap form). Covers
// exactly the indexable multilingual pages (PAGES); noindex pages stay out.
function smAlternates(rel) {
  const l = [`    <xhtml:link rel="alternate" hreflang="x-default" href="${url('en', rel)}" />`];
  for (const c of ALL) l.push(`    <xhtml:link rel="alternate" hreflang="${BCP47[c]}" href="${url(c, rel)}" />`);
  return l.join('\n');
}
// lastmod is per URL: TODAY only for pages whose bytes changed this run, else the
// date carried over from the previous sitemap (see lastmodFor / previousLastmod).
const entries = [];
for (const page of PAGES) {
  for (const c of ALL) {
    const pri = page.rel === '' ? (c === 'en' ? '1.0' : '0.9') : (c === 'en' ? '0.8' : '0.7');
    const u = url(c, page.rel);
    entries.push(`  <url>\n    <loc>${u}</loc>\n    <lastmod>${lastmodFor.get(u) || TODAY}</lastmod>\n    <changefreq>monthly</changefreq>\n    <priority>${pri}</priority>\n${smAlternates(page.rel)}\n  </url>`);
  }
}
const sitemap = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"\n        xmlns:xhtml="http://www.w3.org/1999/xhtml">\n\n${entries.join('\n\n')}\n\n</urlset>\n`;
fs.writeFileSync(path.join(ROOT, 'sitemap.xml'), sitemap);
const dates = [...new Set(entries.map((e) => e.match(/<lastmod>([^<]*)</)[1]))].sort();
console.log(`Wrote sitemap.xml with ${entries.length} per-locale URLs (lastmod: ${dates.join(', ')}).`);
