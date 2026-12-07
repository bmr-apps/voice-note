// 녹음 기록을 저장하기 전에 값을 다듬는다 — 화면 없이 시험할 수 있게 순수 함수로 둔다.
// DB(voice_note.recordings)는 category·title 이 not null 이고 category 는 정해진 값만 받는다.
import { catOf, resolveCategory } from './categories.js';

/** 제목을 비우면 쓰는 기본 제목 — 날짜와 종류 (예: 12월 7일 회의 · 모임) */
export function defaultTitle(category, now = new Date()) {
  return `${now.getMonth() + 1}월 ${now.getDate()}일 ${catOf(category).name}`;
}

/** 저장 직전 값 맞추기 — 종류가 비었으면 첫 종류로 채우고, 제목·길이를 DB 형식에 맞춘다. */
export function recordingDraft({ title = '', category = null, customPrompt = '', durationSec = 0, now } = {}) {
  const cat = resolveCategory(category);
  const sec = Math.round(Number(durationSec) || 0);
  return {
    category: cat,
    custom_prompt: cat === 'custom' ? (String(customPrompt ?? '').trim() || null) : null,
    title: String(title ?? '').trim().slice(0, 120) || defaultTitle(cat, now),
    duration_sec: sec > 0 ? sec : null,
  };
}
