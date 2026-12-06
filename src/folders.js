// 폴더 도우미 — 폴더 나무(하위 폴더) · 경로 · 폴더 고르기 창 · 새 폴더/편집 창.
// 보관함(library.js) · 녹음 화면(record.js) · 녹음 한 건 화면(note.js)이 함께 쓴다.
import { countRecordingsInFolder, createFolder, deleteFolder, updateFolder } from './notes.js';
import { esc, openModal, toast } from './ui.js';

export const MAX_NAME = 40;

/** 폴더 카드에 쓸 수 있는 색 (BMR APPS 톤). 값은 style.css 의 .tone-* 과 짝을 이룬다. */
export const FOLDER_COLORS = [
  { id: 'amber', name: '노랑' },
  { id: 'sky', name: '하늘' },
  { id: 'mint', name: '민트' },
  { id: 'lavender', name: '라벤더' },
  { id: 'coral', name: '코랄' },
  { id: 'cream', name: '크림' },
];

/** 폴더 카드에 쓸 수 있는 아이콘 */
export const FOLDER_ICONS = ['📁', '📝', '🏫', '💼', '💡', '📚', '🎙️', '👨‍👩‍👧', '🗂️', '⭐', '🧪', '🎵'];

export const colorOf = (id) => FOLDER_COLORS.find((c) => c.id === id) ?? FOLDER_COLORS[0];
export const toneOf = (f) => `tone-${colorOf(f?.color).id}`;
export const iconOf = (f) => String(f?.icon || '📁').slice(0, 8) || '📁';

/** 폴더 아이디 → 폴더 (없으면 null) */
export function folderById(folders, id) {
  if (!id) return null;
  return (folders ?? []).find((f) => f.id === id) ?? null;
}

/** 루트 → 현재 폴더까지의 폴더 배열 (순환 데이터가 있어도 멈춘다) */
export function folderPath(folders, id) {
  const out = [];
  const seen = new Set();
  let cur = folderById(folders, id);
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    out.unshift(cur);
    cur = folderById(folders, cur.parent_id);
  }
  return out;
}

/** '상위 › 현재' 경로 글 (없으면 '미분류') */
export function folderPathText(folders, id) {
  const path = folderPath(folders, id);
  return path.length ? path.map((f) => f.name).join(' › ') : '미분류';
}

/** 바로 아래 하위 폴더 (이름 순) */
export function childFolders(folders, parentId = null) {
  const p = parentId ?? null;
  return (folders ?? [])
    .filter((f) => (f.parent_id ?? null) === p)
    .sort((a, b) => a.name.localeCompare(b.name, 'ko'));
}

/** 그 폴더와 그 아래 모든 하위 폴더 아이디 */
export function descendantIds(folders, id) {
  const out = new Set();
  if (!id) return out;
  const walk = (pid) => {
    for (const f of folders ?? []) {
      if ((f.parent_id ?? null) !== pid || out.has(f.id)) continue;
      out.add(f.id);
      walk(f.id);
    }
  };
  walk(id);
  return out;
}

/** 폴더 나무를 위에서 아래로 편 순서 (상위 폴더 고르기·고르기 창에 쓴다) */
export function folderTree(folders, parentId = null, depth = 0, out = []) {
  for (const f of childFolders(folders, parentId)) {
    out.push({ ...f, depth });
    folderTree(folders, f.id, depth + 1, out);
  }
  return out;
}

/** 폴더마다 바로 안의 녹음 수 · 하위 폴더 수 */
export function folderStats(folders, rows) {
  const stats = new Map();
  for (const f of folders ?? []) stats.set(f.id, { records: 0, folders: 0 });
  for (const r of rows ?? []) {
    const s = r.folder_id ? stats.get(r.folder_id) : null;
    if (s) s.records += 1;
  }
  for (const f of folders ?? []) {
    const s = f.parent_id ? stats.get(f.parent_id) : null;
    if (s) s.folders += 1;
  }
  return stats;
}

function checkName(name, folders, parentId, exceptId) {
  const v = String(name ?? '').trim().replace(/\s+/g, ' ');
  if (!v) return { error: '폴더 이름을 적어 주세요.' };
  if (v.length > MAX_NAME) return { error: `폴더 이름은 ${MAX_NAME}자까지 쓸 수 있습니다.` };
  const p = parentId || null;
  const dup = (folders ?? []).some((f) => f.id !== exceptId
    && (f.parent_id ?? null) === p
    && String(f.name).trim().toLowerCase() === v.toLowerCase());
  if (dup) return { error: '같은 위치에 같은 이름의 폴더가 이미 있습니다.' };
  return { value: v };
}

