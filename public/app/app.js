// 마이챌린지(마챌) 프런트엔드 — 빌드 없이 동작하는 ES 모듈 SPA
import * as pub from './views/public.js';
import * as member from './views/member.js';
import * as group from './views/group.js';
import * as community from './views/community.js';
import { state, api, esc, toast, navActive, closeModal } from './core.js';

function toAdmin({ path, query }) {
  const qs = new URLSearchParams(query).toString();
  location.replace('/admin/#' + (path.replace(/^\/admin/, '') || '/') + (qs ? '?' + qs : ''));
  return '';
}

const routes = [
  // 공개 소개 페이지는 사이트(/, /levels/, /apply/ …)로 옮겼다. 회원 공간은 /app/ 아래에서만 돈다.
  ['/', pub.home, 'any'], ['/levels', pub.toSite('/levels/'), 'any'], ['/apply', pub.toSite('/apply/'), 'any'], ['/apply/done', pub.toSite('/apply/'), 'any'],
  ['/login', pub.login, 'guest'], ['/register', pub.register, 'guest'], ['/setup', pub.setup, 'any'],
  // 회원
  ['/set-password', member.setPassword, 'user'], ['/onboarding', member.onboarding, 'user'], ['/chat', member.chat, 'user'], ['/dashboard', member.dashboard, 'user'], ['/me', member.me, 'user'], ['/me/points', member.points, 'user'], ['/me/asset', member.assetDiag, 'user'], ['/me/leader', member.leader, 'user'], ['/notifications', member.notifications, 'user'],
  ['/groups', group.board, 'user'], ['/groups/new', group.create, 'user'], ['/groups/:id', group.space, 'user'], ['/groups/:id/:tab', group.space, 'user'], ['/groups/:id/sessions/:sid', group.session, 'user'],
  // 예전 주소(알림 링크 등)는 그룹으로 보낸다
  ['/challenges', group.legacy, 'user'], ['/challenges/:id', group.legacy, 'user'], ['/challenges/:id/:x', group.legacy, 'user'], ['/settlements/:id', group.legacy, 'user'],
  ['/papers', community.papers, 'any'], ['/papers/:id', community.paper, 'user'],
  ['/community', community.feed, 'user'], ['/community/new', community.newPost, 'user'], ['/community/posts/:id', community.post, 'user'], ['/community/board/:board', community.boardView, 'user'],
  ['/events', community.events, 'user'], ['/members', community.members, 'user'],
  // 운영
  // 운영본부는 /admin 으로 옮겼다 (예전 알림 링크 #/admin/… 은 그대로 이어 준다)
  ['/admin', toAdmin, 'any'], ['/admin/:section', toAdmin, 'any'], ['/admin/:section/:id', toAdmin, 'any'],
];

