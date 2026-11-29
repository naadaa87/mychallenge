// 공개 사이트 생성기: functions/_site/* 의 내용으로 public/ 아래 정적 HTML을 만든다.
// 사용: node scripts/build-site.mjs
// Cloudflare Pages의 Build command에 넣어 두면 배포할 때마다 다시 만든다(넣지 않아도 저장소에 커밋된 결과로 동작).
//
// 검색(SEO)과 AI 검색(GEO·AEO)을 위해 함께 만드는 파일
//  - robots.txt        검색 로봇과 AI 로봇에게 읽어도 되는 범위를 알린다
//  - llms.txt          AI가 사이트를 한눈에 파악하도록 만든 안내서(주요 페이지 목록과 한 줄 설명)
//  - llms-full.txt     주요 페이지와 가이드 전문을 한 파일로 묶은 것
//  - <주소>/index.md   각 페이지의 마크다운 판 (llms.txt가 가리킨다)
//  - <키>.txt          IndexNow 소유 확인 파일 (네이버·빙에 바뀐 주소를 바로 알릴 때 쓴다)
import { writeFileSync, mkdirSync, readFileSync, existsSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { SITE, siteUrl, verification } from '../functions/_site/config.js';
import { renderPage, h } from '../functions/_site/layout.js';
import { staticPages, FAQ } from '../functions/_site/pages.js';
import { guidePages, keyPointsHtml, guideFaqHtml } from '../functions/_site/article.js';
import { GUIDES, CATEGORIES } from '../functions/_site/guides.js';
import { GUIDE_ART } from '../functions/_site/art.js';
import { IMG } from '../functions/_site/images.generated.js';
import { htmlToMd } from './html-to-md.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const pub = join(root, 'public');
const base = siteUrl();
const ver = verification();

const hash = files => { const hh = createHash('sha1'); for (const f of files) hh.update(readFileSync(join(pub, f))); return hh.digest('hex').slice(0, 8); };
// 일러스트가 바뀌어도 버전이 바뀌도록 그림 파일까지 함께 센다
const imgFiles = existsSync(join(pub, 'assets/img')) ? readdirSync(join(pub, 'assets/img')).filter(f => f.endsWith('.webp')).sort().map(f => 'assets/img/' + f) : [];
const assetVersion = hash(['assets/site.css', 'assets/site.js', 'assets/track.js', ...imgFiles]);
const opts = { base, verification: ver, assetVersion };

// 마크다운 판을 함께 만드는 페이지 (신청서·약관처럼 AI가 읽어 갈 내용이 아닌 페이지는 뺀다)
const MD_SLUGS = new Set(['about', 'how-it-works', 'goals', 'levels', 'programs', 'faq', 'glossary']);
const LEGAL = new Set(['privacy', 'terms']);

const ogFor = p => p.ogImage || (existsSync(join(pub, 'og', `${p.slug}.png`)) ? `/og/${p.slug}.png` : '/og/default.png');
const prepare = p => ({
  ...p, ogImage: ogFor(p),
  md: p.md || (MD_SLUGS.has(p.slug) ? p.path + 'index.md' : undefined),
  modified: p.modified || (LEGAL.has(p.slug) ? SITE.policyVersion : undefined),
  jsonld: (p.jsonld || []).map(x => typeof x === 'function' ? x(base) : x),
});
const pages = [...staticPages(), ...guidePages()].map(prepare);

let n = 0;
for (const p of pages) {
  const out = p.file ? join(pub, p.file) : join(pub, p.path, 'index.html');
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, renderPage(p, opts));
  n++;
}

