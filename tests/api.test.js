// 전체 흐름 테스트: 초기 설정 → 가입 → 그룹리더 승인 → 그룹 → 모임·출석·경고 → 기록·성과 → 완주·페이퍼 → 정기모임 → 운영 콘솔 → KPI
import { makeDb, makeClient, eq, ok, expectOk, expectFail } from './harness.js';

const db = makeDb(process.env.MACHAL_DB || ':memory:');
const c = await makeClient(db);
const today = new Date().toISOString().slice(0, 10);

// 0. 초기 상태
eq((await c.get('/public/status')).data.setup_needed, true, 'setup needed');
await expectOk(c.post('/setup', { email: 'admin@machal.kr', password: 'adminpass1', name: '최시준', nickname: '운영본부' }, { as: 'admin' }), 'setup');
eq((await c.get('/public/status')).data.setup_needed, false);
await expectFail(c.post('/setup', { email: 'x@x.kr', password: 'password1', name: 'x' }, { as: 'x' }), 403, 'second setup blocked');
const admin = await expectOk(c.get('/me', { as: 'admin' }));
eq([admin.level, admin.role], ['L5', 'staff'], 'admin is L5 staff');

// 1. 가입 신청(비밀번호 포함) → 승인하면 바로 가입 → 로그인 → 온보딩
async function join(key, name, level) {
  const email = `${key}@test.kr`;
  await expectFail(c.post('/apply', { name, email, nickname: name, age: 30, interests: 'S-01' }), 400, 'apply needs privacy consent');
  await expectFail(c.post('/apply', { name, email, nickname: name, interests: 'S-01', password: 'password1', password2: 'password1', consent_terms: true, consent_privacy: true }), 400, 'apply needs age');
  await expectFail(c.post('/apply', { name, email, nickname: name, age: 30, password: 'short', password2: 'short', consent_terms: true, consent_privacy: true }), 400, 'apply needs 8+ char password');
  await expectFail(c.post('/apply', { name, email, nickname: name, age: 30, password: 'password1', password2: 'password2', consent_terms: true, consent_privacy: true }), 400, 'apply password confirm');
  await expectFail(c.post('/apply', { name, email, nickname: name, age: 30, password: 'password1', password2: 'password1', consent_privacy: true }), 400, 'apply needs terms consent');
  await expectFail(c.post('/apply', { name, email, nickname: name, age: 13, password: 'password1', password2: 'password1', consent_terms: true, consent_privacy: true }), 400, 'apply under 14 refused');
  await expectOk(c.post('/apply', { name, email, nickname: name, age: 30, region: '서울', interests: 'S-01,S-02,etc', interest_other: '반려동물', strengths: '정리', password: 'password1', password2: 'password1', consent_terms: true, consent_privacy: true, experience: '예전 문항은 저장 안 함' }), 'apply ' + key);
  await expectFail(c.post('/apply', { name, email, nickname: name, age: 30, password: 'password1', password2: 'password1', consent_terms: true, consent_privacy: true }), 400, 'duplicate application');
  const apps = await expectOk(c.get('/admin/applications?status=pending', { as: 'admin' }));
  const app = apps.find(a => a.email === email);
  ok(app.form.age === 30 && app.form.region === '서울' && app.form.interest_other === '반려동물' && !('experience' in app.form) && !('consent_public' in app.form), 'new application fields stored, old ones dropped');
  ok(!('password_hash' in app) && !app.legacy && !JSON.stringify(app).includes('password'), 'password never sent to admin screen');
  // 승인 전에는 로그인할 수 없고, 비밀번호가 맞으면 심사 중이라고 알려 준다
  const early = await c.post('/auth/login', { email, password: 'password1' }, { as: key });
  ok(early.status === 401 && /확인하고 있습니다/.test(early.data.error), 'pending applicant told application is under review');
  const wrongPw = await c.post('/auth/login', { email, password: 'nope12345' }, { as: key });
  ok(wrongPw.status === 401 && !/확인하고 있습니다/.test(wrongPw.data.error), 'wrong password reveals nothing');
  db.db.prepare('DELETE FROM login_attempts').run();
  const dec = await expectOk(c.post(`/admin/applications/${app.id}`, { decision: 'approve' }, { as: 'admin' }));
  ok(dec.mode === 'joined' && dec.user_id && dec.nickname === name && dec.email === email && !dec.invite_code, 'approve creates the account at once');
  ok(dec.chat && dec.chat.url.startsWith('https://'), 'approve returns group chat link for the welcome message');
  await expectFail(c.post(`/admin/applications/${app.id}`, { decision: 'approve' }, { as: 'admin' }), 400, 'approve twice blocked');
  const row = db.db.prepare('SELECT status, password_hash FROM applications WHERE id = ?').get(app.id);
  ok(row.status === 'joined' && row.password_hash === null, 'application password cleared after approval');
  eq(db.db.prepare("SELECT kind FROM consents WHERE subject_type = 'user' AND subject_id = ? ORDER BY kind").all(dec.user_id).map(r => r.kind), ['privacy', 'terms'], 'consents carried to member');
  await expectOk(c.post('/auth/login', { email, password: 'password1' }, { as: key }), 'login after approval ' + key);
  let me = await expectOk(c.get('/me', { as: key }));
  eq(me.nickname, name, 'nickname set');
  ok(me.interests === 'S-01,S-02', 'etc interest not copied to profile');
  eq([me.level, me.onboarded], ['L0', 0], 'new member L0');
  await expectFail(c.get('/groups', { as: key }), 403, 'L0 cannot see groups');
  await expectFail(c.post('/me/onboarding', { agree: true, quiz: { q1: 'a', q2: 'a', q3: 'b' } }, { as: key }), 400, 'wrong quiz');
  await expectOk(c.post('/me/onboarding', { agree: true, quiz: { q1: 'b', q2: 'a', q3: 'b' } }, { as: key }), 'onboarding');
  me = await expectOk(c.get('/me', { as: key }));
  eq(me.level, 'L1', 'onboarded → L1');
  if (level && level !== 'L1') {
    await expectOk(c.post(`/admin/users/${me.id}`, { level, reason: '테스트 등급 조정' }, { as: 'admin' }));
    me = await expectOk(c.get('/me', { as: key }));
    eq(me.level, level);
  }
  return me;
}
const A = await join('a', '리더A', 'L4');
const B = await join('b', '메이커B', 'L2');
const C = await join('c', '메이커C', 'L2');
const D = await join('d', '메이커D', 'L2');
const E = await join('e', '챌린저E', 'L1');
const F = await join('f', '어치버F', 'L3');
console.log('가입·온보딩 ok');

// 로그인/로그아웃
await expectFail(c.post('/auth/login', { email: 'a@test.kr', password: 'wrong' }, { as: 'tmp' }), 401);
await expectOk(c.post('/auth/login', { email: 'a@test.kr', password: 'password1' }, { as: 'tmp' }));
await expectOk(c.post('/auth/logout', {}, { as: 'tmp' }));
await expectFail(c.get('/me', { as: 'tmp' }), 401, 'logged out');

// 한국 시각 문자열 (분 단위로 앞뒤로 옮김)
const kstAt = min => new Date(Date.now() + 9 * 3600e3 + min * 60e3).toISOString().slice(0, 16);
const DAY = 24 * 60;

// 2. 모집 시즌 + 그룹리더 신청·승인
const round = await expectOk(c.post('/admin/rounds', { name: '2026 겨울 시즌', start_date: today, end_date: '2027-02-01', status: 'open' }, { as: 'admin' }));
await expectFail(c.post('/groups', { type: 'challenge', title: 'x', field_code: 'S-01', summary: 'x' }, { as: 'b' }), 403, 'not approved leader cannot create');
await expectFail(c.post('/me/leader', { kind: 'challenge', topic: '', plan: 'x' }, { as: 'a' }), 400, 'leader application needs topic');
const la = await expectOk(c.post('/me/leader', { kind: 'challenge', topic: '동네 가게 인스타 운영 대행', plan: '주 1회 온라인 모임, 8주 안에 첫 고객 1곳', experience: '마케팅 3년', time: '주 6시간', field_code: 'S-04' }, { as: 'a' }));
await expectFail(c.post('/me/leader', { kind: 'study', topic: 'x', plan: 'y' }, { as: 'a' }), 400, 'duplicate pending application');
eq((await expectOk(c.get('/me/leader', { as: 'a' }))).application.status, 'pending');
const ql = await expectOk(c.get('/admin/leaders', { as: 'admin' }));
ok(ql.applications.length === 1 && ql.applications[0].form.topic === '동네 가게 인스타 운영 대행', 'leader queue');
await expectFail(c.post(`/admin/leader-applications/${la.id}`, { decision: 'reject' }, { as: 'admin' }), 400, 'reject needs note');
await expectFail(c.post(`/admin/leader-applications/${la.id}`, { decision: 'approve' }, { as: 'b' }), 403, 'member cannot approve');
await expectOk(c.post(`/admin/leader-applications/${la.id}`, { decision: 'approve', note: '첫 그룹 응원합니다' }, { as: 'admin' }));
await expectFail(c.post(`/admin/leader-applications/${la.id}`, { decision: 'approve' }, { as: 'admin' }), 400, 'already decided');
eq((await expectOk(c.get('/me', { as: 'a' }))).can_lead, true, 'A can lead');
await expectOk(c.post(`/admin/users/${C.id}/leader`, { on: true, reason: '정기모임 발제 3회' }, { as: 'admin' }), 'grant leader directly');
console.log('그룹리더 승인 ok');

// 3. 그룹 만들기 · 참여
const policy = { min_rate: 70, late_minutes: 10, late_per_absence: 2, warn_absences: 2, warn_on_low_rate: true, rate_after: 2, kick_warnings: 2, auto_remove: false, excuse: true, excuse_limit: 1, checkin_before: 30 };
await expectFail(c.post('/groups', { type: 'challenge', title: '', field_code: 'S-04', summary: 'x' }, { as: 'a' }), 400, 'title required');
await expectFail(c.post('/groups', { type: 'party', title: 'x', field_code: 'S-04', summary: 'x' }, { as: 'a' }), 400, 'bad type');
await expectFail(c.post('/groups', { type: 'challenge', title: 'x', field_code: 'S-04', summary: 'x', chat_url: 'kakao' }, { as: 'a' }), 400, 'chat url must be link');
const g1 = await expectOk(c.post('/groups', {
  type: 'challenge', title: '동네 가게 인스타 운영 대행', field_code: 'S-04', summary: '동네 가게 3곳의 인스타를 대신 운영해 보고 첫 고객을 만든다',
  description: '매주 화요일 21시 온라인으로 모여 진행을 공유합니다.', goal_text: '8주 안에 유료 고객 1곳, 매출 30만 원', goal_metric: 'revenue', goal_target: 300000,
  start_date: today, end_date: '2027-01-20', schedule_text: '매주 화 21시 온라인', capacity: 5, join_mode: 'approval', chat_url: 'https://open.kakao.com/o/test', policy,
  milestones: [{ title: '가게 사장님 5명 인터뷰', due_date: today }, { title: '첫 제안서 발송' }],
}, { as: 'a' }));
const g2 = await expectOk(c.post('/groups', { type: 'study', title: 'AI 자동화 스터디', field_code: 'S-06', summary: '업무 자동화 도구를 하나씩 써 보고 정리한다', join_mode: 'open', capacity: 6,
  policy: { warn_absences: 1, kick_warnings: 1, auto_remove: true, min_rate: 0 } }, { as: 'a' }));
await expectFail(c.post('/groups', { type: 'study', title: '세 번째', field_code: 'S-01', summary: 'x' }, { as: 'a' }), 400, 'leader max groups');
const list = await expectOk(c.get('/groups', { as: 'e' }));
ok(list.length === 2 && list.find(x => x.id === g1.id).type_name === '도전그룹' && list.find(x => x.id === g2.id).type_name === '학습그룹', 'group list');
eq((await expectOk(c.get('/groups?type=study', { as: 'e' }))).length, 1, 'type filter');
const g1v = await expectOk(c.get(`/groups/${g1.id}`, { as: 'e' }));
ok(g1v.group.chat_url === null && g1v.join.can && g1v.join.mode === 'approval' && g1v.milestones.length === 2 && g1v.goal.target === 300000 && g1v.group.policy.min_rate === 70, 'outsider view hides chat link');
for (const k of ['b', 'd', 'e', 'f']) eq((await expectOk(c.post(`/groups/${g1.id}/join`, { note: '함께하고 싶습니다' }, { as: k }))).status, 'applied', 'apply ' + k);
await expectFail(c.post(`/groups/${g1.id}/join`, {}, { as: 'b' }), 400, 'already applied');
await expectFail(c.post(`/groups/${g1.id}/members/${B.id}`, { action: 'approve' }, { as: 'd' }), 403, 'applicant cannot approve');
const apView = await expectOk(c.get(`/groups/${g1.id}`, { as: 'a' }));
eq(apView.applicants.length, 4, 'leader sees applicants');
for (const u of [B, D, E, F]) await expectOk(c.post(`/groups/${g1.id}/members/${u.id}`, { action: 'approve' }, { as: 'a' }));
eq((await c.post(`/groups/${g1.id}/join`, {}, { as: 'c' })).status, 400, 'group full (capacity 5)');
eq((await expectOk(c.post(`/groups/${g2.id}/join`, {}, { as: 'c' }))).status, 'active', 'open group joins directly');
await expectOk(c.post(`/groups/${g1.id}/leave`, { note: '회사 일이 바빠졌습니다' }, { as: 'f' }));
await expectFail(c.post(`/groups/${g1.id}/leave`, {}, { as: 'a' }), 400, 'leader cannot leave');
await expectOk(c.post(`/groups/${g1.id}/members/${B.id}`, { action: 'role', role: 'sub' }, { as: 'a' }));
await expectFail(c.post(`/groups/${g1.id}/members/${D.id}`, { action: 'role', role: 'sub' }, { as: 'b' }), 403, 'sub cannot change roles');
await expectOk(c.post(`/groups/${g1.id}/stage`, { stage: 'active' }, { as: 'a' }));
await expectFail(c.post(`/groups/${g1.id}/stage`, { stage: 'stopped' }, { as: 'a' }), 403, 'leader cannot stop');
const g1m = await expectOk(c.get(`/groups/${g1.id}`, { as: 'd' }));
ok(g1m.group.chat_url && g1m.me.is_member && !g1m.me.is_manager && g1m.members.length === 4, 'member view');
// 과거 모임 출석을 시험하려고 가입 시각을 앞당긴다
db.db.exec(`UPDATE group_members SET joined_at = datetime('now','-10 days') WHERE challenge_id IN (${g1.id}, ${g2.id})`);
console.log('그룹 만들기·참여 ok');

