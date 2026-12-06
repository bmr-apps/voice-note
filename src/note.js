// 녹음 한 건 — 오디오 듣기 · 받아쓴 글 보기/고치기 · AI 정리 보기 · 다른 종류로 다시 정리 · 지우기
import { CATEGORIES, STATUS_LABEL, catOf } from './categories.js';
import { audioUrl, deleteRecording, fetchAudio, getRecording, listFolders, moveRecording, removeAudio, updateRecording } from './notes.js';
import { blobToBase64, summarize, transcribe } from './api.js';
import { folderPathText, openFolderPicker } from './folders.js';
import { renderMarkdown } from './md.js';
import { clock, confirmBox, copyText, download, esc, humanDuration, openModal, promptBox, safeName, toast, when } from './ui.js';

export async function renderNote(app, ctx, id) {
  app.innerHTML = '<p class="loading">녹음을 불러오는 중…</p>';

  let rec = null;
  try {
    rec = await getRecording(id);
  } catch (e) {
    app.innerHTML = `<section class="panel pad empty"><span class="big-ico">⚠️</span><b class="big">녹음을 불러오지 못했습니다</b><p class="muted small">${esc(e.message)}</p><a class="btn" href="#/library">보관함으로</a></section>`;
    return;
  }
  if (!rec) {
    app.innerHTML = `<section class="panel pad empty"><span class="big-ico">🔍</span><b class="big">녹음을 찾을 수 없습니다</b><p class="muted small">지웠거나 주소가 잘못되었습니다.</p><a class="btn" href="#/library">보관함으로</a></section>`;
    return;
  }
  ctx.lastCategory = rec.category;

  let folders = [];
  try { folders = await listFolders(); } catch { folders = []; }

  let tab = rec.summary_md ? 'summary' : 'transcript';
  let busy = '';

  app.innerHTML = `
    <div class="stack">
      <div><a class="back" href="${rec.folder_id ? `#/library/f/${esc(rec.folder_id)}` : '#/library'}">← 보관함</a></div>
      <section class="panel">
        <div class="panel-body note-head">
          <div class="note-title-row">
            <h1 id="title"></h1>
            <button type="button" class="btn small ghost" id="rename">✏️ 제목 고치기</button>
          </div>
          <div class="note-meta" id="meta"></div>
          <div class="player" id="player-box"></div>
        </div>
      </section>
      <div>
        <div class="tabs" role="tablist" aria-label="보기 선택">
          <button type="button" class="tab" role="tab" data-tab="summary" id="tab-summary">AI 정리</button>
          <button type="button" class="tab" role="tab" data-tab="transcript" id="tab-transcript">받아쓴 글</button>
        </div>
        <div class="tab-body" id="body"></div>
      </div>
      <div class="danger-zone">
        <span>이 녹음과 파일을 지웁니다. 되돌릴 수 없습니다.</span>
        <button type="button" class="btn small danger" id="del">녹음 지우기</button>
      </div>
    </div>`;

  const $ = (s) => app.querySelector(s);

  function paintHead() {
    $('#title').textContent = rec.title || '제목 없는 녹음';
    const c = catOf(rec.category);
    const status = rec.status !== 'done' ? `<span class="chip ${rec.status === 'error' ? 'coral' : 'yellow'}">${esc(STATUS_LABEL[rec.status] ?? rec.status)}</span>` : '';
    $('#meta').innerHTML = `
      <span class="chip ${c.tone === 'c-cyan' ? 'cyan' : c.tone === 'c-yellow' ? 'yellow' : c.tone === 'c-green' ? 'green' : c.tone === 'c-purple' ? 'purple' : 'coral'}">${esc(c.name)}</span>
      <button type="button" class="folder-chip${rec.folder_id ? '' : ' none'}" data-act="folder" aria-label="폴더 바꾸기 — 지금 ${esc(folderPathText(folders, rec.folder_id))}">📁 ${esc(folderPathText(folders, rec.folder_id))}</button>
      ${status}
      ${rec.duration_sec ? `<span>🎧 ${clock(rec.duration_sec)}</span>` : ''}
      <span>${esc(when(rec.created_at))}</span>
      ${rec.transcript ? `<span>${rec.transcript.length.toLocaleString('ko-KR')}자</span>` : ''}`;
    document.title = `${rec.title || '녹음'} · 별무리 AI 녹음기`;
  }

  async function paintPlayer() {
    const box = $('#player-box');
    if (!rec.audio_path) { box.innerHTML = '<p class="muted small">녹음 파일이 없습니다.</p>'; return; }
    box.innerHTML = '<p class="muted small">녹음 파일을 여는 중…</p>';
    const url = await audioUrl(rec.audio_path);
    if (!url) { box.innerHTML = '<p class="muted small">녹음 파일을 열지 못했습니다. 잠시 뒤 새로고침해 보세요.</p>'; return; }
    box.innerHTML = `<audio controls preload="metadata" src="${esc(url)}"></audio>`;
  }

  function paintTabs() {
    for (const b of app.querySelectorAll('[data-tab]')) {
      b.setAttribute('aria-selected', String(b.dataset.tab === tab));
    }
  }

  function toolbar(buttons) {
    return `<div class="toolbar">${buttons}</div>`;
  }

  function paintBody() {
    paintTabs();
    const body = $('#body');
    if (tab === 'summary') {
      const hasSum = !!String(rec.summary_md || '').trim();
      const tools = [
        hasSum ? '<button type="button" class="btn small" data-act="copy-sum">복사</button>' : '',
        hasSum ? '<button type="button" class="btn small" data-act="md">.md 저장</button>' : '',
        `<button type="button" class="btn small primary" data-act="again">다른 종류로 다시 정리</button>`,
        rec.transcript ? (hasSum ? '' : '<button type="button" class="btn small" data-act="sum-now">받아쓴 글로 정리하기</button>') : '',
      ].join('');
      let inner = '';
      if (!rec.transcript) inner = alertNoTranscript();
      else if (!hasSum) inner = '<div class="alert note"><span class="ico">📝</span><div><b>아직 정리한 글이 없습니다</b><p>받아쓴 글은 있습니다. 정리를 다시 만들 수 있어요.</p></div></div>';
      else inner = renderMarkdown(rec.summary_md);
      body.innerHTML = `${toolbar(tools)}${busy ? busyBox(busy) : ''}${inner}`;
    } else {
      const has = !!String(rec.transcript || '').trim();
      const tools = [
        has ? '<button type="button" class="btn small" data-act="copy-tr">복사</button>' : '',
        has ? '<button type="button" class="btn small primary" data-act="save-tr">받아쓴 글 저장</button>' : '',
        has ? '<button type="button" class="btn small" data-act="re-stt">다시 받아쓰기</button>' : '',
      ].join('');
      const inner = has
        ? `<textarea class="textarea transcript-area" id="tr" spellcheck="false" placeholder="받아쓴 글">${esc(rec.transcript)}</textarea>
           <p class="hint">AI가 들은 대로 받아 적은 글입니다. 잘못 들은 부분은 직접 고쳐 저장할 수 있어요. (고친 글로 다시 정리할 수 있습니다)</p>`
        : alertNoTranscript();
      body.innerHTML = `${toolbar(tools)}${busy ? busyBox(busy) : ''}${inner}`;
    }
  }

  function busyBox(text) {
    return `<div class="alert good"><span class="ico">⏳</span><div><b>${esc(text)}</b><p class="small">창을 닫지 말고 잠시 기다려 주세요.</p></div></div>`;
  }

  function alertNoTranscript() {
    const canRetry = !!rec.audio_path;
    return `<div class="alert"><span class="ico">⚠️</span><div>
      <b>아직 받아쓴 글이 없습니다</b>
      <p>녹음 파일은 보관되어 있습니다. ${canRetry ? '받아쓰기를 다시 시도할 수 있어요.' : '녹음 파일이 없어 새로 녹음해야 합니다.'}</p>
      <div class="act">${canRetry ? '<button type="button" class="btn small primary" data-act="re-stt">받아쓰기 다시 시도</button>' : ''}<a class="btn small ghost" href="#/">새로 녹음</a></div>
    </div></div>`;
  }

  // ── 동작 ──
  async function rerunTranscribe() {
    if (busy) return;
    if (!rec.audio_path) return;
    busy = '받아쓰는 중… (길면 1분쯤 걸립니다)';
    paintBody();
    try {
      const blob = await fetchAudio(rec.audio_path);
      const audioBase64 = await blobToBase64(blob);
      const mime = blob.type || 'audio/webm';
      const res = await transcribe({ audioBase64, mimeType: mime, category: rec.category, customPrompt: rec.custom_prompt ?? '' });
      rec = await updateRecording(rec.id, {
        transcript: res.transcript || '',
        summary_md: res.summary_md || '',
        status: 'done',
      });
      busy = '';
      tab = res.summary_md ? 'summary' : 'transcript';
      toast(res.summary_md ? '받아쓰고 정리했습니다.' : '받아쓰기만 마쳤습니다.');
      if (res.summary_error) toast(res.summary_error, 'warn');
      paintHead();
      paintBody();
    } catch (e) {
      busy = '';
      paintBody();
      toast(String(e.message || '받아쓰지 못했습니다.'), 'bad');
    }
  }

  async function regenerate(category, customPrompt) {
    if (busy) return;
    if (!rec.transcript) { toast('받아쓴 글이 있어야 정리할 수 있습니다.', 'bad'); return; }
    busy = '다시 정리하는 중…';
    tab = 'summary';
    paintBody();
    try {
      const res = await summarize({ transcript: rec.transcript, category, customPrompt: customPrompt ?? '' });
      rec = await updateRecording(rec.id, {
        summary_md: res.summary_md || '',
        category,
        custom_prompt: customPrompt ?? null,
      });
      busy = '';
      toast(`${catOf(category).name} 형식으로 다시 정리했습니다.`);
      paintHead();
      paintBody();
    } catch (e) {
      busy = '';
      paintBody();
      toast(String(e.message || '정리하지 못했습니다.'), 'bad');
    }
  }

  function openAgain() {
    const cur = rec.category;
    const m = openModal({
      title: '다른 종류로 다시 정리',
      body: `
        <p class="modal-text">받아쓴 글은 그대로 두고, 정리 형식만 바꿔 다시 만듭니다.</p>
        <div class="cats" id="again-cats" role="group" aria-label="종류">
          ${CATEGORIES.map((c) => `<button type="button" class="cat" data-c="${c.id}" aria-pressed="${c.id === cur}">
            <span class="ico ${c.tone}" aria-hidden="true">${c.icon}</span>
            <span class="txt"><b>${esc(c.name)}</b><span>${esc(c.desc)}</span></span></button>`).join('')}
        </div>
        <div class="field" id="again-custom" ${cur === 'custom' ? '' : 'hidden'}>
          <label for="again-prompt">원하는 정리 형식</label>
          <textarea id="again-prompt" maxlength="1000" placeholder="예) 학부모 상담 기록: 학생 상태 / 가정 상황 / 지도 계획 / 다음 상담일">${esc(rec.custom_prompt ?? '')}</textarea>
        </div>`,
      actions: '<button type="button" class="btn" data-act="close">취소</button><button type="button" class="btn primary" id="again-go">정리하기</button>',
    });
    let picked = cur;
    const cats = m.wrap.querySelector('#again-cats');
    const customBox = m.wrap.querySelector('#again-custom');
    const customEl = m.wrap.querySelector('#again-prompt');
    cats.addEventListener('click', (e) => {
      const b = e.target.closest('[data-c]');
      if (!b) return;
      picked = b.dataset.c;
      for (const x of cats.querySelectorAll('[data-c]')) x.setAttribute('aria-pressed', String(x === b));
      customBox.hidden = picked !== 'custom';
      if (picked === 'custom') customEl.focus();
    });
    m.wrap.querySelector('#again-go').addEventListener('click', () => {
      const custom = picked === 'custom' ? (customEl.value || '').trim() : '';
      if (picked === 'custom' && custom.length < 5) { toast('원하는 형식을 5자 이상 적어 주세요.', 'bad'); customEl.focus(); return; }
      m.close();
      regenerate(picked, custom);
    });
  }

  // 누르기 처리는 이 화면 안쪽(root)에만 건다 — app 에 걸면 화면을 오갈 때마다 처리기가 쌓인다
  const root = app.querySelector('.stack');
  root.addEventListener('click', async (e) => {
    const t = e.target.closest('[data-act]');
    if (!t) return;
    const act = t.dataset.act;
    if (act === 'copy-sum') copyText(`# ${rec.title || '녹음'}\n\n${rec.summary_md || ''}`);
    else if (act === 'folder') {
      openFolderPicker({
        folders,
        current: rec.folder_id ?? null,
        title: '폴더로 옮기기',
        hint: '이 녹음을 담을 폴더를 고르세요.',
        createParent: rec.folder_id ?? null,
        onCreated: async () => { try { folders = await listFolders(); } catch { /* 다음에 새로고침 */ } },
        onPick: async (fid) => {
          try {
            rec = await moveRecording(rec.id, fid);
            try { folders = await listFolders(); } catch { /* 이름표는 지금 목록으로 */ }
            paintHead();
            toast(`‘${folderPathText(folders, fid)}’로 옮겼습니다.`);
          } catch (err) {
            toast(String(err.message || '폴더를 바꾸지 못했습니다.'), 'bad');
          }
        },
      });
    }
    else if (act === 'copy-tr') copyText(rec.transcript || '');
    else if (act === 'md') {
      const c = catOf(rec.category);
      download(`${safeName(rec.title)}.md`, `# ${rec.title || '녹음'}\n\n- 종류: ${c.name}\n- 날짜: ${when(rec.created_at)}\n${rec.duration_sec ? `- 길이: ${humanDuration(rec.duration_sec)}\n` : ''}\n${rec.summary_md || ''}\n`);
    } else if (act === 'again') openAgain();
    else if (act === 're-stt') rerunTranscribe();
    else if (act === 'sum-now') regenerate(rec.category, rec.custom_prompt ?? '');
    else if (act === 'save-tr') {
      const ta = $('#tr');
      if (!ta) return;
      try {
        rec = await updateRecording(rec.id, { transcript: ta.value });
        toast('받아쓴 글을 저장했습니다.');
        paintHead();
      } catch (err) {
        toast(String(err.message || '저장하지 못했습니다.'), 'bad');
      }
    }
  });

  app.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => {
    tab = b.dataset.tab;
    paintBody();
  }));

  $('#rename').addEventListener('click', async () => {
    const v = await promptBox({ title: '제목 고치기', label: '제목', value: rec.title ?? '', maxLength: 120, placeholder: '예) 12월 6일 10학년 회의' });
    if (!v) return;
    try {
      rec = await updateRecording(rec.id, { title: v });
      paintHead();
      toast('제목을 바꿨습니다.');
    } catch (e) {
      toast(String(e.message || '바꾸지 못했습니다.'), 'bad');
    }
  });

  $('#del').addEventListener('click', async () => {
    const ok = await confirmBox('이 녹음과 오디오 파일을 지웁니다. 되돌릴 수 없습니다.', { okText: '지우기', danger: true });
    if (!ok) return;
    try {
      await deleteRecording(rec.id);
      await removeAudio(rec.audio_path);
      toast('녹음을 지웠습니다.');
      location.hash = rec.folder_id ? `#/library/f/${rec.folder_id}` : '#/library';
    } catch (e) {
      toast(String(e.message || '지우지 못했습니다.'), 'bad');
    }
  });

  paintHead();
  paintBody();
  paintPlayer();
}
