// 검색 노출 (v2.3) — 운영본부 → 분석 → 검색 노출
// - 점검표: 소유확인, 사이트맵·RSS·robots·llms.txt, 페이지별 제목과 설명
// - 검색·AI 유입: 최근 30일 검색엔진과 AI 서비스에서 들어온 방문, 처음 도착한 페이지
// - 색인 알림(IndexNow): 새로 올리거나 고친 주소를 네이버·빙 등에 바로 알린다.
//   배포로 내용이 바뀌면 자동으로 한 번 보내고(바뀐 주소만), 운영본부에서 직접 보낼 수도 있다.
import { SITE, siteUrl, verification } from '../_site/config.js';
import { ROUTES, GUIDES_META, SEO_FILES } from '../_site/generated.js';
import { bad, readJson, J, parseJ, one, all, run, insert, requireStaff, audit } from './util.js';
import { requireOwner, isOwner } from './admin-routes.js';
import { SEARCH_SOURCES, isAiSource } from './kpi-routes.js';

// IndexNow 접수처. api.indexnow.org 에 보내면 참여 검색엔진(빙, 네이버, 얀덱스 등)에 함께 전달되고,
// 국내 검색 비중이 큰 네이버에는 한 번 더 직접 보낸다.
export const INDEXNOW_ENDPOINTS = [
  ['IndexNow 공동 접수(빙 등)', 'https://api.indexnow.org/indexnow'],
  ['네이버 서치어드바이저', 'https://searchadvisor.naver.com/indexnow'],
];
const STATUS_TEXT = { 200: '접수됨', 202: '접수됨(키 확인 중)', 400: '요청 형식 오류', 403: '키 확인 실패', 422: '주소가 사이트와 맞지 않음', 429: '요청이 너무 잦음' };

const isLocalHost = h => /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(h) || /\.pages\.dev$/.test(h) || /\.(localhost|test)$/.test(h);
const routeState = () => Object.fromEntries(ROUTES.map(r => [r.path, r.h]));
const siteVersion = () => { let x = 0; for (const ch of ROUTES.map(r => r.path + r.h).join('|')) x = (x * 31 + ch.charCodeAt(0)) >>> 0; return x.toString(36) + '-' + ROUTES.length; };

export async function submitIndexNow(base, paths, fetchImpl = fetch) {
  const host = new URL(base).host;
  const key = SITE.indexNowKey;
  const urlList = [...new Set(paths)].slice(0, 10000).map(p => base + p);
  const body = JSON.stringify({ host, key, keyLocation: `${base}/${key}.txt`, urlList });
  const results = [];
  for (const [name, endpoint] of INDEXNOW_ENDPOINTS) {
    try {
      const r = await fetchImpl(endpoint, { method: 'POST', headers: { 'content-type': 'application/json; charset=utf-8' }, body });
      results.push({ name, status: r.status, ok: r.status === 200 || r.status === 202, text: STATUS_TEXT[r.status] || `응답 ${r.status}` });
    } catch (e) {
      results.push({ name, status: 0, ok: false, text: '연결하지 못했습니다' });
    }
  }
  return { urls: urlList, results };
}

// 공개 페이지 전체 (고정 페이지·가이드 + 프로젝트 페이퍼)
async function allPublicPaths(db) {
  const paths = ROUTES.map(r => r.path);
  paths.push('/papers/');
  const papers = await all(db, "SELECT id FROM papers WHERE status IN ('approved','published') AND publish_scope = 'public' ORDER BY id DESC LIMIT 500");
  for (const p of papers) paths.push(`/papers/${p.id}/`);
  return paths;
}

async function lastState(db) {
  const row = await one(db, 'SELECT version, state, created_at FROM seo_log WHERE state IS NOT NULL ORDER BY id DESC LIMIT 1');
  return row ? { version: row.version, state: parseJ(row.state, {}), at: row.created_at } : null;
}
// 마지막으로 알린 뒤에 새로 생겼거나 내용이 바뀐 주소
export async function changedPaths(db) {
  const prev = await lastState(db);
  const now = routeState();
  if (!prev) return { first: true, paths: Object.keys(now) };
  return { first: false, paths: Object.keys(now).filter(p => prev.state[p] !== now[p]), since: prev.at };
}

