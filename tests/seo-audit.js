// 검색 노출 점검: 로컬 서버(node tests/serve.js)를 처음부터 끝까지 돌며 SEO 기본 요소와
// AI 검색(GEO)·답변 엔진(AEO)용 요소(구조화 데이터, 핵심 요약, FAQ, 마크다운 판, llms.txt, robots, IndexNow)를 확인한다.
// 사용: node tests/seo-audit.js [http://localhost:8788]
const BASE = process.argv[2] || 'http://localhost:8788';
const problems = []; const warn = [];
const seen = new Map(); // path -> {title, desc}
const queue = ['/'];
const SKIP = /^\/(app|api|admin)\//;
const stats = { md: 0, guides: 0, terms: 0, faq: 0 };

const attr = (html, re) => { const m = html.match(re); return m ? m[1].replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'") : null; };
const textLen = s => [...s].length;

async function sitemapPaths() {
  const xml = await (await fetch(BASE + '/sitemap.xml')).text();
  return [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => new URL(m[1]).pathname);
}

for (const p of await sitemapPaths()) if (!queue.includes(p)) queue.push(p);

while (queue.length) {
  const path = queue.shift();
  if (seen.has(path)) continue;
  const r = await fetch(BASE + path, { redirect: 'manual' });
  if (r.status !== 200) { problems.push(`${path}: HTTP ${r.status}`); seen.set(path, {}); continue; }
  const html = await r.text();
  const title = attr(html, /<title>([^<]*)<\/title>/);
  const desc = attr(html, /<meta name="description" content="([^"]*)"/);
  const canonical = attr(html, /<link rel="canonical" href="([^"]*)"/);
  const robots = attr(html, /<meta name="robots" content="([^"]*)"/) || '';
  const h1s = (html.match(/<h1[\s>]/g) || []).length;
  seen.set(path, { title, desc });
  const P = m => problems.push(`${path}: ${m}`);
  if (!/<html lang="ko">/.test(html)) P('html lang 누락');
  if (!title) P('title 없음'); else if (textLen(title) > 60) warn.push(`${path}: title ${textLen(title)}자 (검색 결과에서 잘릴 수 있음)`);
  if (!desc) P('description 없음'); else if (textLen(desc) < 50 || textLen(desc) > 160) P(`description 길이 ${textLen(desc)}자 (50~160 권장)`);
  if (h1s !== 1) P(`h1 ${h1s}개`);
  if (!robots.includes('noindex')) {
    if (!canonical) P('canonical 없음'); else if (new URL(canonical).pathname !== path) P(`canonical 경로 불일치 ${canonical}`);
  }
  for (const k of ['og:title', 'og:description', 'og:image', 'og:url', 'og:type', 'og:site_name']) if (!new RegExp(`<meta property="${k}" content="[^"]+"`).test(html)) P(`${k} 없음`);
  const ogImg = attr(html, /<meta property="og:image" content="([^"]*)"/);
  if (ogImg) { const ir = await fetch(BASE + new URL(ogImg).pathname); if (ir.status !== 200) P(`og:image 파일 없음 ${ogImg}`); }
  const nodes = [];
  for (const m of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
    try { const j = JSON.parse(m[1]); if (!j['@context'] || !(j['@type'] || j['@graph'])) P('JSON-LD @context/@type 누락'); nodes.push(...(j['@graph'] || [j])); } catch { P('JSON-LD 파싱 실패'); }
  }
  const types = nodes.map(n => n['@type']);
  const indexable = !robots.includes('noindex');
  if (indexable) {
    // 구조화 데이터: 모든 색인 페이지에 운영 주체·사이트·페이지 정보가 있어야 한다
    if (!types.includes('Organization') || !types.includes('WebSite')) P('JSON-LD Organization/WebSite 없음');
    if (!types.some(t => ['WebPage', 'AboutPage', 'FAQPage', 'CollectionPage'].includes(t))) P('JSON-LD WebPage 없음');
    if (!/max-snippet:-1/.test(robots)) P('robots meta 에 max-snippet 없음 (발췌 길이 제한 해제)');
    if (!/<link rel="describedby" type="text\/markdown" href="[^"]+\/llms\.txt"/.test(html)) P('llms.txt 안내 링크 없음');
    // 구조화 데이터의 질문은 화면에도 그대로 보여야 한다
    const visible = html.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ');
    for (const n of nodes) if (n['@type'] === 'FAQPage') for (const q of n.mainEntity || []) {
      if (!visible.includes(String(q.name).replace(/\s+/g, ' '))) P(`FAQ 구조화 데이터의 질문이 화면에 없음: ${q.name}`);
      if (!q.acceptedAnswer || textLen(q.acceptedAnswer.text || '') < 20) P(`FAQ 답이 너무 짧음: ${q.name}`);
    }
    // 마크다운 판(AI·에이전트용)
    const md = attr(html, /<link rel="alternate" type="text\/markdown" href="([^"]*)"/);
    if (md) {
      const mr = await fetch(BASE + new URL(md).pathname); const mt = await mr.text();
      if (mr.status !== 200) P(`마크다운 판 없음 ${md}`);
      else { stats.md++; if (!/^# \S/.test(mt) || !mt.includes('원문: ')) P('마크다운 판 머리글 이상'); if (/<\/?(div|span|section|p|a|ul|li)\b/.test(mt)) P('마크다운 판에 HTML 태그가 남아 있음'); if (!/markdown/.test(mr.headers.get('content-type') || '')) P('마크다운 판 content-type 이상'); }
    }
  }
  // 가이드 글: 핵심 요약 + 자주 묻는 질문 + Article/FAQPage/BreadcrumbList
  if (/^\/guide\/[^/]+\/$/.test(path)) {
    stats.guides++;
    const art = nodes.find(n => n['@type'] === 'Article');
    if (!art) P('Article 구조화 데이터 없음');
    else {
      for (const k of ['headline', 'description', 'datePublished', 'dateModified', 'author', 'publisher', 'image', 'mainEntityOfPage', 'keywords']) if (!art[k]) P(`Article.${k} 없음`);
      if (/<section class="sources"|class="article-sources"|>출처<\/h2>|>참고한 자료<\/h2>/.test(html) && !(art.citation || []).length) P('출처가 화면에는 있는데 Article.citation 에 없음');
      if (art.dateModified < art.datePublished) P('고친 날이 펴낸 날보다 이름');
    }
    const faq = nodes.find(n => n['@type'] === 'FAQPage');
    if (!faq || (faq.mainEntity || []).length < 3) P('가이드 FAQ 3개 미만');
    if (!types.includes('BreadcrumbList')) P('BreadcrumbList 없음');
    const kp = html.match(/<section class="key-points"[\s\S]*?<\/section>/);
    if (!kp || (kp[0].match(/<li>/g) || []).length < 3) P('핵심 요약 3줄 미만');
    if (!/<section class="article-faq"/.test(html)) P('자주 묻는 질문 구역 없음');
    if (!attr(html, /<link rel="alternate" type="text\/markdown" href="([^"]*)"/)) P('마크다운 판 링크 없음');
    const inner = new Set([...html.matchAll(/href="(\/guide\/[^"/]+\/)"/g)].map(m => m[1]).filter(h => h !== path));
    if (inner.size < 3) P(`다른 가이드로 가는 내부 링크 ${inner.size}개 (3개 이상 권장)`);
  }
  if (path === '/glossary/') { const set = nodes.find(n => n['@type'] === 'DefinedTermSet'); if (!set || (set.hasDefinedTerm || []).length < 30) P('용어 사전 DefinedTermSet 이상'); else stats.terms = set.hasDefinedTerm.length; }
  if (path === '/faq/') { const f = nodes.find(n => n['@type'] === 'FAQPage'); if (!f || (f.mainEntity || []).length < 15) P('FAQ 페이지 질문 15개 미만'); else stats.faq = f.mainEntity.length; }
  for (const m of html.matchAll(/<img\b[^>]*>/g)) if (!/\balt="/.test(m[0])) P('img alt 누락');
  // 내부 링크 수집
  for (const m of html.matchAll(/href="(\/[^"#?]*)(?:[#?][^"]*)?"/g)) {
    const href = m[1];
    if (SKIP.test(href) || /\.(css|js|png|svg|ico|webmanifest|xml|txt|md)$/.test(href)) continue;
    if (!seen.has(href) && !queue.includes(href)) queue.push(href);
  }
}

// 중복 title / description
const dup = key => { const c = {}; for (const [p, v] of seen) if (v[key]) (c[v[key]] = c[v[key]] || []).push(p); return Object.values(c).filter(a => a.length > 1); };
for (const d of dup('title')) problems.push(`title 중복: ${d.join(', ')}`);
for (const d of dup('desc')) problems.push(`description 중복: ${d.join(', ')}`);

// robots.txt · rss · 404
const robots = await (await fetch(BASE + '/robots.txt')).text();
if (!/Sitemap: https?:\/\/\S+\/sitemap\.xml/.test(robots)) problems.push('robots.txt에 Sitemap 줄 없음');
if (/Disallow: \/\s*$/m.test(robots)) problems.push('robots.txt가 전체를 막고 있음');
// 검색 로봇과 AI 로봇을 이름으로 허용하고 있는지
for (const bot of ['Yeti', 'Googlebot', 'bingbot', 'GPTBot', 'OAI-SearchBot', 'ChatGPT-User', 'ClaudeBot', 'Claude-SearchBot', 'PerplexityBot', 'Google-Extended', 'Applebot-Extended']) {
  if (!new RegExp(`^User-agent: ${bot}$`, 'm').test(robots)) problems.push(`robots.txt에 ${bot} 항목 없음`);
}
for (const block of robots.split(/\n\s*\n/)) if (/User-agent:/.test(block) && !/Allow: \/$/m.test(block)) problems.push('robots.txt에 Allow: / 가 없는 묶음이 있음');
// llms.txt: 형식과 링크
{
  const lr = await fetch(BASE + '/llms.txt'); const lt = await lr.text();
  if (lr.status !== 200 || !/^# \S/.test(lt) || !/^> \S/m.test(lt) || !/^## \S/m.test(lt)) problems.push('llms.txt 형식 이상 (# 제목, > 요약, ## 구역)');
  const links = [...lt.matchAll(/\]\((https?:\/\/[^)\s]+)\)/g)].map(m => m[1]);
  if (links.length < 20) problems.push(`llms.txt 링크 ${links.length}개 (20개 이상이어야 함)`);
  for (const u of new Set(links)) { const pr = await fetch(BASE + new URL(u).pathname, { redirect: 'manual' }); if (pr.status !== 200) problems.push(`llms.txt 링크가 열리지 않음: ${u} (${pr.status})`); }
  const fr = await fetch(BASE + '/llms-full.txt'); const ft = await fr.text();
  if (fr.status !== 200 || ft.length < 30000 || /<\/?(div|span|section)\b/.test(ft)) problems.push('llms-full.txt 이상');
  stats.llms = links.length; stats.full = ft.length;
}
// 사이트맵: 가이드·용어 사전·대표 이미지
{
  const xml = await (await fetch(BASE + '/sitemap.xml')).text();
  if (!xml.includes('/glossary/</loc>')) problems.push('사이트맵에 용어 사전 없음');
  if ((xml.match(/<image:loc>/g) || []).length < 10) problems.push('사이트맵 이미지 항목이 적음');
  if ((xml.match(/<lastmod>/g) || []).length < (xml.match(/<url>/g) || []).length) problems.push('사이트맵에 lastmod 없는 주소가 있음');
  for (const [p] of seen) if (/^\/guide\/[^/]+\/$/.test(p) && !xml.includes(p + '</loc>')) problems.push(`사이트맵에 없는 가이드: ${p}`);
}
// IndexNow 키 파일
{
  const { SITE } = await import('../functions/_site/config.js');
  if (SITE.indexNowKey) { const kr = await fetch(BASE + `/${SITE.indexNowKey}.txt`); if (kr.status !== 200 || (await kr.text()).trim() !== SITE.indexNowKey) problems.push('IndexNow 키 파일 이상'); }
  else problems.push('IndexNow 키 없음');
}
const rss = await fetch(BASE + '/rss.xml'); const rssText = await rss.text();
if (rss.status !== 200 || !/<rss version="2.0"/.test(rssText) || (rssText.match(/<item>/g) || []).length < 5) problems.push('rss.xml 이상');
const nf = await fetch(BASE + '/no-such-page/'); if (nf.status !== 404) problems.push(`없는 주소가 ${nf.status}를 돌려줌 (404여야 함)`);
const app = await fetch(BASE + '/app/'); if (!/noindex/.test(await app.text())) problems.push('/app/ 에 noindex 없음');

console.log(`점검한 페이지 ${seen.size}개 · 가이드 ${stats.guides}편 · 마크다운 판 ${stats.md}개 · 용어 ${stats.terms}개 · FAQ ${stats.faq}개 · llms.txt 링크 ${stats.llms}개 · llms-full ${Math.round(stats.full / 1000)}천 자`);
if (warn.length) { console.log('\n참고:'); warn.forEach(w => console.log(' ·', w)); }
if (problems.length) { console.log('\n문제:'); problems.forEach(p => console.log(' ✗', p)); process.exit(1); }
console.log('\nSEO·GEO·AEO 점검 통과 ✔');