// 4. 모임 일정 · 출석 · 경고 · 퇴출
await expectFail(c.post(`/groups/${g1.id}/sessions`, { title: '주간 모임', starts_at: kstAt(60) }, { as: 'd' }), 403, 'member cannot add session');
await expectFail(c.post(`/groups/${g1.id}/sessions`, { title: '주간 모임', starts_at: '내일 9시' }, { as: 'a' }), 400, 'bad datetime');
const past = await expectOk(c.post(`/groups/${g1.id}/sessions`, { title: '주간 모임', starts_at: kstAt(-6 * DAY), mode: 'online', place: 'https://meet.example.com/x', agenda: '이번 주 진행 공유', repeat_weeks: 0 }, { as: 'b' }));
const s = [past.ids[0]];
for (const d of [5, 4, 3]) s.push((await expectOk(c.post(`/groups/${g1.id}/sessions`, { title: '주간 모임', starts_at: kstAt(-d * DAY), mode: 'offline', place: '성수 카페' }, { as: 'a' }))).ids[0]);
const fut = await expectOk(c.post(`/groups/${g1.id}/sessions`, { title: '정기 점검', starts_at: kstAt(3 * DAY), repeat_weeks: 1 }, { as: 'a' }));
eq(fut.ids.length, 2, 'repeat weekly creates 2');
ok((await expectOk(c.get('/me/notifications', { as: 'd' }))).some(n => n.title.includes('모임 일정')), 'members notified of sessions');
// 참석 예정·불참 알림
await expectFail(c.post(`/groups/${g1.id}/sessions/${fut.ids[0]}/rsvp`, { rsvp: 'no' }, { as: 'd' }), 400, 'absence needs reason');
eq((await expectOk(c.post(`/groups/${g1.id}/sessions/${fut.ids[0]}/rsvp`, { rsvp: 'no', note: '출장' }, { as: 'd' }))).excuse, true, 'early notice can be excused');
await expectOk(c.post(`/groups/${g1.id}/sessions/${fut.ids[0]}/rsvp`, { rsvp: 'yes' }, { as: 'e' }));
await expectFail(c.post(`/groups/${g1.id}/sessions/${fut.ids[1]}/open`, {}, { as: 'a' }), 400, 'cannot open far-future session');
await expectFail(c.post(`/groups/${g1.id}/sessions/${fut.ids[0]}/close`, {}, { as: 'a' }), 400, 'cannot close before start');
// 1회차: B 코드 입력(지각), E 공결(리더 표시), D 미표시 → 결석
await expectFail(c.post(`/groups/${g1.id}/sessions/${s[0]}/checkin`, { code: '0000' }, { as: 'b' }), 400, 'not open yet');
const op = await expectOk(c.post(`/groups/${g1.id}/sessions/${s[0]}/open`, {}, { as: 'a' }));
ok(/^\d{4}$/.test(op.code), 'attendance code');
await expectFail(c.post(`/groups/${g1.id}/sessions/${s[0]}/checkin`, { code: op.code === '0000' ? '1111' : '0000' }, { as: 'b' }), 400, 'wrong code');
eq((await expectOk(c.post(`/groups/${g1.id}/sessions/${s[0]}/checkin`, { code: op.code }, { as: 'b' }))).status, 'late', 'late after 10 minutes');
eq((await expectOk(c.post(`/groups/${g1.id}/sessions/${s[0]}/checkin`, { code: op.code }, { as: 'b' }))).already, true, 'checkin idempotent');
await expectFail(c.post(`/groups/${g1.id}/sessions/${s[0]}/mark`, { user_id: E.id, status: 'excused' }, { as: 'd' }), 403, 'member cannot mark');
await expectOk(c.post(`/groups/${g1.id}/sessions/${s[0]}/mark`, { user_id: E.id, status: 'excused' }, { as: 'a' }));
await expectFail(c.post(`/groups/${g1.id}/sessions/${s[0]}/mark`, { user_id: E.id, status: 'sleep' }, { as: 'a' }), 400, 'bad status');
const c1 = await expectOk(c.post(`/groups/${g1.id}/sessions/${s[0]}/close`, {}, { as: 'b' }));
eq(c1.warned.length, 0, 'no warning yet');
await expectFail(c.post(`/groups/${g1.id}/sessions/${s[0]}/close`, {}, { as: 'a' }), 400, 'already closed');
eq(db.db.prepare('SELECT status FROM session_attendance WHERE session_id = ? AND user_id = ?').get(s[0], D.id).status, 'absent', 'unmarked → absent');
// 2회차: B 지각, E 출석, D 결석 → D 연속 결석 2회 + 출석률 미달 경고, B는 지각 2회 = 결석 1회로 출석률 50% 경고
await expectOk(c.post(`/groups/${g1.id}/sessions/${s[1]}/open`, {}, { as: 'a' }));
const code2 = db.db.prepare('SELECT code FROM group_sessions WHERE id = ?').get(s[1]).code;
await expectOk(c.post(`/groups/${g1.id}/sessions/${s[1]}/checkin`, { code: code2 }, { as: 'b' }));
await expectOk(c.post(`/groups/${g1.id}/sessions/${s[1]}/mark`, { user_id: E.id, status: 'present' }, { as: 'a' }));
const c2 = await expectOk(c.post(`/groups/${g1.id}/sessions/${s[1]}/close`, {}, { as: 'a' }));
ok(c2.warned.some(w => w.user_id === D.id) && c2.warned.some(w => w.user_id === B.id) && c2.kick.length === 0, 'warnings on 2nd session');
ok(db.db.prepare('SELECT reason FROM group_warnings WHERE user_id = ? AND challenge_id = ?').get(D.id, g1.id).reason.includes('연속 결석 2회'), 'streak reason');
ok((await expectOk(c.get('/me/notifications', { as: 'd' }))).some(n => n.title.includes('출석 경고 1회')), 'warning notified');
// 3회차: D 결석(연속 3회 → 새 경고 없음), E 출석
await expectOk(c.post(`/groups/${g1.id}/sessions/${s[2]}/open`, {}, { as: 'a' }));
await expectOk(c.post(`/groups/${g1.id}/sessions/${s[2]}/mark`, { user_id: E.id, status: 'present' }, { as: 'a' }));
await expectOk(c.post(`/groups/${g1.id}/sessions/${s[2]}/mark`, { user_id: B.id, status: 'late' }, { as: 'a' }));
eq((await expectOk(c.post(`/groups/${g1.id}/sessions/${s[2]}/close`, {}, { as: 'a' }))).warned.length, 0, 'no repeated warning');
// 4회차: D 연속 4회 → 경고 2회 → 퇴출 대상 (자동 퇴출 꺼짐)
await expectOk(c.post(`/groups/${g1.id}/sessions/${s[3]}/open`, {}, { as: 'a' }));
await expectOk(c.post(`/groups/${g1.id}/sessions/${s[3]}/mark`, { user_id: E.id, status: 'present' }, { as: 'a' }));
await expectOk(c.post(`/groups/${g1.id}/sessions/${s[3]}/mark`, { user_id: B.id, status: 'late' }, { as: 'a' }));
const c4 = await expectOk(c.post(`/groups/${g1.id}/sessions/${s[3]}/close`, {}, { as: 'a' }));
ok(c4.kick.length === 1 && c4.kick[0].user_id === D.id && !c4.kick[0].removed, 'kick candidate');
ok((await expectOk(c.get('/me/notifications', { as: 'a' }))).some(n => n.title.includes('퇴출 기준')), 'leader told about kick candidate');
const lv = await expectOk(c.get(`/groups/${g1.id}`, { as: 'a' }));
const dm = lv.members.find(m => m.user_id === D.id), bm = lv.members.find(m => m.user_id === B.id), em = lv.members.find(m => m.user_id === E.id);
ok(dm.attendance.streak === 4 && dm.attendance.rate === 0 && dm.warnings === 2, 'D stats');
ok(bm.attendance.late === 4 && bm.attendance.late_as_absence === 2 && bm.attendance.rate === 50 && bm.warnings === 1, 'B late conversion');
ok(em.attendance.excused === 1 && em.attendance.rate === 100, 'E excused not counted');
ok(lv.kick_candidates.length === 1 && lv.matrix.sessions.length === 4 && lv.matrix.cells.length >= 12, 'leader matrix');
eq(db.db.prepare("SELECT COUNT(*) AS c FROM points_ledger WHERE user_id = ? AND action = 'group_attend'").get(E.id).c, 2, 'attendance points (daily cap 2)');
// 경고 취소 · 퇴출 · 이의 신청
const bw = lv.warnings.find(w => w.user_id === B.id);
await expectOk(c.post(`/groups/${g1.id}/members/${B.id}`, { action: 'clear_warning', warning_id: bw.id }, { as: 'a' }));
await expectFail(c.post(`/groups/${g1.id}/members/${E.id}`, { action: 'warn' }, { as: 'a' }), 400, 'manual warning needs reason');
await expectOk(c.post(`/groups/${g1.id}/members/${E.id}`, { action: 'warn', reason: '자료 공유 약속을 두 번 지키지 않음' }, { as: 'b' }));
await expectFail(c.post(`/groups/${g1.id}/members/${D.id}`, { action: 'remove' }, { as: 'a' }), 400, 'remove needs reason');
await expectFail(c.post(`/groups/${g1.id}/members/${D.id}`, { action: 'remove', reason: 'x' }, { as: 'b' }), 403, 'sub cannot remove');
await expectFail(c.post(`/groups/${g1.id}/appeal`, { note: 'x' }, { as: 'd' }), 400, 'appeal only after removal');
await expectOk(c.post(`/groups/${g1.id}/members/${D.id}`, { action: 'remove', reason: '출석 경고 2회 (연속 결석 4회)' }, { as: 'a' }));
eq(db.db.prepare('SELECT status, leave_type FROM group_members WHERE challenge_id = ? AND user_id = ?').get(g1.id, D.id), { status: 'removed', leave_type: 'leader' }, 'D removed');
await expectFail(c.post(`/groups/${g1.id}/logs`, { body: 'x' }, { as: 'd' }), 403, 'removed member cannot write');
await expectOk(c.post(`/groups/${g1.id}/appeal`, { note: '출장 일정이 겹쳤는데 미리 말씀드리지 못했습니다' }, { as: 'd' }));
await expectFail(c.post(`/groups/${g1.id}/appeal`, { note: '다시' }, { as: 'd' }), 400, 'duplicate appeal');
// 학습그룹: 결석 1회 경고 1회 → 자동 퇴출
const gs = await expectOk(c.post(`/groups/${g2.id}/sessions`, { title: '도구 실습', starts_at: kstAt(-2 * DAY) }, { as: 'a' }));
await expectOk(c.post(`/groups/${g2.id}/sessions/${gs.ids[0]}/open`, {}, { as: 'a' }));
const ac = await expectOk(c.post(`/groups/${g2.id}/sessions/${gs.ids[0]}/close`, {}, { as: 'a' }));
ok(ac.kick.length === 1 && ac.kick[0].removed && ac.kick[0].user_id === C.id, 'auto removal');
eq(db.db.prepare('SELECT leave_type FROM group_members WHERE challenge_id = ? AND user_id = ?').get(g2.id, C.id).leave_type, 'attendance');
const rj = await expectOk(c.post(`/groups/${g2.id}/join`, { note: '다시 열심히 하겠습니다' }, { as: 'c' }));
eq(rj.status, 'applied', 'removed member re-joins via approval even in open group');
await expectOk(c.post(`/groups/${g2.id}/members/${C.id}`, { action: 'approve' }, { as: 'a' }));
// 열어 두고 잊은 출석은 끝난 뒤 12시간이 지나면 자동 마감
const old = await expectOk(c.post(`/groups/${g2.id}/sessions`, { title: '저녁 실습', starts_at: kstAt(-20 * 60), duration_min: 60 }, { as: 'a' }));
await expectOk(c.post(`/groups/${g2.id}/sessions/${old.ids[0]}/open`, {}, { as: 'a' }));
await expectOk(c.get(`/groups/${g2.id}`, { as: 'a' }));
eq(db.db.prepare('SELECT status FROM group_sessions WHERE id = ?').get(old.ids[0]).status, 'closed', 'auto closed');
console.log('모임·출석·경고·퇴출 ok');

