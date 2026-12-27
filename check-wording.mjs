// 言葉の再発防止チェック。
// 1行に複数の言語が並ぶファイルを行単位で調べると誤検出と見落としが出るため、
//   - 言語別に生成したページ（/<言語>/…、英語は直下）
//   - data-lang 要素と「言語: 値」の辞書を持つ共通ページ
// を、必ず1言語ぶんの文章に切り分けてから調べる。
// 使い方: node build-locales.mjs のあとに node check-wording.mjs
import fs from 'node:fs';
import path from 'node:path';

const L = ['en', 'ja', 'es', 'fr', 'de', 'it', 'ko', 'pt_BR', 'zh_CN', 'zh_TW'];
const w = (s) => `(?<![A-Za-zÀ-ÿ])(?:${s})(?![A-Za-zÀ-ÿ])`;
const BANNED = {
  en: [[w('[Jj]obs'), 'collections / downloads']],
  ja: [['ジョブ', '収集・ダウンロード'], ['ブラウザー', 'ブラウザ'], ['Web ページ', 'Webページ'], ['依頼文', 'プロンプト'], ['仮名化利用統計', '仮名化した利用統計'], ['それがリンクする|持っていないログイン', '直訳を言い換える']],
  es: [[w('trabajos'), 'recopilaciones / descargas'], [w('Free'), 'plan gratuito / Gratis'], [w('[Uu]sted|[Pp]egue|[Hh]aga clic|[Pp]ulse'), 'tú に統一']],
  fr: [[w('URLs'), 'URL'], ['MiB', 'Mo（アプリと同じ単位）'], ['gros travaux', 'gros volumes'], [w('Free'), 'version gratuite / Gratuit']],
  de: [['Anfragetext', 'Prompt（アプリと同じ語）'], ['[Aa]uftr[aä]g', 'Sammlung / Download'], ['[Kk]ostenlose[rnms]? Tarif|Kostenloser Plan|Free-Plan|Tarifgrenze', 'kostenlose Version'], [w('Free'), 'kostenlose Version / Kostenlos'], ['Schwerstarbeit', '別の言い方']],
  it: [['URL complet[ea]', 'URL は男性名詞'], ['[“”]', '« » の中は ‘ ’'], [w('lavori'), 'raccolte / download'], [w('[Ll]e URL|[Ll]a URL|molte URL'), 'URL は男性名詞'], [w('vengono scorse|viene scorsa'), 'scorre'], [w('Free'), 'versione gratuita / Gratis']],
  ko: [['휴지(?!통)', '일시 중지'], ['요청문', '프롬프트'], ['그것을', '指すものを書く'], ['순회', '탐색'], ['Markdown를', 'Markdown을'], ['Markdown와', 'Markdown과'], ['“선택한 파일 저장”를', '을']],
  pt_BR: [[w('[Gg]uard(?:ar|a|am|e|o|ad[oa]s?|á-l[oa]s?|e-[oa]s?)'), 'salvar / registrar'], [w('trabalhos'), 'coletas / downloads'], [w('Free'), 'versão gratuita']],
  zh_CN: [['・', '、'], ['你', '您 または主語を書く'], ['內|檢|點|尋', '繁体字の混入']],
  zh_TW: [['你們', '您 または名前を書く'], ['・', '、'], ['點擊', '點選'], ['查看', '檢視 / 確認'], ['跳轉', '前往'], ['(?<!檢)查找', '尋找'], ['運行', '執行'], ['直向串接', '縱向拼接'], ['下載文件', '下載檔案']],
};
// 公開中のアプリの文言をそのまま写している所。アプリの次の版が公開されたら、写し直してここから消す。
const ALLOW = {};
// 規約とプライバシーポリシーは法務文として別に扱うので対象外。
const SHARED = ['purchase/index.html', 'purchase/success.html', 'legal.html', 'uninstall/index.html', 'uninstall/follow-up/index.html', 'contact/index.html', 'changelog/index.html', '404.html'];

