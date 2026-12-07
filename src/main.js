// 별무리 AI 녹음기 — 시작 파일. 로그인 상태와 주소(#)에 따라 녹음·보관함·녹음 한 건 화면을 그린다.
import 'pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css';
import './style.css';
import { applyAppInfo } from './app-info.js';
import { supabase } from './supabase.js';
import { loginWithGoogle, logout, onUserChange } from './auth.js';
import { renderRecord } from './record.js';
import { renderLibrary } from './library.js';
import { renderNote } from './note.js';
import { setupPwa } from './pwa.js';
import { esc, toast } from './ui.js';

const app = document.getElementById('app');
let me = null;
let cleanup = null;
let routing = false;
let pendingRoute = false;

const ctx = {
  get me() { return me; },
  lastCategory: null, // 아직 아무 녹음도 정리하지 않은 상태 — 화면은 첫 종류(회의 · 모임)로 시작한다
};

function renderWho() {
  const label = document.getElementById('who-label');
  const login = document.getElementById('login-btn');
  const out = document.getElementById('logout-btn');
  if (!label) return;
  if (!me) {
    label.hidden = true;
    if (login) login.hidden = false;
    if (out) out.hidden = true;
    return;
  }
  label.textContent = me.email || '로그인됨';
  label.title = '이 앱에 로그인한 계정';
  label.hidden = false;
  if (login) login.hidden = true;
  if (out) out.hidden = false;
}

function setNav(where) {
  document.querySelectorAll('[data-nav]').forEach((b) => b.setAttribute('aria-current', String(b.dataset.nav === where)));
}

function renderGate() {
  setNav('');
  document.title = '별무리 AI 녹음기 · BMR APPS';
  app.innerHTML = `
    <section class="panel gate">
      <div class="panel-head"><h2>로그인하고 녹음을 정리해 보세요</h2></div>
      <div class="panel-body stack">
        <p class="muted">별무리 AI 녹음기는 BMR APPS 계정으로 씁니다. 녹음 파일과 정리 결과는 <b>내 계정에만</b> 보관됩니다.</p>
        <ul>
          <li><b>종류를 고르면 그 형식으로</b> — 회의는 안건·결정·할 일, 수업은 개념·복습 질문, 상담은 배경·후속 조치로 정리합니다.</li>
          <li><b>받아쓰기</b> — 녹음 파일을 글로 옮깁니다. 이미 있는 mp3·m4a 파일도 올릴 수 있어요.</li>
          <li><b>보관함</b> — 내 녹음만 모아 보고, 나중에 다른 종류로 다시 정리할 수 있습니다.</li>
        </ul>
        <div class="gate-actions">
          <button type="button" class="btn primary go" id="gate-login">구글로 로그인</button>
          <a class="btn ghost" href="https://apps.bmrschool.net/hub/apps">관리 허브</a>
        </div>
        <p class="hint">허브와 같은 계정입니다. 처음이면 구글 계정으로 바로 시작됩니다.</p>
      </div>
    </section>`;
  document.getElementById('gate-login')?.addEventListener('click', () => loginWithGoogle());
}

async function route() {
  if (routing) { pendingRoute = true; return; }
  routing = true;
  const prev = cleanup;
  cleanup = null;
  try {
    if (prev) await prev();
    if (!me) { renderGate(); return; }
    const h = location.hash.replace(/^#\/?/, '');
    const note = /^note\/([\w-]{8,})$/.exec(h);
    const lib = /^library(?:\/f\/([\w-]{8,}))?$/.exec(h) || /^lib$/.exec(h);
    if (note) {
      setNav('library');
      await renderNote(app, ctx, note[1]);
      cleanup = null;
    } else if (lib) {
      setNav('library');
      document.title = '보관함 · 별무리 AI 녹음기';
      await renderLibrary(app, ctx, lib[1] ?? null);
      cleanup = null;
    } else {
      setNav('record');
      document.title = '별무리 AI 녹음기 · BMR APPS';
      cleanup = renderRecord(app, ctx) ?? null;
    }
    window.scrollTo({ top: 0 });
  } catch (err) {
    app.innerHTML = `<section class="panel pad empty"><span class="big-ico">⚠️</span><b class="big">화면을 그리지 못했습니다</b><p class="muted small">${esc(err?.message ?? err)}</p><a class="btn" href="#/">녹음 화면으로</a></section>`;
  } finally {
    routing = false;
    if (pendingRoute) { pendingRoute = false; route(); }
  }
}

document.getElementById('login-btn')?.addEventListener('click', () => loginWithGoogle());
document.getElementById('logout-btn')?.addEventListener('click', async () => {
  const prev = cleanup;
  cleanup = null;
  await prev?.();
  await logout();
  toast('이 앱에서 로그아웃했습니다.');
  await route();
});
document.querySelectorAll('[data-nav]').forEach((b) => b.addEventListener('click', () => {
  const h = b.dataset.nav === 'library' ? '#/library' : '#/';
  if (location.hash === h) route();
  else location.hash = h;
}));

onUserChange(async (user) => {
  const was = me?.id ?? null;
  me = user;
  renderWho();
  if (was === (user?.id ?? null)) return;
  await route();
});

window.addEventListener('hashchange', () => { route(); });

async function boot() {
  setupPwa();
  applyAppInfo(' · BMR APPS').catch(() => {});
  try {
    const { data } = await supabase.auth.getSession();
    me = data?.session?.user ?? null;
  } catch { me = null; }
  renderWho();
  if (!location.hash) location.hash = '#/';
  await route();
}

boot();
