// 폰 설치(PWA) — 서비스 워커 등록과 '앱 설치' 안내. 앱 껍데기만 캐시하고 로그인·API·파일 요청은 건드리지 않는다.
import { local } from './store.js';
import { toast } from './ui.js';

const HIDE_KEY = 'install-hide';
let deferred = null;
let installed = false;

export const isStandalone = () => {
  try {
    return window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true;
  } catch {
    return false;
  }
};

export const installHintHidden = () => !!local.get(HIDE_KEY);

const isIOS = () => {
  const ua = String(navigator.userAgent || '');
  return /iphone|ipad|ipod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
};

/** 브라우저별 '홈 화면에 추가' 안내 한 줄 */
export function installHint() {
  if (isIOS()) return '아이폰·아이패드는 사파리의 공유 버튼 → ‘홈 화면에 추가’를 누르면 됩니다.';
  if (/android/i.test(String(navigator.userAgent || ''))) return '브라우저 메뉴(⋮)에서 ‘앱 설치’나 ‘홈 화면에 추가’를 고르세요.';
  return '브라우저 주소창의 설치 아이콘이나 메뉴에서 ‘앱 설치’를 고르세요.';
}

/** 설치 창을 바로 띄울 수 있는지 (Android Chrome 등) */
export const canInstall = () => !!deferred;

/** 설치 창 띄우기 → 'accepted' | 'dismissed' | 'unavailable' */
export async function promptInstall() {
  if (!deferred) return 'unavailable';
  const ev = deferred;
  deferred = null;
  try { ev.prompt(); } catch { return 'unavailable'; }
  const choice = await ev.userChoice.catch(() => ({ outcome: 'dismissed' }));
  if (choice?.outcome === 'accepted') local.set(HIDE_KEY, Date.now());
  return choice?.outcome === 'accepted' ? 'accepted' : 'dismissed';
}

export function hideInstall() {
  local.set(HIDE_KEY, Date.now());
}

/** 서비스 워커 등록(배포 빌드에서만) + 설치 이벤트 잡아 두기 */
export function setupPwa() {
  if ('serviceWorker' in navigator && import.meta.env.PROD) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`, { scope: '/voice-note/' }).catch(() => {});
    });
  }
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e;
    window.dispatchEvent(new Event('voice-note:installable'));
  });
  window.addEventListener('appinstalled', () => {
    installed = true;
    deferred = null;
    window.dispatchEvent(new Event('voice-note:installed'));
  });
}

/** 화면에 붙은 설치 안내 카드(#install-card)를 살아 있게 만든다. 반환값은 정리 함수 */
export function mountInstallCard(scope = document) {
  const card = scope.querySelector('#install-card');
  if (!card) return () => {};
  const go = card.querySelector('#install-go');
  const hint = card.querySelector('#install-hint');
  const close = card.querySelector('#install-close');

  const refresh = () => {
    if (installed || isStandalone() || installHintHidden()) { card.hidden = true; return; }
    card.hidden = false;
    const can = canInstall();
    if (go) go.hidden = !can;
    if (hint) hint.textContent = can ? '홈 화면에 두고 바로 열 수 있습니다. 녹음 화면은 설치하면 더 편합니다.' : installHint();
  };

  const onGo = async () => {
    const r = await promptInstall();
    if (r === 'accepted') toast('설치를 시작했습니다. 홈 화면에서 바로 열 수 있어요.');
    else if (r === 'unavailable') toast(installHint(), 'warn');
    refresh();
  };
  const onClose = () => { hideInstall(); card.hidden = true; };

  go?.addEventListener('click', onGo);
  close?.addEventListener('click', onClose);
  window.addEventListener('voice-note:installable', refresh);
  window.addEventListener('voice-note:installed', refresh);
  refresh();

  return () => {
    go?.removeEventListener('click', onGo);
    close?.removeEventListener('click', onClose);
    window.removeEventListener('voice-note:installable', refresh);
    window.removeEventListener('voice-note:installed', refresh);
  };
}
