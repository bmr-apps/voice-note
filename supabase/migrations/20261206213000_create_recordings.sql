-- 별무리 AI 녹음기 — 녹음 기록 표 (voice_note.recordings)
-- 녹음 한 건 = 오디오 파일(비공개 버킷 voice-note, <내 아이디>/<녹음 아이디>.webm) + 받아쓴 글 + AI 정리 결과
-- 작성: 2026-12-06

create table if not exists voice_note.recordings (
  id uuid primary key default gen_random_uuid(),
  -- 쓴 사람. 브라우저에서 넣을 때 비우면 로그인한 사람이 자동으로 들어간다
  owner uuid not null default bmr.uid(),
  title text not null default '제목 없는 녹음',
  -- 정리 종류: 회의·모임 / 수업·강의 / 상담·면담 / 자유 메모·아이디어 / 직접 입력
  category text not null default 'meeting' check (category in ('meeting', 'class', 'counsel', 'memo', 'custom')),
  -- '직접 입력'일 때 사용자가 적은 정리 형식
  custom_prompt text,
  duration_sec integer check (duration_sec is null or duration_sec >= 0),
  -- 버킷 voice-note 안의 경로 (<owner>/<id>.<확장자>)
  audio_path text,
  transcript text,
  summary_md text,
  -- new: 오디오만 저장 · processing: 받아쓰는 중 · done: 정리 끝 · error: 실패(다시 시도 가능)
  status text not null default 'new' check (status in ('new', 'processing', 'done', 'error')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table voice_note.recordings is '별무리 AI 녹음기 — 녹음·받아쓰기·AI 정리 기록';

create index if not exists recordings_owner_created_idx
  on voice_note.recordings (owner, created_at desc);

-- updated_at 자동 갱신
create or replace function voice_note.touch_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists recordings_touch_updated_at on voice_note.recordings;
create trigger recordings_touch_updated_at
  before update on voice_note.recordings
  for each row execute function voice_note.touch_updated_at();

-- 행 보안 정책: 내 녹음만 보고 쓰고 고치고 지운다
alter table voice_note.recordings enable row level security;

drop policy if exists "내 녹음 읽기" on voice_note.recordings;
create policy "내 녹음 읽기" on voice_note.recordings
  for select to authenticated
  using (owner = (select bmr.uid()));

drop policy if exists "내 녹음 쓰기" on voice_note.recordings;
create policy "내 녹음 쓰기" on voice_note.recordings
  for insert to authenticated
  with check (owner = (select bmr.uid()));

drop policy if exists "내 녹음 고치기" on voice_note.recordings;
create policy "내 녹음 고치기" on voice_note.recordings
  for update to authenticated
  using (owner = (select bmr.uid()))
  with check (owner = (select bmr.uid()));

drop policy if exists "내 녹음 지우기" on voice_note.recordings;
create policy "내 녹음 지우기" on voice_note.recordings
  for delete to authenticated
  using (owner = (select bmr.uid()));

-- 새 표는 기본으로 읽기 권한만 준다 → 쓰기 권한은 직접 준다
grant select, insert, update, delete on voice_note.recordings to authenticated;
