// 녹음 화면 — 종류 고르기 · 원터치 녹음(일시정지/재개) · 파일 올리기 · AI 받아쓰기와 정리
import { CATEGORIES, catOf, resolveCategory } from './categories.js';
import { recordingDraft } from './recording-draft.js';
import { Recorder, micError } from './recorder.js';
import { MAX_UPLOAD, MAX_SEND, createRecording, extOf, listFolders, listRecordings, updateRecording, uploadAudio } from './notes.js';
import { folderById, folderPath, iconOf, openFolderPicker, toneOf } from './folders.js';
import { blobToBase64, transcribe } from './api.js';
import { mountInstallCard } from './pwa.js';
import { clock, esc, humanDuration, mb, since, toast } from './ui.js';

const ACCEPT_EXT = ['mp3', 'm4a', 'wav', 'webm', 'ogg', 'oga', 'mp4', 'flac', 'aac'];

function autoTitle(category) {
  const d = new Date();
  return `${d.getMonth() + 1}월 ${d.getDate()}일 ${catOf(category).name}`;
}

function guessMime(file) {
  if (file.type && /^audio\/|^video\//.test(file.type)) return file.type;
  const ext = String(file.name ?? '').toLowerCase().split('.').pop();
  return { mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', webm: 'audio/webm', ogg: 'audio/ogg', oga: 'audio/ogg', mp4: 'audio/mp4', flac: 'audio/flac', aac: 'audio/mp4' }[ext] || 'audio/webm';
}

const STEP = { wait: 'wait', doing: 'doing', done: 'done', fail: 'fail' };

export function renderRecord(app, ctx) {
  // 처음 연 화면은 lastCategory 가 비어 있다 — 그래도 종류는 첫 번째(회의 · 모임)가 골라진 상태로 시작한다
  const cat0 = resolveCategory(ctx.lastCategory);
  app.innerHTML = `
    <div class="rec-grid">
      <div class="stack">
        <section class="install-card" id="install-card" hidden>
          <span class="ic" aria-hidden="true">📲</span>
          <div class="txt">
            <b>폰에 앱으로 설치</b>
            <span id="install-hint">홈 화면에 두고 한 번에 열 수 있습니다.</span>
          </div>
          <button type="button" class="btn small primary" id="install-go" hidden>앱 설치하기</button>
          <button type="button" class="install-x" id="install-close" aria-label="설치 안내 닫기">✕</button>
        </section>
        <section class="panel">
          <div class="panel-head">
            <h2>1 · 어떻게 정리할까요?</h2>
            <span class="chip soft" id="cat-hint">${esc(catOf(cat0).shape)}</span>
          </div>
          <div class="panel-body stack">
            <div class="cats" id="cats" role="group" aria-label="정리 종류">
              ${CATEGORIES.map((c) => `
                <button type="button" class="cat" data-cat="${c.id}" aria-pressed="${c.id === cat0}">
                  <span class="ico ${c.tone}" aria-hidden="true">${c.icon}</span>
                  <span class="txt"><b>${esc(c.name)}</b><span>${esc(c.desc)}</span></span>
                </button>`).join('')}
            </div>
            <div class="field" id="custom-field" ${cat0 === 'custom' ? '' : 'hidden'}>
              <label for="custom-prompt">원하는 정리 형식</label>
              <textarea id="custom-prompt" maxlength="1000" placeholder="예) 학부모 상담 기록: 학생 상태 / 가정 상황 / 지도 계획 / 다음 상담일"></textarea>
              <p class="hint">AI에게 “이렇게 정리해 줘”라고 적는 칸입니다. 5자 이상 적어 주세요.</p>
            </div>
            <div class="field">
              <label for="title">제목 <span class="hint">(비우면 날짜와 종류로 정해집니다)</span></label>
              <input type="text" id="title" maxlength="120" placeholder="${esc(autoTitle(cat0))}">
            </div>
            <div class="field">
              <span class="field-label" id="folder-label">저장할 폴더</span>
              <button type="button" class="folder-select" id="folder-pick" aria-labelledby="folder-label">
                <span class="fs-ico" id="folder-ico" aria-hidden="true">🏠</span>
                <span class="fs-txt">
                  <b id="folder-name">미분류</b>
                  <span id="folder-path">보관함 맨 위에 저장</span>
                </span>
                <span class="fs-go" aria-hidden="true">바꾸기 ›</span>
              </button>
              <p class="hint">녹음을 마치면 이 폴더에 담깁니다. 지금 보고 있던 폴더가 기본입니다.</p>
            </div>
          </div>
        </section>

        <section class="panel">
          <div class="panel-head">
            <h2>2 · 녹음하기</h2>
            <span class="chip soft" id="wake-chip" hidden>🔆 화면 켜짐 유지</span>
            <span class="chip soft" id="limit-chip" hidden></span>
          </div>
          <div class="panel-body stack">
            <div class="rec-box">
              <div class="rec-clock" id="clock" aria-live="off">00:00</div>
              <div class="rec-state" id="rec-state"><i class="dot" aria-hidden="true"></i><span>마이크 준비</span></div>
              <canvas class="wave" id="wave" aria-label="실시간 소리 파형"></canvas>
              <div class="rec-actions">
                <button type="button" class="rec-btn" id="rec-main"><span class="glyph" aria-hidden="true">●</span><span>녹음 시작</span></button>
              </div>
              <div class="mini-actions">
                <button type="button" class="btn small ghost" id="rec-pause" hidden>일시정지</button>
                <button type="button" class="btn small ghost" id="rec-cancel" hidden>버리기</button>
              </div>
              <div class="preview" id="preview" hidden>
                <audio id="player" controls preload="metadata"></audio>
                <div class="row"><span id="prev-meta"></span><span id="prev-size"></span></div>
                <button type="button" class="btn go" id="go" hidden>AI로 정리하기</button>
              </div>
            </div>
            <div class="mini-actions">
              <label class="btn small ghost" for="file">오디오 파일 올리기
                <input type="file" id="file" accept=".${ACCEPT_EXT.join(',.')},audio/*" hidden>
              </label>
              <span class="hint">mp3 · m4a · wav · webm · ogg (약 9MB까지)</span>
            </div>
          </div>
        </section>

        <section class="panel" id="run-panel" hidden>
          <div class="panel-head"><h2>3 · AI가 받아쓰고 정리합니다</h2></div>
          <div class="panel-body stack">
            <ul class="steps" id="steps">
              <li data-step="upload" data-state="wait"><span class="n">1</span><span>녹음 파일 올리기</span></li>
              <li data-step="stt" data-state="wait"><span class="n">2</span><span>받아쓰기 (음성 → 글)</span></li>
              <li data-step="sum" data-state="wait"><span class="n">3</span><span>종류에 맞춰 정리</span></li>
            </ul>
            <div id="run-error" class="alert" hidden><span class="ico" aria-hidden="true">⚠️</span><div><b>정리하지 못했습니다</b><p id="run-error-text"></p><div class="act" id="run-error-actions"></div></div></div>
          </div>
        </section>
      </div>

      <aside class="stack">
        <section class="panel">
          <div class="panel-head"><h2>최근 녹음</h2><a class="btn bare small" href="#/library">모두 보기 →</a></div>
          <div class="panel-body"><div class="recent-list" id="recent"><p class="muted small">불러오는 중…</p></div></div>
        </section>
        <section class="panel">
          <div class="panel-head"><h2>이렇게 쓰세요</h2></div>
          <div class="panel-body">
            <ul class="tip-list">
              <li><b>1</b><span>마이크를 가까이 두고 녹음하면 받아쓰기가 훨씬 정확합니다.</span></li>
              <li><b>2</b><span>회의는 <b>회의 · 모임</b>, 수업은 <b>수업 · 강의</b>를 고르면 그 형식으로 정리합니다.</span></li>
              <li><b>3</b><span>정리 결과는 보관함에 남습니다. 나중에 <b>다른 종류로 다시 정리</b>할 수 있어요.</span></li>
              <li><b>4</b><span>30분이 넘는 긴 녹음은 받아쓴 글이 잘릴 수 있어 나누어 올려 주세요.</span></li>
            </ul>
          </div>
        </section>
      </aside>
    </div>`;

  // ── 요소 ──
  const $ = (sel) => app.querySelector(sel);
  const catsEl = $('#cats');
  const customField = $('#custom-field');
  const customInput = $('#custom-prompt');
  const titleInput = $('#title');
  const catHint = $('#cat-hint');
  const folderPick = $('#folder-pick');
  const folderIco = $('#folder-ico');
  const folderNameEl = $('#folder-name');
  const folderPathEl = $('#folder-path');
  const clockEl = $('#clock');
  const stateEl = $('#rec-state');
  const waveEl = $('#wave');
  const mainBtn = $('#rec-main');
  const pauseBtn = $('#rec-pause');
  const cancelBtn = $('#rec-cancel');
  const previewEl = $('#preview');
  const player = $('#player');
  const prevMeta = $('#prev-meta');
  const prevSize = $('#prev-size');
  const fileInput = $('#file');
  const limitChip = $('#limit-chip');
  const wakeChip = $('#wake-chip');
  const runPanel = $('#run-panel');
  const stepsEl = $('#steps');
  const runError = $('#run-error');
  const runErrorText = $('#run-error-text');
  const runErrorActions = $('#run-error-actions');
  const goBtn = $('#go');
  const recentEl = $('#recent');

  let category = cat0;
  let folders = [];
  let folderId = ctx.currentFolder ?? null;
  let media = null;         // { blob, mime, durationSec, url }
  let busy = false;
  let run = { rowId: null, audioPath: null };

  const recorder = new Recorder({ onTick: (ms) => setClock(ms), onWake: (on) => { wakeChip.hidden = !on; } });
  const detach = recorder.attach(waveEl);

  // ── 저장할 폴더 ──
  function paintFolder() {
    const f = folderById(folders, folderId);
    if (!f) folderId = null;
    const t = folderById(folders, folderId);
    folderPick.className = `folder-select ${t ? toneOf(t) : 'tone-cream'}`;
    folderIco.textContent = t ? iconOf(t) : '🏠';
    folderNameEl.textContent = t ? t.name : '미분류';
    const path = folderPath(folders, folderId).slice(0, -1).map((x) => x.name);
    folderPathEl.textContent = t
      ? (path.length ? `🏠 보관함 › ${path.join(' › ')}` : '🏠 보관함 최상위 폴더')
      : '보관함 맨 위에 저장';
  }

  folderPick.addEventListener('click', () => {
    if (busy) return;
    openFolderPicker({
      folders,
      current: folderId,
      title: '저장할 폴더',
      hint: '이번 녹음을 담을 폴더를 고르세요. 여기서 새 폴더도 만들 수 있습니다.',
      createParent: folderId,
      onCreated: async (made) => {
        try { folders = await listFolders(); } catch { /* 다음에 새로고침 */ }
        if (made) folderId = made.id;
      },
      onPick: async (fid) => {
        folderId = fid;
        try { folders = await listFolders(); } catch { /* 목록은 그대로 */ }
        paintFolder();
      },
    });
  });

  (async () => {
    try { folders = await listFolders(); } catch { folders = []; }
    paintFolder();
  })();

  function setClock(ms) {
    const sec = ms / 1000;
    clockEl.textContent = clock(sec);
    clockEl.classList.toggle('live', recorder.state === 'recording');
    if (recorder.state === 'recording' && sec >= 20 * 60) {
      limitChip.hidden = false;
      limitChip.textContent = '20분을 넘었습니다 · 길면 나누어 올려 주세요';
    }
  }

  function setState(text, live = false) {
    stateEl.querySelector('span').textContent = text;
    stateEl.classList.toggle('live', live);
  }

  function refreshButtons() {
    const st = recorder.state;
    const hasMedia = !!media;
    const live = st === 'recording' || st === 'paused';
    mainBtn.hidden = false;
    goBtn.hidden = !hasMedia || busy || live;
    pauseBtn.hidden = !live;
    cancelBtn.hidden = !live;
    pauseBtn.textContent = st === 'paused' ? '이어서 녹음' : '일시정지';
    mainBtn.className = 'rec-btn' + (live ? ' stop' : '');
    mainBtn.querySelector('.glyph').textContent = live ? '■' : '●';
    mainBtn.querySelector('span:last-child').textContent = live ? '녹음 완료' : hasMedia ? '다시 녹음' : '녹음 시작';
    mainBtn.disabled = busy;
    if (!hasMedia && st === 'idle') setState(busy ? '처리 중…' : '마이크 준비');
  }

  function clearMedia() {
    if (media?.url) URL.revokeObjectURL(media.url);
    media = null;
    previewEl.hidden = true;
    player.removeAttribute('src');
    player.load?.();
    prevMeta.textContent = '';
    prevSize.textContent = '';
    limitChip.hidden = true;
    clockEl.textContent = '00:00';
    run = { rowId: null, audioPath: null };
    runPanel.hidden = true;
    runError.hidden = true;
    goBtn.hidden = true;
  }

  function showMedia(m) {
    media = m;
    previewEl.hidden = false;
    player.src = m.url;
    prevMeta.textContent = m.durationSec ? `${humanDuration(m.durationSec)} · ${catOf(category).name}` : catOf(category).name;
    prevSize.textContent = `${mb(m.blob.size)}${m.blob.size > MAX_UPLOAD ? ' · 너무 큽니다' : ''}`;
    limitChip.hidden = true;
    goBtn.hidden = false;
    runPanel.hidden = true;
    runError.hidden = true;
    setSteps(STEP.wait, STEP.wait, STEP.wait);
    refreshButtons();
  }

  // ── 종류 고르기 ──
  catsEl.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-cat]');
    if (!btn || busy) return;
    category = btn.dataset.cat;
    for (const b of catsEl.querySelectorAll('[data-cat]')) b.setAttribute('aria-pressed', String(b === btn));
    customField.hidden = category !== 'custom';
    catHint.textContent = catOf(category).shape;
    titleInput.placeholder = autoTitle(category);
    if (media) prevMeta.textContent = media.durationSec ? `${humanDuration(media.durationSec)} · ${catOf(category).name}` : catOf(category).name;
    if (category === 'custom') customInput.focus();
  });

  // ── 녹음 ──
  mainBtn.addEventListener('click', async () => {
    if (busy) return;
    if (recorder.state === 'recording' || recorder.state === 'paused') { finishRecording(); return; }
    if (media) clearMedia();
    try {
      await recorder.start();
      setState('녹음 중', true);
      setClock(0);
      refreshButtons();
    } catch (err) {
      toast(micError(err), 'bad');
      setState('마이크를 켜지 못했습니다');
      recorder.cancel();
      refreshButtons();
    }
  });

  pauseBtn.addEventListener('click', () => {
    if (recorder.state === 'recording') {
      recorder.pause();
      setState('잠시 멈춤', false);
    } else if (recorder.state === 'paused') {
      recorder.resume();
      setState('녹음 중', true);
    }
    refreshButtons();
  });

  cancelBtn.addEventListener('click', () => {
    if (recorder.state === 'recording' || recorder.state === 'paused') {
      recorder.cancel();
      setState('마이크 준비');
      clockEl.textContent = '00:00';
      refreshButtons();
      return;
    }
    clearMedia();
    setState('마이크 준비');
    refreshButtons();
  });

  async function finishRecording() {
    const before = recorder.elapsedMs / 1000;
    const r = await recorder.stop();
    if (!r || !r.blob || r.blob.size < 800) {
      toast('녹음된 소리가 없습니다. 조금 더 길게 녹음해 주세요.', 'bad');
      setState('마이크 준비');
      clockEl.textContent = '00:00';
      refreshButtons();
      return;
    }
    setClock(r.durationSec * 1000);
    setState('녹음 끝 · 확인하고 정리하세요');
    showMedia({ blob: r.blob, mime: r.mime, durationSec: before || r.durationSec, url: URL.createObjectURL(r.blob) });
  }

  // ── 파일 올리기 ──
  fileInput.addEventListener('change', () => {
    const f = fileInput.files?.[0];
    fileInput.value = '';
    if (!f || busy) return;
    const ext = String(f.name ?? '').toLowerCase().split('.').pop();
    if (!ACCEPT_EXT.includes(ext) && !(f.type || '').startsWith('audio/')) {
      toast('오디오 파일(mp3·m4a·wav·webm·ogg)만 올릴 수 있습니다.', 'bad');
      return;
    }
    if (f.size > MAX_UPLOAD) {
      toast(`파일이 너무 큽니다(${mb(f.size)}). 약 9MB까지 올릴 수 있어요. 길면 나누어 주세요.`, 'bad');
      return;
    }
    const mime = guessMime(f);
    const url = URL.createObjectURL(f);
    const m = { blob: f, mime, durationSec: 0, url };
    showMedia(m);
    setState('파일을 확인하고 정리하세요');
    const probe = new Audio();
    probe.preload = 'metadata';
    probe.src = url;
    probe.addEventListener('loadedmetadata', () => {
      if (!Number.isFinite(probe.duration)) return;
      m.durationSec = Math.round(probe.duration);
      clockEl.textContent = clock(m.durationSec);
      showMedia(m);
    }, { once: true });
  });

  // ── 진행 단계 ──
  function setSteps(...states) {
    ['upload', 'stt', 'sum'].forEach((k, idx) => {
      const el = stepsEl.querySelector(`[data-step="${k}"]`);
      const st = states[idx] ?? STEP.wait;
      el.dataset.state = st;
      const n = el.querySelector('.n');
      n.textContent = st === STEP.done ? '✓' : st === STEP.fail ? '!' : String(idx + 1);
    });
  }

  function setStep(key, st) {
    const el = stepsEl.querySelector(`[data-step="${key}"]`);
    if (!el) return;
    el.dataset.state = st;
    const n = el.querySelector('.n');
    const idx = ['upload', 'stt', 'sum'].indexOf(key);
    n.textContent = st === STEP.done ? '✓' : st === STEP.fail ? '!' : String(idx + 1);
  }

  function showRunError(message, { retry = true } = {}) {
    runPanel.hidden = false;
    runError.hidden = false;
    runErrorText.textContent = message;
    runErrorActions.innerHTML = retry
      ? '<button type="button" class="btn small" id="re-upload">파일 올리기부터 다시</button><button type="button" class="btn small" id="re-stt">받아쓰기 다시</button><a class="btn small ghost" href="#/library">보관함 보기</a>'
      : '<a class="btn small ghost" href="#/library">보관함 보기</a>';
    runErrorActions.querySelector('#re-upload')?.addEventListener('click', () => { run = { rowId: null, audioPath: null }; runPanel.hidden = true; runError.hidden = true; goBtn.hidden = false; refreshButtons(); });
    runErrorActions.querySelector('#re-stt')?.addEventListener('click', () => runAI());
  }

  // ── AI 정리 ──
  goBtn.addEventListener('click', () => runAI());

  async function runAI() {
    if (busy || !media) return;
    if (!ctx.me) { toast('로그인이 필요합니다.', 'bad'); return; }
    const custom = category === 'custom' ? (customInput.value || '').trim() : '';
    if (category === 'custom' && custom.length < 5) {
      toast('원하는 정리 형식을 5자 이상 적어 주세요.', 'bad');
      customInput.focus();
      return;
    }
    if (media.blob.size > MAX_SEND) {
      showRunError(`파일이 너무 큽니다(${mb(media.blob.size)}). 길면 나누어 올려 주세요.`, { retry: false });
      return;
    }

    // 저장 직전 방어 — 종류가 비었거나 낯선 값이어도 DB not null 제약에 걸리지 않게 맞춘다
    category = resolveCategory(category);

    busy = true;
    runError.hidden = true;
    goBtn.hidden = true;
    runPanel.hidden = false;
    runError.hidden = true;
    refreshButtons();
    setSteps(STEP.doing, STEP.wait, STEP.wait);
    const title = (titleInput.value || '').trim() || autoTitle(category);
    const durationSec = Math.round(media.durationSec || 0);
    const customPrompt = custom || null;
    const draft = recordingDraft({ title, category, customPrompt, durationSec });

    try {
      // 1) 파일 올리기 + 기록 만들기 (이미 올렸으면 건너뛴다)
      if (!run.rowId) {
        const id = crypto.randomUUID();
        setStep('upload', STEP.doing);
        const path = await uploadAudio(ctx.me.id, id, media.blob, media.mime);
        run.audioPath = path;
        const row = await createRecording({
          id,
          title: draft.title,
          category: draft.category,
          custom_prompt: draft.custom_prompt,
          duration_sec: draft.duration_sec,
          audio_path: path,
          status: 'processing',
          folder_id: folderId || null,
        });
        run.rowId = row.id;
        setStep('upload', STEP.done);
      } else {
        setStep('upload', STEP.done);
      }
      await updateRecording(run.rowId, { status: 'processing' }).catch(() => {});

      // 2) 받아쓰기
      setStep('stt', STEP.doing);
      const audioBase64 = await blobToBase64(media.blob);
      setStep('sum', STEP.doing);
      const res = await transcribe({ audioBase64, mimeType: media.mime, category: draft.category, customPrompt: customPrompt ?? '' });
      setStep('stt', STEP.done);
      setStep('sum', STEP.done);

      // 3) 저장하고 결과 화면으로
      await updateRecording(run.rowId, {
        transcript: res.transcript || '',
        summary_md: res.summary_md || '',
        status: 'done',
        duration_sec: draft.duration_sec,
        title: draft.title,
        category: draft.category,
        custom_prompt: draft.custom_prompt,
      });
      if (res.summary_error) toast(res.summary_error, 'warn');
      else if (res.truncated) toast('녹음이 길어 받아쓴 글 일부가 잘렸습니다. 나누어 올리면 더 정확합니다.', 'warn');
      busy = false;
      ctx.lastCategory = draft.category;
      location.hash = `#/note/${run.rowId}`;
    } catch (err) {
      const msg = String(err?.message ?? err);
      if (run.rowId) {
        setStep('stt', STEP.fail);
        setStep('sum', STEP.wait);
        await updateRecording(run.rowId, { status: 'error' }).catch(() => {});
      } else {
        setStep('upload', STEP.fail);
        setStep('stt', STEP.wait);
        setStep('sum', STEP.wait);
      }
      const hint = /배포되지 않았습니다/.test(msg)
        ? '녹음 파일과 기록은 보관함에 안전하게 남아 있습니다. 기능이 켜지면 이 녹음을 다시 정리할 수 있어요.'
        : run.rowId
          ? '녹음 파일은 보관함에 있습니다. 잠시 뒤 다시 시도해 보세요.'
          : '아직 올라가지 않았습니다. 잠시 뒤 다시 시도해 주세요.';
      showRunError(`${msg} ${hint}`);
      toast('정리하지 못했습니다.', 'bad');
      busy = false;
      goBtn.hidden = false;
      refreshButtons();
    }
  }

  // ── 최근 녹음 ──
  (async () => {
    try {
      const rows = await listRecordings({});
      if (!rows.length) { recentEl.innerHTML = '<p class="muted small">아직 녹음이 없습니다. 첫 녹음을 남겨 보세요.</p>'; return; }
      recentEl.innerHTML = rows.slice(0, 4).map((r) => `
        <a class="recent" href="#/note/${esc(r.id)}">
          <b>${esc(r.title || '제목 없는 녹음')}</b>
          <span>${esc(catOf(r.category).name)} · ${esc(since(r.created_at))}${r.duration_sec ? ` · ${clock(r.duration_sec)}` : ''}</span>
        </a>`).join('');
    } catch {
      recentEl.innerHTML = '<p class="muted small">목록을 불러오지 못했습니다.</p>';
    }
  })();

  titleInput.placeholder = autoTitle(category);
  refreshButtons();
  setClock(0);

  const offInstall = mountInstallCard(app);

  return () => {
    offInstall?.();
    detach?.();
    recorder.cancel();
    if (media?.url) URL.revokeObjectURL(media.url);
  };
}
