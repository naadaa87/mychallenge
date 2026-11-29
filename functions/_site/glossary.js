// 용어 사전 (/glossary/) — "○○란?", "○○ 뜻" 같은 검색과 AI 답변에 쓰이도록 한 낱말을 한두 문장으로 푼다.
// 뜻풀이는 그 문장만 떼어 읽어도 통하게 쓰고, 숫자와 제도는 가이드 글에서 출처를 밝힌 것만 적는다.
import { SITE } from './config.js';
import { esc, h } from './layout.js';
import { guideBySlug } from './guides.js';
import { DEFAULT_SETTINGS as D } from '../_lib/rules.js';

const A = D.attendance_default;
const g = slug => ['/guide/' + slug + '/', guideBySlug[slug].short];

// [묶음 이름, 묶음 id, [[id, 낱말, 다른 이름, 뜻풀이, [링크, 링크 글자]] ...]]
export const GLOSSARY = [
  ['기본 개념', 'basic', [
    ['side-project', '사이드프로젝트', 'side project', '본업과 별개로 목표와 기간을 정해 프로젝트 단위로 해 보는 일입니다. 돈을 버는 것이 목적일 수도 있고, 배우거나 만들어 보는 것이 목적일 수도 있습니다. 마이챌린지는 작게 만들어 모르는 사람에게 한 번 팔아 보는 데까지 가 보기를 권합니다.', g('side-project-start')],
    ['side-job', '부업', '', '본업 외에 추가로 소득을 얻으려고 하는 일입니다. 시간을 그대로 파는 일부터 자기 상품을 만들어 파는 일까지 폭이 넓어서, 무엇을 할지보다 내가 가진 것에서 출발하는지가 중요합니다.', g('side-job-ideas')],
    ['n-job', 'N잡', 'N잡러', '두 가지 이상의 일을 함께 하는 것, 또는 그렇게 일하는 사람을 가리키는 말입니다. 통계청 자료를 분석한 보도에 따르면 부업을 한 적이 있는 취업자는 2024년 2분기 월평균 67만 6천 명이었습니다.', g('n-job-statistics')],
    ['dual-job', '겸업', '겸직', '회사에 다니면서 다른 일을 함께 하는 것입니다. 법이 직장인의 겸업을 일률적으로 막지는 않지만, 회사는 취업규칙이나 근로계약으로 겸업을 제한하거나 미리 신고하게 할 수 있습니다. 공무원은 영리 업무가 금지되고 겸직에는 허가가 필요합니다.', g('side-job-company-rules')],
    ['solo-business', '1인 창조기업', '', '혼자 또는 소수의 공동사업자가 직원 없이 운영하는 사업체를 가리키는 말로, 중소벤처기업부가 해마다 실태조사를 발표합니다. 2025년 조사(2023년 기준)에서는 116만 2,529개로 집계됐습니다.', g('n-job-statistics')],
    ['community', '사이드프로젝트 모임', '사이드프로젝트 커뮤니티', '사이드프로젝트를 하려는 사람들이 함께 공부하거나 팀을 이루거나 정보를 나누는 모임입니다. 크게 스터디형, 팀 빌딩형, 커뮤니티형으로 나뉘고, 지금 내 단계에 맞는 유형을 고르는 것이 중요합니다.', g('side-project-community')],
  ]],
  ['실행할 때 쓰는 말', 'practice', [
    ['mvp', 'MVP', '최소 기능 제품', '고객의 반응을 확인할 수 있는 가장 작은 버전입니다. 완성품이 아니라 상세 페이지 하나, 샘플 몇 개, 사전 신청 폼처럼 바깥사람이 보고 반응할 수 있는 것이면 됩니다.', g('first-sale-12-weeks')],
    ['customer-interview', '고객 인터뷰', '', '무언가를 만들기 전에 고객이 될 만한 사람을 만나, 그 문제를 지금 어떻게 해결하고 있는지 듣는 일입니다. "사시겠어요?"처럼 앞으로의 의견을 묻지 않고 지난번에 실제로 한 행동을 묻는 것이 요령입니다.', g('customer-interview-questions')],
    ['pre-order', '사전 신청', '', '상품이 나오기 전에 살 생각이 있는 사람의 연락처나 예약을 미리 받는 것입니다. 만들기 전에 수요를 가늠하는 방법으로 씁니다.', g('first-sale-12-weeks')],
    ['first-sale', '첫 매출', '', '모르는 사람이 처음으로 돈을 낸 매출입니다. 마이챌린지는 가족·지인·회원이 아닌 외부 고객이 결제했고, 증빙이 있으며, 환불된 금액을 뺀 매출만 첫 매출로 확인합니다.', g('first-sale-12-weeks')],
    ['repeat-sale', '반복 매출', '', '한 번으로 끝나지 않고 다시 팔리는 매출입니다. 재구매나 정기 고객이 생겼다는 뜻이며, 마이챌린지 수익목표의 다섯 번째 단계입니다.', ['/goals/', '수익목표']],
    ['first-10-price', '첫 10명 가격', '', '정가를 먼저 밝힌 뒤, 처음 사 주는 사람에게 인원과 기한을 정해 낮춰 받는 가격입니다. 무료로 나눠 주는 것과 달리 실제로 돈을 내는 사람이 있는지 확인할 수 있습니다.', g('pricing-first-product')],
    ['hourly-profit', '시간당 순수익', '', '외부 매출에서 총 비용을 뺀 금액을 들인 시간으로 나눈 값입니다. 프로젝트가 시간을 그대로 파는 구조였는지, 할수록 쌓이는 구조였는지를 보여 줍니다.', g('project-paper')],
    ['break-even', '손익분기점', '', '번 돈과 쓴 돈이 같아지는 지점입니다. 중소벤처기업부의 2025년 1인 창조기업 실태조사에서는 창업 후 손익분기점까지 평균 29.8개월이 걸렸습니다.', g('n-job-statistics')],
    ['check-in', '체크인', '주간 체크인', '그룹이 정해진 시간에 모여 지난주에 끝낸 것, 이번 주에 끝낼 것, 막힌 것을 짧게 나누는 자리입니다. 무언가를 결정하는 회의가 아니라 진행을 확인하는 자리라서 15분이면 충분합니다.', g('weekly-checkin')],
    ['retrospective', '회고', '', '프로젝트나 한 주를 돌아보며 잘된 것, 안 된 것, 다음에 바꿀 것을 정리하는 일입니다. 마이챌린지는 그룹을 마칠 때 이 내용을 프로젝트 페이퍼로 남깁니다.', g('project-paper')],
  ]],
  ['돈과 제도', 'money', [
    ['withholding', '원천징수', '', '돈을 주는 쪽이 세금을 미리 떼어 내고 나머지를 주는 것입니다. 확정된 세금이 아니라 미리 낸 세금이어서, 다음 해 5월 종합소득세 신고에서 다시 계산합니다.', g('side-income-tax')],
    ['tax-33', '3.3%', '', '사업소득을 지급할 때 미리 떼는 세금의 비율입니다. 소득세 3%와 지방소득세 0.3%를 합친 숫자입니다.', g('side-income-tax')],
    ['tax-88', '8.8%', '', '강연료나 원고료 같은 인적 용역 기타소득을 지급할 때 떼는 비율입니다. 받은 돈의 60%를 필요경비로 보고 나머지 40%에 22%(소득세 20%, 지방소득세 2%)를 매긴 값입니다.', g('side-income-tax')],
    ['business-income', '사업소득', '', '독립적으로 계속·반복해서 하는 일의 대가로 얻는 소득입니다. 디자인 외주, 원고 작성, 강의를 업으로 삼아 받는 돈이 여기에 해당합니다.', g('side-income-tax')],
    ['other-income', '기타소득', '', '계속하는 일이 아니라 일시적으로 생긴 소득입니다. 한두 번 받은 강연료나 원고료가 대표적이며, 필요경비를 뺀 기타소득금액이 연 300만 원 이하면 분리과세를 고를 수 있습니다.', g('side-income-tax')],
    ['income-tax', '종합소득세', '', '1년 동안의 소득을 합쳐 다음 해 5월에 신고하고 내는 세금입니다. 직장인이라도 사업소득이 있거나 기타소득금액이 연 300만 원을 넘으면 따로 신고해야 합니다.', g('side-income-tax')],
    ['separate-taxation', '분리과세', '', '다른 소득과 합치지 않고 원천징수로 세금을 끝내는 방식입니다. 기타소득금액이 연 300만 원 이하일 때 종합과세와 견줘 유리한 쪽을 고를 수 있습니다.', g('side-income-tax')],
    ['business-registration', '사업자등록', '', '사업을 시작했음을 세무서에 알리고 사업자등록번호를 받는 절차입니다. 사업 개시일부터 20일 이내에 관할 세무서나 국세청 홈택스에서 신청해야 합니다.', g('side-job-business-registration')],
    ['simplified-taxpayer', '간이과세자', '', '직전 연도 매출(공급대가)이 1억 400만 원에 못 미치는 개인사업자에게 적용되는 과세 유형입니다. 부가가치세를 업종별 부가가치율로 간단하게 계산하고 1년에 한 번 신고합니다.', g('side-job-business-registration')],
    ['mail-order', '통신판매업 신고', '', '온라인으로 상품을 파는 사업자가 전자상거래법에 따라 하는 신고입니다. 직전년도 거래횟수가 50회 미만이거나 간이과세자이면 신고하지 않을 수 있습니다.', g('side-job-business-registration')],
    ['work-rules', '취업규칙', '', '회사가 근로 조건과 지켜야 할 규율을 정해 둔 규칙입니다. 상시 10명 이상 사업장은 취업규칙을 만들어 신고해야 하며, 겸업 제한이나 사전 승인 조항이 여기에 들어 있는 경우가 많습니다.', g('side-job-company-rules')],
    ['extra-income-premium', '보수 외 소득월액보험료', '', '직장가입자의 월급 외 소득이 연 2,000만 원을 넘을 때, 넘는 금액에 대해 본인에게 따로 부과되는 건강보험료입니다.', g('side-job-business-registration')],
  ]],
  ['마이챌린지에서 쓰는 말', 'machal', [
    ['machal', '마이챌린지', '마챌', `정기모임에서 사업 아이디어와 시장, 트렌드, AI 활용, 사이드프로젝트를 함께 살펴보고, 관심이 맞는 사람끼리 학습그룹과 도전그룹을 만들어 성과와 수익에 도전하는 커뮤니티입니다. 수익을 보장하지 않고, 강의나 코칭을 팔지 않습니다.`, ['/about/', '마챌 소개']],
    ['regular-meeting', '정기모임', '', '한 달에 한 번 이상 열리는 마이챌린지의 중심 모임입니다. 회원과 운영진이 사업 아이디어, 시장, 트렌드, AI 활용, 사이드프로젝트 이야기를 짧게 발제하고, 새 그룹을 소개하며 함께할 사람을 찾습니다.', ['/programs/', '정기모임·프로그램']],
    ['study-group', '학습그룹', '', '한 분야를 정해 함께 공부하고 정리하는 마이챌린지의 그룹입니다. 학습그룹에서 시작해 도전그룹으로 이어 갈 수 있습니다.', ['/how-it-works/', '함께하는 방식']],
    ['challenge-group', '도전그룹', '', '하나의 프로젝트를 정해 매출, 고객, 사용자 같은 숫자 목표를 세우고 성과와 수익에 도전하는 마이챌린지의 그룹입니다.', ['/how-it-works/', '함께하는 방식']],
    ['group-leader', '그룹리더', '', '학습그룹이나 도전그룹을 만들고 이끄는 회원입니다. 회원 누구나 신청할 수 있고, 운영진의 승인을 받은 뒤 그룹을 열 수 있습니다. 목표와 모임 방식, 출석 규칙을 정해 먼저 공개합니다.', ['/how-it-works/', '함께하는 방식']],
    ['attendance-code', '출석 코드', '', '그룹 모임이 시작될 때 그룹리더가 여는 숫자 4자리 코드입니다. 그룹원이 회원 공간에서 이 코드를 입력하면 출석이 기록됩니다.', ['/how-it-works/', '함께하는 방식']],
    ['excused', '공결', '', `모임이 시작되기 전에 불참 사유를 남기면 인정되는 결석입니다. 출석률을 계산할 때 빼며, 마이챌린지 그룹의 기본값은 최대 ${A.excuse_limit}번입니다.`, g('study-group-rules')],
    ['challenge-log', '도전 기록', '', '그룹원이 계획이 아니라 이번 주에 실제로 한 일을 남기는 기록입니다. 누가 무엇을 했는지 보이게 해서 무임승차를 줄이고, 나중에 프로젝트 페이퍼의 바탕이 됩니다.', g('why-group')],
    ['revenue-goal', '수익목표', '', '마이챌린지 그룹이 함께 올라가는 여섯 단계입니다. 배움, 실행, 첫 반응, 첫 매출, 반복 매출, 성장 순서이며, 도전그룹은 어디까지 갈지를 숫자로 정합니다.', ['/goals/', '수익목표']],
    ['demo-day', '성과발표회', '데모데이', '시즌마다 그룹들이 목표와 결과, 숫자, 배운 점을 발표하는 자리입니다. 목표에 닿지 못한 그룹과 중간에 멈춘 그룹도 발표합니다.', g('demo-day-presentation')],
    ['project-paper', '프로젝트 페이퍼', '마챌 페이퍼', '그룹이 함께한 기간 동안 무엇을 만들고 얼마를 팔았으며 무엇을 배웠는지 남기는 회고 문서입니다. 매출이 있었는지, 고객 수의 구간, 들인 시간은 항상 공개합니다.', g('project-paper')],
    ['asset-check', '자기 자산 진단', '', '회원이 가입한 뒤 자신이 가진 기술, 경험, 사람, 채널, 공간과 장비를 정리해 보는 과정입니다. 맞는 그룹과 아이디어를 찾는 출발점으로 씁니다.', g('side-project-start')],
    ['office-hour', '오피스아워', '', '막힌 그룹이 운영진이나 먼저 해 본 회원과 시간을 잡아 함께 문제를 보는 자리입니다.', ['/programs/', '정기모임·프로그램']],
    ['level', '회원 등급', '활동 포인트', '게스트(L0)부터 마스터(L5)까지 여섯 단계로, 돈으로 살 수 없고 모임 참석과 기록 같은 실행으로만 오릅니다.', ['/levels/', '등급과 포인트']],
  ]],
];