async function logSubmit(db, { kind, version, sent, actor }) {
  return insert(db, 'INSERT INTO seo_log (kind, version, url_count, urls, results, state, actor_id) VALUES (?,?,?,?,?,?,?)',
    kind, version, sent.urls.length, J(sent.urls.slice(0, 200)), J(sent.results), J(routeState()), actor || null);
}

// 배포로 공개 페이지가 바뀌었으면 바뀐 주소만 한 번 알린다. 같은 내용으로는 다시 보내지 않는다.
export async function autoIndexNow(db, base, fetchImpl = fetch) {
  if (!SITE.indexNowKey) return { skipped: 'no-key' };
  const version = siteVersion();
  if (await one(db, "SELECT 1 AS x FROM seo_log WHERE kind = 'auto' AND version = ?", version)) return { skipped: 'same-version' };
  const ch = await changedPaths(db);
  if (!ch.paths.length) return { skipped: 'no-change' };
  // 먼저 자리를 잡아 두어 동시에 들어온 요청이 두 번 보내지 않게 한다 (version 은 auto 안에서 하나뿐)
  const claim = await run(db, "INSERT OR IGNORE INTO seo_log (kind, version, url_count) VALUES ('auto', ?, 0)", version);
  if (!(claim.meta?.changes > 0)) return { skipped: 'claimed' };
  const sent = await submitIndexNow(base, ch.paths, fetchImpl);
  await run(db, "UPDATE seo_log SET url_count = ?, urls = ?, results = ?, state = ? WHERE kind = 'auto' AND version = ?", sent.urls.length, J(sent.urls.slice(0, 200)), J(sent.results), J(routeState()), version);
  return { sent: sent.urls.length, results: sent.results };
}

// API 요청이 들어올 때 한 번(서버 인스턴스마다 한 번) 확인한다. 응답을 늦추지 않도록 waitUntil 로 넘긴다.
let autoChecked = false;
export function maybeAutoIndexNow(context, db) {
  if (autoChecked) return;
  autoChecked = true;
  try {
    const { request, env } = context;
    if (env.INDEXNOW === 'off' || !SITE.indexNowKey) return;
    const base = siteUrl(env);
    const reqHost = new URL(request.url).host;
    if (isLocalHost(reqHost) || reqHost !== new URL(base).host) return; // 미리보기·로컬 주소에서는 보내지 않는다
    const job = autoIndexNow(db, base).catch(e => console.error('IndexNow', e));
    if (typeof context.waitUntil === 'function') context.waitUntil(job);
  } catch (e) { console.error(e); }
}

const len = s => [...String(s || '')].length;

