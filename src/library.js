// 보관함 — 파일 탐색기처럼 폴더로 들어가 보는 내 녹음 (폴더 카드 · 브레드크럼 · 검색 · 다중 선택)
import { CATEGORIES, STATUS_LABEL, catOf } from './categories.js';
import {
  deleteRecording, deleteRecordings, listFolders, listRecordings,
  moveRecording, moveRecordings, removeAudio,
} from './notes.js';
import {
  childFolders, descendantIds, folderById, folderPath, folderPathText, folderStats,
  iconOf, openFolderEditor, openFolderPicker, openFolderForm, toneOf,
} from './folders.js';
import { clock, confirmBox, esc, since, toast } from './ui.js';

function snippetOf(r) {
  const text = String(r.summary_md || r.transcript || '')
    .replace(/[#*>`|_~\[\]]/g, ' ')
    .replace(/- \[[ xX]\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return text.slice(0, 120);
}

export async function renderLibrary(app, ctx, folderId = null) {
  app.innerHTML = `
    <div class="stack lib">
      <div class="section-title">
        <span class="num">≡</span><h2>보관함</h2>
        <span class="chip soft" id="count">…</span>
      </div>

      <section class="panel lib-bar">
        <div class="panel-body stack">
          <div class="search-row">
            <input type="search" id="q" placeholder="제목·받아쓴 글·정리 내용에서 찾기" aria-label="검색어" autocomplete="off">
            <a class="btn small primary" href="#/">＋ 새 녹음</a>
            <button type="button" class="btn small" id="new-folder">＋ 새 폴더</button>
            <button type="button" class="btn small ghost" id="select-toggle" aria-pressed="false">선택</button>
          </div>
          <div class="cat-line" id="filters" role="group" aria-label="종류별 거르기">
            <span class="cat-cap" aria-hidden="true">종류</span>
            <button type="button" class="filter" data-cat="" aria-pressed="true">전체</button>
            ${CATEGORIES.map((c) => `<button type="button" class="filter" data-cat="${c.id}" aria-pressed="false">${esc(c.short)}</button>`).join('')}
          </div>
        </div>
      </section>

      <nav class="crumbs" id="crumbs" aria-label="폴더 위치"></nav>
      <div id="view"><p class="loading">불러오는 중…</p></div>

      <div class="selbar" id="selbar" hidden>
        <span class="sel-count" id="sel-count" aria-live="polite">0개 선택됨</span>
        <div class="sel-acts">
          <button type="button" class="btn small ghost" id="sel-all">전체 선택</button>
          <button type="button" class="btn small" id="sel-move">폴더 이동</button>
          <button type="button" class="btn small danger" id="sel-del">삭제</button>
          <button type="button" class="btn small bare" id="sel-off" aria-label="선택 그만두기">✕</button>
        </div>
      </div>
    </div>`;

  const $ = (s) => app.querySelector(s);
  const qEl = $('#q');
  const filtersEl = $('#filters');
  const wrap = $('#view');
  const countEl = $('#count');
  const crumbsEl = $('#crumbs');
  const selbar = $('#selbar');
  const selCount = $('#sel-count');
  const selAllBtn = $('#sel-all');
  const selectBtn = $('#select-toggle');

  let folders = [];
  let rows = [];
  let search = '';
  let category = '';
  let selecting = false;
  const selected = new Set();
  let timer = 0;
  let loading = false;

  let curId = folderId || null;   // 지금 들어와 있는 폴더 (null = 보관함 맨 위)

  const isFinding = () => !!(search.trim() || category);

  async function load() {
    loading = true;
    try {
      const [f, r] = await Promise.all([listFolders(), listRecordings({})]);
      folders = f;
      rows = r;
      if (curId && !folderById(folders, curId)) {
        curId = null;
        toast('폴더를 찾을 수 없습니다. 보관함 맨 위로 왔습니다.', 'warn');
      }
      ctx.currentFolder = curId;
      countEl.textContent = `${rows.length}개`;
    } catch (e) {
      countEl.textContent = '—';
      wrap.innerHTML = `<div class="alert"><span class="ico">⚠️</span><div><b>보관함을 불러오지 못했습니다</b><p>${esc(e.message)}</p></div></div>`;
      return;
    } finally {
      loading = false;
    }
    paint();
  }

  // ── 그리기 ───────────────────────────────────────────
  function matches(r) {
    if (category && r.category !== category) return false;
    const s = search.trim().toLowerCase();
    if (!s) return true;
    return [r.title, r.transcript, r.summary_md].some((v) => String(v ?? '').toLowerCase().includes(s));
  }

  function inFolder(fid) {
    return rows.filter((r) => (r.folder_id ?? null) === fid);
  }

  function visibleRows() {
    if (isFinding()) return rows.filter(matches);
    return inFolder(curId);
  }

  function paint() {
    paintCrumbs();
    paintView();
    paintSelbar();
    if (selecting) {
      for (const x of wrap.querySelectorAll('[data-pick]')) {
        x.classList.toggle('on', selected.has(x.dataset.pick));
        x.setAttribute('aria-checked', String(selected.has(x.dataset.pick)));
      }
    }
  }

  function paintCrumbs() {
    if (isFinding()) {
      crumbsEl.hidden = false;
      const what = search.trim() ? `‘${search.trim()}’ 검색` : `${catOf(category).name}만`;
      crumbsEl.innerHTML = `<a class="crumb home" href="#/library">🏠 보관함</a>
        <span class="crumb-sep" aria-hidden="true">›</span>
        <span class="crumb cur" aria-current="page">🔎 ${esc(what)}</span>`;
      return;
    }
    const path = folderPath(folders, curId);
    if (!path.length) {
      crumbsEl.hidden = true;
      crumbsEl.replaceChildren();
      return;
    }
    crumbsEl.hidden = false;
    const up = path.length > 1 ? path[path.length - 2].id : null;
    const parts = [
      `<a class="crumb up" href="${up ? `#/library/f/${esc(up)}` : '#/library'}" aria-label="상위 폴더로">←</a>`,
      '<a class="crumb home" href="#/library">🏠 보관함</a>',
    ];
    path.forEach((f, i) => {
      parts.push('<span class="crumb-sep" aria-hidden="true">›</span>');
      const last = i === path.length - 1;
      const label = `${esc(iconOf(f))} ${esc(f.name)}`;
      parts.push(last
        ? `<span class="crumb cur" aria-current="page">${label}</span>`
        : `<a class="crumb" href="#/library/f/${esc(f.id)}">${label}</a>`);
    });
    crumbsEl.innerHTML = parts.join('');
  }

  function paintView() {
    if (loading) { wrap.innerHTML = '<p class="loading">불러오는 중…</p>'; return; }
    if (isFinding()) { paintFind(); return; }
    paintFolder();
  }

  function paintFind() {
    const list = visibleRows();
    const title = search.trim()
      ? `‘${search.trim()}’ 검색 결과`
      : `${catOf(category).name} · 전체 보관함`;
    countEl.textContent = `${list.length}개`;
    wrap.innerHTML = `
      <div class="list-head">
        <h3>${esc(title)} <span class="muted">${list.length}개</span></h3>
        <span class="hint">모든 폴더에서 찾았습니다. 결과의 폴더 이름을 누르면 그 폴더로 갑니다.</span>
      </div>
      ${list.length ? listHtml(list, true) : emptyHtml({
        icon: '🔎',
        title: '찾는 녹음이 없습니다',
        text: '검색어나 종류를 바꿔 보세요. 폴더 이름으로는 찾지 않습니다.',
        actions: '<button type="button" class="btn ghost" id="clear-find">검색 지우기</button>',
      })}`;
    wrap.querySelector('#clear-find')?.addEventListener('click', () => {
      qEl.value = '';
      search = '';
      category = '';
      for (const b of filtersEl.querySelectorAll('[data-cat]')) b.setAttribute('aria-pressed', String(b.dataset.cat === ''));
      paint();
      qEl.focus();
    });
  }

  function folderCardHtml(f) {
    const st = stats.get(f.id) ?? { records: 0, folders: 0 };
    return `<div class="folder-card ${toneOf(f)}">
      <a class="fc-main" href="#/library/f/${esc(f.id)}">
        <span class="fc-ico" aria-hidden="true">${esc(iconOf(f))}</span>
        <span class="fc-txt">
          <b>${esc(f.name)}</b>
          <span>녹음 ${st.records} · 폴더 ${st.folders}</span>
        </span>
      </a>
      <button type="button" class="fc-edit" data-edit="${esc(f.id)}" aria-label="${esc(f.name)} 폴더 편집" title="이름·상위·색·아이콘 고치기"><span aria-hidden="true">✏️</span></button>
    </div>`;
  }

  function folderGridHtml(list) {
    return `<div class="folder-grid">
      ${list.map(folderCardHtml).join('')}
      <button type="button" class="folder-card new" id="grid-new">
        <span class="fc-ico" aria-hidden="true">＋</span>
        <span class="fc-txt"><b>새 폴더</b><span>지금 보는 곳에 만들기</span></span>
      </button>
    </div>`;
  }

  let stats = new Map();

  function paintFolder() {
    stats = folderStats(folders, rows);
    const subs = childFolders(folders, curId);
    const here = inFolder(curId);
    const cur = curId ? folderById(folders, curId) : null;
    countEl.textContent = cur ? `${here.length}개` : `${rows.length}개`;

    const head = cur
      ? `<div class="list-head">
           <h3>${esc(iconOf(cur))} ${esc(cur.name)} <span class="muted">녹음 ${here.length}개</span></h3>
           <div class="list-head-acts">
             <button type="button" class="btn small" id="head-new-folder">＋ 하위 폴더</button>
             <button type="button" class="btn small ghost" id="head-edit">폴더 설정</button>
           </div>
         </div>`
      : `<div class="list-head"><h3>폴더 <span class="muted">${subs.length}개</span></h3>
           <span class="hint">폴더를 누르면 그 안으로 들어갑니다.</span></div>`;

    const subBlock = subs.length
      ? folderGridHtml(subs)
      : (cur ? '' : folderGridHtml([]));

    const emptyRoot = !cur && !subs.length && !here.length;
    if (emptyRoot) {
      wrap.innerHTML = emptyHtml({
        icon: '🎙️',
        title: '아직 녹음이 없습니다',
        text: '녹음 화면에서 첫 녹음을 남겨 보세요. 폴더를 만들어 회의·수업·상담을 나눠 담을 수 있습니다.',
        actions: '<a class="btn go" href="#/">첫 녹음 하기</a>',
      });
      return;
    }

    const listTitle = cur ? '녹음' : '미분류 녹음';
    const listBlock = here.length
      ? `<div class="list-head"><h3>${esc(listTitle)} <span class="muted">${here.length}개</span></h3>
           ${cur ? '' : '<span class="hint">폴더에 담지 않은 녹음입니다. 선택해서 폴더로 옮길 수 있어요.</span>'}
         </div>
         ${listHtml(here, false)}`
      : (cur
        ? emptyHtmlInline('이 폴더에 바로 담긴 녹음이 없습니다', subs.length ? '위의 하위 폴더를 눌러 들어가 보세요.' : '이 폴더에 새 녹음을 하거나, 보관함에서 녹음을 옮겨 오세요.')
        : '');

    wrap.innerHTML = `${head}${subBlock}${listBlock}`;

    wrap.querySelector('#grid-new')?.addEventListener('click', () => createFolderHere());
    wrap.querySelector('#head-new-folder')?.addEventListener('click', () => createFolderHere());
    wrap.querySelector('#head-edit')?.addEventListener('click', () => {
      if (cur) editFolder(cur);
    });
  }

  function emptyHtmlInline(title, text) {
    return `<div class="empty-line"><span aria-hidden="true">🗂️</span><b>${esc(title)}</b><p>${esc(text)}</p></div>`;
  }

  function emptyHtml({ icon, title, text, actions = '' }) {
    return `<section class="panel pad empty">
      <span class="big-ico" aria-hidden="true">${icon}</span>
      <b class="big">${esc(title)}</b>
      <p class="muted small">${esc(text)}</p>
      ${actions}
    </section>`;
  }

  function listHtml(list, showPath) {
    return `<ul class="list">${list.map((r) => itemHtml(r, showPath)).join('')}</ul>`;
  }

  function itemHtml(r, showPath) {
    const c = catOf(r.category);
    const snip = snippetOf(r);
    const on = selected.has(r.id);
    const status = r.status !== 'done'
      ? `<span class="chip ${r.status === 'error' ? 'coral' : 'yellow'}">${esc(STATUS_LABEL[r.status] ?? r.status)}</span>`
      : '';
    let folderChip = '';
    if (showPath) {
      folderChip = r.folder_id
        ? `<button type="button" class="folder-chip" data-goto="${esc(r.folder_id)}" title="이 폴더로 가기">📁 ${esc(folderPathText(folders, r.folder_id))}</button>`
        : '<span class="folder-chip none">📁 미분류</span>';
    } else if (!selecting) {
      folderChip = `<button type="button" class="folder-chip${r.folder_id ? '' : ' none'}" data-move="${esc(r.id)}" aria-label="폴더 바꾸기 — 지금 ${esc(folderPathText(folders, r.folder_id))}">📁 ${esc(r.folder_id ? folderPathText(folders, r.folder_id) : '미분류')}</button>`;
    }
    const pick = selecting
      ? `<span class="pickbox" aria-hidden="true">${on ? '✓' : ''}</span>`
      : '';
    return `<li class="item${selecting ? ' pickable' : ''}${on ? ' on' : ''}"${selecting ? ` data-pick="${esc(r.id)}" role="checkbox" aria-checked="${on}" tabindex="0" aria-label="${esc(r.title || '제목 없는 녹음')} 선택"` : ''}>
      ${pick}
      <span class="item-ico ${c.tone}" aria-hidden="true">${c.icon}</span>
      <div class="item-main">
        <div class="t">
          <a class="item-link" href="#/note/${esc(r.id)}">${esc(r.title || '제목 없는 녹음')}</a>
          <span class="chip soft">${esc(c.short)}</span>${status}
        </div>
        <div class="snip">${snip ? esc(snip) : '<span class="muted">정리한 내용이 아직 없습니다.</span>'}</div>
        <div class="meta">
          <span>${esc(since(r.created_at))}${r.duration_sec ? ` · ${clock(r.duration_sec)}` : ''}</span>
          ${folderChip}
        </div>
      </div>
      <span class="item-go" aria-hidden="true">›</span>
    </li>`;
  }

  // ── 선택 모드 ────────────────────────────────────────
  function paintSelbar() {
    selectBtn.setAttribute('aria-pressed', String(selecting));
    selectBtn.textContent = selecting ? '선택 취소' : '선택';
    selbar.hidden = !selecting;
    if (!selecting) return;
    const n = selected.size;
    const list = visibleRows();
    const all = list.length > 0 && list.every((r) => selected.has(r.id));
    selCount.textContent = `${n}개 선택됨`;
    selAllBtn.textContent = all ? '전체 해제' : '전체 선택';
    selAllBtn.disabled = !list.length;
    $('#sel-move').disabled = !n;
    $('#sel-del').disabled = !n;
    for (const x of wrap.querySelectorAll('[data-pick]')) {
      const on = selected.has(x.dataset.pick);
      x.classList.toggle('on', on);
      x.setAttribute('aria-checked', String(on));
      const box = x.querySelector('.pickbox');
      if (box) box.textContent = on ? '✓' : '';
    }
  }

  function togglePick(id) {
    if (!id) return;
    if (selected.has(id)) selected.delete(id);
    else selected.add(id);
    paintSelbar();
  }

  function setSelecting(on) {
    selecting = on;
    if (!on) selected.clear();
    paint();
  }

  async function bulkMove() {
    const ids = [...selected];
    if (!ids.length) return;
    openFolderPicker({
      folders,
      current: null,
      title: `녹음 ${ids.length}개 옮기기`,
      hint: `선택한 녹음 ${ids.length}개를 담을 폴더를 고르세요.`,
      createParent: null,
      onCreated: async () => { await load(); },
      onPick: async (fid) => {
        try {
          await moveRecordings(ids, fid);
          toast(`${ids.length}개를 ‘${folderPathText(folders, fid)}’로 옮겼습니다.`);
          selecting = false;
          selected.clear();
          await load();
        } catch (e) {
          toast(String(e.message || '옮기지 못했습니다.'), 'bad');
        }
      },
    });
  }

  async function bulkDelete() {
    const ids = [...selected];
    if (!ids.length) return;
    const ok = await confirmBox(
      `선택한 녹음 ${ids.length}개와 오디오 파일을 지웁니다. 되돌릴 수 없습니다.`,
      { okText: `${ids.length}개 지우기`, danger: true },
    );
    if (!ok) return;
    const targets = rows.filter((r) => ids.includes(r.id));
    let done = 0;
    try {
      await deleteRecordings(ids);
    } catch (e) {
      toast(String(e.message || '녹음을 지우지 못했습니다.'), 'bad');
      return;
    }
    for (const r of targets) {
      await removeAudio(r.audio_path);
      done += 1;
    }
    toast(`녹음 ${done}개를 지웠습니다.`);
    selecting = false;
    selected.clear();
    await load();
  }

  // ── 폴더 만들기 · 고치기 · 옮기기 ────────────────────
  function createFolderHere() {
    openFolderForm({
      folders,
      parentDefault: curId,
      onSaved: async () => { await load(); },
    });
  }

  function editFolder(f) {
    const st = folderStats(folders, rows).get(f.id) ?? { records: 0, folders: 0 };
    openFolderEditor({
      folder: f,
      folders,
      recordCount: st.records,
      childCount: st.folders,
      onChanged: async ({ deleted, folder }) => {
        if (deleted && (curId === folder.id || descendantIds(folders, folder.id).has(curId))) {
          const up = folder.parent_id ?? null;
          location.hash = up ? `#/library/f/${up}` : '#/library';
          return;
        }
        await load();
      },
    });
  }

  async function moveTo(id, folderIdTo) {
    const before = rows.find((r) => r.id === id)?.folder_id ?? null;
    if (before === (folderIdTo ?? null)) return;
    try {
      await moveRecording(id, folderIdTo);
      toast(`‘${folderPathText(folders, folderIdTo)}’로 옮겼습니다.`);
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
      hint: '이 녹음을 담을 폴더를 고르세요.',
      createParent: r.folder_id ?? null,
      onCreated: async () => { await load(); },
      onPick: (fid) => moveTo(id, fid),
    });
  }

  // ── 누르기 · 입력 ────────────────────────────────────
  qEl.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      search = qEl.value;
      if (!selecting) paint();
    }, 220);
  });

  filtersEl.addEventListener('click', (e) => {
    const b = e.target.closest('[data-cat]');
    if (!b) return;
    category = b.dataset.cat;
    for (const x of filtersEl.querySelectorAll('[data-cat]')) x.setAttribute('aria-pressed', String(x === b));
    paint();
  });

  wrap.addEventListener('click', (e) => {
    const pickEl = e.target.closest('[data-pick]');
    if (selecting && pickEl) {
      e.preventDefault();
      togglePick(pickEl.dataset.pick);
      return;
    }
    const edit = e.target.closest('[data-edit]');
    if (edit) {
      const f = folderById(folders, edit.dataset.edit);
      if (f) editFolder(f);
      return;
    }
    const goto = e.target.closest('[data-goto]');
    if (goto) {
      e.preventDefault();
      gotoFolder(goto.dataset.goto);
      return;
    }
    const mv = e.target.closest('[data-move]');
    if (mv) {
      e.preventDefault();
      openMove(mv.dataset.move);
    }
  });

  wrap.addEventListener('keydown', (e) => {
    if (!selecting) return;
    const pickEl = e.target.closest('[data-pick]');
    if (!pickEl) return;
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      togglePick(pickEl.dataset.pick);
    }
  });

  function gotoFolder(id) {
    qEl.value = '';
    search = '';
    category = '';
    for (const b of filtersEl.querySelectorAll('[data-cat]')) b.setAttribute('aria-pressed', String(b.dataset.cat === ''));
    const target = `#/library/f/${id}`;
    if (location.hash === target) paint();
    else location.hash = target;
  }

  selectBtn.addEventListener('click', () => setSelecting(!selecting));

  selAllBtn.addEventListener('click', () => {
    const list = visibleRows();
    const all = list.length > 0 && list.every((r) => selected.has(r.id));
    if (all) selected.clear();
    else for (const r of list) selected.add(r.id);
    paintSelbar();
  });

  $('#sel-move').addEventListener('click', bulkMove);
  $('#sel-del').addEventListener('click', bulkDelete);
  $('#sel-off').addEventListener('click', () => setSelecting(false));

  $('#new-folder').addEventListener('click', () => createFolderHere());

  await load();
}
