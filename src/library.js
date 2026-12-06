// 보관함 — 내 녹음 목록 (폴더·종류별 거르기 · 검색 · 폴더 옮기기 · 열기)
import { CATEGORIES, STATUS_LABEL, catOf } from './categories.js';
import { listFolders, listRecordings, moveRecording } from './notes.js';
import { folderName, openFolderEditor, openFolderPicker, promptNewFolder } from './folders.js';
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
          <div class="folder-bar">
            <span class="folder-cap" aria-hidden="true">📁 폴더</span>
            <div class="folders" id="folders" role="group" aria-label="폴더별 보기"></div>
            <button type="button" class="btn small ghost" id="new-folder">＋ 새 폴더</button>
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
  const foldersEl = $('#folders');
  const wrap = $('#list-wrap');
  const countEl = $('#count');

  let search = '';
  let category = '';
  let folder = '';           // '' 전체 · 'none' 미분류 · 폴더 아이디
  let folders = [];
  let rows = [];
  let timer = 0;
  let seq = 0;

  function paintFolders() {
    const parts = [
      `<button type="button" class="filter" data-folder="" aria-pressed="${folder === ''}">전체</button>`,
      `<button type="button" class="filter" data-folder="none" aria-pressed="${folder === 'none'}">미분류</button>`,
    ];
    for (const f of folders) {
      parts.push(`<span class="folder-set">
        <button type="button" class="filter folder-name" data-folder="${esc(f.id)}" aria-pressed="${folder === f.id}" title="${esc(f.name)}">${esc(f.name)}</button>
        <button type="button" class="folder-edit" data-edit="${esc(f.id)}" aria-label="${esc(f.name)} 폴더 관리" title="이름 바꾸기 · 지우기"><span aria-hidden="true">✏️</span></button>
      </span>`);
    }
    foldersEl.innerHTML = parts.join('');
  }

  async function refreshFolders({ keepFilter = true } = {}) {
    try {
      folders = await listFolders();
    } catch {
      folders = [];
    }
    if (keepFilter && folder && folder !== 'none' && !folders.some((f) => f.id === folder)) folder = '';
    paintFolders();
  }

  async function load() {
    const my = ++seq;
    try {
      const list = await listRecordings({ search, category, folder });
      if (my !== seq) return;
      rows = list;
      countEl.textContent = `${list.length}개`;
      if (!list.length) renderEmpty();
      else renderList(list);
    } catch (e) {
      if (my !== seq) return;
      countEl.textContent = '—';
      wrap.innerHTML = `<div class="alert"><span class="ico">⚠️</span><div><b>목록을 불러오지 못했습니다</b><p>${esc(e.message)}</p></div></div>`;
    }
  }

  function renderEmpty() {
    const filtered = !!(search || category || folder);
    const inFolder = !!folder;
    wrap.innerHTML = `<section class="panel pad empty">
      <span class="big-ico" aria-hidden="true">${inFolder ? '📁' : '🎙️'}</span>
      <b class="big">${inFolder ? '이 폴더에 녹음이 없습니다' : filtered ? '찾는 녹음이 없습니다' : '아직 녹음이 없습니다'}</b>
      <p class="muted small">${inFolder ? '다른 폴더를 보거나, 녹음의 폴더를 이 폴더로 옮겨 보세요.' : filtered ? '검색어나 종류를 바꿔 보세요.' : '녹음 화면에서 첫 녹음을 남겨 보세요. AI가 받아쓰고 정리해 보관합니다.'}</p>
      ${inFolder
        ? '<button type="button" class="btn go" id="show-all">전체 보기</button>'
        : `<a class="btn go" href="#/">${filtered ? '녹음 화면으로' : '첫 녹음 하기'}</a>`}
    </section>`;
    wrap.querySelector('#show-all')?.addEventListener('click', () => {
      folder = '';
      paintFolders();
      load();
    });
  }

  function renderList(list) {
    wrap.innerHTML = `<ul class="list">${list.map((r) => {
      const c = catOf(r.category);
      const snip = snippetOf(r);
      const fname = folderName(folders, r.folder_id);
      const status = r.status !== 'done' ? `<span class="chip ${r.status === 'error' ? 'coral' : 'yellow'}">${esc(STATUS_LABEL[r.status] ?? r.status)}</span>` : '';
      return `<li class="item">
        <span class="item-ico ${c.tone}" aria-hidden="true">${c.icon}</span>
        <div class="item-main">
          <div class="t">
            <a class="item-link" href="#/note/${esc(r.id)}">${esc(r.title || '제목 없는 녹음')}</a>
            <span class="chip soft">${esc(c.short)}</span>${status}
          </div>
          <div class="snip">${snip ? esc(snip) : '<span class="muted">정리한 내용이 아직 없습니다.</span>'}</div>
          <div class="meta">
            <span>${esc(since(r.created_at))}${r.duration_sec ? ` · ${clock(r.duration_sec)}` : ''}</span>
            <button type="button" class="folder-chip${r.folder_id ? '' : ' none'}" data-move="${esc(r.id)}" aria-label="폴더 바꾸기 — 지금 ${esc(fname)}">📁 ${esc(fname)}</button>
          </div>
        </div>
        <span class="item-go" aria-hidden="true">›</span>
      </li>`;
    }).join('')}</ul>`;
  }

  async function moveTo(id, folderId) {
    const before = rows.find((r) => r.id === id)?.folder_id ?? null;
    if (before === (folderId ?? null)) return;
    try {
      await moveRecording(id, folderId);
      await refreshFolders();
      toast(`‘${folderName(folders, folderId)}’로 옮겼습니다.`);
      await load();
    } catch (e) {
      toast(String(e.message || '폴더를 바꾸지 못했습니다.'), 'bad');
    }
  }

  function openMove(id) {
    const r = rows.find((x) => x.id === id);
    if (!r) return;
    openFolderPicker({
      folders,
      current: r.folder_id ?? null,
      title: '폴더로 옮기기',
      onPick: (folderId) => moveTo(id, folderId),
    });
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

  foldersEl.addEventListener('click', async (e) => {
    const edit = e.target.closest('[data-edit]');
    if (edit) {
      const f = folders.find((x) => x.id === edit.dataset.edit);
      if (!f) return;
      await openFolderEditor({
        folder: f,
        folders,
        onChanged: async () => {
          await refreshFolders();
          await load();
        },
      });
      return;
    }
    const b = e.target.closest('[data-folder]');
    if (!b) return;
    folder = b.dataset.folder;
    paintFolders();
    load();
  });

  $('#new-folder').addEventListener('click', async () => {
    const f = await promptNewFolder(folders);
    if (!f) return;
    await refreshFolders();
  });

  $('#reload').addEventListener('click', async () => {
    await refreshFolders();
    await load();
    toast('새로 불러왔습니다.');
  });

  $('#list-wrap').addEventListener('click', (e) => {
    const b = e.target.closest('[data-move]');
    if (!b) return;
    e.preventDefault();
    openMove(b.dataset.move);
  });

  await refreshFolders();
  await load();
}
