-- 별무리 AI 녹음기 — 폴더를 나무(하위 폴더) 구조로 + 폴더마다 색·아이콘
--  · parent_id : 상위 폴더. 비어 있으면 보관함 맨 위. 상위 폴더를 지우면 그 위 폴더로 올린다.
--  · color     : 폴더 카드 색 (BMR APPS 톤 이름 — amber·sky·mint·lavender·coral·cream)
--  · icon      : 폴더 카드 아이콘 글자 (📁 📝 🏫 …)
--  · 지우기 규칙: 안의 녹음은 지우지 않고 '미분류'(folder_id = null)로,
--                하위 폴더는 지운 폴더의 상위 폴더(없으면 맨 위)로 옮겨 남긴다.
-- 작성: 2026-12-06  (기존 20261206220000_create_folders.sql 은 그대로 둔다)

alter table voice_note.folders
  add column if not exists parent_id uuid references voice_note.folders(id) on delete set null,
  add column if not exists color text not null default 'amber',
  add column if not exists icon text not null default '📁';

comment on column voice_note.folders.parent_id is '상위 폴더 (비어 있으면 보관함 맨 위)';
comment on column voice_note.folders.color is '폴더 카드 색 이름 (amber·sky·mint·lavender·coral·cream)';
comment on column voice_note.folders.icon is '폴더 카드 아이콘 (📁 📝 🏫 …)';

-- 값이 어긋나지 않게 (모르는 색·너무 긴 아이콘은 거절)
do $$
begin
  begin
    alter table voice_note.folders
      add constraint folders_color_shape check (color ~ '^[a-z][a-z0-9-]{0,15}$');
  exception when duplicate_object then null;
  end;
  begin
    alter table voice_note.folders
      add constraint folders_icon_length check (char_length(icon) between 1 and 8);
  exception when duplicate_object then null;
  end;
end $$;

create index if not exists folders_owner_parent_idx
  on voice_note.folders (owner, parent_id);

-- ── 순환 막기 + 남의 폴더를 상위로 두지 않기 ───────────────────────────
-- 화면에서도 막지만, DB 에서도 자기 자신이나 자기 하위 폴더를 상위로 고르면 거절한다.
create or replace function voice_note.folders_before_write() returns trigger
language plpgsql
security invoker
set search_path = voice_note, extensions, pg_temp
as $$
declare
  walk uuid;
  hops int := 0;
begin
  if new.parent_id is null then
    return new;
  end if;
  if new.parent_id = new.id then
    raise exception '폴더를 자기 안에 넣을 수는 없습니다.' using errcode = 'check_violation';
  end if;
  if not exists (
    select 1 from voice_note.folders p
     where p.id = new.parent_id and p.owner = new.owner
  ) then
    raise exception '상위 폴더를 찾을 수 없습니다.' using errcode = 'check_violation';
  end if;
  walk := new.parent_id;
  while walk is not null and hops < 64 loop
    if walk = new.id then
      raise exception '폴더를 자기 안의 하위 폴더로 옮길 수는 없습니다.' using errcode = 'check_violation';
    end if;
    select parent_id into walk from voice_note.folders where id = walk;
    hops := hops + 1;
  end loop;
  return new;
end $$;

drop trigger if exists folders_before_write on voice_note.folders;
create trigger folders_before_write
  before insert or update of parent_id, owner on voice_note.folders
  for each row execute function voice_note.folders_before_write();

-- ── 폴더를 지울 때 하위 폴더는 그 위 폴더로 올린다 ─────────────────────
-- (녹음은 recordings.folder_id 의 on delete set null 로 '미분류'가 된다)
create or replace function voice_note.folders_reparent_on_delete() returns trigger
language plpgsql
security invoker
set search_path = voice_note, extensions, pg_temp
as $$
begin
  update voice_note.folders
     set parent_id = old.parent_id
   where parent_id = old.id
     and id <> old.id;
  return old;
end $$;

drop trigger if exists folders_reparent_on_delete on voice_note.folders;
create trigger folders_reparent_on_delete
  before delete on voice_note.folders
  for each row execute function voice_note.folders_reparent_on_delete();