export function registerSeoRoutes(on) {
  on('GET', '/admin/seo', async ({ db, env, user, query }) => {
    requireStaff(user);
    const base = siteUrl(env);
    const ver = verification(env);
    const days = [7, 30, 90].includes(Number(query.days)) ? Number(query.days) : 30;
    const since = `-${days} days`;
    const src = await all(db, `SELECT COALESCE(source, '직접 방문') AS source, COUNT(DISTINCT sid) AS sessions FROM analytics_events
      WHERE kind = 'view' AND entry = 1 AND day >= date('now', '+9 hours', ?) GROUP BY source ORDER BY sessions DESC`, since);
    const total = src.reduce((s, r) => s + r.sessions, 0);
    const search = src.filter(r => SEARCH_SOURCES.includes(r.source));
    const ai = src.filter(r => isAiSource(r.source));
    const names = [...search, ...ai].map(r => r.source);
    const landing = names.length ? await all(db, `SELECT path, MAX(title) AS title, COUNT(DISTINCT sid) AS sessions FROM analytics_events
      WHERE kind = 'view' AND entry = 1 AND day >= date('now', '+9 hours', ?) AND source IN (${names.map(() => '?').join(',')}) GROUP BY path ORDER BY sessions DESC LIMIT 10`, since, ...names) : [];
    const papers = (await one(db, "SELECT COUNT(*) AS c FROM papers WHERE status IN ('approved','published') AND publish_scope = 'public'"))?.c || 0;
    const ch = await changedPaths(db);
    const log = (await all(db, `SELECT l.id, l.kind, l.url_count, l.urls, l.results, l.created_at, u.nickname AS actor FROM seo_log l LEFT JOIN users u ON u.id = l.actor_id ORDER BY l.id DESC LIMIT 10`))
      .map(r => ({ id: r.id, kind: r.kind, url_count: r.url_count, urls: parseJ(r.urls, []).slice(0, 5), results: parseJ(r.results, []), created_at: r.created_at, actor: r.actor }));
    const pages = ROUTES.map(r => ({ path: r.path, title: r.title, description: r.description, lastmod: r.lastmod, title_len: len(r.title), desc_len: len(r.description), md: !!r.md, faq: r.faq || 0, keywords: r.keywords || [] }));
    const longTitles = pages.filter(p => p.title_len > 60).length;
    const badDesc = pages.filter(p => p.desc_len < 50 || p.desc_len > 160).length;
    const newest = GUIDES_META.map(g => g.published).sort().pop();
    const daysSinceGuide = newest ? Math.floor((Date.now() - Date.parse(newest + 'T00:00:00+09:00')) / 86400e3) : null;
    const opMissing = Object.entries({ '운영 법인/상호': SITE.operator?.company, '문의 이메일': SITE.operator?.email }).filter(([, v]) => !v).map(([k]) => k);
    const checklist = [
      { ok: !!ver.naver, title: ver.naver ? '네이버 서치어드바이저 소유확인 코드가 들어 있습니다' : '네이버 서치어드바이저 소유확인이 필요합니다', detail: '소유확인 뒤에 서치어드바이저에서 사이트맵(sitemap.xml)과 RSS(rss.xml)를 한 번씩 제출해 주세요.', link: 'https://searchadvisor.naver.com/console/board' },
      { ok: !!ver.google, title: ver.google ? '구글 서치콘솔 소유확인 코드가 들어 있습니다' : '구글 서치콘솔 등록이 필요합니다', detail: ver.google ? '서치콘솔의 Sitemaps 메뉴에 sitemap.xml 을 제출하고, 생성형 AI 기능에 사이트를 포함하는 설정이 켜져 있는지 확인해 주세요.' : '서치콘솔에 사이트를 등록해야 구글 검색과 AI 개요에 나온 실적을 볼 수 있습니다. 받은 확인 코드는 저장소의 functions/_site/config.js 의 googleVerification 에 넣습니다.', link: 'https://search.google.com/search-console' },
      { ok: !!SITE.indexNowKey, title: SITE.indexNowKey ? '색인 알림(IndexNow) 키가 준비되어 있습니다' : '색인 알림(IndexNow) 키가 없습니다', detail: '새 글을 올리거나 고치면 바뀐 주소를 네이버와 빙에 자동으로 알립니다. 아래에서 직접 보낼 수도 있습니다.', link: SITE.indexNowKey ? `${base}/${SITE.indexNowKey}.txt` : '' },
      { ok: true, title: `공개 페이지 ${pages.length}개 · 가이드 ${GUIDES_META.length}편 · 공개 페이퍼 ${papers}건`, detail: `사이트맵에 모두 들어 있습니다. 자주 묻는 질문 구조화 데이터가 있는 페이지 ${SEO_FILES.faq_pages}개, 용어 사전 ${SEO_FILES.glossary_terms}개 낱말, AI용 마크다운 판 ${SEO_FILES.md}개.`, link: `${base}/sitemap.xml` },
      { ok: longTitles === 0 && badDesc === 0, title: longTitles || badDesc ? `제목이 긴 페이지 ${longTitles}개 · 설명 길이를 벗어난 페이지 ${badDesc}개` : '모든 페이지의 제목과 설명 길이가 알맞습니다', detail: '제목은 60자 안쪽, 설명은 50~160자가 검색 결과에서 잘리지 않습니다. 아래 표에서 페이지별로 볼 수 있습니다.', link: '' },
      { ok: daysSinceGuide != null && daysSinceGuide <= 30, info: true, title: daysSinceGuide == null ? '가이드가 없습니다' : `가장 최근 가이드는 ${daysSinceGuide}일 전에 올렸습니다`, detail: '검색엔진과 AI는 최근에 고친 글을 더 믿습니다. 한 달에 한두 편 새 글을 올리거나 기존 글을 고쳐 주세요.', link: `${base}/guide/` },
      { ok: papers > 0, info: true, title: papers ? `외부 공개 프로젝트 페이퍼 ${papers}건` : '아직 외부에 공개한 프로젝트 페이퍼가 없습니다', detail: '실제 그룹의 숫자와 회고는 다른 곳에서 베낄 수 없는 내용이라 검색과 AI 인용에 가장 힘이 됩니다. 그룹을 마칠 때 외부 공개 동의를 받아 주세요.', link: `${base}/papers/` },
      { ok: !opMissing.length, info: true, title: opMissing.length ? `운영 주체 정보가 비어 있습니다 (${opMissing.join(', ')})` : '운영 주체 정보가 들어 있습니다', detail: '누가 운영하는지 밝힌 사이트를 검색엔진이 더 믿습니다. 저장소의 functions/_site/config.js 에 적고 다시 배포하면 반영됩니다.', link: '' },
    ];
    return {
      site: { url: base, name: SITE.fullName }, days, is_owner: await isOwner(db, user),
      verification: { naver: !!ver.naver, google: !!ver.google },
      files: [['사이트맵', '/sitemap.xml'], ['RSS', '/rss.xml'], ['robots.txt', '/robots.txt'], ['llms.txt (AI 안내서)', '/llms.txt'], ['llms-full.txt (전체 본문)', '/llms-full.txt']].map(([name, path]) => ({ name, url: base + path })),
      counts: { pages: pages.length, guides: GUIDES_META.length, papers, ...SEO_FILES },
      checklist, pages,
      traffic: { total, search, ai, search_sessions: search.reduce((s, r) => s + r.sessions, 0), ai_sessions: ai.reduce((s, r) => s + r.sessions, 0), landing },
      indexnow: { enabled: !!SITE.indexNowKey, endpoints: INDEXNOW_ENDPOINTS.map(([name]) => name), pending: ch.paths.slice(0, 50), pending_count: ch.paths.length, first: ch.first, since: ch.since || null, log },
    };
  });

  // 직접 알리기. scope: changed(바뀐 주소만, 기본) | all(공개 페이지 전체)
  on('POST', '/admin/seo/indexnow', async ({ db, env, request, user }) => {
    await requireOwner(db, user);
    if (!SITE.indexNowKey) throw bad('색인 알림 키가 없습니다. functions/_site/config.js 의 indexNowKey 를 확인해 주세요');
    const b = await readJson(request);
    const base = siteUrl(env);
    const host = new URL(base).host;
    if (isLocalHost(host)) throw bad('대표 주소가 로컬·미리보기 주소라서 보낼 수 없습니다');
    const recent = await one(db, "SELECT created_at FROM seo_log WHERE kind = 'manual' AND created_at >= datetime('now','-10 minutes') ORDER BY id DESC LIMIT 1");
    if (recent) throw bad('방금 보냈습니다. 검색엔진이 너무 잦은 요청은 받지 않으니 10분 뒤에 다시 보내 주세요');
    const scope = b.scope === 'all' ? 'all' : 'changed';
    const paths = scope === 'all' ? await allPublicPaths(db) : (await changedPaths(db)).paths;
    if (!paths.length) throw bad('마지막으로 알린 뒤에 바뀐 페이지가 없습니다. 그래도 보내려면 "전체 다시 알리기"를 눌러 주세요');
    const sent = await submitIndexNow(base, paths);
    await logSubmit(db, { kind: 'manual', version: siteVersion(), sent, actor: user.id });
    await audit(db, user.id, 'seo.indexnow', null, { scope: scope === 'all' ? '전체' : '바뀐 주소', urls: sent.urls.length, results: sent.results.map(r => `${r.name}: ${r.text}`).join(' / ') });
    return { ok: true, sent: sent.urls.length, results: sent.results };
  });
}