function parseHash() {
  const h = location.hash.replace(/^#/, '') || '/';
  const [path, qs] = h.split('?');
  const query = Object.fromEntries(new URLSearchParams(qs || ''));
  return { path: path.replace(/\/+$/, '') || '/', query };
}
function matchRoute(path) {
  const parts = path.split('/').filter(Boolean);
  for (const [pattern, view, auth] of routes) {
    const pp = pattern.split('/').filter(Boolean);
    if (pp.length !== parts.length) continue;
    const params = {}; let ok = true;
    for (let i = 0; i < pp.length; i++) { if (pp[i].startsWith(':')) params[pp[i].slice(1)] = decodeURIComponent(parts[i]); else if (pp[i] !== parts[i]) { ok = false; break; } }
    if (ok) return { view, auth, params };
  }
  return null;
}

async function loadMe() {
  try { state.me = (await api('/session')).user; } catch (e) { state.me = null; }
  return state.me;
}

function renderChrome() {
  const me = state.me;
  const nav = document.getElementById('topnav'), right = document.getElementById('topbar-right'), bottom = document.getElementById('bottomnav');
  const ic = {
    home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 11l9-8 9 8v9a2 2 0 0 1-2 2h-4v-7H9v7H5a2 2 0 0 1-2-2z"/></svg>',
    flag: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 22V4a1 1 0 0 1 1-1h11l-1.5 4L18 11H5"/></svg>',
    chat: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1.1-4.4A8 8 0 1 1 21 12z"/></svg>',
    book: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 4h6a3 3 0 0 1 3 3v13a2 2 0 0 0-2-2H4z"/><path d="M20 4h-6a3 3 0 0 0-3 3v13a2 2 0 0 1 2-2h7z"/></svg>',
    user: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></svg>',
    cal: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/></svg>',
    desk: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/></svg>',
  };
  if (!me) {
    nav.innerHTML = `<a href="/about/">마챌 소개</a><a href="/how-it-works/">운영 방식</a><a href="/goals/">수익목표</a><a href="/papers/">프로젝트 페이퍼</a><a href="/guide/">가이드</a>`;
    right.innerHTML = `<a class="btn sm" href="#/login">로그인</a><a class="btn sm primary" href="/apply/">회원 신청</a>`;
    bottom.innerHTML = '';
  } else {
    nav.innerHTML = `<a href="#/dashboard">홈</a><a href="#/groups">그룹</a><a href="#/events">정기모임·일정</a><a href="#/community">커뮤니티</a><a href="#/papers">페이퍼</a>${me.role === 'staff' ? '<a href="/admin/">운영본부</a>' : ''}`;
    right.innerHTML = `<a class="bell" href="#/notifications" aria-label="알림">${'<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/></svg>'}${me.unread ? `<span class="dot">${me.unread > 9 ? '9+' : me.unread}</span>` : ''}</a><a class="avatar" href="#/me" title="${esc(me.nickname)}">${esc((me.nickname || '?').slice(0, 1))}</a>`;
    bottom.innerHTML = `<a href="#/dashboard">${ic.home}홈</a><a href="#/groups">${ic.flag}그룹</a><a href="#/events">${ic.cal}일정</a><a href="#/community">${ic.chat}커뮤니티</a>${me.role === 'staff' ? `<a href="/admin/">${ic.desk}운영</a>` : `<a href="#/me">${ic.user}나</a>`}`;
  }
  navActive();
}

// 이용 통계: 같은 화면을 다시 그리는 경우(저장 후 새로고침)는 한 번만 센다. 운영진과 운영본부 화면은 세지 않는다.
let lastTracked = null;
function trackView(path) {
  const t = window.machalTrack; if (!t) return;
  if (path.startsWith('/admin') || state.me?.role === 'staff') { t.leave(); lastTracked = null; return; }
  if (path === lastTracked) return;
  lastTracked = path;
  const title = (document.querySelector('#app h1, #app h2')?.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 80);
  t.view('/app' + path, 'app', title);
}

let renderSeq = 0;
async function route() {
  closeModal();
  const { path, query } = parseHash();
  const m = matchRoute(path);
  const root = document.getElementById('app');
  const seq = ++renderSeq;
  if (!m) { root.innerHTML = `<div class="wrap page"><div class="empty"><strong>페이지를 찾을 수 없습니다</strong><a href="#/">회원 홈으로</a> · <a href="/">마이챌린지 홈으로</a></div></div>`; return; }
  if (state.me === undefined) { root.innerHTML = `<div class="loading"><div class="spinner"></div>불러오는 중</div>`; await loadMe(); renderChrome(); }
  const me = state.me;
  if (m.auth === 'user' && !me) { sessionStorage.setItem('machal_after_login', location.hash); location.hash = '#/login'; return; }
  if (m.auth === 'staff' && (!me || me.role !== 'staff')) { toast('운영진만 들어갈 수 있는 화면입니다', true); location.hash = me ? '#/dashboard' : '#/login'; return; }
  if (m.auth === 'guest' && me) { location.hash = '#/dashboard'; return; }
  // 임시 비밀번호로 들어온 회원은 먼저 본인 비밀번호를 정한다
  if (me && me.must_set_password && path !== '/set-password' && m.auth !== 'any') { location.hash = '#/set-password'; return; }
  if (me && !me.must_set_password && path === '/set-password') { location.hash = '#/dashboard'; return; }
  if (me && !me.onboarded && path !== '/onboarding' && path !== '/set-password' && m.auth !== 'any') { location.hash = '#/onboarding'; return; }
  root.innerHTML = `<div class="loading"><div class="spinner"></div>불러오는 중</div>`;
  try {
    const out = await m.view({ params: m.params, query, me, path });
    if (seq !== renderSeq) return;
    // 화면마다 새 컨테이너에 그린다. 이전 화면의 클릭 처리기가 남아 겹치지 않게 하기 위함
    const view = document.createElement('div');
    view.className = 'view';
    if (typeof out === 'string') view.innerHTML = out;
    else view.innerHTML = out.html;
    root.replaceChildren(view);
    if (typeof out !== 'string' && out.mount) await out.mount(view);
    window.scrollTo({ top: 0 });
    navActive();
    trackView(path);
  } catch (e) {
    if (seq !== renderSeq) return;
    console.error(e);
    if (e.status === 401) { state.me = null; renderChrome(); sessionStorage.setItem('machal_after_login', location.hash); location.hash = '#/login'; return; }
    root.innerHTML = `<div class="wrap page"><div class="notice danger"><b>${e.status === 403 ? '권한이 없는 화면입니다' : '문제가 생겼습니다'}</b><br>${esc(e.message)}</div><p style="margin-top:12px"><a class="btn" href="#/dashboard">홈으로</a></p></div>`;
  }
}

export async function refreshMe() { await loadMe(); renderChrome(); }
state.refreshMe = refreshMe;

// 공지 띠 (운영본부 → 사이트 운영). 회원이 닫으면 문구가 바뀌기 전까지 다시 보이지 않는다.
async function showNotice() {
  let n; try { n = await api('/public/notice'); } catch { return; }
  const b = n && n.banner; if (!b) return;
  try { if (localStorage.getItem('machal_notice_closed') === String(b.v)) return; } catch {}
  const bar = document.createElement('div');
  bar.className = 'site-notice'; bar.setAttribute('role', 'status');
  const link = /^(#\/|\/|https:\/\/)/.test(b.link || '') ? b.link : '';
  bar.innerHTML = `<span>${esc(b.text)}</span>${link ? ` <a href="${esc(link)}">자세히</a>` : ''}<button type="button" class="site-notice-close" aria-label="공지 닫기">×</button>`;
  bar.querySelector('button').addEventListener('click', () => { bar.remove(); try { localStorage.setItem('machal_notice_closed', String(b.v)); } catch {} });
  document.body.prepend(bar);
}

window.addEventListener('hashchange', route);
window.addEventListener('load', async () => {
  // 초기 설정이 안 된 사이트면 /setup 으로
  try { const s = await api('/public/status'); if (s.setup_needed && location.hash !== '#/setup') { location.hash = '#/setup'; } } catch {}
  await loadMe(); renderChrome(); route(); showNotice();
});