export const glossaryTerms = () => GLOSSARY.flatMap(([, , terms]) => terms);

export function glossaryPage() {
  const crumbs = [['홈', '/'], ['가이드', '/guide/'], ['용어 사전', '/glossary/']];
  const n = glossaryTerms().length;
  const term = ([id, name, alias, def, link]) => `<div class="term" id="term-${id}"><dt>${esc(name)}${alias ? ` <span class="term-alias">${esc(alias)}</span>` : ''}</dt><dd><p>${esc(def)}</p>${link ? `<a class="term-more" href="${link[0]}">${esc(link[1])}</a>` : ''}</dd></div>`;
  return {
    path: '/glossary/', slug: 'glossary', md: '/glossary/index.md', published: '2026-11-29', modified: '2026-11-29',
    title: `사이드프로젝트 용어 사전: 부업·세금·모임 운영에서 자주 쓰는 말 ${n}가지`,
    description: '사이드프로젝트와 부업을 시작할 때 자주 만나는 말을 쉬운 문장으로 풀었습니다. MVP, 첫 매출, 원천징수 3.3%와 8.8%, 간이과세자, 통신판매업 신고, 학습그룹과 도전그룹까지 한곳에서 찾아보세요.',
    crumbs,
    pageType: 'CollectionPage',
    pageLdExtra: base => ({ mainEntity: { '@id': base + '/glossary/#terms' } }),
    jsonld: [base => ({
      '@context': 'https://schema.org', '@type': 'DefinedTermSet', '@id': base + '/glossary/#terms',
      name: `${SITE.name} 사이드프로젝트 용어 사전`, inLanguage: 'ko-KR', url: base + '/glossary/',
      hasDefinedTerm: glossaryTerms().map(([id, name, alias, def]) => ({ '@type': 'DefinedTerm', '@id': `${base}/glossary/#term-${id}`, name, ...(alias ? { alternateName: alias } : {}), description: def, url: `${base}/glossary/#term-${id}`, inDefinedTermSet: { '@id': base + '/glossary/#terms' } })),
    })],
    body: `${h.pageHero('용어 사전', '사이드프로젝트 용어 사전', `처음 시작하면 낯선 말부터 막힙니다. 자주 쓰는 말 ${n}가지를 한두 문장으로 풀고, 더 읽을 글을 붙였습니다. 숫자와 제도는 각 가이드 글에 출처를 밝혀 두었습니다.`, crumbs)}
<div class="wrap glossary">
  <nav class="cat-nav" aria-label="용어 묶음">${GLOSSARY.map(([label, id, terms]) => `<a href="#g-${id}">${label}<span>${terms.length}</span></a>`).join('')}</nav>
  ${GLOSSARY.map(([label, id, terms]) => `<section class="cat-sec" id="g-${id}"><h2>${label}</h2><dl class="terms">${terms.map(term).join('')}</dl></section>`).join('')}
  <p class="article-note">세금과 신고 기준은 2026년 11월 기준의 일반적인 설명입니다. 실제 신고 전에는 국세청 안내나 세무사 상담으로 확인하세요.</p>
</div>
${h.cta('말보다 해 보는 게 빠릅니다', '정기모임에서 함께할 사람을 만나고, 그룹으로 직접 해 보세요.', undefined, ['/guide/', '가이드 읽기'])}`,
  };
}
