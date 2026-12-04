// 공개 사이트 동작 점검 (헤드리스 크롬): 가입 신청서 제출, 예전 해시 주소 이동, 로그인 표시 전환
// 사용: node tests/site-flow.js  (서버가 8788에 떠 있어야 함)
import { spawn } from 'node:child_process';
const BASE = 'http://localhost:8788';
const PORT = 9500 + Math.floor(Math.random() * 400);
const chrome = spawn('google-chrome', ['--headless=new', '--no-sandbox', '--disable-gpu', `--remote-debugging-port=${PORT}`, `--user-data-dir=/tmp/machal-flow-${process.pid}`, 'about:blank'], { stdio: 'ignore' });
let list; for (let i = 0; i < 30; i++) { try { list = await (await fetch(`http://localhost:${PORT}/json`)).json(); break; } catch { await new Promise(r => setTimeout(r, 200)); } }
const ws = new WebSocket(list.find(t => t.type === 'page').webSocketDebuggerUrl);
await new Promise(r => ws.onopen = r);
let id = 0; const pending = new Map();
ws.onmessage = ev => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
const send = (method, params = {}) => new Promise(res => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async expr => (await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true })).result?.result?.value;
const wait = ms => new Promise(r => setTimeout(r, ms));
const go = async url => { await send('Page.navigate', { url }); await wait(900); };
await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable');
const fails = []; const ok = (c, m) => { console.log(`${c ? '✔' : '✗'} ${m}`); if (!c) fails.push(m); };

// 1. 가입 신청서
const email = `flow${Date.now()}@test.kr`;
await go(BASE + '/apply/');
ok(await ev(`(() => { const f = document.querySelector('#apply-form'); return !f.hours_weekday && !f.experience && !f.why_group && !f.side_job_check && !f.can_attend && !f.give && !f.consent_public && !!f.age && !!f.region && !!f.strengths; })()`), '신청서 문항이 바뀌었다 (나이·활동 지역·장점 추가, 예전 문항 삭제)');
ok(await ev(`document.body.innerText.includes('기타 하고 싶은 말 또는 궁금한 점 (선택)') && document.body.innerText.includes('개인정보 수집·이용에 동의합니다. (필수)') && !document.body.innerText.includes('만 14세 이상이며') && !document.body.innerText.includes('만 14세 이상부터') && document.body.innerText.includes('회원 아이디') && !!document.querySelector('#apply-form [name=nickname]')`), '문구가 바뀌었다');
await ev(`(() => { const f = document.querySelector('#apply-form'); f.name.value = '흐름테스트'; f.email.value = '${email}'; f.nickname.value = '흐름' + Date.now().toString().slice(-6); f.age.value = '12'; f.password.value = 'password1'; f.password2.value = 'password1'; f.consent_terms.checked = true; f.region.value = '서울 마포구'; f.querySelector('[name=interests][value="S-02"]').checked = true; f.want_group.value = 'challenge'; f.project_idea.value = 'AI로 상세페이지 만들기'; f.strengths.value = '엑셀 정리를 잘합니다'; f.consent_privacy.checked = true; return true; })()`);
await ev(`document.querySelector('#apply-form button[type=submit]').click()`);
await wait(500);
ok(await ev(`document.querySelector('.form-msg').textContent.includes('만 14세 미만')`), '만 14세 미만이면 막는다');
await ev(`(() => { const f = document.querySelector('#apply-form'); f.age.value = '34'; const etc = f.querySelector('[name=interests][value=etc]'); etc.click(); return true; })()`);
ok(await ev(`!document.querySelector('[name=interest_other]').hidden`), '관심 분야 기타를 고르면 직접 입력칸이 보인다');
await ev(`document.querySelector('#apply-form button[type=submit]').click()`);
await wait(500);
ok(await ev(`document.querySelector('.form-msg').textContent.includes('기타 관심 분야')`), '기타를 고르고 비워 두면 막는다');
await ev(`(() => { document.querySelector('[name=interest_other]').value = '반려동물'; document.querySelector('#apply-form button[type=submit]').click(); })()`);
await wait(1200);
ok(await ev(`!document.querySelector('.apply-done').hidden`), '신청서 제출 후 완료 안내가 보인다');
const login = await fetch(BASE + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'admin@machal.kr', password: 'adminpass1' }) });
const token = login.headers.getSetCookie().find(c => c.startsWith('machal_session=')).match(/machal_session=([^;]+)/)[1];
const apps = await (await fetch(BASE + '/api/admin/applications?status=pending', { headers: { cookie: 'machal_session=' + token } })).json();
const app = apps.find(a => a.email === email);
ok(app && !app.legacy && !('password_hash' in app) && app.form.nickname && app.form.age === 34 && app.form.region === '서울 마포구' && app.form.interests === 'S-02,etc' && app.form.interest_other === '반려동물' && app.form.strengths && app.form.want_group === 'challenge' && app.form.project_idea, '운영 화면에서 신청서 내용(나이·지역·기타 관심 분야·장점)이 그대로 보인다');
ok(await ev(`!localStorage.getItem('machal_apply_draft') || !localStorage.getItem('machal_apply_draft').includes('password1')`), '비밀번호는 임시 저장하지 않는다');
const approved = await (await fetch(BASE + `/api/admin/applications/${app.id}`, { method: 'POST', headers: { 'content-type': 'application/json', cookie: 'machal_session=' + token }, body: JSON.stringify({ decision: 'approve' }) })).json();
ok(approved.mode === 'joined', '승인하면 바로 가입된다');
const lg = await fetch(BASE + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: 'password1' }) });
ok(lg.status === 200, '신청서에 정한 비밀번호로 바로 로그인된다');

