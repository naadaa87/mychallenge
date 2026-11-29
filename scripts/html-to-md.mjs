// 공개 페이지 본문(HTML)을 마크다운으로 바꾼다. llms.txt가 가리키는 마크다운 판과 llms-full.txt를 만들 때 쓴다.
// 이 사이트가 쓰는 태그만 다루는 작은 변환기다. 꾸밈 요소(그림, 버튼, 사이드바, 안내 상자)는 버리고 글만 남긴다.

const ENT = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&nbsp;': ' ', '&middot;': '·' };
const decode = s => s.replace(/&(amp|lt|gt|quot|#39|nbsp|middot);/g, m => ENT[m]);
const squeeze = s => s.replace(/[ \t\r\n]+/g, ' ').trim();

// 통째로 버릴 덩어리
const DROP = [
  /<script[\s\S]*?<\/script>/g, /<style[\s\S]*?<\/style>/g, /<svg[\s\S]*?<\/svg>/g,
  /<nav[\s\S]*?<\/nav>/g, /<form[\s\S]*?<\/form>/g, /<button[\s\S]*?<\/button>/g,
  /<aside class="side[^"]*"[\s\S]*?<\/aside>/g, /<figure[\s\S]*?<\/figure>/g, /<img\b[^>]*>/g,
  /<section class="cta"[\s\S]*?<\/section>/g, /<section class="sec sec-tint"><div class="wrap"><div class="sec-head"><p class="eyebrow">이어서 읽기[\s\S]*?<\/section>/g,
  /<div class="article-foot"[\s\S]*?<\/div>/g, /<p class="article-about"[\s\S]*?<\/p>/g, /<p class="article-meta"[\s\S]*?<\/p>/g,
  /<p class="eyebrow"[\s\S]*?<\/p>/g, /<div class="spot[^"]*"[\s\S]*?<\/div>/g, /<div class="ph-art[^"]*"[\s\S]*?<\/div>/g,
  /<div class="mock[^"]*"[\s\S]*?<\/div>/g, /<[^>]+\bhidden\b[^>]*>[\s\S]*?<\/(section|p|span|div)>/g,
];

export function htmlToMd(html, base = '') {
  let s = String(html);
  for (const re of DROP) s = s.replace(re, '');
  const abs = href => (/^https?:/.test(href) ? href : href.startsWith('/') ? base + href : href);

  // 글자 꾸밈 → 마크다운
  const inline = t => squeeze(decode(t
    .replace(/<br\s*\/?>/g, ' ')
    .replace(/<a\b[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/g, (_, href, text) => { const label = squeeze(text.replace(/<[^>]+>/g, '')); return label ? (href.startsWith('#') ? label : `[${label}](${abs(href)})`) : ''; })
    .replace(/<(b|strong)\b[^>]*>([\s\S]*?)<\/\1>/g, (_, __, t2) => { const x = squeeze(t2.replace(/<[^>]+>/g, '')); return x ? `**${x}**` : ''; })
    .replace(/<(em|i)\b[^>]*>([\s\S]*?)<\/\1>/g, '$2')
    .replace(/<code\b[^>]*>([\s\S]*?)<\/code>/g, '`$1`')
    .replace(/<\/?(p|div|small|li|dt|dd|h\d|span)\b[^>]*>/g, ' ')
    .replace(/<[^>]+>/g, ''))).replace(/ +([.,])/g, '$1');

  const blocks = [];
  const keep = md => { blocks.push(md); return `\n\n\u0000${blocks.length - 1}\u0000\n\n`; };

  // 표
  s = s.replace(/<table[\s\S]*?<\/table>/g, t => {
    const rows = [...t.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].map(r => [...r[1].matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/g)].map(c => inline(c[1]).replace(/\|/g, '/')));
    if (!rows.length) return '';
    const hasHead = /<thead/.test(t);
    const head = hasHead ? rows[0] : rows[0].map(() => '');
    const body = hasHead ? rows.slice(1) : rows;
    const line = r => `| ${r.join(' | ')} |`;
    return keep([line(head), line(head.map(() => '---')), ...body.map(line)].join('\n'));
  });
  // 그대로 복사해 쓰는 양식
  s = s.replace(/<pre\b[^>]*>([\s\S]*?)<\/pre>/g, (_, t) => keep('```\n' + decode(t.replace(/<[^>]+>/g, '')).trim() + '\n```'));
  // 자주 묻는 질문
  s = s.replace(/<details[^>]*>\s*<summary>([\s\S]*?)<\/summary>([\s\S]*?)<\/details>/g, (_, q, a) => keep(`**Q. ${inline(q)}**\n\n${inline(a)}`));
  // 안내 상자
  s = s.replace(/<div class="callout[^"]*"><strong>([\s\S]*?)<\/strong><p>([\s\S]*?)<\/p><\/div>/g, (_, t, b) => keep(`> **${inline(t)}** ${inline(b)}`));
  // 용어 사전
  s = s.replace(/<div class="term"[^>]*><dt>([\s\S]*?)<\/dt><dd>([\s\S]*?)<\/dd><\/div>/g, (_, t, d) => keep(`- **${inline(t.replace(/<span class="term-alias">([\s\S]*?)<\/span>/, '($1)'))}**: ${inline(d)}`));
  // 목록 (이 사이트는 목록을 겹쳐 쓰지 않는다)
  s = s.replace(/<(ul|ol)\b[^>]*>([\s\S]*?)<\/\1>/g, (_, tag, body) => {
    const items = [...body.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/g)].map(m => inline(m[1])).filter(Boolean);
    return items.length ? keep(items.map((it, i) => (tag === 'ol' ? `${i + 1}. ` : '- ') + it).join('\n')) : '';
  });
  // 제목과 문단
  s = s.replace(/<h1\b[^>]*>([\s\S]*?)<\/h1>/g, (_, t) => keep('# ' + inline(t)));
  s = s.replace(/<h2\b[^>]*>([\s\S]*?)<\/h2>/g, (_, t) => keep('## ' + inline(t)));
  s = s.replace(/<h3\b[^>]*>([\s\S]*?)<\/h3>/g, (_, t) => keep('### ' + inline(t)));
  s = s.replace(/<h4\b[^>]*>([\s\S]*?)<\/h4>/g, (_, t) => keep('#### ' + inline(t)));
  s = s.replace(/<p\b[^>]*>([\s\S]*?)<\/p>/g, (_, t) => { const x = inline(t); return x ? keep(x) : ''; });
  // 카드처럼 굵은 제목 + 설명으로 된 조각
  s = s.replace(/<(div|li|figcaption)\b[^>]*>\s*<b>([\s\S]*?)<\/b>([\s\S]*?)<\/\1>/g, (_, __, t, rest) => keep(`- **${inline(t)}** ${inline(rest)}`.trim()));

  // 남은 태그를 걷어 내고, 자리 표시를 되돌린다
  s = decode(s.replace(/<[^>]+>/g, '\n'));
  s = s.split('\n').map(l => l.trim()).filter(l => l && (/^\u0000\d+\u0000$/.test(l) || l.length > 1)).map(l => (/^\u0000(\d+)\u0000$/.test(l) ? blocks[Number(l.slice(1, -1))] : l)).join('\n\n');
  // 자리 표시가 다른 블록 안에 들어간 경우(표 속 목록 등)까지 풀어 준다
  for (let i = 0; i < 3 && /\u0000\d+\u0000/.test(s); i++) s = s.replace(/\u0000(\d+)\u0000/g, (_, n) => blocks[Number(n)]);
  return s.replace(/\n{3,}/g, '\n\n').trim() + '\n';
}
