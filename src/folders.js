// 폴더 도우미 — 폴더 고르기 창, 새 폴더 만들기, 이름 바꾸기·지우기.
// 보관함(library.js)과 녹음 한 건 화면(note.js)이 함께 쓴다.
import { countRecordingsInFolder, createFolder, deleteFolder, renameFolder } from './notes.js';
import { confirmBox, esc, openModal, promptBox, toast } from './ui.js';

export const MAX_NAME = 40;

/** 폴더 아이디 → 이름 ('미분류' 포함) */
export function folderName(folders, id) {
  if (!id) return '미분류';
  return folders.find((f) => f.id === id)?.name ?? '미분류';
}

function checkName(name, folders, exceptId = null) {
  const v = String(name ?? '').trim().replace(/\s+/g, ' ');
  if (!v) return { error: '폴더 이름을 적어 주세요.' };
  if (v.length > MAX_NAME) return { error: `폴더 이름은 ${MAX_NAME}자까지 쓸 수 있습니다.` };
  if (folders.some((f) => f.id !== exceptId && f.name.toLowerCase() === v.toLowerCase())) {
    return { error: '같은 이름의 폴더가 이미 있습니다.' };
  }
  return { value: v };
}

/** 새 폴더 이름을 묻고 만들어 돌려준다 (취소·실패하면 null) */
export async function promptNewFolder(folders) {
  const name = await promptBox({
    title: '새 폴더',
    label: '폴더 이름',
    placeholder: '예) 10학년 상담',
    okText: '만들기',
    maxLength: MAX_NAME,
  });
  if (!name) return null;
  const checked = checkName(name, folders);
  if (checked.error) { toast(checked.error, 'bad'); return null; }
  try {
    const f = await createFolder(checked.value);
    toast(`‘${f.name}’ 폴더를 만들었습니다.`);
    return f;
  } catch (e) {
    toast(String(e.message || '폴더를 만들지 못했습니다.'), 'bad');
    return null;
  }
}

function option(fid, name, desc, current) {
  const pressed = (fid ?? '') === (current ?? '');
  return `<button type="button" class="folder-opt" data-fid="${esc(fid ?? '')}" aria-pressed="${pressed}">
    <span class="fo-ico" aria-hidden="true">${fid ? '📁' : '🗂️'}</span>
    <span class="fo-txt"><b>${esc(name)}</b>${desc ? `<span>${esc(desc)}</span>` : ''}</span>
    <span class="fo-mark" aria-hidden="true">${pressed ? '✓' : ''}</span>
  </button>`;
}

/**
 * 폴더 고르기 창. 고르면 onPick(폴더 아이디 또는 null) 을 부른다.
 * '＋ 새 폴더' 로 만들고 바로 고를 수도 있다.
 */
export function openFolderPicker({ folders, current = null, title = '폴더로 옮기기', onPick }) {
  const m = openModal({
    title,
    body: `
      <p class="modal-text">녹음을 담을 폴더를 고르세요.</p>
      <div class="folder-opts" role="group" aria-label="폴더">
        ${option(null, '미분류', '어느 폴더에도 담지 않음', current)}
        ${folders.map((f) => option(f.id, f.name, '', current)).join('')}
      </div>
      <button type="button" class="btn small ghost" id="fp-new">＋ 새 폴더 만들고 넣기</button>`,
    actions: '<button type="button" class="btn" data-act="close">취소</button>',
  });

  let busy = false;
  const pick = async (fid) => {
    if (busy) return;
    busy = true;
    m.close();
    await onPick?.(fid);
  };

  m.wrap.querySelector('.folder-opts')?.addEventListener('click', (e) => {
    const b = e.target.closest('[data-fid]');
    if (!b) return;
    pick(b.dataset.fid || null);
  });

  m.wrap.querySelector('#fp-new')?.addEventListener('click', async () => {
    if (busy) return;
    busy = true;
    m.close();
    const f = await promptNewFolder(folders);
    if (f) await onPick?.(f.id);
  });
}

/** 폴더 이름 바꾸기·지우기 창. 바뀌면 onChanged({ deleted, folder }) 를 부른다. */
export async function openFolderEditor({ folder, folders, onChanged }) {
  let count = 0;
  try { count = await countRecordingsInFolder(folder.id); } catch { count = 0; }

  const m = openModal({
    title: '폴더 관리',
    body: `
      <div class="field">
        <label for="fe-name">폴더 이름</label>
        <input type="text" id="fe-name" maxlength="${MAX_NAME}" value="${esc(folder.name)}">
      </div>
      <p class="hint">폴더를 지워도 안의 녹음 ${count}개는 지워지지 않고 <b>미분류</b>로 이동합니다.</p>`,
    actions: `<button type="button" class="btn small danger" id="fe-del">폴더 지우기</button>
      <button type="button" class="btn" data-act="close">취소</button>
      <button type="button" class="btn primary" id="fe-save">저장</button>`,
  });

  const input = m.wrap.querySelector('#fe-name');
  const save = async () => {
    const checked = checkName(input.value, folders, folder.id);
    if (checked.error) { toast(checked.error, 'bad'); input.focus(); return; }
    if (checked.value === folder.name) { m.close(); return; }
    try {
      const f = await renameFolder(folder.id, checked.value);
      m.close();
      toast('폴더 이름을 바꿨습니다.');
      await onChanged?.({ deleted: false, folder: f });
    } catch (e) {
      toast(String(e.message || '이름을 바꾸지 못했습니다.'), 'bad');
    }
  };

  m.wrap.querySelector('#fe-save')?.addEventListener('click', save);
  input?.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); save(); } });

  m.wrap.querySelector('#fe-del')?.addEventListener('click', async () => {
    const ok = await confirmBox(
      `‘${folder.name}’ 폴더를 지웁니다. 안의 녹음 ${count}개는 지워지지 않고 미분류로 이동합니다.`,
      { okText: '폴더 지우기', danger: true },
    );
    if (!ok) return;
    try {
      await deleteFolder(folder.id);
      m.close();
      toast(count ? `폴더를 지웠습니다. 녹음 ${count}개는 미분류로 옮겼습니다.` : '폴더를 지웠습니다.');
      await onChanged?.({ deleted: true, folder });
    } catch (e) {
      toast(String(e.message || '폴더를 지우지 못했습니다.'), 'bad');
    }
  });
}