const clean = (s) => s.replace(/<!--[\s\S]*?-->/g, ' ').replace(/<(style)\b[\s\S]*?<\/\1>/gi, ' ');
// 言語別ページのアプリ情報（SoftwareApplication など）は英語のままなので、英語以外では FAQ だけ調べる。
const visible = (html, l) => {
  const h = clean(html);
  const ld = [...h.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/gi)].map((m) => m[1]).filter((x) => l === 'en' || /"@type":\s*"FAQPage"/.test(x));
  const at = [...h.matchAll(/\b(?:alt|title|aria-label|placeholder|content)="([^"]*)"/g)].map((m) => m[1]);
  return [h.replace(/<script\b[\s\S]*?<\/script>/gi, ' ').replace(/<[^>]*>/g, ' '), ...ld, ...at].join('\n');
};
const end = (s, i) => { // 文字列・配列・オブジェクトの終わり
  const q = s[i];
  if (`"'\``.includes(q)) { for (let j = i + 1; j < s.length; j++) { if (s[j] === '\\') j++; else if (s[j] === q) return j + 1; } return s.length; }
  for (let j = i, d = 0; j < s.length; j++) {
    if (`"'\``.includes(s[j])) { j = end(s, j) - 1; continue; }
    if ('{[('.includes(s[j])) d++;
    if ('}])'.includes(s[j]) && --d === 0) return j + 1;
  }
  return s.length;
};
const shared = (html, l) => {
  const h = clean(html); const out = [];
  for (const m of h.matchAll(new RegExp(`<([a-z0-9]+)\\b[^>]*\\bdata-lang="${l}"[^>]*>`, 'gi'))) {
    const re = new RegExp(`<(/?)${m[1]}\\b[^>]*>`, 'gi'); re.lastIndex = m.index;
    let d = 0, k, e = h.length;
    while ((k = re.exec(h))) { d += k[1] ? -1 : 1; if (d === 0) { e = k.index; break; } }
    out.push(visible(h.slice(m.index, e), l));
  }
  for (const s of h.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)) {
    for (const m of s[1].matchAll(new RegExp(`(?<![\\w-])["']?${l}["']?\\s*:\\s*(?=["'\`{\\[(])`, 'g'))) out.push(s[1].slice(m.index + m[0].length, end(s[1], m.index + m[0].length)).replace(/<[^>]*>/g, ' '));
  }
  return out.join('\n');
};
const walk = (d) => fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(path.join(d, e.name)) : e.name.endsWith('.html') ? [path.join(d, e.name)] : []) : [];

const bad = []; let pages = 0; const seen = {};
const scan = (file, l, text) => {
  for (const a of ALLOW[l] || []) text = text.split(a).join(' ');
  for (const [re, use] of BANNED[l]) for (const m of text.matchAll(new RegExp(re, 'g'))) bad.push(`${file} [${l}] 「${text.slice(Math.max(0, m.index - 18), m.index + m[0].length + 18).replace(/\s+/g, ' ')}」 → ${use}`);
};
for (const l of L) {
  const files = l === 'en' ? ['index.html', 'security.html', ...walk('use-cases')] : walk(l);
  for (const f of files) { pages++; scan(f, l, visible(fs.readFileSync(f, 'utf8'), l)); }
  for (const f of SHARED) { const t = shared(fs.readFileSync(f, 'utf8'), l); seen[l] = (seen[l] || 0) + t.length; scan(f, l, t); }
}
// 切り分けが壊れて「何も調べていない」状態を合格にしない。
for (const l of L) if (seen[l] < 5000) bad.push(`共通ページから取り出せた ${l} の文章が少なすぎます（${seen[l]}字）`);
if (bad.length) { console.error(`使わない言葉が ${bad.length} 件あります:\n` + bad.slice(0, 80).join('\n')); process.exit(1); }
console.log(`Wording check passed: ${pages} generated pages and ${SHARED.length} shared pages in ${L.length} languages.`);
