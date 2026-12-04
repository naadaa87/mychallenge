// 마이챌린지 공개 사이트 스크립트 — 페이지는 이 스크립트 없이도 모두 읽힌다. 여기서는 편의 기능만 더한다.
(() => {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));

  // 예전 주소(https://.../#/dashboard)로 들어오면 회원 공간으로 보낸다
  if (location.hash.startsWith('#/') && !location.pathname.startsWith('/app/')) {
    location.replace('/app/' + location.hash);
    return;
  }

  // 로그인 상태면 머리글의 버튼을 '내 대시보드'로 바꾼다 (표시용 쿠키만 확인, API 호출 없음)
  if (/(?:^|;\s*)machal_in=1/.test(document.cookie)) {
    $$('.auth-guest').forEach(el => { el.hidden = true; });
    $$('.auth-member').forEach(el => { el.hidden = false; });
  }

  // 모바일 메뉴: 링크를 누르거나 Esc를 누르면 닫는다
  const mnav = $('.mnav');
  if (mnav) {
    mnav.addEventListener('click', e => { if (e.target.closest('a')) mnav.open = false; });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') mnav.open = false; });
  }

  // 작은 알림
  function toast(msg) {
    let t = $('.toast');
    if (!t) { t = document.createElement('div'); t.className = 'toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
    t.textContent = msg; t.classList.add('show');
    clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), 2600);
  }
  if (new URLSearchParams(location.search).get('withdrawn') === '1') toast('탈퇴가 처리됐습니다. 그동안 함께해 주셔서 고맙습니다.');

  // 링크 복사
  $$('[data-copy-link]').forEach(b => b.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(location.href.split('#')[0]); toast('링크를 복사했습니다'); }
    catch { toast('주소창의 링크를 복사해 주세요'); }
  }));

  const getJson = async path => { const r = await fetch('/api' + path, { credentials: 'same-origin' }); if (!r.ok) throw new Error(r.status); return r.json(); };
  const num = n => Number(n || 0).toLocaleString('ko-KR');

  const escH = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const stats = $('[data-live="stats"]') || $('[data-live="round"]') || $('[data-live="groups"]') ? getJson('/public/stats') : null;

  // 홈: 실제 숫자 (불러오지 못하면 섹션을 숨긴 채로 둔다)
  const statsSec = $('[data-live="stats"]');
  if (statsSec && stats) {
    stats.then(s => {
      const c = s.closed || {};
      // 그룹이나 공개 페이퍼가 하나라도 생기기 전에는 0만 늘어선 화면을 보여 주지 않는다
      if (!(s.active_challenges || s.papers || s.sessions_held || c.with_sales || c.without_sales || c.stopped)) return;
      for (const k of ['members', 'active_challenges', 'sessions_held', 'first_sales', 'papers']) { const el = $(`[data-stat="${k}"]`, statsSec); if (el) el.textContent = num(s[k]); }
      const total = (c.with_sales || 0) + (c.without_sales || 0) + (c.stopped || 0);
      const note = $('[data-stat="closed_note"]', statsSec);
      if (note) note.textContent = total ? `마무리한 그룹 ${num(total)}개 중 매출 기록 있음 ${num(c.with_sales)} · 매출 없이 마무리 ${num(c.without_sales)} · 중단 ${num(c.stopped)}` : '그룹들이 마무리되면 끝난 그룹의 결과도 여기에 함께 표시됩니다.';
      statsSec.hidden = false;
    }).catch(() => {});
  }

  // 모집 중인 시즌 안내 (홈·가입 신청)
  const roundEls = $$('[data-live="round"]');
  if (roundEls.length && stats) {
    stats.then(s => {
      const r = s.round; if (!r) return;
      const md = d => { const m = String(d || '').match(/^\d{4}-(\d{2})-(\d{2})/); return m ? `${Number(m[1])}월 ${Number(m[2])}일` : ''; };
      const text = `${r.name} 신규 회원 모집 중${r.recruit_until ? ` · ${md(r.recruit_until)} 마감` : ''}`;
      roundEls.forEach(el => { el.textContent = text; el.hidden = false; });
    }).catch(() => {});
  }

  // 지금 모집 중인 그룹 (홈·수익목표)
  const grpSec = $('[data-live="groups"]');
  if (grpSec && stats) {
    stats.then(s => {
      const list = s.recruiting || []; if (!list.length) return;
      $('.live-groups', grpSec).innerHTML = list.map(g => `<li><span class="lg-type ${g.type === 'study' ? 'is-study' : ''}">${escH(g.type_name)}</span><div><b>${escH(g.title)}</b><small>${escH(g.summary || '')}</small><small class="lg-meta">${g.schedule_text ? escH(g.schedule_text) + ' · ' : ''}${num(g.members)}/${num(g.capacity)}명</small></div></li>`).join('');
      grpSec.hidden = false;
    }).catch(() => {});
  }

  // 등급 페이지: 운영본부가 바꾼 기준값 반영
  const lvSec = $('[data-live="levels"]');
  if (lvSec) {
    getJson('/public/levels').then(s => {
      const L2 = s.rules && s.rules.L2;
      if (L2) for (const k of ['points', 'require_event', 'min_days']) { const el = $(`[data-rule="L2.${k}"]`, lvSec); if (el && L2[k] != null) el.textContent = L2[k]; }
      const tb = $('[data-live="points"]', lvSec);
      if (tb && s.points) {
        const rows = Object.values(s.points).sort((a, b) => b.points - a.points);
        tb.innerHTML = rows.map(v => `<tr><td>${String(v.label || '').replace(/[<>&]/g, '')}</td><td class="num">${Number(v.points)}</td><td class="num">${v.daily_cap ? Number(v.daily_cap) + '회' : '없음'}</td></tr>`).join('');
      }
    }).catch(() => {});
  }

  // 프로그램 페이지: 다가오는 일정
  const evSec = $('[data-live="events"]');
  if (evSec) {
    const LV = { L0: '게스트', L1: '챌린저', L2: '메이커', L3: '어치버', L4: '리더', L5: '마스터' };
    const MODE = { offline: '오프라인', online: '온라인', hybrid: '온·오프라인' };
    const fmt = s => { const d = new Date(String(s).replace(' ', 'T')); return isNaN(d) ? s : `${d.getMonth() + 1}월 ${d.getDate()}일 (${'일월화수목금토'[d.getDay()]}) ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
    getJson('/public/events').then(list => {
      if (!list.length) return;
      $('.event-list', evSec).innerHTML = list.map(e => `<li><span class="ev-type">${escH(e.type_name || e.type)}</span><div><b>${escH(e.title)}</b><small>${escH(fmt(e.starts_at))} · ${escH(MODE[e.mode] || '오프라인')}${e.location ? ' · ' + escH(e.location) : ''} · ${escH(LV[e.min_level] || '')}부터</small>${(e.topic_names || []).length ? `<small>${e.topic_names.map(escH).join(' · ')}</small>` : ''}</div></li>`).join('');
      evSec.hidden = false;
    }).catch(() => {});
  }

  // 공지 띠와 회원 신청 상태 (운영본부 → 사이트 운영에서 정한다)
  const notice = getJson('/public/notice').catch(() => null);
  notice.then(n => {
    const b = n && n.banner;
    if (!b || b.audience !== 'all') return;
    const key = 'machal_notice_closed';
    try { if (localStorage.getItem(key) === String(b.v)) return; } catch {}
    const bar = document.createElement('div');
    bar.className = 'site-notice'; bar.setAttribute('role', 'status');
    const safeLink = /^(\/|https:\/\/)/.test(b.link || '') ? b.link : '';
    bar.innerHTML = `<span>${escH(b.text)}</span>${safeLink ? ` <a href="${escH(safeLink)}">자세히</a>` : ''}<button type="button" class="site-notice-close" aria-label="공지 닫기">×</button>`;
    bar.querySelector('button').addEventListener('click', () => { bar.remove(); try { localStorage.setItem(key, String(b.v)); } catch {} });
    document.body.prepend(bar);
  });

  // 가입 신청서
  const form = $('#apply-form');
  if (form) {
    const msg = $('.form-msg', form);
    notice.then(n => {
      if (!n || n.applications.open) return;
      const box = document.createElement('div');
      box.className = 'apply-closed';
      box.innerHTML = `<b>지금은 회원 신청을 받지 않습니다</b><p>${escH(n.applications.message)}</p>`;
      form.before(box);
      form.querySelectorAll('input, textarea, select, button').forEach(el => { el.disabled = true; });
    });
    const KEY = 'machal_apply_draft';
    // 쓰다 만 내용은 이 브라우저에만 임시 저장한다
    try { const d = JSON.parse(localStorage.getItem(KEY) || 'null'); if (d) for (const [k, v] of Object.entries(d)) { const els = form.elements[k]; if (!els) continue; if (els.length && els[0] && els[0].type === 'checkbox') $$(`[name="${k}"]`, form).forEach(c => { c.checked = (v || []).includes(c.value); }); else if (els.type !== 'checkbox') els.value = v; } } catch {}
    // 관심 분야 '기타'를 고르면 직접 입력칸을 보여 준다
    const other = form.querySelector('[data-other]');
    const otherInput = other && form.elements[other.dataset.other];
    const syncOther = () => { if (!otherInput) return; otherInput.hidden = !other.checked; if (other.checked && document.activeElement === other) otherInput.focus(); };
    if (other) { other.addEventListener('change', syncOther); syncOther(); }
    const collect = () => {
      const o = {};
      for (const el of form.elements) {
        if (!el.name) continue;
        if (el.type === 'checkbox') { if (el.name === 'interests') { (o.interests = o.interests || []); if (el.checked) o.interests.push(el.value); } else o[el.name] = el.checked; }
        else o[el.name] = el.type === 'password' ? el.value : el.value.trim();
      }
      return o;
    };
    form.addEventListener('input', () => { try { const d = collect(); delete d.consent_privacy; delete d.consent_terms; delete d.password; delete d.password2; localStorage.setItem(KEY, JSON.stringify(d)); } catch {} });
    form.addEventListener('submit', async e => {
      e.preventDefault();
      msg.textContent = '';
      const d = collect();
      const bad = (text, name) => { msg.textContent = text; const el = name && form.elements[name]; if (el && el.focus) el.focus(); };
      if (!d.name) return bad('이름을 적어 주세요', 'name');
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(d.email || '')) return bad('이메일 형식을 확인해 주세요', 'email');
      const nick = (d.nickname || '').trim();
      if ([...nick].length < 2 || [...nick].length > 20) return bad('닉네임은 2~20자로 적어 주세요', 'nickname');
      if (/[@<>]/.test(nick)) return bad('닉네임에는 @, <, > 를 쓸 수 없습니다', 'nickname');
      const age = Number(d.age);
      if (!d.age || !Number.isInteger(age) || age < 1 || age > 120) return bad('나이를 숫자로 적어 주세요', 'age');
      if (age < 14) return bad('만 14세 미만은 회원 신청을 할 수 없습니다', 'age');
      if ((d.interests || []).includes('etc') && !d.interest_other) return bad('기타 관심 분야를 적어 주세요', 'interest_other');
      if (d.password && d.password.length < 8) return bad('비밀번호는 8자 이상으로 정해 주세요', 'password');
      if ((d.password || d.password2) && d.password !== d.password2) return bad('비밀번호 확인이 맞지 않습니다', 'password2');
      if (!d.consent_terms) return bad('이용약관에 동의해야 신청할 수 있습니다', 'consent_terms');
      if (!d.consent_privacy) return bad('개인정보 수집·이용에 동의해야 신청할 수 있습니다', 'consent_privacy');
      d.interests = (d.interests || []).join(',');
      const btn = $('button[type="submit"]', form); btn.disabled = true; const old = btn.textContent; btn.textContent = '보내는 중…';
      try {
        const r = await fetch('/api/apply', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(d) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error || '신청서를 보내지 못했습니다. 잠시 뒤 다시 시도해 주세요.');
        try { localStorage.removeItem(KEY); } catch {}
        try { window.machalTrack?.goal('apply', '가입 신청서 제출'); } catch {}
        form.hidden = true; $('.apply-steps').hidden = true;
        const done = $('.apply-done'); done.hidden = false; done.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } catch (err) { bad(err.message); }
      finally { btn.disabled = false; btn.textContent = old; }
    });
  }
})();
