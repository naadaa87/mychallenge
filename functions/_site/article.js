// 가이드 글 한 편의 페이지 정의
// 검색(SEO)과 AI 답변(GEO·AEO)에서 잘 읽히도록 글마다 '핵심 요약'과 '자주 묻는 질문'을 함께 싣고,
// 같은 내용을 구조화 데이터(Article, FAQPage)로도 내보낸다.
import { SITE } from './config.js';
import { esc, h, breadcrumbHtml } from './layout.js';
import { GUIDES, CATEGORIES, guideBySlug } from './guides.js';
import { guideArt, guideCard, GUIDE_ART } from './art.js';
import { IMG } from './images.generated.js';

const dateKo = v => { const [y, m, d] = v.split('-').map(Number); return `${y}년 ${m}월 ${d}일`; };
const plain = html => String(html).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
export function readMinutes(g) {
  const len = g.body.replace(/<[^>]+>/g, '').replace(/\s+/g, '').length;
  return Math.max(3, Math.round(len / 400));
}

// 핵심 요약: 글 맨 위에서 결론부터 보여 준다. 검색 결과의 발췌문과 AI 답변이 가장 먼저 가져가는 자리다.
export const keyPointsHtml = g => g.keyPoints && g.keyPoints.length
  ? `<section class="key-points" aria-labelledby="kp-title"><h2 id="kp-title">핵심 요약</h2><ul>${g.keyPoints.map(k => `<li>${k}</li>`).join('')}</ul></section>` : '';
// 자주 묻는 질문: 질문은 사람들이 실제로 검색창에 넣는 문장으로, 답은 그 자체로 읽혀도 뜻이 통하게 쓴다.
export const guideFaqHtml = g => g.faq && g.faq.length
  ? `<section class="article-faq" aria-labelledby="faq-title"><h2 id="faq-title">자주 묻는 질문</h2><div class="faq">${g.faq.map(([q, a]) => `<details class="faq-item"><summary>${esc(q)}</summary><div><p>${a}</p></div></details>`).join('')}</div></section>` : '';