// 2. 예전 해시 주소
await go(BASE + '/#/login');
ok((await ev('location.pathname + location.hash')) === '/app/#/login', '/#/login → /app/#/login 로 이동');

// 3. 로그인 상태 표시
await send('Network.setCookie', { name: 'machal_session', value: token, url: BASE, httpOnly: true });
await send('Network.setCookie', { name: 'machal_in', value: '1', url: BASE });
await go(BASE + '/about/');
ok(await ev(`!document.querySelector('.sh-cta .auth-member').hidden && document.querySelector('.sh-cta .auth-guest').hidden`), '로그인하면 머리글이 "내 대시보드"로 바뀐다');
await go(BASE + '/app/');
await wait(800);
ok((await ev('location.hash')) === '#/dashboard', '/app/ 첫 화면은 로그인 상태면 대시보드');

// 4. 홈 숫자, 등급 기준값 반영
await send('Network.clearBrowserCookies');
await go(BASE + '/');
ok(await ev(`!document.querySelector('[data-live=stats]').hidden && /\\d/.test(document.querySelector('[data-stat=members]').textContent)`), '홈의 실제 숫자 섹션이 채워진다(그룹 기록이 있을 때)');
ok(await ev(`(() => { const r = document.querySelector('[data-live=round]'); return !r.hidden && r.textContent.includes('모집 중'); })()`), '신규 회원 모집 중인 시즌이 있으면 홈에 안내가 뜬다');
ok(await ev(`(() => { const g = document.querySelector('[data-live=groups]'); return !!g && (g.hidden || g.querySelectorAll('.live-groups li').length >= 1); })()`), '모집 중인 그룹이 있으면 홈에 그룹 목록이 뜬다');
const rr = await fetch(BASE + '/rules/', { redirect: 'manual' });
ok(rr.status === 301 && rr.headers.get('location') === '/goals/', '예전 수익 배분 주소(/rules/)는 수익목표로 옮겨 간다');
await go(BASE + '/goals/');
ok(await ev(`document.querySelectorAll('.goal-steps li').length === 6 && document.body.innerText.includes('아직 정하지 않았습니다') && !document.body.innerText.includes('합의서')`), '수익목표 페이지: 여섯 단계, 수익 나눔은 추후 결정, 합의서 없음');
ok(await ev(`!!document.querySelector('.sh-nav a[href="/goals/"]')`), '머리글 메뉴에 수익목표가 있다');
await go(BASE + '/levels/');
const lvPts = String((await (await fetch(BASE + '/api/public/levels')).json()).rules.L2.points);
ok((await ev(`document.querySelector('[data-rule="L2.points"]').textContent`)) === lvPts, `등급 페이지가 운영본부 설정값(지금 ${lvPts}점)을 반영한다`);
await go(BASE + '/app/');
await wait(800);
ok((await ev('location.hash')) === '#/login', '/app/ 첫 화면은 비로그인 상태면 로그인');