// 5. 도전 기록 · 공지 · 공유 · 마일스톤 · 성과
await expectFail(c.post(`/groups/${g1.id}/logs`, { kind: 'notice', body: '공지' }, { as: 'e' }), 403, 'notice by managers only');
const nt = await expectOk(c.post(`/groups/${g1.id}/logs`, { kind: 'notice', body: '다음 주는 오프라인으로 모입니다', pinned: true }, { as: 'a' }));
const lg = await expectOk(c.post(`/groups/${g1.id}/logs`, { kind: 'progress', body: '사장님 3분 인터뷰 완료\n세 분 모두 사진 촬영을 가장 귀찮아하셨어요', link: 'https://example.com/note', share: true }, { as: 'e' }));
ok(lg.post_id, 'shared to community');
await expectFail(c.post(`/groups/${g1.id}/logs`, { body: 'x', link: 'ftp://x' }, { as: 'e' }), 400, 'link must be http');
const lg2 = await expectOk(c.post(`/groups/${g1.id}/logs`, { kind: 'study', body: '인스타 릴스 편집 도구 비교 정리' }, { as: 'b' }));
const gp = await expectOk(c.get(`/posts?board=group`, { as: 'f' }));
ok(gp.some(p => p.id === lg.post_id && p.group_title === '동네 가게 인스타 운영 대행'), 'group board post');
eq((await expectOk(c.post(`/groups/${g1.id}/logs/${lg.id}`, { action: 'cheer' }, { as: 'c' }))).on, true, 'cheer from another group');
const outside = await expectOk(c.get(`/groups/${g1.id}`, { as: 'c' }));
ok(outside.logs.every(l => l.post_id || l.kind === 'notice') && outside.logs.some(l => l.id === lg.id) && !outside.logs.some(l => l.id === lg2.id), 'non-member sees shared logs only');
ok(!outside.members[0].attendance && !outside.sessions.some(x => x.place), 'non-member sees no attendance or meeting place');
ok((await expectOk(c.get(`/groups/${g1.id}`, { as: 'f' }))).logs.some(l => l.id === lg2.id), 'L3 sees all group logs');
await expectFail(c.post(`/groups/${g1.id}/logs/${lg2.id}`, { action: 'share' }, { as: 'e' }), 403, 'only author shares');
await expectOk(c.post(`/groups/${g1.id}/logs/${lg2.id}`, { action: 'delete' }, { as: 'a' }), 'leader deletes log');
const ms = (await expectOk(c.get(`/groups/${g1.id}`, { as: 'a' }))).milestones;
await expectOk(c.post(`/groups/${g1.id}/milestones/${ms[0].id}`, { action: 'done', evidence: '인터뷰 메모 링크' }, { as: 'b' }));
await expectOk(c.post(`/groups/${g1.id}/milestones`, { title: '첫 유료 계약', due_date: '2027-01-10' }, { as: 'a' }));
await expectFail(c.post(`/groups/${g1.id}/results`, { metric: 'revenue', value: 0 }, { as: 'e' }), 400, 'result value > 0');
await expectFail(c.post(`/groups/${g1.id}/results`, { metric: 'revenue', value: 1000, happened_on: '2099-01-01' }, { as: 'e' }), 400, 'future date');
await expectFail(c.post(`/groups/${g1.id}/results`, { metric: 'custom', value: 3 }, { as: 'e' }), 400, 'custom needs label');
const rs = await expectOk(c.post(`/groups/${g1.id}/results`, { metric: 'revenue', value: 120000, label: '꽃집 한 달 운영 대행', evidence: 'https://example.com/receipt', share: true }, { as: 'e' }));
await expectOk(c.post(`/groups/${g1.id}/results`, { metric: 'customers', value: 1, label: '꽃집' }, { as: 'b' }));
const gr = await expectOk(c.get(`/groups/${g1.id}`, { as: 'e' }));
ok(gr.goal.value === 120000 && Math.abs(gr.goal.ratio - 0.4) < 1e-9 && gr.result_totals.length === 2, 'goal progress');
ok((await expectOk(c.get('/admin/results', { as: 'admin' }))).some(r => r.id === rs.id), 'revenue waits for check');
await expectFail(c.post(`/groups/${g1.id}/results/${rs.id}`, { action: 'verify' }, { as: 'a' }), 403, 'leader cannot verify');
const vr = await expectOk(c.post(`/groups/${g1.id}/results/${rs.id}`, { action: 'verify' }, { as: 'admin' }));
eq(vr.granted.sort(), [A.id, B.id, E.id].sort(), 'first sale badges to active members');
await expectFail(c.post(`/groups/${g1.id}/results/${rs.id}`, { action: 'delete' }, { as: 'e' }), 400, 'verified result locked');
ok((await c.get('/public/stats')).data.first_sales === 3, 'public first sales');
ok((await expectOk(c.get('/groups', { as: 'f' }))).find(x => x.id === g1.id).goal_value === 120000, 'list goal value');
console.log('기록·공유·성과 ok');

// 6. 그룹 종료 · 완주 · 프로젝트 페이퍼
const done = await expectOk(c.post(`/groups/${g1.id}/stage`, { stage: 'closed' }, { as: 'a' }));
const byId = Object.fromEntries(done.completion.map(x => [x.user_id, x]));
ok(byId[A.id].completed && byId[E.id].completed && !byId[B.id].completed, 'completion by attendance rule');
eq(db.db.prepare("SELECT COUNT(*) AS c FROM badges WHERE user_id = ? AND code IN ('completion','leader_completion')").get(A.id).c, 2, 'leader gets both badges');
eq(db.db.prepare("SELECT COUNT(*) AS c FROM group_sessions WHERE challenge_id = ? AND status = 'cancelled'").get(g1.id).c, 2, 'future sessions cancelled on close');
await expectFail(c.post(`/groups/${g1.id}/stage`, { stage: 'active' }, { as: 'a' }), 400, 'leader cannot reopen');
const pf = await expectOk(c.get(`/groups/${g1.id}/paper/prefill`, { as: 'a' }));
ok(pf.revenue_external === 120000 && pf.sessions === 4 && pf.customers_count === 1 && pf.milestones.length === 1, 'paper prefill');
await expectFail(c.post(`/groups/${g1.id}/paper`, { form: {} }, { as: 'e' }), 403, 'paper by leader');
const pp = await expectOk(c.post(`/groups/${g1.id}/paper`, { form: { pain: '가게 사장님들이 SNS 사진 찍을 시간이 없다', product: '월 4회 촬영과 게시 대행', revenue_external: 120000, customers: 1, hours: 60, state: 'ongoing', good: ['인터뷰를 먼저 했다'], bad: ['가격을 늦게 정했다'] }, publish_scope: 'public', submit: true }, { as: 'a' }));
await expectOk(c.post(`/admin/papers/${pp.id}/review`, { decision: 'approve', note: '좋습니다' }, { as: 'admin' }));
const pubPapers = (await c.get('/public/papers')).data;
ok(pubPapers.some(x => x.id === pp.id && x.summary.has_sales), 'public paper');
const pv = await expectOk(c.get(`/papers/${pp.id}`, { as: 'c' }));
ok(pv.full === false || pv.full === true, 'paper view');
console.log('완주·페이퍼 ok');

// 7. 정기모임 · 발제 · 성과발표회
const ev = await expectOk(c.post('/admin/events', { type: 'regular', title: '12월 정기모임', starts_at: kstAt(10 * DAY).replace('T', ' ') + ':00', location: '서울 성수', mode: 'hybrid', online_url: 'https://meet.example.com/regular', topics: ['idea', 'ai', 'nope'], attendance_code: 'MD12' }, { as: 'admin' }));
const showcase = await expectOk(c.post('/admin/events', { type: 'showcase', title: '겨울 성과발표회', starts_at: kstAt(20 * DAY).replace('T', ' ') + ':00', location: '서울 성수' }, { as: 'admin' }));
await expectOk(c.post(`/events/${ev.id}/register`, {}, { as: 'e' }));
const evE = await expectOk(c.get('/events', { as: 'e' }));
const evRow = evE.events.find(x => x.id === ev.id);
ok(evRow.online_url === 'https://meet.example.com/regular' && evRow.topics === 'idea,ai' && evRow.topic_names.includes('AI 활용') && evRow.type_name === '정기모임' && !('attendance_code' in evRow), 'event for registered member');
eq((await expectOk(c.get('/events', { as: 'b' }))).events.find(x => x.id === ev.id).online_url, null, 'online link hidden for unregistered');
const tp1 = await expectOk(c.post(`/events/${ev.id}/presentations`, { title: '요즘 뜨는 AI 상세페이지 도구 3가지' }, { as: 'b' }));
await expectFail(c.post(`/events/${ev.id}/presentations`, { title: '두 번째' }, { as: 'b' }), 400, 'one presentation per event');
await expectFail(c.post(`/events/${showcase.id}/presentations`, { title: '개인 발표' }, { as: 'b' }), 400, 'showcase needs group');
await expectFail(c.post(`/events/${showcase.id}/presentations`, { title: '그룹 발표', challenge_id: g1.id }, { as: 'e' }), 403, 'showcase by group manager');
const sp = await expectOk(c.post(`/events/${showcase.id}/presentations`, { title: '동네 가게 인스타 대행 8주 이야기', challenge_id: g1.id }, { as: 'a' }));
await expectOk(c.post(`/admin/presentations/${tp1.id}`, { status: 'confirmed' }, { as: 'admin' }));
await expectOk(c.post(`/admin/presentations/${tp1.id}`, { status: 'presented' }, { as: 'admin' }));
await expectOk(c.post(`/admin/presentations/${tp1.id}`, { status: 'presented' }, { as: 'admin' }));
eq(db.db.prepare("SELECT COUNT(*) AS c FROM points_ledger WHERE user_id = ? AND action = 'topic_present'").get(B.id).c, 1, 'presentation points once');
ok((await expectOk(c.get('/events', { as: 'f' }))).events.find(x => x.id === ev.id).presentations.some(p => p.id === tp1.id), 'confirmed presentation visible');
ok((await expectOk(c.get(`/admin/events/${showcase.id}`, { as: 'admin' }))).presentations.some(p => p.id === sp.id && p.group_title), 'admin sees showcase signups');
{ const q = await expectOk(c.get('/admin/presentations', { as: 'admin' }));
  ok(q.some(p => p.id === sp.id && p.event_title && p.group_title) && !q.some(p => p.id === tp1.id), 'admin presentation queue (presented ones drop out)');
  await expectFail(c.get('/admin/presentations', { as: 'b' }), 403, 'presentation queue staff only'); }
{ const mk = await expectOk(c.get(`/groups/${g1.id}/sessions/${(await expectOk(c.get(`/groups/${g1.id}`, { as: 'a' }))).sessions[0].id}/marks`, { as: 'a' }));
  ok(Array.isArray(mk), 'session marks for manager'); }
await expectFail(c.post(`/events/${ev.id}/attend`, { code: 'WRONG' }, { as: 'e' }), 400, 'wrong attendance code');
await expectOk(c.post(`/events/${ev.id}/attend`, { code: 'md12' }, { as: 'e' }));
console.log('정기모임·발표 ok');

// 8. 커뮤니티 · 피드 · 설정 · 대시보드
await expectFail(c.post('/posts', { board: 'share', title: '월 300 보장 방법', body: '이 방법이면 수익 보장됩니다' }, { as: 'b' }), 400, 'banned phrase');
await expectFail(c.post('/posts', { board: 'notice', title: 'x', body: 'y' }, { as: 'b' }), 403, 'notice staff only');
await expectFail(c.post('/posts', { board: 'group', title: 'x', body: 'y' }, { as: 'b' }), 400, 'group board needs group');
await expectFail(c.post('/posts', { board: 'group', title: 'x', body: 'y', challenge_id: g2.id }, { as: 'b' }), 403, 'only own group');
const po = await expectOk(c.post('/posts', { board: 'question', title: '첫 계약서 양식 어떻게 쓰셨나요?', body: '카페 사장님과 구두로만 합의했는데 문서가 필요할까요?' }, { as: 'c' }));
const idea = await expectOk(c.post('/posts', { board: 'idea', title: '동네 사진관 예약 대행 어떨까요', body: '사장님들이 예약 관리를 힘들어합니다' }, { as: 'e' }));
await expectOk(c.post(`/posts/${po.id}/comments`, { body: '간단한 1장짜리 확인서라도 쓰는 게 좋았습니다' }, { as: 'b' }));
await expectFail(c.post(`/posts/${po.id}/helpful`, {}, { as: 'c' }), 400, 'self helpful');
eq((await expectOk(c.post(`/posts/${po.id}/helpful`, {}, { as: 'd' }))).on, true);
const pview = await expectOk(c.get(`/posts/${po.id}`, { as: 'e' }));
eq([pview.helpful_count, pview.comments.length], [1, 1]);
const feed = await expectOk(c.get('/feed', { as: 'e' }));
ok(feed.some(f => f.kind === 'group') && feed.some(f => f.kind === 'post') && feed.some(f => f.kind === 'badge'), 'feed kinds');
await expectFail(c.put('/admin/settings', { key: 'levels', value: { L2: { points: 30 } } }, { as: 'admin' }), 400, 'settings change needs reason');
await expectOk(c.put('/admin/settings', { key: 'levels', value: { L2: { points: 30, require_asset_diag: true, require_event: 1, min_days: 0 } }, reason: '테스트용 조건 완화' }, { as: 'admin' }));
await expectFail(c.put('/admin/settings', { key: 'presets', value: {}, reason: 'x' }, { as: 'admin' }), 400, 'revenue presets gone');
eq((await c.get('/public/levels')).data.rules.L2.points, 30, 'settings override visible');
const diag = await expectOk(c.post('/me/asset-diag', { time: '주 6시간', skills: '사진, 엑셀' }, { as: 'e' }));
eq(diag.promoted, true, 'auto promotion to L2 after conditions met');
eq((await c.get('/me', { as: 'e' })).data.level, 'L2');
const dash = await expectOk(c.get('/admin/dashboard', { as: 'admin' }));
ok(dash.first_sales === 3 && dash.completions >= 2 && dash.queues.applications === 0 && dash.kpi.sessions_30d >= 4 && dash.kpi.attendance_rate_30d !== null && dash.queues.disputes >= 1 && dash.queues.presentations >= 1, 'admin dashboard');
ok((await expectOk(c.get('/admin/audit', { as: 'admin' }))).rows.length > 10, 'audit log');
await expectFail(c.get('/admin/audit', { as: 'b' }), 403, 'staff only');
// 회원 대시보드: 다가오는 모임 참석 여부, 리더 할 일
const g3 = await expectOk(c.post('/groups', { type: 'study', title: '상세페이지 글쓰기 스터디', field_code: 'S-01', summary: '매주 한 편씩 써 보고 서로 고친다', join_mode: 'open' }, { as: 'c' }));
await expectOk(c.post(`/groups/${g3.id}/join`, {}, { as: 'b' }));
await expectOk(c.post(`/groups/${g3.id}/sessions`, { title: '첫 모임', starts_at: kstAt(2 * DAY) }, { as: 'c' }));
const dB = await expectOk(c.get('/dashboard', { as: 'b' }));
ok(dB.me && dB.groups.some(g => g.id === g3.id && g.next_session) && dB.tasks.some(t => t.type === 'rsvp') && Array.isArray(dB.feed), 'member dashboard');
await expectOk(c.post(`/groups/${g3.id}/join`, {}, { as: 'd' }));
const dC = await expectOk(c.get('/dashboard', { as: 'c' }));
ok(dC.groups.find(g => g.id === g3.id).role === 'leader', 'leader dashboard');
console.log('커뮤니티·피드·설정·대시보드 ok');

// 9. 비밀번호 변경 · 임시 비밀번호
await expectFail(c.put('/me/password', { current: 'wrong', next: 'newpass123' }, { as: 'c' }), 400, 'wrong current password');
await expectOk(c.put('/me/password', { current: 'password1', next: 'newpass123' }, { as: 'c' }));
await expectFail(c.post('/auth/login', { email: 'c@test.kr', password: 'password1' }, { as: 'c2' }), 401, 'old password rejected');
await expectOk(c.post('/auth/login', { email: 'c@test.kr', password: 'newpass123' }, { as: 'c2' }));
const tp = await expectOk(c.post(`/admin/users/${C.id}`, { temp_password: true }, { as: 'admin' }));
ok(/^mc[0-9a-f]{8}$/.test(tp.temp_password), 'temp password issued');
await expectFail(c.get('/me', { as: 'c2' }), 401, 'sessions cleared after temp password');
await expectOk(c.post('/auth/login', { email: 'c@test.kr', password: tp.temp_password }, { as: 'c3' }));
console.log('비밀번호 ok');