/** 상위 폴더 고르기 목록 — 자기 자신과 그 아래 하위 폴더는 뺀다 */
function parentChoices(folders, exceptId) {
  const banned = exceptId ? new Set([exceptId, ...descendantIds(folders, exceptId)]) : new Set();
  const out = [{ id: '', label: '🏠 보관함 맨 위' }];
  for (const f of folderTree(folders)) {
    if (banned.has(f.id)) continue;
    out.push({ id: f.id, label: `${'　'.repeat(f.depth)}${f.depth ? '└ ' : ''}${iconOf(f)} ${f.name}` });
  }
  return out;
}

/**
 * 새 폴더 만들기 / 폴더 편집 창.
 * folder 를 주면 편집(이름·상위·색·아이콘·지우기), 없으면 만들기.
 */
export function openFolderForm({
  folders = [],
  folder = null,
  parentDefault = null,
  recordCount = null,
  childCount = null,
  onSaved,
  onDeleted,
} = {}) {
  const editing = !!folder;
  const state = {
    icon: iconOf(folder),
    color: colorOf(folder?.color).id,
    name: folder?.name ?? '',
    parent: editing ? (folder.parent_id ?? '') : (parentDefault || ''),
  };
  const icons = FOLDER_ICONS.includes(state.icon) ? FOLDER_ICONS : [state.icon, ...FOLDER_ICONS];
  const choices = parentChoices(folders, folder?.id ?? null);

  const m = openModal({
    title: editing ? '폴더 편집' : '새 폴더',
    body: `
      <div class="folder-preview ${`tone-${colorOf(state.color).id}`}" id="ff-prev">
        <span class="fp-ico" id="ff-prev-ico" aria-hidden="true">${esc(state.icon)}</span>
        <span class="fp-txt"><b id="ff-prev-name">${esc(folder?.name ?? '새 폴더')}</b><span id="ff-prev-sub">${state.parent ? '보관함 안' : '보관함 맨 위'}</span></span>
      </div>
      <div class="field">
        <label for="ff-name">폴더 이름</label>
        <input type="text" id="ff-name" maxlength="${MAX_NAME}" value="${esc(folder?.name ?? '')}" placeholder="예) 10학년 상담">
      </div>
      <div class="field">
        <label for="ff-parent">상위 폴더</label>
        <select id="ff-parent">
          ${choices.map((c) => `<option value="${esc(c.id)}"${(c.id ?? '') === (state.parent ?? '') ? ' selected' : ''}>${esc(c.label)}</option>`).join('')}
        </select>
        <p class="hint">이 폴더를 담을 상위 폴더입니다. 비워 두면 보관함 맨 위에 생깁니다.</p>
      </div>
      <div class="field">
        <span class="field-label">아이콘</span>
        <div class="icon-grid" id="ff-icons" role="group" aria-label="폴더 아이콘">
          ${icons.map((ic) => `<button type="button" class="icon-pick${ic === state.icon ? ' on' : ''}" data-icon="${esc(ic)}" aria-pressed="${ic === state.icon}" aria-label="아이콘 ${esc(ic)}">${esc(ic)}</button>`).join('')}
        </div>
      </div>
      <div class="field">
        <span class="field-label">색</span>
        <div class="color-grid" id="ff-colors" role="group" aria-label="폴더 색">
          ${FOLDER_COLORS.map((c) => `<button type="button" class="color-pick tone-${c.id}${c.id === state.color ? ' on' : ''}" data-color="${c.id}" aria-pressed="${c.id === state.color}"><span class="sw" aria-hidden="true"></span><span>${esc(c.name)}</span></button>`).join('')}
        </div>
      </div>
      <div class="danger-ask" id="ff-ask" hidden>
        <b>정말 이 폴더를 지울까요?</b>
        <p id="ff-ask-text"></p>
        <div class="danger-ask-acts">
          <button type="button" class="btn small" id="ff-ask-no">그만두기</button>
          <button type="button" class="btn small danger" id="ff-ask-yes">정말 지우기</button>
        </div>
      </div>`,
    actions: `${editing ? '<button type="button" class="btn small danger" id="ff-del">폴더 지우기</button>' : ''}
      <button type="button" class="btn" data-act="close">취소</button>
      <button type="button" class="btn primary" id="ff-save">${editing ? '저장' : '만들기'}</button>`,
  });

  const wrap = m.wrap;
  const nameEl = wrap.querySelector('#ff-name');
  const parentEl = wrap.querySelector('#ff-parent');
  const prevSub = wrap.querySelector('#ff-prev-sub');
  let busy = false;

  function paint() {
    const p = choices.find((c) => (c.id ?? '') === (state.parent ?? ''));
    const label = state.parent ? (p ? p.label.replace(/^\s*(└ )?/, '') : '') : '';
    if (prevSub) prevSub.textContent = state.parent ? `안에 담김 · ${label}` : '보관함 맨 위';
    const prev = wrap.querySelector('#ff-prev');
    if (prev) prev.className = `folder-preview tone-${colorOf(state.color).id}`;
    const ico = wrap.querySelector('#ff-prev-ico');
    if (ico) ico.textContent = state.icon;
    const name = wrap.querySelector('#ff-prev-name');
    if (name) name.textContent = state.name.trim() || '새 폴더';
  }

  nameEl?.addEventListener('input', () => { state.name = nameEl.value; paint(); });

  parentEl?.addEventListener('change', () => { state.parent = parentEl.value; paint(); });

  wrap.querySelector('#ff-icons')?.addEventListener('click', (e) => {
    const b = e.target.closest('[data-icon]');
    if (!b) return;
    state.icon = b.dataset.icon;
    for (const x of wrap.querySelectorAll('[data-icon]')) {
      x.classList.toggle('on', x === b);
      x.setAttribute('aria-pressed', String(x === b));
    }
    paint();
  });

  wrap.querySelector('#ff-colors')?.addEventListener('click', (e) => {
    const b = e.target.closest('[data-color]');
    if (!b) return;
    state.color = b.dataset.color;
    for (const x of wrap.querySelectorAll('[data-color]')) {
      x.classList.toggle('on', x === b);
      x.setAttribute('aria-pressed', String(x === b));
    }
    paint();
  });

  const save = wrapped(async () => {
    const checked = checkName(nameEl.value, folders, state.parent, folder?.id ?? null);
    if (checked.error) { toast(checked.error, 'bad'); nameEl?.focus(); return; }
    const parentId = state.parent || null;
    try {
      if (editing) {
        const patch = {};
        if (checked.value !== folder.name) patch.name = checked.value;
        if ((folder.parent_id ?? null) !== parentId) patch.parentId = parentId;
        if ((folder.color ?? 'amber') !== state.color) patch.color = state.color;
        if ((folder.icon ?? '📁') !== state.icon) patch.icon = state.icon;
        if (!Object.keys(patch).length) { m.close(); return; }
        const saved = await updateFolder(folder.id, patch);
        m.close();
        toast('폴더를 고쳤습니다.');
        await onSaved?.(saved, { created: false });
      } else {
        const made = await createFolder({ name: checked.value, parentId, color: state.color, icon: state.icon });
        m.close();
        toast(`‘${made.name}’ 폴더를 만들었습니다.`);
        await onSaved?.(made, { created: true });
      }
    } catch (e) {
      toast(String(e.message || '폴더를 저장하지 못했습니다.'), 'bad');
    }
  });

  wrap.querySelector('#ff-save')?.addEventListener('click', save);
  nameEl?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); save(); }
  });

  const delBtn = wrap.querySelector('#ff-del');
  const ask = wrap.querySelector('#ff-ask');
  const askText = wrap.querySelector('#ff-ask-text');
  delBtn?.addEventListener('click', async () => {
    let records = recordCount;
    let children = childCount;
    try {
      if (records == null) records = await countRecordingsInFolder(folder.id);
      if (children == null) children = childFolders(folders, folder.id).length;
    } catch { records = records ?? 0; children = children ?? 0; }
    const lines = [`‘${folder.name}’ 폴더만 지웁니다.`];
    lines.push(records ? `안의 녹음 ${records}개는 지우지 않고 미분류로 옮깁니다.` : '안의 녹음은 지워지지 않습니다.');
    if (children) lines.push(`하위 폴더 ${children}개는 상위 폴더로 옮겨 남깁니다.`);
    askText.textContent = lines.join(' ');
    ask.hidden = false;
    delBtn.disabled = true;
    wrap.querySelector('#ff-ask-yes')?.focus();
  });

  wrap.querySelector('#ff-ask-no')?.addEventListener('click', () => {
    ask.hidden = true;
    if (delBtn) delBtn.disabled = false;
  });

  wrap.querySelector('#ff-ask-yes')?.addEventListener('click', wrapped(async () => {
    let records = recordCount;
    try { if (records == null) records = await countRecordingsInFolder(folder.id); } catch { records = records ?? 0; }
    try {
      await deleteFolder(folder.id);
      m.close();
      toast(records ? `폴더를 지웠습니다. 녹음 ${records}개는 미분류로 옮겼습니다.` : '폴더를 지웠습니다.');
      await onDeleted?.(folder);
    } catch (e) {
      toast(String(e.message || '폴더를 지우지 못했습니다.'), 'bad');
    }
  }));

  paint();
  return m;

  // 두 번 눌러도 한 번만 (async 처리 중 잠금)
  function wrapped(fn) {
    return async () => {
      if (busy) return;
      busy = true;
      try { await fn(); } finally { busy = false; }
    };
  }
}

