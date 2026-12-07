// 녹음 기록 — 표 voice_note.recordings 와 파일 버킷 voice-note 를 다룬다.
// 브라우저에서는 공개 키 + RLS(내 녹음만)로만 접근한다. 서버 함수는 따로 움직인다.
import { supabase } from './supabase.js';
import { resolveCategory } from './categories.js';

export const BUCKET = 'voice-note';
/** 버킷 한 파일 상한(허브 기본 정책 10MB) — 조금 여유를 두고 9.5MB 에서 막는다 */
export const MAX_UPLOAD = 9_500_000;
/** 허브 AI 전사로 보낼 수 있는 base64 상한(서버 15MB) — 원본 10MB 안쪽이면 넉넉하다 */
export const MAX_SEND = 10_000_000;

const LIST_COLS = 'id,title,category,custom_prompt,duration_sec,audio_path,status,folder_id,created_at,updated_at,transcript,summary_md';
const FOLDER_COLS = 'id,name,parent_id,color,icon,created_at,updated_at';

export async function currentUserId() {
  const { data } = await supabase.auth.getUser();
  return data?.user?.id ?? null;
}

/** 내 녹음 목록 (최근 200개). 검색어는 제목·받아쓴 글·정리 글에서 찾는다. folder: '' 전체 · 'none' 미분류 · 폴더 아이디 */
export async function listRecordings({ search = '', category = '', folder = '' } = {}) {
  let q = supabase.from('recordings').select(LIST_COLS).order('created_at', { ascending: false }).limit(200);
  if (category) q = q.eq('category', category);
  if (folder === 'none') q = q.is('folder_id', null);
  else if (folder) q = q.eq('folder_id', folder);
  const s = String(search ?? '').trim().replace(/[,()%\\]/g, ' ').replace(/\s+/g, ' ').trim();
  if (s) q = q.or(`title.ilike.%${s}%,transcript.ilike.%${s}%,summary_md.ilike.%${s}%`);
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return data ?? [];
}

export async function getRecording(id) {
  const { data, error } = await supabase.from('recordings').select(LIST_COLS).eq('id', id).maybeSingle();
  if (error) throw new Error(error.message);
  return data ?? null;
}

export async function createRecording(row) {
  // category 는 DB 에서 not null — 부르는 쪽이 비워 보내도 저장이 막히지 않게 마지막으로 한 번 더 맞춘다
  const safe = { ...row, category: resolveCategory(row?.category) };
  const { data, error } = await supabase.from('recordings').insert(safe).select(LIST_COLS).single();
  if (error) throw new Error(error.message);
  return data;
}

export async function updateRecording(id, patch) {
  const { data, error } = await supabase.from('recordings').update(patch).eq('id', id).select(LIST_COLS).single();
  if (error) throw new Error(error.message);
  return data;
}

export async function deleteRecording(id) {
  const { error } = await supabase.from('recordings').delete().eq('id', id);
  if (error) throw new Error(error.message);
}

/** 녹음을 폴더에 담는다 (folderId 가 null 이면 미분류) */
export async function moveRecording(id, folderId) {
  return updateRecording(id, { folder_id: folderId || null });
}

/** 여러 녹음을 한꺼번에 다른 폴더로 옮긴다 (folderId 가 null 이면 미분류) */
export async function moveRecordings(ids, folderId) {
  const list = (ids ?? []).filter(Boolean);
  if (!list.length) return [];
  const { data, error } = await supabase
    .from('recordings')
    .update({ folder_id: folderId || null })
    .in('id', list)
    .select(LIST_COLS);
  if (error) throw new Error(error.message);
  return data ?? [];
}

/** 여러 녹음 기록을 한꺼번에 지운다 (오디오 파일은 부르는 쪽에서 따로 지운다) */
export async function deleteRecordings(ids) {
  const list = (ids ?? []).filter(Boolean);
  if (!list.length) return;
  const { error } = await supabase.from('recordings').delete().in('id', list);
  if (error) throw new Error(error.message);
}

/** 내 폴더 목록 (만든 순서) */
export async function listFolders() {
  const { data, error } = await supabase.from('folders').select(FOLDER_COLS).order('created_at', { ascending: true });
  if (error) throw new Error(error.message);
  return data ?? [];
}

/** 새 폴더 — parentId·color·icon 은 생략하면 맨 위 · amber · 📁 */
export async function createFolder({ name, parentId = null, color = 'amber', icon = '📁' } = {}) {
  const row = { name: String(name ?? '').trim(), parent_id: parentId || null, color, icon };
  const { data, error } = await supabase.from('folders').insert(row).select(FOLDER_COLS).single();
  if (error) throw new Error(error.message);
  return data;
}

/** 폴더 고치기 — 이름 · 상위 폴더 · 색 · 아이콘 중 바꿀 것만 */
export async function updateFolder(id, patch) {
  const row = {};
  if (patch.name !== undefined) row.name = String(patch.name ?? '').trim();
  if (patch.parentId !== undefined) row.parent_id = patch.parentId || null;
  if (patch.color !== undefined) row.color = patch.color;
  if (patch.icon !== undefined) row.icon = patch.icon;
  const { data, error } = await supabase.from('folders').update(row).eq('id', id).select(FOLDER_COLS).single();
  if (error) throw new Error(error.message);
  return data;
}

export async function renameFolder(id, name) {
  return updateFolder(id, { name });
}

export async function deleteFolder(id) {
  const { error } = await supabase.from('folders').delete().eq('id', id);
  if (error) throw new Error(error.message);
}

/** 폴더 안 녹음 수 (folderId 가 null 이면 미분류) */
export async function countRecordingsInFolder(folderId) {
  let q = supabase.from('recordings').select('id', { count: 'exact', head: true });
  q = folderId ? q.eq('folder_id', folderId) : q.is('folder_id', null);
  const { count, error } = await q;
  if (error) throw new Error(error.message);
  return count ?? 0;
}

const EXT = {
  'audio/webm': 'webm',
  'audio/ogg': 'ogg',
  'audio/mp4': 'm4a',
  'audio/mpeg': 'mp3',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/flac': 'flac',
};

/** 브라우저가 알려 준 형식 → 저장 확장자 */
export function extOf(mime) {
  const base = String(mime || '').toLowerCase().split(';')[0].trim();
  return EXT[base] ?? 'webm';
}

/** 오디오를 내 폴더(<내 아이디>/)에 올린다 → 저장 경로 */
export async function uploadAudio(userId, id, blob, mime) {
  const path = `${userId}/${id}.${extOf(mime)}`;
  const { error } = await supabase.storage.from(BUCKET).upload(path, blob, {
    contentType: String(mime || 'audio/webm').split(';')[0],
    upsert: true,
    cacheControl: '3600',
  });
  if (error) throw new Error(`녹음 파일을 올리지 못했습니다. ${error.message}`);
  return path;
}

/** 재생용 주소 (1시간) */
export async function audioUrl(path) {
  if (!path) return '';
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(path, 3600);
  if (error) return '';
  return data?.signedUrl ?? '';
}

/** 다시 받아쓰기 할 때 쓰는 원본 파일 */
export async function fetchAudio(path) {
  if (!path) throw new Error('녹음 파일이 없습니다.');
  const { data, error } = await supabase.storage.from(BUCKET).download(path);
  if (error || !data) throw new Error('녹음 파일을 불러오지 못했습니다.');
  return data;
}

export async function removeAudio(path) {
  if (!path) return;
  try { await supabase.storage.from(BUCKET).remove([path]); } catch { /* 이미 없으면 그만 */ }
}
