-- 별무리 AI 녹음기 — 녹음 폴더 (voice_note.folders) + recordings.folder_id
-- 폴더는 녹음을 묶어 두는 이름표입니다. 폴더를 지워도 안의 녹음은 지워지지 않고
-- '미분류'(folder_id = null)로 남습니다.
-- 작성: 2026-12-06

create table if not exists voice_note.folders (
  id uuid primary key default gen_random_uuid(),
  -- 쓴 사람. 브라우저에서 넣을 때 비우면 로그인한 사람이 자동으로 들어간다
  owner uuid not null default bmr.uid(),
  name text not null check (char_length(btrim(name)) between 1 and 40),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table voice_note.folders is '별무리 AI 녹음기 — 녹음을 묶는 폴더';

create index if not exists folders_owner_created_idx
  on voice_note.folders (owner, created_at);

-- updated_at 자동 갱신 (recordings 와 같은 함수를 쓴다)
drop trigger if exists folders_touch_updated_at on voice_note.folders;
create trigger folders_touch_updated_at
  before update on voice_note.folders
  for each row execute function voice_note.touch_updated_at();

-- 행 보안 정책: 내 폴더만 보고 쓰고 고치고 지운다
alter table voice_note.folders enable row level security;

drop policy if exists "내 폴더 읽기" on voice_note.folders;
create policy "내 폴더 읽기" on voice_note.folders
  for select to authenticated
  using (owner = (select bmr.uid()));

drop policy if exists "내 폴더 쓰기" on voice_note.folders;
create policy "내 폴더 쓰기" on voice_note.folders
  for insert to authenticated
  with check (owner = (select bmr.uid()));

drop policy if exists "내 폴더 고치기" on voice_note.folders;
create policy "내 폴더 고치기" on voice_note.folders
  for update to authenticated
  using (owner = (select bmr.uid()))
  with check (owner = (select bmr.uid()));

drop policy if exists "내 폴더 지우기" on voice_note.folders;
create policy "내 폴더 지우기" on voice_note.folders
  for delete to authenticated
  using (owner = (select bmr.uid()));

grant select, insert, update, delete on voice_note.folders to authenticated;

-- 녹음이 담긴 폴더. 비어 있으면 '미분류'. 폴더를 지우면 자동으로 비운다(set null).
alter table voice_note.recordings
  add column if not exists folder_id uuid references voice_note.folders(id) on delete set null;

comment on column voice_note.recordings.folder_id is '담긴 폴더 (비어 있으면 미분류)';

create index if not exists recordings_owner_folder_idx
  on voice_note.recordings (owner, folder_id);
