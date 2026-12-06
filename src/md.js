// AI 정리 결과(마크다운) → 화면 HTML. 작은 해석기라 필요한 문법만 다룬다.
// 모든 글자는 먼저 HTML 을 막고(escape) 우리가 만든 태그만 넣는다 → 정리 결과에 섞인 태그가 실행되지 않는다.
import { esc } from './ui.js';

function inline(text) {
  let t = esc(String(text ?? ''));
  t = t.replace(/`([^`\n]+)`/g, '<code>$1</code>');
  t = t.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
  t = t.replace(/(^|[\s(,.'"“”‘’\-])\*([^*\n]+)\*/g, '$1<em>$2</em>');
  t = t.replace(/~~([^~\n]+)~~/g, '<del>$1</del>');
  t = t.replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
  return t;
}

const isTodo = (line) => /^[-*+]\s+\[( |x|X)\]\s+/.test(line.trim());

/** 마크다운 → HTML 문자열 */
export function renderMarkdown(src) {
  const lines = String(src ?? '').replace(/\r\n?/g, '\n').split('\n');
  const out = [];
  let i = 0;
  const cells = (row) => row.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());

  while (i < lines.length) {
    const t = lines[i].trim();
    if (!t) { i++; continue; }

    // 제목 (# → h2 자리)
    const mh = /^(#{1,5})\s+(.*)$/.exec(t);
    if (mh) {
      // # 과 ## 은 같은 큰 제목(h2)으로 — AI 정리는 ## 를 큰 마디, ### 를 작은 마디로 쓴다
      const lvl = mh[1].length <= 2 ? 2 : Math.min(mh[1].length, 4);
      out.push(`<h${lvl}>${inline(mh[2])}</h${lvl}>`);
      i++;
      continue;
    }

    // 구분선
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(t)) { out.push('<hr>'); i++; continue; }

    // 인용
    if (t.startsWith('>')) {
      const buf = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) { buf.push(lines[i].trim().replace(/^>\s?/, '')); i++; }
      out.push(`<blockquote>${inline(buf.join(' '))}</blockquote>`);
      continue;
    }

    // 표
    if (t.startsWith('|') && i + 1 < lines.length && /^\s*\|?[\s:|-]*-{2,}[\s:|-]*$/.test(lines[i + 1])) {
      const head = cells(lines[i]);
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) { rows.push(cells(lines[i])); i++; }
      out.push(`<div class="tbl"><table><thead><tr>${head.map((c) => `<th>${inline(c)}</th>`).join('')}</tr></thead>
        <tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`);
      continue;
    }

    // 할 일 목록 (- [ ] …)
    if (isTodo(t)) {
      const items = [];
      while (i < lines.length && isTodo(lines[i])) {
        const done = /\[(x|X)\]/.test(lines[i].trim());
        const text = lines[i].trim().replace(/^[-*+]\s+\[( |x|X)\]\s+/, '');
        items.push(`<li class="${done ? 'done' : ''}"><i class="box" aria-hidden="true"></i><span>${inline(text)}</span></li>`);
        i++;
      }
      out.push(`<ul class="todo">${items.join('')}</ul>`);
      continue;
    }

    // 목록 (들여쓴 줄은 앞 항목의 하위 목록)
    if (/^([-*+]|\d{1,2}[.)])\s+/.test(t)) {
      const ordered = /^\d/.test(t);
      const items = [];
      while (i < lines.length) {
        const raw = lines[i];
        const lt = raw.trim();
        if (!lt) {
          if (i + 1 < lines.length && /^([-*+]|\d{1,2}[.)])\s+/.test(lines[i + 1].trim())) { i++; continue; }
          break;
        }
        const indent = raw.length - raw.trimStart().length;
        if (isTodo(lt)) break;
        const m = /^([-*+]|\d{1,2}[.)])\s+(.*)$/.exec(lt);
        if (m && indent >= 2 && items.length) items[items.length - 1].subs.push({ text: m[2], ordered: /^\d/.test(lt) });
        else if (m) items.push({ text: m[2], ordered: /^\d/.test(lt), subs: [] });
        else if (indent >= 2 && items.length) items[items.length - 1].text += ' ' + lt;
        else break;
        i++;
      }
      const li = (it) => {
        const sub = it.subs.length
          ? `<${it.subs[0].ordered ? 'ol' : 'ul'} class="sub">${it.subs.map((s) => `<li>${inline(s.text)}</li>`).join('')}</${it.subs[0].ordered ? 'ol' : 'ul'}>`
          : '';
        return `<li>${inline(it.text)}${sub}</li>`;
      };
      out.push(`<${ordered ? 'ol' : 'ul'}>${items.map(li).join('')}</${ordered ? 'ol' : 'ul'}>`);
      continue;
    }

    // 문단
    const buf = [t];
    i++;
    while (i < lines.length) {
      const lt = lines[i].trim();
      if (!lt) break;
      if (/^(#{1,5}\s|>)/.test(lt)) break;
      if (/^([-*+]|\d{1,2}[.)])\s+/.test(lt)) break;
      if (/^(-{3,}|\*{3,}|_{3,})$/.test(lt)) break;
      if (lt.startsWith('|')) break;
      buf.push(lt);
      i++;
    }
    out.push(`<p>${inline(buf.join(' '))}</p>`);
  }
  return `<div class="md">${out.join('\n')}</div>`;
}