// ───────────── 마크다운 판 ─────────────
const dateOf = p => p.modified || SITE.updated;
function pageMarkdown(p) {
  let body;
  if (p.guide) {
    const g = p.guide;
    body = htmlToMd(keyPointsHtml(g) + g.body + guideFaqHtml(g) + h.sources(g.sources || []), base);
  } else if (p.slug === 'faq') {
    body = FAQ.map(([group, qs]) => `## ${group}\n\n${qs.map(([q, a]) => `**Q. ${q}**\n\n${a}`).join('\n\n')}`).join('\n\n') + '\n';
  } else {
    // 머리말의 큰 제목은 꾸밈 문구라서 굵은 글씨 한 줄로 낮춘다
    body = htmlToMd(p.body, base).replace(/^# (.+)$/m, '**$1**');
  }
  return `# ${p.title}\n\n> ${p.description}\n\n- 원문: ${base}${p.path}\n- 고친 날: ${dateOf(p)}\n- 펴낸 곳: ${SITE.fullName} 운영본부 (${base}/about/)\n\n${body}`;
}
const mdPages = pages.filter(p => p.md);
const mdText = new Map();
for (const p of mdPages) {
  const text = pageMarkdown(p);
  mdText.set(p.path, text);
  writeFileSync(join(pub, p.md), text);
}

// ───────────── llms.txt · llms-full.txt ─────────────
const bySlug = Object.fromEntries(pages.map(p => [p.slug, p]));
const mdLink = p => `- [${p.title}](${base}${p.md}): ${p.description}`;
const guidesByCat = Object.entries(CATEGORIES).map(([k, label]) => [label, GUIDES.filter(g => g.category === k)]).filter(([, list]) => list.length);
const llms = `# ${SITE.fullName}

> ${SITE.fullName}는 정기모임에서 사업 아이디어와 시장, 트렌드, AI 활용, 사이드프로젝트를 함께 살펴보고, 관심이 맞는 사람끼리 학습그룹과 도전그룹을 만들어 성과와 수익에 도전하는 한국의 사이드프로젝트 커뮤니티입니다. 수익을 보장하지 않고, 강의나 코칭을 판매하지 않습니다.

- 누구를 위한 곳인가: 사이드프로젝트를 실제로 해 보려는 직장인, 프리랜서, 자영업자, 학생
- 어떻게 진행되나: 정기모임(월 1회 이상) → 학습그룹·도전그룹 → 모임마다 출석 코드로 출석 확인 → 도전 기록과 성과 기록 → 시즌마다 성과발표회 → 프로젝트 페이퍼
- 비용: 회원 신청과 오리엔테이션에는 비용이 들지 않습니다. 참가비가 생기면 금액과 환불 기준을 모집 공지에 숫자로 미리 안내합니다
- 가입 방법: ${base}/apply/ 에서 회원 신청서를 내면 운영진이 3일 안에 확인하고 초대 코드를 이메일로 보냅니다
- 하지 않는 일: 수익 보장, 고액 강의·코칭 판매, 출자금·투자금 수령, 회원 사이의 투자 권유와 다단계
- 이름 표기: 정식 이름은 "마이챌린지", 줄임말은 "마챌"입니다. 홈페이지는 ${base} 입니다
- 이 파일의 링크는 각 페이지의 마크다운 판입니다. 사람이 읽는 페이지 주소는 링크에서 index.md 를 뺀 것입니다
- 세금·법·통계가 들어간 글에는 '참고한 자료'와 고친 날이 적혀 있습니다. 인용할 때는 해당 페이지 주소를 출처로 밝혀 주세요

## 마이챌린지 소개

${['about', 'how-it-works', 'goals', 'programs', 'levels', 'faq'].map(s => mdLink(bySlug[s])).join('\n')}
- [${bySlug.apply.title}](${base}/apply/): ${bySlug.apply.description}

${guidesByCat.map(([label, list]) => `## 가이드: ${label}\n\n${list.map(g => mdLink(bySlug['guide-' + g.slug])).join('\n')}`).join('\n\n')}

## 용어

${mdLink(bySlug.glossary)}

## Optional

- [프로젝트 페이퍼](${base}/papers/): 그룹이 무엇을 만들고 얼마나 팔았으며 무엇을 배웠는지 남긴 회고 기록. 매출 없이 마무리한 그룹과 멈춘 그룹도 함께 공개합니다
- [전체 본문 한 파일](${base}/llms-full.txt): 위 페이지와 가이드 전문을 한 파일로 묶은 것
- [새 글 알림(RSS)](${base}/rss.xml): 가이드와 프로젝트 페이퍼의 새 글
- [사이트맵](${base}/sitemap.xml): 공개 페이지 전체 목록
- [이용약관](${base}/terms/): 회원 가입과 활동에 적용되는 약관
- [개인정보처리방침](${base}/privacy/): 처리하는 개인정보의 항목과 목적, 보관 기간
`;
writeFileSync(join(pub, 'llms.txt'), llms);

const fullOrder = [...['about', 'how-it-works', 'goals', 'programs', 'levels', 'faq'].map(s => bySlug[s]), ...GUIDES.map(g => bySlug['guide-' + g.slug]), bySlug.glossary];
writeFileSync(join(pub, 'llms-full.txt'), `# ${SITE.fullName} 전체 본문

> ${SITE.fullName} 홈페이지(${base})의 소개 페이지와 가이드 ${GUIDES.length}편, 용어 사전을 한 파일로 묶었습니다. 페이지 목록과 한 줄 설명은 ${base}/llms.txt 에 있습니다. 각 글의 원문 주소와 고친 날은 글 머리에 적혀 있습니다.

${fullOrder.map(p => mdText.get(p.path).trim()).join('\n\n---\n\n')}
`);

// ───────────── robots.txt ─────────────
// 전체를 열어 두고 /api/ 만 막는다. 회원 공간(/app/)과 운영본부(/admin/)는 noindex 로 처리하므로 여기서 막지 않는다
// (막으면 로봇이 noindex 를 읽지 못해 주소만 색인될 수 있다).
// AI 검색·답변 로봇은 이름을 적어 허용 범위를 분명히 한다. 특정 로봇을 막으려면 그 이름만 떼어 'Disallow: /' 를 적으면 된다.
const AI_BOTS = ['GPTBot', 'OAI-SearchBot', 'ChatGPT-User', 'ClaudeBot', 'Claude-SearchBot', 'Claude-User', 'PerplexityBot', 'Perplexity-User', 'Google-Extended', 'Applebot-Extended', 'Amazonbot', 'meta-externalagent', 'CCBot'];
const SEARCH_BOTS = ['Yeti', 'Googlebot', 'bingbot', 'Daum', 'Applebot', 'DuckDuckBot'];
const RULES = `Allow: /\nDisallow: /api/\nDisallow: /cdn-cgi/`;
writeFileSync(join(pub, 'robots.txt'), `# ${SITE.fullName} — ${base}
# 검색 로봇과 AI 로봇 모두 공개 페이지를 읽어 갈 수 있습니다.
# AI가 사이트를 파악하기 쉽게 정리한 안내서: ${base}/llms.txt

User-agent: *
${RULES}

# 검색엔진 (네이버, 구글, 빙, 다음 등)
${SEARCH_BOTS.map(b => `User-agent: ${b}`).join('\n')}
${RULES}

# AI 검색·답변 서비스
${AI_BOTS.map(b => `User-agent: ${b}`).join('\n')}
${RULES}

Sitemap: ${base}/sitemap.xml
`);

// IndexNow 소유 확인 파일
if (SITE.indexNowKey) writeFileSync(join(pub, `${SITE.indexNowKey}.txt`), SITE.indexNowKey);

// 웹 앱 매니페스트
writeFileSync(join(pub, 'site.webmanifest'), JSON.stringify({
  name: SITE.fullName, short_name: SITE.alt, description: SITE.tagline, lang: 'ko', start_url: '/', display: 'standalone',
  background_color: '#ffffff', theme_color: SITE.themeColor,
  icons: [{ src: '/icon-192.png', sizes: '192x192', type: 'image/png' }, { src: '/icon-512.png', sizes: '512x512', type: 'image/png' }],
}, null, 2) + '\n');

// ───────────── Functions가 쓰는 경로 목록 (sitemap.xml, rss.xml, 운영본부 검색 노출 화면, 색인 알림) ─────────────
// h: 페이지 내용이 바뀌었는지 가리는 지문. 바뀐 주소만 검색엔진에 다시 알린다.
const sig = p => createHash('sha1').update([p.title, p.description, p.body, JSON.stringify(p.jsonld || [])].join('\u0001')).digest('hex').slice(0, 12);
const coverOf = p => { const a = p.guide && GUIDE_ART[p.guide.slug]; return a && IMG[a[0]] ? { loc: `/assets/img/${a[0]}.webp`, title: a[1] } : null; };
const routes = pages.filter(p => !p.noindex).map(p => ({
  path: p.path, lastmod: dateOf(p),
  priority: p.path === '/' ? 1.0 : p.path.startsWith('/guide/') && p.path !== '/guide/' ? 0.7 : LEGAL.has(p.slug) ? 0.3 : 0.8,
  title: p.fullTitle || `${p.title} | ${SITE.fullName}`, description: p.description, h: sig(p),
  ...(p.md ? { md: p.md } : {}), ...(coverOf(p) ? { image: coverOf(p) } : {}),
  ...(p.guide ? { faq: (p.guide.faq || []).length, keywords: p.guide.keywords || [] } : {}),
}));
const guidesMeta = GUIDES.map(g => ({ slug: g.slug, title: g.title, description: g.description, summary: g.summary, category: CATEGORIES[g.category], published: g.published, modified: g.modified }));
writeFileSync(join(root, 'functions', '_site', 'generated.js'), `// 자동 생성 파일입니다. 직접 고치지 말고 node scripts/build-site.mjs 를 실행하세요.
export const ASSET_VERSION = ${JSON.stringify(assetVersion)};
export const ROUTES = ${JSON.stringify(routes, null, 1)};
export const GUIDES_META = ${JSON.stringify(guidesMeta, null, 1)};
export const SEO_FILES = ${JSON.stringify({ md: mdPages.length, faq_pages: pages.filter(p => (p.guide && (p.guide.faq || []).length) || p.slug === 'faq').length, glossary_terms: (bySlug.glossary.jsonld[0].hasDefinedTerm || []).length })};
`);

// D1 스키마를 Functions가 읽을 수 있게 문장 단위로 저장 (첫 요청 때 자동으로 표를 만든다)
const stmts = readFileSync(join(root, 'schema.sql'), 'utf8').split('\n').map(l => l.replace(/--.*$/, '')).join('\n')
  .split(';').map(x => x.replace(/\s+/g, ' ').trim()).filter(Boolean);
writeFileSync(join(root, 'functions', '_lib', 'schema.generated.js'), `// 자동 생성 파일입니다. schema.sql 을 고친 뒤 node scripts/build-site.mjs 를 실행하세요.
export const SCHEMA_STATEMENTS = ${JSON.stringify(stmts, null, 1)};
export const SCHEMA_TABLES = ${JSON.stringify(stmts.filter(x => /^CREATE TABLE/i.test(x)).map(x => x.match(/CREATE TABLE IF NOT EXISTS (\w+)/i)[1]))};
`);

console.log(`공개 페이지 ${n}개 · 마크다운 판 ${mdPages.length}개 · llms.txt · llms-full.txt 생성 · 기준 주소 ${base} · 자산 버전 ${assetVersion}`);
const missing = Object.entries({ '운영 법인/상호(company)': SITE.operator.company, '문의 이메일(email)': SITE.operator.email, '개인정보 보호책임자(privacyOfficer)': SITE.operator.privacyOfficer }).filter(([, v]) => !v).map(([k]) => k);
if (missing.length) console.log(`⚠ functions/_site/config.js 의 operator 항목이 비어 있습니다: ${missing.join(', ')} — 정식 공개 전에 채워 주세요.`);
if (!ver.naver) console.log('ℹ 네이버 소유확인 코드가 아직 없습니다 (config.js naverVerification 또는 환경 변수 NAVER_SITE_VERIFICATION).');
if (!ver.google) console.log('ℹ 구글 소유확인 코드가 아직 없습니다 (config.js googleVerification 또는 환경 변수 GOOGLE_SITE_VERIFICATION).');
if (!existsSync(join(pub, 'og', 'default.png'))) console.log('ℹ public/og/ 이미지가 없습니다. node scripts/render-og.mjs 로 만들 수 있습니다.');
const noOg = pages.filter(p => !p.noindex && !existsSync(join(pub, p.ogImage || ''))).map(p => p.path);
if (noOg.length) console.log(`ℹ 공유 이미지가 없는 페이지: ${noOg.join(', ')} — node scripts/render-og.mjs 로 만들어 주세요.`);