/** 폴더 고르기 창. 고르면 onPick(폴더 아이디 또는 null) 을 부른다. */
export function openFolderPicker({
  folders = [],
  current = null,
  title = '폴더로 옮기기',
  hint = '녹음을 담을 폴더를 고르세요.',
  allowCreate = true,
  createParent = null,
  onPick,
  onCreated,
} = {}) {
  const rows = folderTree(folders);
  const opt = (fid, icon, name, desc, tone, depth) => {
    const pressed = (fid ?? '') === (current ?? '');
    return `<button type="button" class="folder-opt${depth ? ` lvl-${Math.min(depth, 5)}` : ''}" data-fid="${esc(fid ?? '')}" aria-pressed="${pressed}">
      <span class="fo-ico ${tone || 'tone-amber'}" aria-hidden="true">${esc(icon)}</span>
      <span class="fo-txt"><b>${esc(name)}</b>${desc ? `<span>${esc(desc)}</span>` : ''}</span>
      <span class="fo-mark" aria-hidden="true">${pressed ? '✓' : ''}</span>
    </button>`;
  };

  const m = openModal({
    title,
    body: `
      <p class="modal-text">${esc(hint)}</p>
      <div class="folder-opts" role="group" aria-label="폴더">
        ${opt(null, '🏠', '미분류 (보관함 맨 위)', '어느 폴더에도 담지 않음', 'tone-cream', 0)}
        ${rows.map((f) => opt(f.id, iconOf(f), f.name, f.depth ? '' : '', toneOf(f), f.depth)).join('')}
      </div>
      ${allowCreate ? '<button type="button" class="btn small ghost" id="fp-new">＋ 새 폴더 만들고 넣기</button>' : ''}`,
    actions: '<button type="button" class="btn" data-act="close">취소</button>',
  });

  let busy = false;
  const pick = async (fid) => {
    if (busy) return;
    busy = true;
    m.close();
    await onPick?.(fid ?? null);
  };

  m.wrap.querySelector('.folder-opts')?.addEventListener('click', (e) => {
    const b = e.target.closest('[data-fid]');
    if (!b) return;
    pick(b.dataset.fid || null);
  });

  m.wrap.querySelector('#fp-new')?.addEventListener('click', () => {
    if (busy) return;
    busy = true;
    m.close();
    openFolderForm({
      folders,
      parentDefault: createParent ?? current ?? null,
      onSaved: async (made, meta) => {
        await onCreated?.(made, meta);
        await onPick?.(made.id);
      },
    });
  });
  return m;
}

/** 폴더 편집 창 (보관함의 ✏️) — 저장/삭제 뒤 onChanged 를 부른다 */
export function openFolderEditor({ folder, folders, recordCount = null, childCount = null, onChanged }) {
  return openFolderForm({
    folders,
    folder,
    recordCount,
    childCount,
    onSaved: async (saved) => { await onChanged?.({ deleted: false, folder: saved }); },
    onDeleted: async (gone) => { await onChanged?.({ deleted: true, folder: gone }); },
  });
}