// 이용 통계: 페이지 보기·캠페인·FAQ 펼침·버튼 클릭이 KPI에 잡힌다 (헤드리스 표시를 지운 브라우저 정보로)
await send('Network.clearBrowserCookies'); // 운영진으로 로그인한 방문은 세지 않으므로 로그아웃 상태로
await send('Network.setUserAgentOverride', { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36' });
await go('about:blank');
await send('Storage.clearDataForOrigin', { origin: BASE, storageTypes: 'local_storage' }); // 새 방문으로 시작
const camp = 'kpi' + Date.now().toString(36);
await go(BASE + `/faq/?utm_source=flowtest&utm_campaign=${camp}`);
await ev(`document.querySelector('details.faq-item summary').click()`);
await wait(300);
await ev(`document.querySelector('main a[href="/apply/"]').click()`);
await wait(1500);
const kget = async p => (await fetch(BASE + '/api' + p, { headers: { cookie: 'machal_session=' + token } })).json();
const kt = await kget('/admin/kpi/traffic?range=7');
ok(kt.campaigns.some(c => c.campaign === `flowtest / ${camp}`), '캠페인 링크로 들어온 방문이 잡힌다');
const kc = await kget('/admin/kpi/content?range=7');
ok(kc.faq.length >= 1 && kc.apply_from.some(r => r.path === '/faq/'), 'FAQ 펼침과 가입 신청 버튼 클릭이 잡힌다');
const faqRow = kc.site.find(r => r.path === '/faq/');
ok(faqRow && faqRow.avg_sec !== null && kc.site.some(r => r.path === '/apply/'), '링크로 넘어가면 앞 페이지의 머문 시간과 다음 페이지 보기가 기록된다');
const kin = await kget('/admin/kpi/summary?range=7');
await go(BASE + '/');
await wait(600);
const kin2 = await kget('/admin/kpi/summary?range=7');
ok(kin2.cards.find(c => c.key === 'views').value === kin.cards.find(c => c.key === 'views').value + 1, '페이지를 열면 바로 페이지뷰가 1 늘어난다');

// 비밀번호 없이 신청 → 승인(임시 비밀번호) → 처음 로그인하면 비밀번호 정하기 화면
{
  const em = `later${Date.now()}@test.kr`;
  await fetch(BASE + '/api/apply', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: '나중', email: em, nickname: '나중' + String(Date.now()).slice(-5), age: 30, consent_terms: true, consent_privacy: true }) });
  const adm = (await fetch(BASE + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'admin@machal.kr', password: 'adminpass1' }) })).headers.getSetCookie().find(c => c.startsWith('machal_session=')).match(/=([^;]+)/)[1];
  const pend = await (await fetch(BASE + '/api/admin/applications?status=pending', { headers: { cookie: 'machal_session=' + adm } })).json();
  const ap = pend.find(a => a.email === em);
  const r = await (await fetch(BASE + `/api/admin/applications/${ap.id}`, { method: 'POST', headers: { 'content-type': 'application/json', cookie: 'machal_session=' + adm }, body: JSON.stringify({ decision: 'approve' }) })).json();
  await go(BASE + '/app/#/login');
  await ev(`fetch('/api/auth/logout', { method: 'POST' })`);
  await ev(`fetch('/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: '${em}', password: '${r.temp_password}' }) }).then(r => r.status)`);
  await go(BASE + '/app/?fresh=1#/dashboard');
  await wait(1000);
  ok(await ev(`location.hash === '#/set-password' && document.body.innerText.includes('비밀번호 정하기')`), '임시 비밀번호로 들어오면 비밀번호 정하기 화면으로 간다');
  await ev(`(() => { const f = document.querySelector('[data-form=setpw]'); f.next.value = 'mynewpass1'; f.confirm.value = 'mynewpass1'; f.querySelector('button[type=submit]').click(); })()`);
  await wait(1200);
  ok(await ev(`location.hash === '#/onboarding'`), '비밀번호를 정하면 오리엔테이션으로 넘어간다');
  const relog = await fetch(BASE + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: em, password: 'mynewpass1' }) });
  ok(relog.status === 200, '직접 정한 비밀번호로 로그인된다');
  await ev(`fetch('/api/auth/logout', { method: 'POST' })`);
}

ws.close(); chrome.kill();
if (fails.length) { console.log(`\n실패 ${fails.length}건`); process.exit(1); }
console.log('\n공개 사이트 동작 점검 통과 ✔');
