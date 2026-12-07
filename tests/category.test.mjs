// category null 저장 실패 회귀 시험 — 처음 연 화면에서 종류를 고르지 않고 바로 정리해도 저장 값이 비지 않아야 한다.
// (실제 오류: null value in column "category" of relation "recordings" violates not-null constraint)
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CATEGORIES, catOf, resolveCategory } from '../src/categories.js';
import { defaultTitle, recordingDraft } from '../src/recording-draft.js';

const ids = CATEGORIES.map((c) => c.id);

test('종류 값 맞추기 — 처음 상태(null)·빈 값·낯선 값은 첫 종류(회의 · 모임)로', () => {
  for (const v of [null, undefined, '', '   ', 'bogus', 'MEETING', 0, {}]) {
    const cat = resolveCategory(v);
    assert.equal(cat, 'meeting');
    assert.ok(ids.includes(cat));
  }
});

test('종류 값 맞추기 — 고른 종류는 그대로 둔다', () => {
  for (const id of ids) assert.equal(resolveCategory(id), id);
});

test('처음 화면에서 바로 정리해도 저장할 category 가 비지 않는다', () => {
  // src/main.js 의 ctx 초기값 = lastCategory: null, src/record.js 는 이 값으로 화면을 그린다
  const ctx = { lastCategory: null };
  const draft = recordingDraft({ title: '', category: ctx.lastCategory, durationSec: 12 });
  assert.notEqual(draft.category, null);
  assert.equal(draft.category, 'meeting');
  assert.ok(ids.includes(draft.category));
  // 종류를 고르지 않았으면 DB check 제약을 통과하는 값이어야 한다
  assert.match(draft.category, /^(meeting|class|counsel|memo|custom)$/);
});

test('저장 본문 — 제목·길이·직접 입력 형식을 DB 형식에 맞춘다', () => {
  const now = new Date(2026, 11, 7);
  const blank = recordingDraft({ title: '  ', category: null, durationSec: 0, now });
  assert.equal(blank.title, '12월 7일 회의 · 모임');
  assert.equal(blank.duration_sec, null);
  assert.equal(blank.custom_prompt, null);

  const custom = recordingDraft({ title: ' 학부모 상담 ', category: 'custom', customPrompt: '  학생 상태 / 지도 계획  ', durationSec: 63.4 });
  assert.equal(custom.category, 'custom');
  assert.equal(custom.title, '학부모 상담');
  assert.equal(custom.custom_prompt, '학생 상태 / 지도 계획');
  assert.equal(custom.duration_sec, 63);

  const long = recordingDraft({ title: '가'.repeat(200), category: 'class' });
  assert.equal(long.title.length, 120);
  assert.equal(long.custom_prompt, null); // 직접 입력이 아니면 형식은 비운다
});

test('기본 제목은 날짜와 종류 이름', () => {
  const now = new Date(2026, 0, 3);
  assert.equal(defaultTitle('counsel', now), `1월 3일 ${catOf('counsel').name}`);
});

test('화면 코드가 빈 종류를 그대로 저장하지 않는다', () => {
  const record = readFileSync(new URL('../src/record.js', import.meta.url), 'utf8');
  const notes = readFileSync(new URL('../src/notes.js', import.meta.url), 'utf8');
  assert.match(record, /const cat0 = resolveCategory\(ctx\.lastCategory\)/, 'record.js 는 초기 종류를 resolveCategory 로 맞춰야 한다');
  assert.match(record, /const draft = recordingDraft\(/, 'record.js 는 저장 본문을 recordingDraft 로 만들어야 한다');
  assert.match(notes, /const safe = \{ \.\.\.row, category: resolveCategory\(row\?\.category\) \}/, 'notes.js 는 insert 직전에 category 를 한 번 더 맞춰야 한다');
  assert.doesNotMatch(record, /const cat0 = ctx\.lastCategory/, '초기 종류를 null 그대로 쓰면 안 된다');
});