export function guidePage(g) {
  const path = `/guide/${g.slug}/`;
  const crumbs = [['홈', '/'], ['가이드', '/guide/'], [g.short, path]];
  const related = (g.related || []).map(s => guideBySlug[s]).filter(Boolean);
  const minutes = readMinutes(g);
  const tocItems = [...(g.toc || []), ...(g.faq && g.faq.length ? [['faq-title', '자주 묻는 질문']] : [])];
  const toc = tocItems.length ? `<nav class="toc" aria-label="이 글의 차례"><b>차례</b><ol>${tocItems.map(([id, label]) => `<li><a href="#${id}">${esc(label)}</a></li>`).join('')}</ol></nav>` : '';
  const cover = GUIDE_ART[g.slug];
  const articleLd = base => ({
    '@context': 'https://schema.org', '@type': 'Article', '@id': base + path + '#article',
    headline: g.title, alternativeHeadline: g.short, description: g.description, abstract: g.summary, inLanguage: 'ko-KR',
    datePublished: `${g.published}T09:00:00+09:00`, dateModified: `${g.modified}T09:00:00+09:00`,
    image: [`${base}/og/guide-${g.slug}.png`, ...(cover && IMG[cover[0]] ? [`${base}/assets/img/${cover[0]}.webp`] : [])],
    author: { '@type': 'Organization', '@id': base + '/#org', name: `${SITE.fullName} 운영본부`, url: base + '/about/' },
    publisher: { '@type': 'Organization', '@id': base + '/#org', name: SITE.fullName, logo: { '@type': 'ImageObject', url: base + '/icon-512.png', width: 512, height: 512 } },
    isPartOf: { '@id': base + '/#website' },
    mainEntityOfPage: { '@id': base + path + '#webpage' },
    articleSection: CATEGORIES[g.category],
    ...(g.keywords && g.keywords.length ? { keywords: g.keywords.join(', ') } : {}),
    wordCount: plain(g.body).split(' ').length, timeRequired: `PT${minutes}M`,
    isAccessibleForFree: true,
    ...(g.sources && g.sources.length ? { citation: g.sources.map(([name, url]) => ({ '@type': 'CreativeWork', name, url })) } : {}),
    speakable: { '@type': 'SpeakableSpecification', cssSelector: ['.article-head h1', '.article-lead', '.key-points'] },
  });
  const faqLd = base => ({ '@context': 'https://schema.org', '@type': 'FAQPage', '@id': base + path + '#faq', inLanguage: 'ko-KR', isPartOf: { '@id': base + path + '#webpage' }, mainEntity: g.faq.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: plain(a) } })) });
  return {
    path, slug: 'guide-' + g.slug, md: path + 'index.md',
    title: g.title,
    fullTitle: `${g.title} | ${SITE.name}`,
    description: g.description,
    ogType: 'article', ogImage: `/og/guide-${g.slug}.png`,
    published: g.published, modified: g.modified,
    crumbs, jsonld: [articleLd, ...(g.faq && g.faq.length ? [faqLd] : [])],
    guide: g,
    body: `<div class="wrap article-layout article-page">
<article class="prose article">
  <header class="article-head">
    ${breadcrumbHtml(crumbs)}
    <p class="eyebrow"><a href="/guide/#cat-${g.category}">${CATEGORIES[g.category]}</a></p>
    <h1>${esc(g.title)}</h1>
    <p class="article-lead">${esc(g.description)}</p>
    <p class="article-meta"><span>${esc(SITE.fullName)} 운영본부</span><span><time datetime="${g.published}">${dateKo(g.published)}</time>${g.modified !== g.published ? ` · 고친 날 <time datetime="${g.modified}">${dateKo(g.modified)}</time>` : ''}</span><span>${minutes}분 분량</span></p>
    ${guideArt(g.slug) ? `<figure class="article-cover">${guideArt(g.slug, { eager: true, sizes: '(min-width: 1040px) 720px, 100vw' })}</figure>` : ''}
  </header>
  ${keyPointsHtml(g)}
  ${toc}
  <div class="article-body">${g.body}</div>
  ${guideFaqHtml(g)}
  ${h.sources(g.sources || [])}
  <p class="article-about">이 글은 ${esc(SITE.fullName)} 운영본부가 회원들이 실제로 막히는 지점을 바탕으로 썼습니다. 내용이 바뀌면 고친 날을 적어 다시 올립니다. <a href="/about/">마이챌린지 소개</a> · <a href="/glossary/">용어 사전</a></p>
  <div class="article-foot"><button class="btn btn-line btn-sm" type="button" data-copy-link>링크 복사</button><a class="btn btn-line btn-sm" href="/guide/">다른 가이드 보기</a></div>
</article>
<aside class="side">
  ${related.length ? `<div class="side-box"><b>함께 읽기</b><ul>${related.map(r => `<li><a href="/guide/${r.slug}/">${esc(r.short)}</a></li>`).join('')}</ul></div>` : ''}
  <div class="side-box side-cta"><b>읽었다면 해 볼 차례</b><p>마이챌린지는 정기모임에서 함께 배우고, 학습그룹·도전그룹으로 성과에 도전하는 커뮤니티입니다.</p><a class="btn btn-primary" href="/apply/">회원 신청</a><a class="side-link" href="/how-it-works/">운영 방식 보기</a></div>
</aside>
</div>
${related.length ? `<section class="sec sec-tint"><div class="wrap"><div class="sec-head"><p class="eyebrow">이어서 읽기</p><h2>이 글과 함께 많이 읽는 가이드</h2></div><div class="g-grid g-grid-3">${related.map(guideCard).join('')}</div></div></section>` : ''}
${h.cta('혼자 읽고 끝내지 않으려면', '정기모임에서 관심이 맞는 사람을 만나고, 그룹으로 직접 해 보세요.')}`,
  };
}

export const guidePages = () => GUIDES.map(guidePage);
