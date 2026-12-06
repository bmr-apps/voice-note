// 화면 도우미 — HTML 막기(esc), 알림(toast), 확인·입력 창, 시간·용량 표기, 내려받기
export function esc(v) {
  return String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

let toastTimer = null;
export function toast(message, kind = 'ok') {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = message;
  el.className = `toast ${kind}`;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, kind === 'ok' ? 3000 : 5600);
}

const modalRoot = () => document.getElementById('modal-root');

/** 모달 열기. body 는 HTML 문자열 또는 요소 */
export function openModal({ title, body, wide = false, actions = '', onClose = null }) {
  const root = modalRoot();
  root.replaceChildren();
  const wrap = document.createElement('div');
  wrap.className = 'modal-wrap';
  wrap.innerHTML = `
    <div class="modal-back" data-act="close"></div>
    <section class="modal${wide ? ' wide' : ''}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <header class="modal-head"><h2>${esc(title)}</h2><button type="button" class="btn small ghost" data-act="close" aria-label="닫기">✕</button></header>
      <div class="modal-body"></div>
    </section>`;
  const bodyEl = wrap.querySelector('.modal-body');
  if (typeof body === 'string') bodyEl.innerHTML = body;
  else if (body) bodyEl.append(body);
  if (actions) {
    const box = document.createElement('div');
    box.className = 'modal-actions';
    box.innerHTML = actions;
    bodyEl.append(box);
  }
  root.append(wrap);

  const close = () => {
    root.replaceChildren();
    document.removeEventListener('keydown', onKey);
    onClose?.();
  };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  wrap.addEventListener('click', (e) => { if (e.target.closest('[data-act="close"]')) close(); });
  setTimeout(() => wrap.querySelector('input, textarea, select, button')?.focus(), 40);
  return { close, body: bodyEl, wrap };
}

/** 확인 창 → true/false */
export function confirmBox(message, { okText = '확인', cancelText = '취소', danger = false } = {}) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => { if (done) return; done = true; m.close(); resolve(v); };
    const m = openModal({
      title: '확인',
      body: `<p class="modal-text">${esc(message)}</p>`,
      actions: `<button type="button" class="btn" data-x="no">${esc(cancelText)}</button>
        <button type="button" class="btn ${danger ? 'danger' : 'primary'}" data-x="yes">${esc(okText)}</button>`,
      onClose: () => { if (!done) { done = true; resolve(false); } },
    });
    m.wrap.querySelector('[data-x="no"]')?.addEventListener('click', () => finish(false));
    m.wrap.querySelector('[data-x="yes"]')?.addEventListener('click', () => finish(true));
  });
}

/** 글 한 줄 입력 창 → 문자열 또는 null */
export function promptBox({ title, label = '', value = '', placeholder = '', okText = '저장', maxLength = 120, multiline = false }) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => { if (done) return; done = true; m.close(); resolve(v); };
    const field = multiline
      ? `<textarea class="textarea" id="pb-input" maxlength="${maxLength}" placeholder="${esc(placeholder)}">${esc(value)}</textarea>`
      : `<input type="text" id="pb-input" maxlength="${maxLength}" value="${esc(value)}" placeholder="${esc(placeholder)}">`;
    const m = openModal({
      title,
      body: `<div class="field"><label for="pb-input">${esc(label)}</label>${field}</div>`,
      actions: `<button type="button" class="btn" data-x="no">취소</button><button type="button" class="btn primary" data-x="yes">${esc(okText)}</button>`,
      onClose: () => { if (!done) { done = true; resolve(null); } },
    });
    const input = m.wrap.querySelector('#pb-input');
    const submit = () => {
      const v = String(input.value ?? '').trim();
      if (!v) { input.focus(); return; }
      finish(v);
    };
    m.wrap.querySelector('[data-x="no"]')?.addEventListener('click', () => finish(null));
    m.wrap.querySelector('[data-x="yes"]')?.addEventListener('click', submit);
    if (!multiline) input?.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); submit(); } });
  });
}

/** 초 → '12:34' · '1:02:03' */
export function clock(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = s % 60;
  const p = (n) => String(n).padStart(2, '0');
  return h ? `${h}:${p(m)}:${p(ss)}` : `${p(m)}:${p(ss)}`;
}

/** 초 → '약 12분 30초' */
export function humanDuration(sec) {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  if (!s) return '0초';
  if (s < 60) return `${s}초`;
  const m = Math.floor(s / 60);
  const rest = s % 60;
  if (m < 60) return rest ? `${m}분 ${rest}초` : `${m}분`;
  const h = Math.floor(m / 60);
  const mm = m % 60;
  return mm ? `${h}시간 ${mm}분` : `${h}시간`;
}

/** 바이트 → '3.2MB' */
export function mb(bytes) {
  const b = Number(bytes) || 0;
  if (b < 1024) return `${b}B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(0)}KB`;
  return `${(b / (1024 * 1024)).toFixed(1)}MB`;
}

/** 날짜·시간 표기 */
export function when(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}. ${p(d.getMonth() + 1)}. ${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function since(iso) {
  if (!iso) return '';
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return '';
  const d = Date.now() - t;
  if (d < 60_000) return '방금 전';
  if (d < 3_600_000) return `${Math.floor(d / 60_000)}분 전`;
  if (d < 86_400_000) return `${Math.floor(d / 3_600_000)}시간 전`;
  if (d < 7 * 86_400_000) return `${Math.floor(d / 86_400_000)}일 전`;
  return when(iso).slice(0, 12);
}

/** 파일 이름에 쓸 수 있게 */
export function safeName(s, fallback = '녹음') {
  const t = String(s ?? '').replace(/[\\/:*?"<>|\n\r\t]+/g, ' ').trim().replace(/\s+/g, ' ');
  return (t || fallback).slice(0, 70);
}

/** 글 내려받기 */
export function download(name, text, type = 'text/markdown;charset=utf-8') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/** 클립보드에 복사 (실패하면 안내) */
export async function copyText(text) {
  const t = String(text ?? '');
  if (!t) { toast('복사할 내용이 없습니다.', 'warn'); return false; }
  try {
    await navigator.clipboard.writeText(t);
    toast('복사했습니다.');
    return true;
  } catch {
    try {
      const ta = document.createElement('textarea');
      ta.value = t;
      ta.setAttribute('readonly', '');
      ta.className = 'sr-only';
      document.body.append(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      toast(ok ? '복사했습니다.' : '복사하지 못했습니다. 직접 선택해 주세요.', ok ? 'ok' : 'bad');
      return ok;
    } catch {
      toast('복사하지 못했습니다. 직접 선택해 주세요.', 'bad');
      return false;
    }
  }
}
