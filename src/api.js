// 서버 함수(voice-note-fn) 호출 — 로그인 토큰을 붙인다. AI 키는 서버에만 있고 브라우저로 나가지 않는다.
import { supabase, FN_URL } from './supabase.js';

/** 상태 코드를 함께 들고 다니는 오류 (404·503 이면 아직 서버 배포 전) */
export class ApiError extends Error {
  constructor(status, message) { super(message); this.status = status; this.name = 'ApiError'; }
}

async function post(path, body) {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.access_token) throw new ApiError(401, '로그인이 필요합니다.');
  let r;
  try {
    r = await fetch(`${FN_URL}/${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
      body: JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, '서버에 닿지 못했습니다. 연결을 확인하고 다시 시도해 주세요.');
  }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new ApiError(r.status, String(j?.error ?? `요청을 처리하지 못했습니다 (${r.status})`));
  return j;
}

/** 음성을 받아쓰고 종류에 맞춰 정리한다 */
export function transcribe({ audioBase64, mimeType, category, customPrompt, language = 'ko' }) {
  return post('transcribe', { audioBase64, mimeType, category, customPrompt, language });
}

/** 이미 받아쓴 글을 다른 종류로 다시 정리한다 */
export function summarize({ transcript, category, customPrompt }) {
  return post('summarize', { transcript, category, customPrompt });
}

/** 서버 함수 상태 (준비 중이면 null) */
export async function fnHealth() {
  try {
    const r = await fetch(`${FN_URL}/health`, { cache: 'no-store' });
    if (!r.ok) return null;
    return await r.json();
  } catch {
    return null;
  }
}

/** Blob → base64 (앞머리 data:… 없이) */
export function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => {
      const s = String(fr.result ?? '');
      const i = s.indexOf(',');
      resolve(i >= 0 ? s.slice(i + 1) : s);
    };
    fr.onerror = () => reject(new Error('음성을 읽지 못했습니다.'));
    fr.readAsDataURL(blob);
  });
}
