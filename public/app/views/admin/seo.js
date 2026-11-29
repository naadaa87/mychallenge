// 검색 노출 (v2.3) — 네이버·구글 검색과 AI 답변에 사이트가 잘 나오도록 점검하고, 바뀐 주소를 검색엔진에 알린다
import { api, post, esc, toast, reload, go, bindActions, num, fmtDate, ago, select } from '../../core.js';
import { kpi, hbars, qs, getCounts } from './shared.js';

const KIND = { auto: '자동', manual: '직접' };
const lenChip = (n, lo, hi) => `<span class="chip ${n > hi || n < lo ? 'amber' : ''}">${n}자</span>`;

async function seoPage({ query }) {
  const d = await api('/admin/seo' + qs({ days: query.days }));
  const counts = await getCounts();
  const owner = !!d.is_owner;
  const t = d.traffic, ix = d.indexnow;
  const todo = d.checklist.filter(c => !c.ok && !c.info);
  const lastLog = ix.log[0];
  const resultChips = rs => (rs || []).map(r => `<span class="chip ${r.ok ? 'green' : 'red'}">${esc(r.name)} · ${esc(r.text)}</span>`).join(' ');

  const body = `
    <section class="card own-check">
      <div class="card-head"><h3>검색 노출 점검표</h3><span class="muted small">${todo.length ? `손볼 것 ${todo.length}가지` : '기본은 모두 갖췄습니다'}</span></div>
      <div class="own-checklist">${d.checklist.map(c => `<${c.link ? `a href="${esc(c.link)}" target="_blank" rel="noopener"` : 'div'} class="own-ci ${c.ok ? 'ok' : c.info ? 'info' : 'todo'}">
        <span class="own-ci-mark" aria-hidden="true">${c.ok ? '✓' : c.info ? 'i' : '!'}</span>
        <span><b>${esc(c.title)}</b><small>${esc(c.detail)}</small></span></${c.link ? 'a' : 'div'}>`).join('')}</div>
    </section>

    <section class="adm-sec"><div class="adm-sec-head"><h2>검색과 AI에서 들어온 방문</h2><span class="row">${select('days', [[7, '최근 7일'], [30, '최근 30일'], [90, '최근 90일']], d.days)}</span></div>
      <div class="kpi-grid kpi-4">
        ${kpi('검색엔진에서 온 방문', num(t.search_sessions) + '<small>회</small>', t.total ? `전체 방문 ${num(t.total)}회 중 ${Math.round(t.search_sessions / t.total * 100)}%` : '아직 방문 기록이 없습니다', { accent: true })}
        ${kpi('AI 서비스에서 온 방문', num(t.ai_sessions) + '<small>회</small>', 'ChatGPT, Perplexity, Gemini, Claude 등의 답변에 붙은 링크')}
        ${kpi('공개 페이지', num(d.counts.pages) + '<small>개</small>', `가이드 ${num(d.counts.guides)}편 · 공개 페이퍼 ${num(d.counts.papers)}건`)}
        ${kpi('AI·검색용 구조', num(d.counts.faq_pages) + '<small>쪽</small>', `질문·답 구조화 데이터가 있는 페이지 · 용어 ${num(d.counts.glossary_terms)}개 · 마크다운 판 ${num(d.counts.md)}개`)}
      </div>
    </section>

    <div class="adm-two">
      <section class="card"><div class="card-head"><h3>어디서 들어왔나</h3><a class="small" href="#/kpi?tab=traffic">방문·유입 전체 보기</a></div>
        ${t.search.length || t.ai.length ? hbars([...t.search, ...t.ai].map(r => [r.source, r.sessions]), { unit: '회' }) : '<p class="muted small" style="margin:0">아직 검색엔진이나 AI 서비스에서 들어온 방문이 없습니다. 새 사이트는 검색 결과에 나오기까지 몇 주가 걸립니다. 아래 "직접 해 둘 일"을 먼저 마쳐 주세요.</p>'}
        <p class="small muted" style="margin:10px 0 0">네이버 AI 브리핑과 구글 AI 개요를 누르고 온 방문은 각각 네이버 검색, 구글 검색으로 잡힙니다. 정확한 노출과 클릭 수는 서치어드바이저와 서치콘솔에서 봅니다.</p>
      </section>
      <section class="card"><div class="card-head"><h3>검색으로 처음 도착한 페이지</h3><span class="muted small">위에서부터 많은 순</span></div>
        ${t.landing.length ? `<div class="list">${t.landing.map(p => `<div class="list-item small"><div class="grow"><a href="${esc(d.site.url + p.path)}" target="_blank" rel="noopener"><b>${esc(p.title || p.path)}</b></a><div class="meta">${esc(p.path)}</div></div><span class="chip">${num(p.sessions)}회</span></div>`).join('')}</div>` : '<p class="muted small" style="margin:0">아직 기록이 없습니다.</p>'}
      </section>
    </div>

    <section class="card" style="margin-top:14px">
      <div class="card-head"><h3>검색엔진에 바뀐 주소 알리기</h3><span class="muted small">네이버·빙에 바로 전달됩니다 (IndexNow)</span></div>
      <p class="small" style="margin:0 0 10px">새 글을 올리거나 기존 글을 고쳐 배포하면 <b>바뀐 주소만 자동으로</b> 한 번 알립니다. 검색 로봇이 찾아올 때까지 기다리지 않아도 됩니다. 구글은 이 방식을 쓰지 않으므로 서치콘솔에 사이트맵을 제출해 둡니다.</p>
      ${ix.enabled ? `<div class="notice ${ix.pending_count ? 'warn' : ''}" style="margin-bottom:10px">${ix.pending_count
        ? `${ix.first ? '아직 한 번도 알리지 않았습니다.' : `마지막으로 알린 뒤(${fmtDate(ix.since, true)}) 바뀐 페이지가 있습니다.`} 알릴 주소 <b>${num(ix.pending_count)}개</b>: ${ix.pending.slice(0, 6).map(p => `<code>${esc(p)}</code>`).join(' ')}${ix.pending_count > 6 ? ' …' : ''}`
        : `알릴 주소가 없습니다. 지금 공개된 내용은 ${lastLog ? fmtDate(lastLog.created_at, true) + '에' : '이미'} 알렸습니다.`}</div>
        ${owner ? `<div class="btn-row"><button class="btn primary sm" data-act="ping" data-scope="changed" ${ix.pending_count ? '' : 'disabled'}>바뀐 주소 알리기</button><button class="btn sm" data-act="ping" data-scope="all" data-confirm="공개 페이지 전체 주소를 네이버와 빙에 다시 알릴까요? 자주 보내면 검색엔진이 받지 않으니 꼭 필요할 때만 눌러 주세요.">전체 다시 알리기</button></div>` : '<p class="small muted" style="margin:0">직접 알리기는 총괄관리자만 할 수 있습니다.</p>'}` : '<div class="notice warn">색인 알림 키가 없습니다.</div>'}
      ${ix.log.length ? `<div class="table-wrap" style="margin-top:12px"><table class="tbl compact"><thead><tr><th>언제</th><th>방식</th><th class="num">주소</th><th>결과</th></tr></thead><tbody>
        ${ix.log.map(l => `<tr><td><small>${fmtDate(l.created_at, true)}</small></td><td>${KIND[l.kind] || l.kind}${l.actor ? ` <small class="muted">· ${esc(l.actor)}</small>` : ''}</td><td class="num">${num(l.url_count)}</td><td>${resultChips(l.results) || '<span class="muted small">보내는 중</span>'}</td></tr>`).join('')}
      </tbody></table></div>` : '<p class="small muted" style="margin:10px 0 0">아직 알린 기록이 없습니다. 배포한 뒤 누군가 홈페이지를 열면 자동으로 첫 알림이 나갑니다.</p>'}
    </section>

    <div class="adm-two" style="margin-top:14px">
      <section class="card"><div class="card-head"><h3>직접 해 둘 일</h3><span class="muted small">계정 로그인이 필요해 운영자가 직접 합니다</span></div>
        <ol class="steps-list small">
          <li><b>네이버 서치어드바이저</b> — <a href="https://searchadvisor.naver.com/console/board" target="_blank" rel="noopener">웹마스터 도구</a>에서 요청 → 사이트맵 제출에 <code>sitemap.xml</code>, RSS 제출에 <code>rss.xml</code>을 넣습니다. 한 번만 하면 됩니다.</li>
          <li><b>구글 서치콘솔</b> — <a href="https://search.google.com/search-console" target="_blank" rel="noopener">속성 추가</a>로 사이트를 등록하고 Sitemaps에 <code>sitemap.xml</code>을 제출합니다. ${d.verification.google ? '' : '확인 코드를 받으면 알려 주세요. 홈페이지에 넣어 드립니다. '}생성형 AI 기능에 사이트를 포함하는 설정도 켜져 있는지 봅니다.</li>
          <li><b>빙 웹마스터 도구</b> — <a href="https://www.bing.com/webmasters" target="_blank" rel="noopener">Bing Webmaster Tools</a>에서 서치콘솔 정보를 가져오면 끝납니다. ChatGPT 검색과 Copilot이 빙의 색인을 함께 씁니다.</li>
          <li><b>Cloudflare 설정 확인</b> — Cloudflare 대시보드의 보안(Security) → 봇(Bots)에서 "AI 봇 차단"이 켜져 있으면 AI 서비스가 홈페이지를 읽지 못합니다. AI 답변에 나오길 원하면 꺼 둡니다.</li>
          <li><b>밖에서 알리기</b> — 네이버 블로그·카페, 브런치, 단체카톡방에는 글 전문을 옮기지 말고 요약과 링크만 올립니다. 원문이 홈페이지여야 검색에서 홈페이지가 먼저 나옵니다.</li>
        </ol>
      </section>
      <section class="card"><div class="card-head"><h3>검색엔진과 AI가 읽는 파일</h3></div>
        <div class="list">${d.files.map(f => `<div class="list-item small"><div class="grow"><b>${esc(f.name)}</b><div class="meta">${esc(f.url)}</div></div><a class="btn sm ghost" href="${esc(f.url)}" target="_blank" rel="noopener">열기</a></div>`).join('')}</div>
        <p class="small muted" style="margin:10px 0 0">모두 배포할 때 자동으로 다시 만들어집니다. llms.txt는 AI가 사이트를 한눈에 파악하도록 주요 페이지와 한 줄 설명을 모아 둔 안내서입니다.</p>
        <div class="btn-row" style="margin-top:10px"><a class="btn sm" href="https://search.google.com/test/rich-results?url=${encodeURIComponent(d.site.url + '/guide/')}" target="_blank" rel="noopener">구글 리치 결과 테스트</a><a class="btn sm" href="https://searchadvisor.naver.com/tools/sitecheck" target="_blank" rel="noopener">네이버 사이트 간단 체크</a></div>
      </section>
    </div>

    <section class="card flush" style="margin-top:14px"><details${query.pages ? ' open' : ''}><summary class="card-head pad" style="cursor:pointer"><h3>검색 결과에 보이는 제목과 설명</h3><span class="muted small">공개 페이지 ${num(d.pages.length)}개 · 눌러서 펼치기</span></summary>
      <div class="table-wrap"><table class="tbl"><thead><tr><th>페이지</th><th>제목</th><th>설명</th><th>고친 날</th></tr></thead><tbody>
        ${d.pages.map(p => `<tr><td><a href="${esc(d.site.url + p.path)}" target="_blank" rel="noopener"><code>${esc(p.path)}</code></a>${p.faq ? `<br><small class="muted">질문·답 ${p.faq}개</small>` : ''}</td>
          <td>${esc(p.title)}<br>${lenChip(p.title_len, 10, 60)}${p.keywords.length ? ` <small class="muted">${esc(p.keywords.slice(0, 3).join(' · '))}</small>` : ''}</td>
          <td><small>${esc(p.description)}</small><br>${lenChip(p.desc_len, 50, 160)}</td><td><small>${esc(p.lastmod)}</small></td></tr>`).join('')}
      </tbody></table></div></details>
    </section>

    <section class="card soft small" style="margin-top:14px"><h3>글을 쓸 때 기억할 것</h3>
      <ul class="steps-list" style="list-style:disc">
        <li><b>한 글에 대표 검색어 하나.</b> 같은 검색어를 노리는 글을 두 편 만들면 서로 경쟁합니다. 겹치면 기존 글을 고칩니다.</li>
        <li><b>결론을 먼저.</b> 글 맨 위 '핵심 요약' 서너 줄과 맨 아래 '자주 묻는 질문' 세 개가 검색 결과의 발췌문과 AI 답변에 가장 자주 쓰입니다.</li>
        <li><b>숫자에는 출처, 글에는 고친 날.</b> 출처가 분명하고 최근에 고친 글이 인용됩니다. 내용이 바뀌면 고친 날을 함께 바꿉니다.</li>
        <li><b>직접 겪은 이야기.</b> 그룹의 실제 숫자와 회고(프로젝트 페이퍼)는 다른 곳에 없는 내용이라 가장 힘이 셉니다.</li>
      </ul>
      <p class="muted" style="margin:8px 0 0">자세한 방법은 저장소의 <code>docs/SEO-가이드.md</code>에 있습니다. 새 글이 필요하면 주제만 알려 주셔도 됩니다.</p>
    </section>`;
  return { title: '검색 노출', sub: '네이버·구글 검색과 AI 답변에 홈페이지가 잘 나오는지 점검하고, 바뀐 주소를 검색엔진에 알립니다.', body, mount(root) {
    const sel = root.querySelector('select[name=days]');
    if (sel) sel.addEventListener('change', () => go('#/seo' + qs({ days: sel.value })));
    bindActions(root, { async ping(el) {
      const r = await post('/admin/seo/indexnow', { scope: el.dataset.scope });
      const okAll = r.results.every(x => x.ok);
      toast(`${num(r.sent)}개 주소를 알렸습니다 · ${r.results.map(x => `${x.name}: ${x.text}`).join(' / ')}`, !okAll);
      reload();
    } });
  } };
}

export const seoAdmin = { seo: seoPage };