// 12. v1.1 — 동의 기록 · 로그인 시도 제한 · CSV 내려받기 · 회원 탈퇴
const consentRows = db.db.prepare("SELECT subject_type, kind, COUNT(*) AS c FROM consents GROUP BY subject_type, kind ORDER BY subject_type, kind").all().map(r => `${r.subject_type}:${r.kind}:${r.c}`);
eq(consentRows, ['application:privacy:6', 'application:terms:6', 'user:privacy:6', 'user:terms:6'], 'consents recorded');
for (let i = 0; i < 10; i++) await expectFail(c.post('/auth/login', { email: 'f@test.kr', password: 'nope' + i }, { as: 'rl' }), 401, 'wrong pw ' + i);
await expectFail(c.post('/auth/login', { email: 'f@test.kr', password: 'password1' }, { as: 'rl' }), 429, 'rate limited after 10 failures');
db.db.exec("UPDATE login_attempts SET created_at = datetime('now','-20 minutes')");
await expectOk(c.post('/auth/login', { email: 'f@test.kr', password: 'password1' }, { as: 'rl' }), 'login allowed after window');
eq(db.db.prepare("SELECT COUNT(*) AS c FROM login_attempts WHERE email = 'f@test.kr'").get().c, 0, 'attempts cleared on success');
const loginRes = await (await import('../functions/api/[[path]].js')).onRequest({ request: new Request('http://localhost/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'f@test.kr', password: 'password1' }) }), env: { DB: db }, params: {}, waitUntil() {} });
const cookies = loginRes.headers.getSetCookie();
ok(cookies.some(x => x.startsWith('machal_session=') && x.includes('HttpOnly')) && cookies.some(x => x.startsWith('machal_in=1') && !x.includes('HttpOnly')), 'session + marker cookies');
await expectFail(c.get('/admin/export?table=users', { as: 'b' }), 403, 'export staff only');
await expectFail(c.get('/admin/export?table=login_attempts', { as: 'admin' }), 400, 'export unknown table');
{
  const mod = await import('../functions/api/[[path]].js');
  const req = new Request('http://localhost/api/admin/export?table=users', { headers: { cookie: 'machal_session=' + c.jar.admin.replace('machal_session=', '') } });
  const res = await mod.onRequest({ request: req, env: { DB: db }, params: {}, waitUntil() {} });
  const bytes = new Uint8Array(await res.arrayBuffer());
  const text = new TextDecoder().decode(bytes);
  ok(res.status === 200 && res.headers.get('content-type').startsWith('text/csv') && bytes[0] === 0xEF && bytes[1] === 0xBB && bytes[2] === 0xBF, 'csv with BOM');
  ok(text.split('\r\n')[0].includes('email') && !text.includes('password_hash'), 'csv columns safe');
}
// 탈퇴: 이끄는 그룹이 진행 중이면 막고, 아니면 익명화
await expectFail(c.post('/me/withdraw', { password: 'wrong' }, { as: 'f' }), 400, 'withdraw wrong password');
await expectFail(c.post('/me/withdraw', { password: 'password1' }, { as: 'a' }), 400, 'leader of running group cannot withdraw');
const fUser = await expectOk(c.get('/me', { as: 'f' }));
await expectOk(c.post('/me/withdraw', { password: 'password1' }, { as: 'f' }), 'withdraw');
await expectFail(c.get('/me', { as: 'f' }), 401, 'withdrawn session gone');
await expectFail(c.post('/auth/login', { email: 'f@test.kr', password: 'password1' }, { as: 'f2' }), 401, 'withdrawn cannot login');
const ghost = db.db.prepare('SELECT email, name, nickname, phone, status FROM users WHERE id = ?').get(fUser.id);
ok(ghost.email.endsWith('@deleted.invalid') && ghost.name === '탈퇴회원' && ghost.status === 'removed' && ghost.phone === null, 'anonymized');
eq(db.db.prepare("SELECT COUNT(*) AS c FROM applications WHERE email = 'f@test.kr'").get().c, 0, 'application anonymized');
await expectFail(c.post('/me/withdraw', { password: 'adminpass1' }, { as: 'admin' }), 400, 'last staff cannot withdraw');
// 오래된 미가입 신청서 파기
await expectOk(c.post('/apply', { name: '미가입자', email: 'nojoin@test.kr', nickname: '미가입자', age: 30, password: 'password1', password2: 'password1', consent_terms: true, consent_privacy: true }));
const nj = (await expectOk(c.get('/admin/applications?status=pending', { as: 'admin' }))).find(a => a.email === 'nojoin@test.kr');
// 예전 방식으로 초대 코드만 받고 가입하지 않은 신청서는 6개월 뒤 파기된다
db.db.prepare("UPDATE applications SET password_hash = NULL, status = 'approved', invite_code = 'MC-OLD001', decided_at = datetime('now') WHERE id = ?").run(nj.id);
db.db.exec(`UPDATE applications SET decided_at = datetime('now','-7 months') WHERE id = ${nj.id}`);
await expectOk(c.get('/admin/dashboard', { as: 'admin' }));
const purged = db.db.prepare('SELECT name, email, status, invite_code FROM applications WHERE id = ?').get(nj.id);
ok(purged.status === 'purged' && purged.email.endsWith('@deleted.invalid') && purged.invite_code === null, 'old application purged');
eq(db.db.prepare("SELECT COUNT(*) AS c FROM consents WHERE subject_type = 'application' AND subject_id = ? AND ip IS NOT NULL", ).get(nj.id).c, 0, 'consent ip cleared');
console.log('v1.1 동의·로그인 제한·내보내기·탈퇴·파기 ok');



// 13. v1.2·v2.0 — 운영본부 콘솔과 스키마 보강
{
  const { FakeD1 } = await import('./harness.js');
  const { runMigrations, MIGRATIONS } = await import('../functions/_lib/admin-routes.js');
  // 예전(v1.3) 스키마의 핵심 표만 만들어 새 열이 붙고 자료가 옮겨지는지 확인
  const old = new FakeD1();
  old.db.exec(`CREATE TABLE schema_migrations (id TEXT PRIMARY KEY, applied_at TEXT NOT NULL DEFAULT (datetime('now')));
    CREATE TABLE users (id INTEGER PRIMARY KEY, nickname TEXT, level TEXT, status TEXT DEFAULT 'active');
    CREATE TABLE sessions (token TEXT PRIMARY KEY, user_id INTEGER NOT NULL, expires_at TEXT NOT NULL);
    CREATE TABLE rounds (id INTEGER PRIMARY KEY, name TEXT);
    CREATE TABLE comments (id INTEGER PRIMARY KEY, body TEXT);
    CREATE TABLE analytics_events (id INTEGER PRIMARY KEY, day TEXT);
    CREATE TABLE challenges (id INTEGER PRIMARY KEY, title TEXT, type TEXT, stage TEXT, leader_id INTEGER);
    CREATE TABLE group_members (id INTEGER PRIMARY KEY, challenge_id INTEGER, user_id INTEGER, role TEXT, status TEXT);
    CREATE TABLE events (id INTEGER PRIMARY KEY, type TEXT, title TEXT);
    CREATE TABLE posts (id INTEGER PRIMARY KEY, board TEXT);
    CREATE TABLE applications (id INTEGER PRIMARY KEY, email TEXT, invite_code TEXT);
    INSERT INTO users (id, nickname, level) VALUES (1, '그룹장', 'L4'), (2, '그룹원', 'L2');
    INSERT INTO challenges VALUES (1, '정산 중', 'group', 'settling', 1), (2, '심사 중', 'group', 'review', 2), (3, '솔로', 'solo', 'active', 2);
    INSERT INTO group_members VALUES (1, 1, 1, 'leader', 'active'), (2, 1, 2, 'maker', 'active');
    INSERT INTO events VALUES (1, 'machal_day', '마챌데이'), (2, 'demo_day', '데모데이');
    INSERT INTO posts VALUES (1, 'swap');`);
  const cols = t => old.db.prepare(`PRAGMA table_info(${t})`).all().map(r => r.name);
  await runMigrations(old); await runMigrations(old);
  ok(cols('users').includes('can_lead') && cols('challenges').includes('policy') && cols('challenges').includes('goal_metric') && cols('events').includes('topics') && cols('group_members').includes('leave_note') && cols('applications').includes('password_hash'), 'migrations add v2 columns');
  eq(old.db.prepare('SELECT stage, type FROM challenges ORDER BY id').all().map(r => r.stage + ':' + r.type), ['active:challenge', 'stopped:challenge', 'active:challenge'], 'old stages mapped');
  eq(old.db.prepare("SELECT role FROM group_members WHERE id = 2").get().role, 'member', 'old roles mapped');
  eq(old.db.prepare('SELECT type FROM events ORDER BY id').all().map(r => r.type), ['regular', 'showcase'], 'old event types mapped');
  eq(old.db.prepare('SELECT board FROM posts').get().board, 'share', 'swap board moved');
  eq(old.db.prepare('SELECT can_lead FROM users ORDER BY id').all().map(r => r.can_lead), [1, 1], 'existing group leaders keep leading');
  eq(old.db.prepare('SELECT COUNT(*) AS c FROM schema_migrations').get().c, MIGRATIONS.length, 'migrations recorded once');
}
eq((await expectOk(c.get('/me', { as: 'admin' }))).is_owner, true, 'setup account is owner');
eq((await expectOk(c.get('/me', { as: 'b' }))).is_owner, false);
// 운영진 지정: 운영자만 / 일반 운영진은 규칙·개인정보 내려받기 불가
await expectFail(c.post('/admin/staff', { action: 'grant', who: 'b@test.kr' }, { as: 'b' }), 403, 'member cannot grant');
await expectOk(c.post('/admin/staff', { action: 'grant', who: 'b@test.kr' }, { as: 'admin' }), 'grant staff');
const staffList = await expectOk(c.get('/admin/staff', { as: 'b' }));
ok(staffList.rows.length === 2 && staffList.me.is_owner === false && staffList.rows.find(r => r.is_owner).email === 'admin@machal.kr', 'staff list');
await expectOk(c.get('/admin/dashboard', { as: 'b' }), 'staff sees dashboard');
await expectFail(c.put('/admin/settings', { key: 'groups', value: { capacity_default: 6 }, reason: 'x' }, { as: 'b' }), 403, 'non-owner cannot change settings');
await expectFail(c.get('/admin/export?table=users', { as: 'b' }), 403, 'non-owner cannot export PII');
await expectOk(c.get('/admin/export?table=attendance', { as: 'b' }), 'staff can export attendance');
await expectFail(c.get('/admin/export?table=ledger', { as: 'b' }), 400, 'ledger export gone');
await expectFail(c.post(`/admin/users/${admin.id}`, { status: 'dormant' }, { as: 'b' }), 403, 'staff cannot touch other staff');
await expectFail(c.post(`/admin/users/${C.id}`, { role: 'staff' }, { as: 'b' }), 403, 'staff cannot change roles');
await expectFail(c.post('/admin/staff', { action: 'remove_owner', who: 'admin@machal.kr' }, { as: 'admin' }), 400, 'last owner stays');
await expectOk(c.post('/admin/staff', { action: 'make_owner', who: 'b@test.kr' }, { as: 'admin' }));
eq((await expectOk(c.get('/me', { as: 'b' }))).is_owner, true, 'b became owner');
await expectOk(c.post('/admin/staff', { action: 'remove_owner', who: 'b@test.kr' }, { as: 'admin' }));
// 대시보드 v2
const d2 = await expectOk(c.get('/admin/dashboard', { as: 'admin' }));
ok(d2.kpi && d2.funnel.length === 8 && d2.funnel[3][0] === '단체카톡방' && 'chat_rate' in d2.kpi && 'newcomers' in d2.kpi && d2.trends.weeks.length === 8 && d2.trends.applications.length === 8 && Array.isArray(d2.risks) && d2.overdue && d2.me.is_owner, 'dashboard v2 shape');
ok(d2.funnel[0][1] >= d2.funnel[1][1] - 1, 'funnel numbers');
// 통합 검색 · 회원 목록/상세 · 메모
const sr = await expectOk(c.get('/admin/search?q=test.kr', { as: 'admin' }));
ok(sr.users.length > 0, 'search users');
const ul = await expectOk(c.get('/admin/users?level=L3&sort=points', { as: 'admin' }));
ok(ul.total >= 1 && ul.rows.every(r => r.level === 'L3'), 'user filter');
await expectOk(c.post(`/admin/users/${C.id}`, { badge: 'first_sale', evidence: '카페 A 입금 확인' }, { as: 'admin' }));
const cd = await expectOk(c.get(`/admin/users/${C.id}`, { as: 'admin' }));
ok(cd.user.id === C.id && cd.user.can_lead === 1 && cd.groups.length > 0 && cd.groups.some(g => g.attendance && g.role_name) && cd.badges.some(x => x.code === 'first_sale') && cd.points.total > 0 && cd.progress && !('password_hash' in cd.user), 'user detail');
const note = await expectOk(c.post('/admin/notes', { ref_type: 'user', ref_id: C.id, body: '첫 매출 인증 자료 원본은 메일로 받음' }, { as: 'b' }));
eq((await expectOk(c.get(`/admin/users/${C.id}`, { as: 'admin' }))).notes.length, 1, 'note visible');
await expectOk(c.del(`/admin/notes/${note.id}`, { as: 'admin' }), 'owner deletes note');
// 그룹 모니터링
const groups = await expectOk(c.get('/admin/groups', { as: 'admin' }));
ok(groups.length >= 3 && groups.every(g => 'health' in g && 'recent_rate' in g && 'warnings' in g), 'groups list');
const gd = await expectOk(c.get(`/admin/groups/${g1.id}`, { as: 'admin' }));
ok(gd.members.length >= 4 && gd.sessions.length >= 4 && gd.warnings.length >= 2 && gd.results.some(r => r.verified_at) && Array.isArray(gd.history), 'group detail');
await expectFail(c.post(`/admin/groups/${g3.id}/stage`, { stage: 'stopped' }, { as: 'admin' }), 400, 'stage change needs reason');
await expectOk(c.post(`/admin/groups/${g3.id}/stage`, { stage: 'stopped', reason: '그룹리더 요청으로 잠시 멈춤' }, { as: 'admin' }));
eq((await expectOk(c.get(`/admin/groups/${g3.id}`, { as: 'admin' }))).group.stage, 'stopped');
ok(!(await expectOk(c.get('/groups', { as: 'e' }))).some(x => x.id === g3.id), 'stopped group hidden from list');
await expectOk(c.post(`/admin/groups/${g3.id}/stage`, { stage: 'active', reason: '다시 시작' }, { as: 'admin' }));
await expectOk(c.post(`/admin/groups/${g2.id}/leader`, { user_id: C.id, reason: '리더 교대' }, { as: 'admin' }));
eq((await expectOk(c.get(`/groups/${g2.id}`, { as: 'c3' }))).me.is_leader, true, 'leader changed');
// 그룹리더 목록 · 자격 해제
const lead = await expectOk(c.get('/admin/leaders?view=decided', { as: 'admin' }));
ok(lead.applications.length >= 1 && lead.leaders.some(l => l.id === A.id), 'leaders list');
await expectFail(c.post(`/admin/users/${C.id}/leader`, { on: false }, { as: 'admin' }), 400, 'revoke needs reason');
await expectFail(c.post(`/admin/users/${C.id}/leader`, { on: false, reason: 'x' }, { as: 'admin' }), 400, 'cannot revoke while leading');
await expectOk(c.post(`/admin/users/${A.id}/leader`, { on: false, reason: '활동 중단' }, { as: 'admin' }));
await expectFail(c.post('/groups', { type: 'study', title: 'x', field_code: 'S-01', summary: 'y' }, { as: 'a' }), 403, 'revoked leader cannot create');
// 단체 알림
{
  let n = 0; for (const lv of ['L3', 'L4', 'L5']) n += (await expectOk(c.get(`/admin/users?level=${lv}&status=active`, { as: 'admin' }))).total;
  eq((await expectOk(c.get('/admin/broadcast/preview?type=level&level=L3', { as: 'admin' }))).count, n, 'segment count');
  ok((await expectOk(c.get('/admin/broadcast/preview?type=leaders', { as: 'admin' }))).count >= 1 && (await expectOk(c.get('/admin/broadcast/preview?type=in_groups', { as: 'admin' }))).count >= 3, 'group segments');
}
await expectFail(c.post('/admin/broadcast', { type: 'challenge', title: 'x' }, { as: 'admin' }), 400, 'challenge segment needs id');
const bc = await expectOk(c.post('/admin/broadcast', { type: 'all', title: '12월 정기모임 장소 안내', body: '성수동으로 바뀝니다', link: '#/events', post_notice: true }, { as: 'admin' }));
ok(bc.recipients >= 5 && bc.post_id, 'broadcast sent');
ok((await expectOk(c.get('/me/notifications', { as: 'd' }))).some(n => n.title === '12월 정기모임 장소 안내'), 'member got broadcast');
eq((await expectOk(c.get('/admin/broadcasts', { as: 'admin' })))[0].recipients, bc.recipients);
// 커뮤니티 관리
await expectOk(c.post(`/posts/${po.id}/report`, { note: '광고 같아요' }, { as: 'd' }));
const com = await expectOk(c.get('/admin/community', { as: 'admin' }));
ok(com.posts.some(x => x.id === po.id) && com.counts.reported >= 1, 'reported posts');
const cm = com.comments.find(x => x.post_id === po.id);
await expectOk(c.post(`/admin/comments/${cm.id}`, { hidden: true, reason: '테스트' }, { as: 'admin' }));
eq((await expectOk(c.get(`/posts/${po.id}`, { as: 'e' }))).comments.length, 0, 'hidden comment gone');
await expectOk(c.post(`/admin/posts/${po.id}`, { hidden: true, clear_reports: true, notify_author: true, reason: '테스트 숨김' }, { as: 'admin' }));
await expectFail(c.get(`/posts/${po.id}`, { as: 'e' }), 404, 'hidden post');
await expectOk(c.post(`/admin/posts/${po.id}`, { hidden: false }, { as: 'admin' }));
// 일정 관리 · 출석
const ev2 = await expectOk(c.post('/admin/events', { type: 'seminar', title: '세금 기초 세미나', starts_at: '2027-01-10 19:00:00', location: '온라인' }, { as: 'admin' }));
await expectOk(c.post(`/events/${ev2.id}/register`, {}, { as: 'd' }));
await expectOk(c.post(`/admin/events/${ev2.id}/attendance`, { user_id: D.id, attended: true }, { as: 'admin' }));
await expectOk(c.post(`/admin/events/${ev2.id}/attendance`, { user_id: D.id, attended: true }, { as: 'admin' }));
eq(db.db.prepare("SELECT COUNT(*) AS c FROM points_ledger WHERE user_id = ? AND action = 'event_attend' AND ref_id = ?").get(D.id, ev2.id).c, 1, 'attendance points once');
const evd = await expectOk(c.get(`/admin/events/${ev2.id}`, { as: 'admin' }));
eq(evd.registrations[0].status, 'attended');
await expectOk(c.put(`/admin/events/${ev2.id}`, { status: 'cancelled', reason: '강사 일정 변경' }, { as: 'admin' }));
ok(!(await expectOk(c.get('/events', { as: 'd' }))).events.some(x => x.id === ev2.id), 'cancelled event hidden for members');
ok(!(await c.get('/public/events')).data.some(x => x.id === ev2.id), 'cancelled hidden publicly');
await expectFail(c.post(`/events/${ev2.id}/register`, {}, { as: 'e' }), 400, 'cannot register cancelled');
ok((await expectOk(c.get('/me/notifications', { as: 'd' }))).some(n => n.title === '신청한 일정이 취소됐습니다'), 'cancel notice');
// 라운드 모집 · 신청 일괄 승인
const nextYear = String(new Date().getFullYear() + 1);
await expectOk(c.put(`/admin/rounds/${round.id}`, { status: 'active' }, { as: 'admin' }));
eq((await c.get('/public/stats')).data.round, null, 'no open round');
await expectOk(c.post('/admin/rounds', { name: '2기', start_date: nextYear + '-03-01', end_date: nextYear + '-05-24', status: 'open', recruit_until: nextYear + '-02-20' }, { as: 'admin' }));
eq((await c.get('/public/stats')).data.round.name, '2기', 'open round public');
for (const k of ['g1', 'g2']) await expectOk(c.post('/apply', { name: k, email: `${k}@test.kr`, nickname: '닉' + k, age: 30, password: 'password1', password2: 'password1', consent_terms: true, consent_privacy: true }));
const pend = await expectOk(c.get('/admin/applications?status=pending&q=g', { as: 'admin' }));
const bulk = await expectOk(c.post('/admin/applications/bulk', { ids: pend.map(a => a.id) }, { as: 'admin' }));
ok(bulk.approved.length === 2 && bulk.approved.every(a => a.mode === 'joined' && a.user_id), 'bulk approve creates accounts');
// 감사 로그 필터 · 시스템 · 백업 · 규칙 되돌리기
const au = await expectOk(c.get('/admin/audit?action=broadcast', { as: 'admin' }));
ok(au.rows.length === 1 && au.actors.length >= 1, 'audit filter');
const au2 = await expectOk(c.get('/admin/audit?limit=5', { as: 'admin' }));
ok(au2.rows.length === 5 && au2.next_before, 'audit paging');
ok((await expectOk(c.get(`/admin/audit?limit=5&before=${au2.next_before}`, { as: 'admin' }))).rows[0].id < au2.next_before, 'audit next page');
const sys = await expectOk(c.get('/admin/system', { as: 'b' }));
{ const { MIGRATIONS } = await import('../functions/_lib/admin-routes.js'); ok(sys.tables.length === 40 && sys.migrations.length === MIGRATIONS.length, 'system info'); }
await expectFail(c.get('/admin/backup', { as: 'b' }), 403, 'backup owner only');
const bk = await expectOk(c.get('/admin/backup', { as: 'admin' }));
ok(bk.tables.users.length > 0 && !('password_hash' in bk.tables.users[0]) && !bk.tables.sessions, 'backup safe');
await expectOk(c.del('/admin/settings/levels', { as: 'admin' }));
eq((await c.get('/public/levels')).data.rules.L2.points, 300, 'settings reset to default');
await expectOk(c.post('/admin/staff', { action: 'revoke', who: 'b@test.kr' }, { as: 'admin' }));
await expectFail(c.get('/admin/dashboard', { as: 'b' }), 403, 'revoked staff');
console.log('v1.2 운영본부 콘솔 ok');

// 14. v1.3 — 이용 통계와 KPI
{
  const { classifySource } = await import('../functions/_lib/kpi-routes.js');
  eq(classifySource('m.search.naver.com/search.naver').source, '네이버 검색');
  eq(classifySource('l.instagram.com/').source, '인스타그램');
  eq(classifySource(null).source, '직접 방문');
  eq(classifySource(null, 'insta_bio / social').source, '캠페인 · insta_bio');
  eq(classifySource('www.example.com/a').source, 'example.com');
  // AI 서비스는 구글·네이버 규칙보다 먼저, 그리고 utm_source 만 있어도 알아본다
  eq(classifySource('gemini.google.com/app').source, 'AI · Gemini');
  eq(classifySource('www.google.com/').source, '구글 검색');
  eq(classifySource('chatgpt.com/').source, 'AI · ChatGPT');
  eq(classifySource(null, 'chatgpt.com').source, 'AI · ChatGPT');
  eq(classifySource('www.perplexity.ai/search/x').source, 'AI · Perplexity');
  eq(classifySource('copilot.microsoft.com/').source, 'AI · Copilot');
}
const T = (e, o) => c.post('/t', { e }, o);
const cnt = (sql, ...p) => db.db.prepare(sql).get(...p).c;
// 수집 시작일 전에는 모으지 않는다 (개인정보처리방침 시행일). 운영자만 바꾼다.
const kstD = n => new Date(Date.now() + 9 * 3600e3 + n * 86400e3).toISOString().slice(0, 10);
await expectFail(c.put('/admin/kpi/settings', { analytics: { start: '' } }, { as: 'e' }), 403, 'kpi settings owner only');
await expectFail(c.put('/admin/kpi/settings', { analytics: { start: '11/25' } }, { as: 'admin' }), 400, 'bad start date');
await expectOk(c.put('/admin/kpi/settings', { analytics: { enabled: true, start: kstD(1) } }, { as: 'admin' }));
const gate0 = cnt('SELECT COUNT(*) AS c FROM analytics_events');
await T([{ k: 'view', a: 'site', p: '/', vid: 'vgate0001', sid: 'sgate0001', f: 1 }]);
eq(cnt('SELECT COUNT(*) AS c FROM analytics_events'), gate0, 'not collected before start date');
eq((await expectOk(c.get('/admin/kpi/summary', { as: 'admin' }))).config.collecting, false, 'config shows not collecting');
await expectOk(c.put('/admin/kpi/settings', { analytics: { enabled: true, start: '' }, reason: '테스트에서 바로 수집' }, { as: 'admin' }));
const before = cnt('SELECT COUNT(*) AS c FROM analytics_events');
eq((await T([{ k: 'view', a: 'site', p: '/', t: '마이챌린지', vid: 'vtest0001', sid: 'stest0001', device: 'mobile', n: 1, f: 1, r: 'search.naver.com/search.naver' },
  { k: 'click', a: 'site', p: '/', g: '/apply/', l: '가입 신청하기', z: 'hero', vid: 'vtest0001', sid: 'stest0001' },
  { k: 'leave', a: 'site', p: '/', d: 42, s: 75, vid: 'vtest0001', sid: 'stest0001' },
  { k: 'view', a: 'site', p: '/apply/', t: '가입 신청', vid: 'vtest0001', sid: 'stest0001' },
  { k: 'click', a: 'site', p: '/apply/', g: 'goal:apply', l: '가입 신청서 제출', z: 'goal', vid: 'vtest0001', sid: 'stest0001' },
  { k: 'view', a: 'site', p: '/x', vid: 'BAD id', sid: 'stest0001' },
  { k: 'hack', p: '/', vid: 'vtest0001', sid: 'stest0001' },
  { k: 'leave', a: 'site', p: '/apply/', d: 99999, vid: 'vtest0001', sid: 'stest0001' }])).status, 204, 'track accepted');
eq(cnt('SELECT COUNT(*) AS c FROM analytics_events') - before, 6, 'invalid events dropped');
eq(db.db.prepare("SELECT source FROM analytics_events WHERE sid = 'stest0001' AND entry = 1").get().source, '네이버 검색', 'source classified');
eq(db.db.prepare("SELECT MAX(dur) AS d FROM analytics_events WHERE sid = 'stest0001'").get().d, 1800, 'dwell capped');
eq(db.db.prepare("SELECT scroll FROM analytics_events WHERE sid = 'stest0001' AND kind = 'leave' AND path = '/'").get().scroll, 75, 'scroll stored');
await T([{ k: 'view', a: 'site', p: '/', vid: 'vadmin001', sid: 'sadmin001', f: 1 }], { as: 'admin' });
eq(cnt("SELECT COUNT(*) AS c FROM analytics_events WHERE vid = 'vadmin001'"), 0, 'staff visits not counted');
await T([{ k: 'view', a: 'app', p: '/app/dashboard', t: '대시보드', vid: 'vmemd0001', sid: 'smemd0001', f: 1 }, { k: 'view', a: 'app', p: `/app/community/posts/${po.id}`, vid: 'vmemd0001', sid: 'smemd0001' }], { as: 'd' });
ok(db.db.prepare("SELECT user_id FROM analytics_events WHERE vid = 'vmemd0001' LIMIT 1").get().user_id === D.id, 'member visit linked');
// 지난 30일 표본 (화면 점검용)
{
  const ins = db.db.prepare('INSERT INTO analytics_events (day, hour, vid, sid, user_id, kind, area, path, title, source, ref_host, target, label, zone, dur, device, is_new, entry) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)');
  const kst = d => new Date(Date.now() + 9 * 3600e3 - d * 86400e3).toISOString().slice(0, 10);
  const pages = [['/', '마이챌린지'], ['/how-it-works/', '운영 방식'], ['/goals/', '수익목표'], ['/guide/side-project-start/', '사이드프로젝트 시작'], ['/guide/side-income-tax/', '부업 소득 세금'], ['/faq/', '자주 묻는 질문'], ['/apply/', '가입 신청'], ['/levels/', '등급과 포인트']];
  const srcs = [['네이버 검색', 'search.naver.com'], ['직접 방문', null], ['인스타그램', 'instagram.com'], ['구글 검색', 'google.com'], ['네이버 블로그', 'blog.naver.com']];
  let seed = 7; const rnd = n => { seed = (seed * 9301 + 49297) % 233280; return Math.floor(seed / 233280 * n); };
  for (let d = 29; d >= 1; d--) {
    const visits = 4 + rnd(8) + (d < 10 ? 4 : 0);
    for (let v = 0; v < visits; v++) {
      const vid = 'vs' + d + 'x' + v + 'aa', sid = 'ss' + d + 'x' + v + 'aa', [src, host] = srcs[rnd(srcs.length)], dev = rnd(3) ? 'mobile' : 'desktop', hour = 8 + rnd(15);
      const n = 1 + rnd(4);
      for (let i = 0; i < n; i++) {
        const [path, title] = i === 0 ? pages[rnd(3)] : pages[rnd(pages.length)];
        ins.run(kst(d), hour, vid, sid, null, 'view', 'site', path, title, i === 0 ? src : null, i === 0 ? host : null, null, null, null, null, dev, i === 0 && rnd(2) ? 1 : 0, i === 0 ? 1 : 0);
        ins.run(kst(d), hour, vid, sid, null, 'leave', 'site', path, null, null, null, null, null, null, 10 + rnd(170), dev, 0, 0);
        if (rnd(3) === 0) ins.run(kst(d), hour, vid, sid, null, 'click', 'site', path, null, null, null, '/apply/', '가입 신청하기', rnd(2) ? 'hero' : 'cta', null, dev, 0, 0);
        if (path === '/faq/') ins.run(kst(d), hour, vid, sid, null, 'click', 'site', path, null, null, null, 'faq', ['회사에 다니면서 해도 되나요?', '수익이 안 나면 어떻게 되나요?', '참가비가 있나요?'][rnd(3)], 'body', null, dev, 0, 0);
      }
    }
  }
}
await expectFail(c.get('/admin/kpi/summary', { as: 'e' }), 403, 'kpi staff only');
const ks = await expectOk(c.get('/admin/kpi/summary?range=30', { as: 'admin' }));
ok(ks.cards.length >= 20 && ks.labels.length === 30 && ks.series.visitors.length === 30 && ks.cards.find(x => x.key === 'visitors').value > 50 && ks.tracking_since, 'kpi summary');
ok(ks.cards.find(x => x.key === 'apps').value >= 2 && ks.cards.find(x => x.key === 'checkin').value !== undefined, 'summary includes members data');
const k7 = await expectOk(c.get('/admin/kpi/summary?range=7', { as: 'admin' }));
ok(k7.labels.length === 7 && k7.period.prevEnd < k7.period.start, 'period 7');
const kq = await expectOk(c.get('/admin/kpi/summary?range=90', { as: 'admin' }));
ok(kq.period.bucket === 'week' && kq.labels.length >= 13, 'weekly buckets');
const kt = await expectOk(c.get('/admin/kpi/traffic?range=30', { as: 'admin' }));
const naverSrc = kt.sources.find(x => x.source === '네이버 검색');
ok(naverSrc && naverSrc.goals >= 1 && kt.hours.length === 24 && kt.weekdays.length === 7 && kt.devices.length >= 2 && kt.cur.bounce_rate !== null, 'kpi traffic');
const kc = await expectOk(c.get('/admin/kpi/content?range=30', { as: 'admin' }));
ok(kc.site.find(x => x.path === '/').views > 10 && kc.guides.length >= 2 && kc.faq.length >= 1 && kc.apply_funnel[3][1] >= 1 && kc.app.some(x => x.path === '/app/community/posts/:id'), 'kpi content');
const km = await expectOk(c.get('/admin/kpi/members?range=30', { as: 'admin' }));
ok(km.list.length >= 4 && km.funnel.length === 6 && km.levels.length === 6 && km.mau >= 1 && km.list.find(x => x.id === D.id).views >= 2, 'kpi members');
const kg = await expectOk(c.get('/admin/kpi/groups?range=30', { as: 'admin' }));
ok(kg.groups.length >= 3 && kg.totals.sessions >= 4 && kg.totals.group_attendance !== null && kg.totals.warnings >= 3 && 'participation' in kg.totals && Array.isArray(kg.events) && kg.by_field.length === 6 && kg.series.sessions.length === 30, 'kpi groups');
const kcm = await expectOk(c.get('/admin/kpi/community?range=30', { as: 'admin' }));
ok(kcm.cur.posts >= 1 && kcm.top.length >= 1 && kcm.top.find(x => x.id === po.id)?.views >= 1, 'kpi community');
// 기간 직접 고르기
const kx = await expectOk(c.get(`/admin/kpi/summary?start=${kstD(-13)}&end=${kstD(0)}`, { as: 'admin' }));
ok(kx.period.custom && kx.period.range === 14 && kx.labels.length === 14 && kx.period.prevEnd === kstD(-14), 'custom period');
const kl = await expectOk(c.get(`/admin/kpi/summary?start=2020-01-01&end=${kstD(5)}`, { as: 'admin' }));
ok(kl.period.range === 366 && kl.period.end === kstD(0) && kl.period.bucket === 'month', 'custom period clipped');
// 페이지 상세
const kd = await expectOk(c.get('/admin/kpi/content?range=30&path=/', { as: 'admin' }));
ok(kd.detail && kd.detail.views > 10 && kd.detail.series.length === 30 && kd.detail.next.length >= 1 && kd.detail.clicks_list.some(x => x.target === '/apply/') && kd.detail.sources.length >= 1, 'page detail');
ok(kd.site.find(x => x.path === '/').scroll === 75, 'page scroll column');
const ka = await expectOk(c.get('/admin/kpi/content?range=30&path=/apply/', { as: 'admin' }));
ok(ka.detail.goals.some(g => g.target === 'goal:apply' && g.n >= 1) && ka.detail.from.some(x => x.path === '/'), 'detail goals and previous page');
// 월 목표
const km0 = await expectOk(c.get('/admin/kpi/summary', { as: 'admin' }));
ok(km0.month && km0.month.days_in_month >= 28 && km0.month.actual.visitors >= 1 && km0.config.is_owner && km0.config.collecting, 'month block');
await expectOk(c.put('/admin/kpi/settings', { targets: { visitors: 300, apps: '20', signups: '' } }, { as: 'admin' }));
eq((await expectOk(c.get('/admin/kpi/summary', { as: 'admin' }))).month.targets, { visitors: 300, views: 0, apps: 20, signups: 0, active: 0 }, 'targets saved');
// 수집을 끄면 버린다
await expectOk(c.put('/admin/kpi/settings', { analytics: { enabled: false } }, { as: 'admin' }));
const off0 = cnt('SELECT COUNT(*) AS c FROM analytics_events');
await T([{ k: 'view', a: 'site', p: '/', vid: 'voff00001', sid: 'soff00001', f: 1 }]);
eq(cnt('SELECT COUNT(*) AS c FROM analytics_events'), off0, 'disabled drops events');
await expectOk(c.put('/admin/kpi/settings', { analytics: { enabled: true, start: '' } }, { as: 'admin' }));
ok((await expectOk(c.get('/admin/audit?action=kpi', { as: 'admin' }))).rows.length >= 4, 'kpi settings audited');
console.log('v1.3 이용 통계·KPI ok');

{ const mm = await expectOk(c.get('/me', { as: 'e' }));
  ok(mm.community_chat && /^https:\/\/open\.kakao\.com\//.test(mm.community_chat.url), 'members get the community chat link');
  const pub = await expectOk(c.get('/session', { as: 'nobody' }));
  ok(pub.user === null, 'guests get no member data (chat link stays inside the member area)'); }
// ───────── v2.1 단체카톡방 · 신규 회원 정착 ─────────
{
  await expectOk(c.post('/admin/staff', { action: 'grant', who: 'b@test.kr' }, { as: 'admin' }));
  eq((await expectOk(c.get('/me', { as: 'e' }))).chat_status, 'none', 'chat status starts empty');
  eq((await expectOk(c.post('/me/chat', { action: 'click' }, { as: 'e' }))).chat_status, 'clicked', 'link click recorded');
  eq((await expectOk(c.post('/me/chat', { action: 'joined' }, { as: 'e' }))).chat_status, 'joined', 'self-reported join');
  await expectFail(c.post('/me/chat', { action: 'nope' }, { as: 'e' }), 400, 'unknown chat action');
  await expectFail(c.get('/admin/chat', { as: 'e' }), 403, 'chat admin staff only');
  const ch = await expectOk(c.get('/admin/chat', { as: 'b' }));
  ok(ch.stats.members >= 3 && ch.stats.joined >= 1 && ch.members.some(m => m.id === E.id && m.chat_status === 'joined') && ch.settings.url, 'chat overview');
  ok((await expectOk(c.get('/admin/chat?status=joined', { as: 'b' }))).members.every(m => m.chat_status === 'joined'), 'chat filter');
  await expectOk(c.post('/admin/chat/members', { ids: [E.id], status: 'verified' }, { as: 'b' }));
  eq((await expectOk(c.post('/me/chat', { action: 'joined' }, { as: 'e' }))).chat_status, 'verified', 'self report does not downgrade staff check');
  eq((await expectOk(c.get('/me', { as: 'e' }))).chat_status, 'verified', '/me reflects chat status');
  eq((await expectOk(c.get('/dashboard', { as: 'e' }))).me.chat_status, 'verified', 'dashboard reflects chat status');
  await expectFail(c.post('/admin/chat/members', { ids: [E.id], status: 'weird' }, { as: 'b' }), 400, 'bad chat status');
  const r1 = await expectOk(c.post('/admin/chat/remind', {}, { as: 'b' }));
  ok(!r1.sent.some(x => x.id === E.id) && r1.sent.length >= 1, 'reminders go to members not in the chat');
  const r2 = await expectOk(c.post('/admin/chat/remind', { ids: r1.sent.map(x => x.id) }, { as: 'b' }));
  ok(r2.sent.length === 0 && r2.skipped.every(x => /이미 보냄/.test(x.reason)), 'reminder gap respected');
  const target = r1.sent[0].id;
  ok((await db.prepare("SELECT COUNT(*) AS c FROM notifications WHERE user_id = ? AND link = '#/chat'").bind(target).first()).c >= 1, 'reminder notification links to chat guide');
  // 설정 (운영자만)
  await expectFail(c.put('/admin/chat/settings', { url: 'https://open.kakao.com/o/x', reason: 't' }, { as: 'b' }), 403, 'chat settings owner only');
  await expectFail(c.put('/admin/chat/settings', { enabled: true, url: 'https://open.kakao.com/o/x' }, { as: 'admin' }), 400, 'reason required');
  await expectFail(c.put('/admin/chat/settings', { enabled: true, url: 'http://bad', reason: 't' }, { as: 'admin' }), 400, 'https only');
  await expectOk(c.put('/admin/chat/settings', { enabled: true, name: '마챌 단톡', url: 'https://open.kakao.com/o/test123', code: '0412', intro: '반가워요', reason: '참여코드 추가', onboarding: { window_days: 60, stall_days: 5, nudge_gap_days: 2 } }, { as: 'admin' }));
  const meE = await expectOk(c.get('/me', { as: 'e' }));
  ok(meE.community_chat.code === '0412' && meE.community_chat.name === '마챌 단톡' && meE.community_chat.url.endsWith('test123'), 'members see updated chat settings');
  await expectOk(c.put('/admin/chat/settings', { enabled: false, url: 'https://open.kakao.com/o/test123', reason: '잠시 끔' }, { as: 'admin' }));
  eq((await expectOk(c.get('/me', { as: 'e' }))).community_chat, null, 'disabled chat hidden from members');
  await expectFail(c.post('/admin/chat/remind', {}, { as: 'b' }), 400, 'no reminders while chat is off');
  await expectOk(c.put('/admin/chat/settings', { enabled: true, name: '마챌 단체카톡방', url: 'https://open.kakao.com/o/gRd5SjYi', reason: '다시 켬', onboarding: { window_days: 30, stall_days: 7, nudge_gap_days: 3 } }, { as: 'admin' }));
  // 공지 만들기와 기록
  const cp = await expectOk(c.get('/admin/chat/compose?days=60', { as: 'b' }));
  ok(Array.isArray(cp.newcomers) && Array.isArray(cp.events) && Array.isArray(cp.groups) && Array.isArray(cp.stories) && cp.chat, 'compose data');
  const welcomeIds = cp.newcomers.slice(0, 2).map(u => u.id);
  ok(welcomeIds.length >= 1, 'there are newcomers to welcome');
  await expectOk(c.post('/admin/chat/posts', { kind: 'welcome', body: '새로 오신 분을 소개합니다', member_ids: welcomeIds }, { as: 'b' }));
  const cp2 = await expectOk(c.get('/admin/chat/compose?days=60', { as: 'b' }));
  ok(!cp2.newcomers.some(u => welcomeIds.includes(u.id)) && cp2.posts[0].kind === 'welcome', 'welcomed members leave the list, post history kept');
  await expectFail(c.post('/admin/chat/posts', { kind: 'custom', body: '' }, { as: 'b' }), 400, 'empty post');
  // 신규 회원 정착
  await expectFail(c.get('/admin/onboarding', { as: 'e' }), 403, 'onboarding admin staff only');
  const ob = await expectOk(c.get('/admin/onboarding?days=365', { as: 'b' }));
  ok(ob.funnel.length === 8 && ob.funnel[0][0] === '가입' && ob.members.length >= 3 && ob.steps.length === 7 && ob.by_next.length === 7, 'onboarding overview');
  const obE = ob.members.find(m => m.id === E.id);
  ok(obE && obE.steps.orientation && obE.steps.chat && obE.done >= 2 && obE.total === 7, 'member steps computed');
  ok(['new', 'progress', 'stalled', 'done'].includes(obE.state), 'member state');
  // 방금 단체카톡방 안내를 받은 회원은 정한 기간 동안 다시 받지 않는다
  const pending = ob.members.find(m => m.next && m.id === target) || ob.members.find(m => m.next);
  ok(pending && !pending.can_nudge, 'recently reminded member waits for the gap');
  const n1 = await expectOk(c.post('/admin/onboarding/nudge', { ids: [pending.id] }, { as: 'b' }));
  ok(n1.sent.length === 0 && n1.skipped.length === 1, 'nudge gap respected');
  const n2 = await expectOk(c.post('/admin/onboarding/nudge', { ids: [pending.id], force: true, note: '이번 주 목요일 정기모임에서 봬요' }, { as: 'b' }));
  ok(n2.sent.length === 1 && n2.sent[0].step === pending.next, 'force nudge sends the next step');
  const doneStep = Object.keys(obE.steps).find(k => obE.steps[k]);
  ok((await expectOk(c.post('/admin/onboarding/nudge', { ids: [E.id], step: doneStep, force: true }, { as: 'b' }))).skipped[0].reason === '이미 한 단계', 'skip steps already done');
  await expectFail(c.post('/admin/onboarding/nudge', { ids: [] }, { as: 'b' }), 400, 'nudge needs ids');
  const ud = await expectOk(c.get(`/admin/users/${pending.id}`, { as: 'b' }));
  ok(ud.onboarding && ud.onboarding.nudge_history.length >= 2 && ud.user.chat_status !== undefined, 'user detail shows onboarding and nudges');
  // 단체 알림 대상
  for (const t of ['chat_none', 'new_members', 'not_onboarded']) ok(typeof (await expectOk(c.get('/admin/broadcast/preview?type=' + t, { as: 'admin' }))).count === 'number', 'segment ' + t);
  const d3 = await expectOk(c.get('/admin/dashboard', { as: 'admin' }));
  ok(d3.kpi.chat_in >= 1 && d3.kpi.chat_rate != null && d3.kpi.newcomers >= 1, 'dashboard chat & newcomer kpis');
  // 감사 로그
  const au3 = await expectOk(c.get('/admin/audit?action=chat', { as: 'admin' }));
  ok(au3.rows.some(r => r.action === 'chat.post') && au3.rows.some(r => r.action === 'chat.remind'), 'chat actions audited');
  console.log('v2.1 단체카톡방·신규 회원 정착 ok');
}
// ───────── v2.2 총괄 관리 (/admin) ─────────
{
  const { deviceOf } = await import('../functions/_lib/owner-routes.js');
  eq(deviceOf('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 KAKAOTALK 10.4.5'), '카카오톡 인앱 · iPhone', 'device summary kakao');
  eq(deviceOf('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36'), 'Chrome · Windows', 'device summary chrome');
  // 총괄 현황
  await expectFail(c.get('/admin/overview', { as: 'b' }), 403, 'overview owner only');
  const ov = await expectOk(c.get('/admin/overview', { as: 'admin' }));
  ok(ov.queues.length === 6 && ov.staff.length >= 2 && ov.members.total >= 3 && ov.checklist.length >= 7 && ov.system.cleanup.length === 3, 'overview shape');
  ok(ov.checklist.some(x => /총괄관리자/.test(x.title)) && ov.checklist.some(x => /백업/.test(x.title)) && ov.checklist.some(x => /운영 주체/.test(x.title)), 'owner checklist covers owners, backup, operator info');
  // 담당 영역
  const B = (await expectOk(c.get('/admin/staff', { as: 'admin' }))).rows.find(r => r.email === 'b@test.kr');
  ok(B && B.scopes === null, 'staff starts with all scopes');
  await expectFail(c.post(`/admin/staff/${B.id}/scopes`, { scopes: ['comms'] }, { as: 'b' }), 403, 'only owner sets scopes');
  await expectOk(c.post(`/admin/staff/${B.id}/scopes`, { scopes: ['comms', 'nope'] }, { as: 'admin' }));
  eq((await expectOk(c.get('/admin/counts', { as: 'b' }))).scopes.join(), 'comms', 'counts expose scopes');
  await expectOk(c.get('/admin/chat', { as: 'b' }), 'in-scope chat');
  await expectOk(c.get('/admin/events', { as: 'b' }), 'in-scope events');
  await expectFail(c.get('/admin/applications', { as: 'b' }), 403, 'out of scope blocked');
  await expectFail(c.get('/admin/kpi/summary', { as: 'b' }), 403, 'kpi out of scope');
  await expectFail(c.post(`/admin/users/${C.id}/leader`, { on: 1, reason: 't' }, { as: 'b' }), 403, 'leader grant needs groups scope');
  await expectOk(c.get('/admin/users', { as: 'b' }), 'reading members allowed');
  await expectOk(c.get(`/admin/users/${C.id}`, { as: 'b' }), 'reading member detail allowed');
  await expectFail(c.post(`/admin/users/${C.id}`, { status: 'dormant', reason: 't' }, { as: 'b' }), 403, 'member changes out of scope');
  await expectOk(c.get('/admin/dashboard', { as: 'b' }), 'dashboard always open');
  await expectOk(c.get('/admin/search?q=' + encodeURIComponent('메이커'), { as: 'b' }), 'search always open');
  await expectOk(c.post(`/admin/staff/${B.id}/scopes`, { scopes: [] }, { as: 'admin' }));
  await expectFail(c.get('/admin/chat', { as: 'b' }), 403, 'no scopes blocks scoped menus');
  await expectOk(c.post(`/admin/staff/${B.id}/scopes`, { scopes: null }, { as: 'admin' }));
  await expectOk(c.get('/admin/applications', { as: 'b' }), 'all scopes restored');
  eq((await expectOk(c.get('/admin/counts', { as: 'b' }))).scopes, null, 'null scopes means everything');
  await expectFail(c.post(`/admin/staff/${admin.id}/scopes`, { scopes: ['comms'] }, { as: 'admin' }), 400, 'owner keeps every scope');
  // 보안·접속
  await expectFail(c.post('/auth/login', { email: 'b@test.kr', password: 'wrong-one' }, { as: 'x' }), 401, 'failed staff login');
  await expectFail(c.get('/admin/security', { as: 'b' }), 403, 'security owner only');
  const sec = await expectOk(c.get('/admin/security', { as: 'admin' }));
  ok(sec.failures.by_email.some(r => r.email === 'b@test.kr' && r.is_staff) && sec.sessions.some(s => s.current) && sec.staff.length >= 2, 'security overview');
  ok(sec.sessions.some(s => s.user_id === B.id), 'staff sessions listed');
  await expectFail(c.post('/admin/security/revoke', { sid: sec.sessions.find(s => s.current).sid }, { as: 'admin' }), 400, 'current session protected');
  ok((await expectOk(c.post('/admin/security/revoke', { user_id: B.id }, { as: 'admin' }))).revoked >= 1, 'revoke staff sessions');
  await expectFail(c.get('/admin/dashboard', { as: 'b' }), 401, 'revoked staff is logged out');
  await expectOk(c.post('/auth/login', { email: 'b@test.kr', password: 'password1' }, { as: 'b' }));
  // 사이트 운영
  ok((await expectOk(c.get('/public/notice'))).applications.open, 'applications open by default');
  await expectFail(c.put('/admin/site', { applications_open: false, reason: 'x' }, { as: 'b' }), 403, 'site owner only');
  await expectFail(c.put('/admin/site', { applications_open: false }, { as: 'admin' }), 400, 'site needs reason');
  await expectFail(c.put('/admin/site', { reason: 'x', banner: { enabled: true, text: '공지', link: 'javascript:alert(1)' } }, { as: 'admin' }), 400, 'banner link checked');
  await expectOk(c.put('/admin/site', { reason: '모집 마감', applications_open: false, applications_closed_message: '1월 모집은 12월 15일에 열립니다', banner: { enabled: true, text: '12월 정기모임 신청 중', link: '/app/#/events', audience: 'all' } }, { as: 'admin' }));
  const nt = await expectOk(c.get('/public/notice'));
  ok(!nt.applications.open && nt.applications.message.includes('12월 15일') && nt.banner.text === '12월 정기모임 신청 중' && nt.banner.audience === 'all' && nt.banner.v > 0, 'notice reflects site settings');
  await expectFail(c.post('/apply', { name: '닫힘', email: 'closed@test.kr', nickname: '닫힘', age: 30, password: 'password1', password2: 'password1', consent_terms: true, consent_privacy: true }), 400, 'apply refused while closed');
  ok((await expectOk(c.get('/admin/site', { as: 'b' }))).site.applications_open === false, 'staff can read site settings');
  await expectOk(c.put('/admin/site', { reason: '기한 지난 공지', applications_open: true, banner: { enabled: true, text: '지난 공지', until: '2020-01-01' } }, { as: 'admin' }));
  const nt2 = await expectOk(c.get('/public/notice'));
  ok(nt2.banner === null && nt2.applications.open, 'expired banner hidden, applications reopened');
  await expectOk(c.put('/admin/site', { reason: '정리', applications_open: true, banner: { enabled: false } }, { as: 'admin' }));
  // 데이터 정리
  await db.prepare("INSERT INTO sessions (token, user_id, expires_at) VALUES ('old-token-1', ?, '2020-01-01 00:00:00')").bind(E.id).run();
  const cu = await expectOk(c.get('/admin/cleanup', { as: 'admin' }));
  ok(cu.tasks.find(t => t.key === 'sessions').count >= 1, 'cleanup counts');
  await expectFail(c.post('/admin/cleanup', { task: 'sessions' }, { as: 'admin' }), 400, 'cleanup needs reason');
  await expectFail(c.post('/admin/cleanup', { task: 'sessions', reason: 'x' }, { as: 'b' }), 403, 'cleanup owner only');
  ok((await expectOk(c.post('/admin/cleanup', { task: 'sessions', reason: '월말 정리' }, { as: 'admin' }))).removed >= 1, 'cleanup removes expired sessions');
  ok((await expectOk(c.get('/admin/audit?action=cleanup', { as: 'admin' }))).rows.length >= 1 && (await expectOk(c.get('/admin/audit?action=staff.scopes', { as: 'admin' }))).rows.length >= 3, 'owner actions audited');
  // D1 제한(한 쿼리에 값 100개)보다 큰 목록도 나눠서 처리한다
  const many = Array.from({ length: 150 }, (_, i) => 900000 + i).concat([E.id]);
  ok((await expectOk(c.post('/admin/chat/members', { ids: many, status: 'verified' }, { as: 'admin' }))).updated === many.length, 'bulk chat status with 151 ids');
  const nb = await expectOk(c.post('/admin/onboarding/nudge', { ids: many }, { as: 'admin' }));
  ok(nb.skipped.length >= 150, 'nudge with 151 ids');
  await expectOk(c.post('/admin/chat/posts', { kind: 'welcome', body: '많은 회원 소개', member_ids: many.slice(0, 100) }, { as: 'admin' }));
  console.log('v2.2 총괄 관리 ok');
}
// ───────── v2.3 검색 노출: 점검표, 검색·AI 유입, 색인 알림(IndexNow) ─────────
{
  const { SITE } = await import('../functions/_site/config.js');
  const { ROUTES } = await import('../functions/_site/generated.js');
  const seoLib = await import('../functions/_lib/seo-routes.js');
  await T([{ k: 'view', a: 'site', p: '/guide/ai-side-project/', t: 'AI로 사이드프로젝트', vid: 'vseo00001', sid: 'sseo00001', f: 1, r: 'chatgpt.com/' }]);
  await T([{ k: 'view', a: 'site', p: '/glossary/', t: '용어 사전', vid: 'vseo00002', sid: 'sseo00002', f: 1, c: 'perplexity.ai / referral' }]);
  await T([{ k: 'view', a: 'site', p: '/guide/ai-side-project/', t: 'AI로 사이드프로젝트', vid: 'vseo00003', sid: 'sseo00003', f: 1, r: 'www.google.com/' }]);
  await expectFail(c.get('/admin/seo', { as: 'e' }), 403, 'seo staff only');
  const seo = await expectOk(c.get('/admin/seo', { as: 'admin' }));
  ok(seo.is_owner && seo.pages.length === ROUTES.length && seo.checklist.length >= 6 && seo.files.some(f => f.url.endsWith('/llms.txt')), 'seo overview');
  ok(seo.traffic.ai_sessions >= 2 && seo.traffic.ai.some(r => r.source === 'AI · ChatGPT') && seo.traffic.ai.some(r => r.source === 'AI · Perplexity'), 'ai referrals counted');
  ok(seo.traffic.search_sessions >= 2 && seo.traffic.search.some(r => r.source === '구글 검색') && seo.traffic.landing.find(p => p.path === '/guide/ai-side-project/').sessions === 2 && !seo.traffic.landing.some(p => p.path === '/app/dashboard'), 'search referrals and landing pages');
  ok(seo.indexnow.enabled && seo.indexnow.first && seo.indexnow.pending_count === ROUTES.length && seo.indexnow.log.length === 0, 'indexnow pending on first run');
  ok(seo.pages.every(p => p.title_len <= 60 && p.desc_len >= 50 && p.desc_len <= 160), 'titles and descriptions within length');
  // 담당 영역: KPI·데이터 담당만 본다
  await expectOk(c.post(`/admin/staff/${B.id}/scopes`, { scopes: ['members'] }, { as: 'admin' }));
  await expectFail(c.get('/admin/seo', { as: 'b' }), 403, 'seo needs data scope');
  await expectOk(c.post(`/admin/staff/${B.id}/scopes`, { scopes: ['members', 'data'] }, { as: 'admin' }));
  ok((await expectOk(c.get('/admin/seo', { as: 'b' }))).is_owner === false, 'data staff can read seo');
  await expectFail(c.post('/admin/seo/indexnow', { scope: 'changed' }, { as: 'b' }), 403, 'indexnow owner only');
  await expectOk(c.post(`/admin/staff/${B.id}/scopes`, { scopes: null }, { as: 'admin' }));

  // 바깥으로 나가는 요청은 가짜 fetch 로 받는다
  const realFetch = globalThis.fetch; const calls = [];
  globalThis.fetch = async (url, init) => { calls.push({ url: String(url), body: JSON.parse(init.body) }); return new Response('', { status: String(url).includes('naver') ? 202 : 200 }); };
  try {
    const sent = await expectOk(c.post('/admin/seo/indexnow', { scope: 'changed' }, { as: 'admin' }));
    eq(sent.sent, ROUTES.length, 'first manual ping sends every page');
    eq(calls.length, 2, 'two endpoints');
    ok(calls[0].url === 'https://api.indexnow.org/indexnow' && calls[1].url === 'https://searchadvisor.naver.com/indexnow', 'endpoints');
    const b0 = calls[0].body;
    ok(b0.host === 'mychallenge.kr' && b0.key === SITE.indexNowKey && b0.keyLocation === `https://mychallenge.kr/${SITE.indexNowKey}.txt` && b0.urlList.includes('https://mychallenge.kr/glossary/') && b0.urlList.every(u => u.startsWith('https://mychallenge.kr/')), 'indexnow body');
    ok(sent.results.every(r => r.ok), 'results ok');
    await expectFail(c.post('/admin/seo/indexnow', { scope: 'all' }, { as: 'admin' }), 400, 'manual ping rate limited');
    const after = await expectOk(c.get('/admin/seo', { as: 'admin' }));
    ok(after.indexnow.pending_count === 0 && after.indexnow.log.length === 1 && after.indexnow.log[0].kind === 'manual' && after.indexnow.log[0].results.length === 2, 'state saved after ping');
    ok((await expectOk(c.get('/admin/audit?action=seo.indexnow', { as: 'admin' }))).rows.length === 1, 'indexnow audited');
    // 자동 알림: 바뀐 것이 없으면 보내지 않는다
    calls.length = 0;
    eq((await seoLib.autoIndexNow(db, 'https://mychallenge.kr')).skipped, 'no-change', 'auto skips when nothing changed');
    eq(calls.length, 0, 'no request when nothing changed');
    // 한 페이지가 바뀐 것처럼 만들면 그 주소만 보낸다
    const last = db.db.prepare('SELECT id, state FROM seo_log WHERE state IS NOT NULL ORDER BY id DESC LIMIT 1').get();
    const st = JSON.parse(last.state); st['/glossary/'] = 'old-hash'; delete st['/guide/ai-side-project/'];
    db.db.prepare('UPDATE seo_log SET state = ? WHERE id = ?').run(JSON.stringify(st), last.id);
    const ch = await seoLib.changedPaths(db);
    ok(ch.paths.length === 2 && ch.paths.includes('/glossary/') && ch.paths.includes('/guide/ai-side-project/'), 'changed paths detected');
    const auto = await seoLib.autoIndexNow(db, 'https://mychallenge.kr');
    ok(auto.sent === 2 && calls.length === 2 && calls[0].body.urlList.length === 2, 'auto sends changed pages only');
    eq((await seoLib.autoIndexNow(db, 'https://mychallenge.kr')).skipped, 'same-version', 'auto runs once per version');
    eq(calls.length, 2, 'no duplicate auto ping');
    // 접수처가 응답하지 않아도 화면은 깨지지 않는다
    globalThis.fetch = async () => { throw new Error('network'); };
    const fail = await seoLib.submitIndexNow('https://mychallenge.kr', ['/']);
    ok(fail.results.every(r => !r.ok && r.status === 0), 'network failure reported');
  } finally { globalThis.fetch = realFetch; }
  // 로컬·미리보기 주소에서 들어온 요청은 자동 알림을 내보내지 않는다
  let waited = 0;
  seoLib.maybeAutoIndexNow({ request: new Request('http://localhost:8788/api/health'), env: {}, waitUntil() { waited++; } }, db);
  seoLib.maybeAutoIndexNow({ request: new Request('https://abc.mychallenge.pages.dev/api/health'), env: {}, waitUntil() { waited++; } }, db);
  eq(waited, 0, 'no auto ping from local or preview hosts');
  console.log('v2.3 검색 노출 ok');
}
// ───────── v2.4.1 닉네임 ─────────
{
  await expectFail(c.post('/apply', { name: '닉없음', email: 'nonick@test.kr', age: 30, password: 'password1', password2: 'password1', consent_terms: true, consent_privacy: true }), 400, 'apply needs nickname');
  await expectFail(c.post('/apply', { name: '중복', email: 'dupnick@test.kr', nickname: '리더a', age: 30, password: 'password1', password2: 'password1', consent_terms: true, consent_privacy: true }), 400, 'apply nickname taken (case-insensitive)');
  await expectFail(c.post('/apply', { name: '골뱅이', email: 'atnick@test.kr', nickname: 'a@b', age: 30, password: 'password1', password2: 'password1', consent_terms: true, consent_privacy: true }), 400, 'apply nickname format');
  await expectOk(c.post('/apply', { name: '새회원', email: 'newnick@test.kr', nickname: '새벽러너', age: 30, password: 'password1', password2: 'password1', consent_terms: true, consent_privacy: true }));
  const ap = (await expectOk(c.get('/admin/applications?status=pending', { as: 'admin' }))).find(a => a.email === 'newnick@test.kr');
  eq(ap.form.nickname, '새벽러너', 'application nickname stored');
  // 신청 뒤에 다른 회원이 같은 닉네임을 먼저 쓰게 되면 승인할 때 숫자를 붙인다
  await expectOk(c.put('/me/profile', { nickname: '새벽러너' }, { as: 'b' }));
  const dc = await expectOk(c.post(`/admin/applications/${ap.id}`, { decision: 'approve' }, { as: 'admin' }));
  ok(dc.nickname === '새벽러너2' && dc.nickname_changed, 'nickname collision resolved on approval');
  await expectOk(c.put('/me/profile', { nickname: '메이커B' }, { as: 'b' }));
  await expectOk(c.post('/auth/login', { email: 'newnick@test.kr', password: 'password1' }, { as: 'nn' }));
  eq((await expectOk(c.get('/me', { as: 'nn' }))).nickname, '새벽러너2', 'member uses approved nickname');
  // 예전 방식: 초대 코드로 가입 (비밀번호 없이 받은 신청서)
  await expectOk(c.post('/apply', { name: '옛신청', email: 'legacy@test.kr', nickname: '옛신청', age: 30, password: 'password1', password2: 'password1', consent_terms: true, consent_privacy: true }));
  const lg = (await expectOk(c.get('/admin/applications?status=pending', { as: 'admin' }))).find(a => a.email === 'legacy@test.kr');
  db.db.prepare('UPDATE applications SET password_hash = NULL WHERE id = ?').run(lg.id);
  // 예전 방식으로 초대 코드만 받은 상태를 만든다
  db.db.prepare("UPDATE applications SET status = 'approved', invite_code = 'MC-LEG001', decided_at = datetime('now') WHERE id = ?").run(lg.id);
  const lgd = { invite_code: 'MC-LEG001' };
  await expectFail(c.post('/auth/register', { invite_code: 'MC-WRONG0', email: 'legacy@test.kr', password: 'password1', name: '옛신청', agree_terms: true, agree_privacy: true }, { as: 'lg' }), 400, 'bad code');
  await expectOk(c.post('/auth/register', { invite_code: lgd.invite_code.toLowerCase(), email: 'legacy@test.kr', password: 'password1', name: '옛신청', agree_terms: true, agree_privacy: true }, { as: 'lg' }));
  eq((await expectOk(c.get('/me', { as: 'lg' }))).nickname, '옛신청', 'legacy register uses application nickname');
  await expectFail(c.post('/auth/register', { invite_code: lgd.invite_code, email: 'legacy@test.kr', password: 'password1', name: '옛신청', agree_terms: true, agree_privacy: true }, { as: 'lg2' }), 400, 'code reuse blocked');
  // 초대 코드만 받고 가입하지 않은 분(예: 예전 신청서)을 운영진이 바로 가입 처리한다 → 임시 비밀번호
  await expectOk(c.post('/apply', { name: '정원', email: 'old2@test.kr', nickname: '옛회원둘', age: 30, password: 'password1', password2: 'password1', consent_terms: true, consent_privacy: true }));
  const o2 = (await expectOk(c.get('/admin/applications?status=pending', { as: 'admin' }))).find(a => a.email === 'old2@test.kr');
  db.db.prepare("UPDATE applications SET password_hash = NULL, status = 'approved', invite_code = 'MC-OLD002' WHERE id = ?").run(o2.id);
  db.db.prepare("DELETE FROM consents WHERE subject_type = 'application' AND subject_id = ? AND kind = 'terms'").run(o2.id);
  ok((await expectOk(c.get('/admin/applications?status=approved', { as: 'admin' }))).some(a => a.id === o2.id), 'invite-only applicant listed');
  const o2d = await expectOk(c.post(`/admin/applications/${o2.id}`, { decision: 'approve' }, { as: 'admin' }));
  ok(o2d.mode === 'joined' && /^mc[0-9a-f]{8}$/.test(o2d.temp_password) && o2d.nickname === '옛회원둘', 'invite-only applicant joined with temp password');
  const o2row = (await expectOk(c.get('/admin/applications?status=joined', { as: 'admin' }))).find(a => a.id === o2.id);
  ok(o2row && o2row.temp_pw && o2row.nickname === '옛회원둘' && !o2row.invite_code, 'listed under joined with temp-password flag');
  await expectFail(c.post('/auth/register', { invite_code: 'MC-OLD002', email: 'old2@test.kr', password: 'password1', name: '정원', agree_terms: true, agree_privacy: true }, { as: 'o2x' }), 400, 'old invite code no longer works');
  await expectOk(c.post('/auth/login', { email: 'old2@test.kr', password: o2d.temp_password }, { as: 'o2' }));
  await expectOk(c.post('/me/onboarding', { agree: true, quiz: { q1: 'b', q2: 'a', q3: 'b' } }, { as: 'o2' }));
  eq(db.db.prepare("SELECT COUNT(*) AS c FROM consents WHERE subject_type = 'user' AND subject_id = ? AND kind = 'terms'").get(o2d.user_id).c, 1, 'terms consent recorded at orientation');
  // 대기 중인 예전 신청서(비밀번호 없음)도 승인하면 임시 비밀번호로 바로 가입
  await expectOk(c.post('/apply', { name: '옛대기', email: 'old3@test.kr', nickname: '옛대기', age: 30, password: 'password1', password2: 'password1', consent_terms: true, consent_privacy: true }));
  const o3 = (await expectOk(c.get('/admin/applications?status=pending', { as: 'admin' }))).find(a => a.email === 'old3@test.kr');
  db.db.prepare('UPDATE applications SET password_hash = NULL WHERE id = ?').run(o3.id);
  ok((await expectOk(c.get('/admin/applications?status=pending', { as: 'admin' }))).find(a => a.id === o3.id).legacy, 'legacy pending flagged');
  const o3d = await expectOk(c.post(`/admin/applications/${o3.id}`, { decision: 'approve' }, { as: 'admin' }));
  ok(o3d.mode === 'joined' && o3d.temp_password, 'legacy pending joined with temp password');
  // 비밀번호를 비워 두고 신청 → 승인하면 임시 비밀번호 → 처음 로그인하면 본인이 정한다
  await expectOk(c.post('/apply', { name: '나중비번', email: 'later@test.kr', nickname: '나중비번', age: 30, consent_terms: true, consent_privacy: true }));
  const lt = (await expectOk(c.get('/admin/applications?status=pending', { as: 'admin' }))).find(a => a.email === 'later@test.kr');
  ok(lt.legacy, 'application without password flagged');
  const ltd = await expectOk(c.post(`/admin/applications/${lt.id}`, { decision: 'approve' }, { as: 'admin' }));
  ok(ltd.mode === 'joined' && /^mc[0-9a-f]{8}$/.test(ltd.temp_password), 'temp password issued on approval');
  ok((await expectOk(c.get('/admin/applications?status=joined', { as: 'admin' }))).find(a => a.id === lt.id).temp_pw, 'joined list shows member still on temp password');
  await expectOk(c.post('/auth/login', { email: 'later@test.kr', password: ltd.temp_password }, { as: 'lt' }));
  eq((await expectOk(c.get('/me', { as: 'lt' }))).must_set_password, 1, 'must set own password');
  await expectFail(c.post('/me/password/set', { next: 'short', confirm: 'short' }, { as: 'lt' }), 400, 'own password too short');
  await expectFail(c.post('/me/password/set', { next: 'mypassword1', confirm: 'mypassword2' }, { as: 'lt' }), 400, 'own password confirm');
  await expectFail(c.post('/me/password/set', { next: ltd.temp_password, confirm: ltd.temp_password }, { as: 'lt' }), 400, 'cannot keep temp password');
  await expectOk(c.post('/me/password/set', { next: 'mypassword1', confirm: 'mypassword1' }, { as: 'lt' }));
  eq((await expectOk(c.get('/me', { as: 'lt' }))).must_set_password, 0, 'flag cleared');
  await expectFail(c.post('/me/password/set', { next: 'mypassword9', confirm: 'mypassword9' }, { as: 'lt' }), 400, 'set only once');
  await expectOk(c.post('/auth/login', { email: 'later@test.kr', password: 'mypassword1' }, { as: 'lt2' }));
  // 운영진이 임시 비밀번호를 다시 발급해도 처음 로그인 때 본인이 정한다
  const reissue = await expectOk(c.post(`/admin/users/${ltd.user_id}`, { temp_password: true }, { as: 'admin' }));
  await expectOk(c.post('/auth/login', { email: 'later@test.kr', password: reissue.temp_password }, { as: 'lt3' }));
  eq((await expectOk(c.get('/me', { as: 'lt3' }))).must_set_password, 1, 'reissued temp password requires own password');
  await expectFail(c.post('/apply', { name: 'x', email: 'pwbad@test.kr', nickname: '비번짧음', age: 30, password: 'short', consent_terms: true, consent_privacy: true }), 400, 'short password still refused when given');
  // 이미 가입한 이메일로는 다시 신청할 수 없다
  await expectFail(c.post('/apply', { name: '또', email: 'legacy@test.kr', nickname: '또신청', age: 30, password: 'password1', password2: 'password1', consent_terms: true, consent_privacy: true }), 400, 'member email cannot apply again');
  // 반려하면 비밀번호를 지운다
  await expectOk(c.post('/apply', { name: '반려', email: 'rej@test.kr', nickname: '반려자', age: 30, password: 'password1', password2: 'password1', consent_terms: true, consent_privacy: true }));
  const rj = (await expectOk(c.get('/admin/applications?status=pending', { as: 'admin' }))).find(a => a.email === 'rej@test.kr');
  await expectOk(c.post(`/admin/applications/${rj.id}`, { decision: 'reject', note: '테스트' }, { as: 'admin' }));
  eq(db.db.prepare('SELECT password_hash FROM applications WHERE id = ?').get(rj.id).password_hash, null, 'password cleared on reject');
  await expectFail(c.put('/me/profile', { nickname: '메이커B' }, { as: 'nn' }), 400, 'profile nickname taken');
  await expectFail(c.put('/me/profile', { nickname: 'x' }, { as: 'nn' }), 400, 'profile nickname too short');
  await expectOk(c.put('/me/profile', { nickname: '아침러너' }, { as: 'nn' }));
  eq((await expectOk(c.get('/me', { as: 'nn' }))).nickname, '아침러너', 'nickname changed');
  await expectOk(c.put('/me/profile', { nickname: '아침러너', phone: '010-1111-2222' }, { as: 'nn' }));
  ok((await expectOk(c.get('/admin/audit?action=nickname.change', { as: 'admin' }))).rows.length === 3, 'nickname changes audited (unchanged nickname not logged)');
  console.log('v2.4.1 닉네임 · v2.5 승인하면 바로 가입 · 비밀번호 나중에 정하기 ok');
}
console.log('\nAPI 전체 흐름 테스트 통과 ✔');
