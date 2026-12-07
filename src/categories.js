// 녹음 정리 종류 — 화면과 서버(voice-note-fn)가 같은 이름을 쓴다. 서버의 정리 뼈대는 index.ts 의 SHAPE.
export const CATEGORIES = [
  { id: 'meeting', name: '회의 · 모임', short: '회의', icon: '👥', tone: 'c-cyan', desc: '안건·결정·할 일', shape: '핵심 요약 · 논의 안건 · 결정 사항 · 할 일' },
  { id: 'class', name: '수업 · 강의', short: '수업', icon: '📘', tone: 'c-yellow', desc: '개념·노트·복습', shape: '핵심 개념 · 상세 노트 · 복습 질문 · 과제·공지' },
  { id: 'counsel', name: '상담 · 면담', short: '상담', icon: '💬', tone: 'c-green', desc: '배경·내용·후속', shape: '배경 · 주요 내용 · 합의 및 후속 조치' },
  { id: 'memo', name: '자유 메모 · 아이디어', short: '메모', icon: '💡', tone: 'c-purple', desc: '요약·아이디어·다음', shape: '한 줄 요약 · 구조화된 아이디어 · 다음 액션' },
  { id: 'custom', name: '직접 입력', short: '직접', icon: '✏️', tone: 'c-coral', desc: '원하는 형식으로', shape: '내가 적은 형식 그대로' },
];

export const catOf = (id) => CATEGORIES.find((c) => c.id === id) ?? CATEGORIES[0];

/** 저장할 종류를 항상 유효한 값으로 맞춘다. 처음 연 화면(lastCategory 없음)·낯선 값이면 첫 종류(회의 · 모임).
 *  DB voice_note.recordings.category 는 not null 이라 빈 값이 그대로 들어가면 저장이 실패한다. */
export const resolveCategory = (id) => catOf(id).id;

export const STATUS_LABEL = {
  new: '받아쓰기 전',
  processing: '정리 중',
  done: '정리 완료',
  error: '정리 실패',
};
