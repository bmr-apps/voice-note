// 보관함 — 내 녹음 목록 (종류별 거르기 · 검색 · 열기)
import { CATEGORIES, STATUS_LABEL, catOf } from './categories.js';
import { listRecordings } from './notes.js';
import { clock, esc, since, toast } from './ui.js';

function snippetOf(r) {
  const text = String(r.summary_md || r.transcript || '')
    .replace(/[#*>`|_~\[\]]/g, ' ')
    .replace(/- \[[ xX]\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return text.slice(0, 120);
}

export async function renderLibrary(app, ctx) {
  app.innerHTML = `
    <div class="stack">
      <div class="section-title">
        <span class="num">≡</span><h2>보관함</h2>
        <span class="chip soft" id="count">…</span>
      </div>
      <section class="panel">
        <div class="panel-body lib-tools">
          <div class="search-row">
            <input type="search" id="q" placeholder="제목·받아쓴 글·정리 내용에서 찾기" aria-label="검색어">
            <button type="button" class="btn small ghost" id="reload">새로고침</button>
            <a class="btn small primary" href="#/">새 녹음</a>
          </div>
          <div class="filters" id="filters" role="group" aria-label="종류별 거르기">
            <button type="button" class="filter" data-cat="" aria-pressed="true">전체</button>
            ${CATEGORIES.map((c) => `<button type="button" class="filter" data-cat="${c.id}" aria-pressed="false">${esc(c.short)}</button>`).join('')}
          </div>
        </div>
      </section>
      <div id="list-wrap"><p class="loading">불러오는 중…</p></div>
    </div>`;

  const $ = (s) => app.querySelector(s);
  const qEl = $('#q');
  const filtersEl = $('#filters');
  const wrap = $('#list-wrap');
  const countEl = $('#count');

  let search = '';
  let category = '';
  let timer = 0;
  let seq = 0;

  async function load() {
    const my = ++seq;
    try {
      const rows = await listRecordings({ search, category });
      if (my !== seq) return;
      countEl.textContent = `${rows.length}개`;
      if (!rows.length) renderEmpty();
      else renderList(rows);
    } catch (e) {
      if (my !== seq) return;
      countEl.textContent = '—';
      wrap.innerHTML = `<div class="alert"><span class="ico">⚠️</span><div><b>목록을 불러오지 못했습니다</b><p>${esc(e.message)}</p></div></div>`;
    }
  }

  function renderEmpty() {
    const filtered = !!(search || category);
    wrap.innerHTML = `<section class="panel pad empty">
      <span class="big-ico" aria-hidden="true">🎙️</span>
      <b class="big">${filtered ? '찾는 녹음이 없습니다' : '아직 녹음이 없습니다'}</b>
      <p class="muted small">${filtered ? '검색어나 종류를 바꿔 보세요.' : '녹음 화면에서 첫 녹음을 남겨 보세요. AI가 받아쓰고 정리해 보관합니다.'}</p>
      <a class="btn go" href="#/">${filtered ? '녹음 화면으로' : '첫 녹음 하기'}</a>
    </section>`;
  }

  function renderList(rows) {
    wrap.innerHTML = `<ul class="list">${rows.map((r) => {
      const c = catOf(r.category);
      const snip = snippetOf(r);
      const status = r.status !== 'done' ? `<span class="chip ${r.status === 'error' ? 'coral' : 'yellow'}">${esc(STATUS_LABEL[r.status] ?? r.status)}</span>` : '';
      return `<li>
        <a class="item" href="#/note/${esc(r.id)}">
          <span class="item-ico ${c.tone}" aria-hidden="true">${c.icon}</span>
          <span class="item-main">
            <span class="t"><b>${esc(r.title || '제목 없는 녹음')}</b><span class="chip soft">${esc(c.short)}</span>${status}</span>
            <span class="snip">${snip ? esc(snip) : '<span class="muted">정리한 내용이 아직 없습니다.</span>'}</span>
            <span class="meta">${esc(since(r.created_at))}${r.duration_sec ? ` · ${clock(r.duration_sec)}` : ''}</span>
          </span>
          <span class="item-go" aria-hidden="true">›</span>
        </a>
      </li>`;
    }).join('')}</ul>`;
  }

  qEl.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => { search = qEl.value; load(); }, 260);
  });

  filtersEl.addEventListener('click', (e) => {
    const b = e.target.closest('[data-cat]');
    if (!b) return;
    category = b.dataset.cat;
    for (const x of filtersEl.querySelectorAll('[data-cat]')) x.setAttribute('aria-pressed', String(x === b));
    load();
  });

  $('#reload').addEventListener('click', () => { load(); toast('새로 불러왔습니다.'); });

  await load();
}
