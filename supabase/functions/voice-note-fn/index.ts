// voice-note-fn — 별무리 AI 녹음기 의 서버 함수
// 이 파일을 고쳐 main 에 올리면(push), 이 앱의 '서버 함수 자동 배포'가 켜져 있을 때 검사 뒤 자동으로 배포됩니다.
// 비밀값(VOICE_NOTE_…)은 허브 → 내 서비스 → 앱 정보 → 개발자 셀프서비스에서 넣고, 로그도 그곳에서 봅니다.
//
// 주소: https://psupfmarnyxontorftio.supabase.co/functions/v1/voice-note-fn/<경로>
//   GET  /health     DB 연결 확인 (허브 운영 현황이 읽는 표준 모양)
//   GET  /hello      부른 사람(user)과 비밀값 설정 여부
//   POST /transcribe (로그인 필요) { audioBase64, mimeType, category?, customPrompt?, language? }
//                    → 허브 AI(/hub-ai/stt)로 받아쓰고 → 녹음 종류에 맞는 형식으로 정리해 돌려준다
//   POST /summarize  (로그인 필요) { transcript, category?, customPrompt? } → 이미 받아쓴 글을 다른 종류로 다시 정리
//   GET  /documents?collection=notice · POST /documents  (시작 예시 그대로 — documents 표)
//
// 업체 키는 허브만 가지고, 이 함수는 VOICE_NOTE_AI_TOKEN 으로 이 앱 신분만 증명한다.
// 프롬프트·전사·요약 본문은 어디에도 저장하지 않는다 (허브 AI 사용 기록에는 모델·토큰 수·결과만 남는다).
import postgres from 'npm:postgres@3.4.5';
import { checkHubAuth, healthJson, askHubAi, askHubAiStt, HubError, type HubUser } from './lib/hub.ts';

const FN = 'voice-note-fn';
const SCHEMA = 'voice_note';
const PREFIX = 'VOICE_NOTE_'; // 이 앱이 쓸 수 있는 비밀값 이름 앞부분
const ORIGINS = ['https://apps.bmrschool.net', 'http://localhost:5173', 'http://127.0.0.1:5173', 'http://localhost:4173', 'http://127.0.0.1:4173'];

const secret = (name: string) => Deno.env.get(PREFIX + name) ?? '';
const DB_URL = secret('DB_URL');
// 서버리스라 연결을 적게: 최대 2개, 20초 쉬면 닫음. 트랜잭션 풀러(6543)라 prepare 끔
const db = DB_URL ? postgres(DB_URL, { prepare: false, max: 2, idle_timeout: 20, connect_timeout: 10, onnotice: () => {} }) : null;

const LIMIT = {
  /** 전사 요청 본문 (base64 음성이 들어간다) */
  body: 16_000_000,
  /** 오디오 base64 길이 상한 — 허브 hub-ai 의 상한(15MB)보다 조금 작게 */
  audioBase64: 15_000_000,
  /** 정리(summarize)에 넣는 전사 글 길이 상한 */
  transcript: 60_000,
  /** 참고 지시(직접 입력 프롬프트) 길이 상한 */
  customPrompt: 1_000,
} as const;

function cors(req: Request): Record<string, string> {
  const o = req.headers.get('Origin') ?? '';
  return {
    'Access-Control-Allow-Origin': ORIGINS.includes(o) ? o : ORIGINS[0],
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Max-Age': '600', Vary: 'Origin',
  };
}
const json = (req: Request, status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors(req), 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });

type User = HubUser | null;
/** Authorization: Bearer <허브 로그인 토큰> 이면 확인한다 (lib/hub.ts 의 checkHubAuth). 없거나 잘못된 토큰이면 손님(null). */
const getUser = (req: Request): Promise<User> => checkHubAuth(req);
const route = (req: Request) => {
  const p = new URL(req.url).pathname; const i = p.indexOf('/' + FN);
  return (i < 0 ? '/' : p.slice(i + FN.length + 1)).replace(/\/+$/, '') || '/';
};

// ---------- 녹음 종류별 정리 형식 ----------
const CATEGORIES = ['meeting', 'class', 'counsel', 'memo', 'custom'] as const;
type Category = (typeof CATEGORIES)[number];
const LABEL: Record<Category, string> = {
  meeting: '회의 · 모임',
  class: '수업 · 강의',
  counsel: '상담 · 면담',
  memo: '자유 메모 · 아이디어',
  custom: '직접 입력',
};

/** 종류별로 원하는 마크다운 뼈대 */
const SHAPE: Record<Exclude<Category, 'custom'>, string> = {
  meeting: `## 핵심 요약
회의 전체를 3~5문장으로. 무엇을 정하려던 자리였고 결론이 무엇인지.

## 논의 안건
안건마다 소제목(###)을 달고, 누가 어떤 논점을 말했는지 간결하게.

## 결정 사항
- 실제로 결정된 것만. 없으면 "결정된 사항 없음".
- 결정과 함께 정해진 조건(일정·규모·담당)이 있으면 같이.

## 할 일
- [ ] 담당자 — 할 일 (기한이 있으면 함께)
- 없으면 "정해진 할 일 없음".`,
  class: `## 핵심 개념
이 수업에서 배워야 할 개념을 3~6개, 한 줄씩.

## 상세 노트
수업이 진행된 순서를 따라 알기 쉽게 정리. 정의·예시·설명을 구분해 적기.

## 복습 질문
배운 내용을 스스로 확인할 수 있는 질문 5개 내외. 답은 적지 않고 질문만.

## 과제 · 공지
과제·준비물·안내가 있으면. 없으면 "없음".`,
  counsel: `## 배경
누가·왜 만났는지, 사전 상황.

## 주요 내용
이야기된 사실·요청·감정을 구분해 정리. 학생·학부모의 말과 교사의 말을 나눠 적기.

## 합의 및 후속 조치
- [ ] 누가 — 무엇을 — 언제까지
- 없으면 "정해진 후속 조치 없음".`,
  memo: `## 한 줄 요약
이 메모의 핵심을 한 문장으로.

## 구조화된 아이디어
떠오른 생각을 주제별로 묶어 정리. 아이디어마다 기대 효과나 걸림돌이 있으면 덧붙임.

## 다음 액션
- [ ] 바로 할 수 있는 작은 일부터`,
};

/** 모든 종류에 공통으로 붙이는 규칙 */
const RULES = `- 전사 내용에 없는 말을 지어내지 않습니다. 확실하지 않은 것은 "확인 필요"로 적습니다.
- 사람 이름·숫자·날짜·장소는 전사에 나온 그대로 씁니다.
- 잡담·추임새·중복은 덜어 내고, 결정과 사실 중심으로 씁니다.
- 한국어로, 3인칭의 간결한 문장으로 씁니다.
- 마크다운만 답합니다. 인사말·머리말·맺음말을 붙이지 않습니다.`;

function summarySystem(category: Category, customPrompt: string): string {
  if (category === 'custom') {
    return `너는 녹음을 정리해 주는 비서다. 아래 전사 내용을 사용자가 원하는 형식으로 정리한다.

사용자가 원한 형식:
${customPrompt}

지킬 규칙
${RULES}`;
  }
  return `너는 ${LABEL[category]} 녹음을 정리해 주는 비서다. 아래 전사 내용을 읽고 정해진 뼈대에 맞춰 마크다운으로 정리한다.

뼈대
${SHAPE[category]}

지킬 규칙
${RULES}${customPrompt ? `\n\n사용자가 덧붙인 요청: ${customPrompt}` : ''}`;
}

// ---------- 허브 AI 오류 → 이 앱의 한국어 안내 ----------
function hubFailure(e: unknown, what: 'stt' | 'summary'): { status: number; error: string } {
  if (e instanceof HubError) {
    if (what === 'stt' && (e.status === 404 || e.status === 405)) {
      return {
        status: 503,
        error: '음성 전사 기능(hub-ai /stt)이 아직 서버에 배포되지 않았습니다. 관리자가 허브의 hub-ai 를 배포하면 바로 쓸 수 있습니다.',
      };
    }
    if (e.status === 401 || e.status === 403) return { status: 502, error: `허브 AI 가 이 앱의 신분을 받아 주지 않았습니다. (${e.message})` };
    if (e.status === 413) return { status: 413, error: e.message };
    if (e.status === 429) return { status: 429, error: e.message };
    if (e.status === 503) return { status: 503, error: e.message };
    return { status: 502, error: e.message };
  }
  const msg = String((e as Error)?.message ?? e);
  if (/abort|timeout|timed out/i.test(msg)) {
    return {
      status: 504,
      error: what === 'stt'
        ? '음성이 길어 받아쓰는 시간이 초과되었습니다. 녹음을 나누어 다시 시도해 주세요.'
        : '정리하는 시간이 초과되었습니다. 잠시 뒤 다시 시도해 주세요.',
    };
  }
  return { status: 502, error: `허브 AI 호출에 실패했습니다. ${msg.slice(0, 200)}` };
}

function readCategory(v: unknown): Category {
  const c = typeof v === 'string' ? v.trim() : '';
  return (CATEGORIES as readonly string[]).includes(c) ? (c as Category) : 'meeting';
}

/** 전사 글 → 정리 마크다운 (허브 AI 글 호출) */
async function summarize(transcript: string, category: Category, customPrompt: string) {
  const ask = await askHubAi({
    system: summarySystem(category, customPrompt),
    prompt: `아래는 녹음을 받아쓴 글이다. 정해진 형식으로 정리해 주세요.\n\n---\n${transcript}\n---`,
    max_tokens: 3_000,
    temperature: 0.3,
  });
  return { summary_md: ask.text.trim(), model: ask.model, tokens: ask.tokens };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(req) });
  const o = req.headers.get('Origin');
  if (o && !ORIGINS.includes(o)) return json(req, 403, { error: '허용되지 않은 출처입니다.' });
  const path = route(req);
  try {
    if (path === '/health') {
      // 표준 모양(lib/hub.ts 의 healthJson): 허브 운영 현황이 이 응답을 읽어 앱 상태를 보여 줍니다
      if (!db) return json(req, 503, healthJson(false));
      try { await db`select 1`; } catch { return json(req, 503, healthJson(false)); }
      return json(req, 200, healthJson(true));
    }
    const user = await getUser(req);
    if (path === '/hello') {
      return json(req, 200, {
        app: SCHEMA, user, example_secret_set: Boolean(secret('EXAMPLE_KEY')),
        ai_ready: Boolean(secret('AI_TOKEN')), time: new Date().toISOString(),
      });
    }

    // ---------- 받아쓰기 + 정리 ----------
    if (path === '/transcribe' && req.method === 'POST') {
      if (!user) return json(req, 401, { error: '로그인이 필요합니다.' });
      const raw = await req.text();
      if (raw.length > LIMIT.body) return json(req, 413, { error: '음성이 너무 큽니다. 녹음을 나누어 올려 주세요.' });
      let b: Record<string, unknown>;
      try { b = raw ? JSON.parse(raw) as Record<string, unknown> : {}; } catch { return json(req, 400, { error: 'JSON 형식이 아닙니다.' }); }

      const audioBase64 = typeof b.audioBase64 === 'string' ? b.audioBase64.replace(/^data:[^,]*;base64,/i, '').replace(/\s+/g, '') : '';
      if (!audioBase64) return json(req, 400, { error: '음성(audioBase64)이 없습니다.' });
      if (audioBase64.length > LIMIT.audioBase64) {
        return json(req, 413, { error: '음성이 너무 큽니다(약 11MB 까지). 녹음을 나누어 올려 주세요.' });
      }
      const mimeType = typeof b.mimeType === 'string' ? b.mimeType.trim() : '';
      if (!/^audio\/|^video\//.test(mimeType)) return json(req, 400, { error: 'mimeType(오디오 형식)이 올바르지 않습니다.' });
      const category = readCategory(b.category);
      const customPrompt = typeof b.customPrompt === 'string' ? b.customPrompt.trim().slice(0, LIMIT.customPrompt) : '';
      if (category === 'custom' && customPrompt.length < 5) {
        return json(req, 400, { error: '직접 입력을 골랐다면 원하는 정리 형식을 5자 이상 적어 주세요.' });
      }
      const language = typeof b.language === 'string' && /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$/.test(b.language.trim()) ? b.language.trim() : 'ko';

      // 1) 받아쓰기 (허브 기본 2.5-flash가 종료된 프로젝트 대응: 3.5-flash 우선, 미지원 시 3.8-flash 폴백)
      let stt: Awaited<ReturnType<typeof askHubAiStt>>;
      try {
        try {
          stt = await askHubAiStt({ audioBase64, mimeType, language, model: 'gemini:gemini-3.5-flash' });
        } catch (firstErr) {
          const msg = String((firstErr as Error)?.message ?? firstErr);
          if (/no longer available|not found|404|허용되지 않은/i.test(msg)) {
            stt = await askHubAiStt({ audioBase64, mimeType, language, model: 'gemini:gemini-3.8-flash' });
          } else {
            throw firstErr;
          }
        }
      } catch (e) {
        console.error(FN, 'stt', String((e as Error)?.message ?? e).slice(0, 200));
        const f = hubFailure(e, 'stt');
        return json(req, f.status, { error: f.error });
      }
      const transcript = stt.text.trim();
      if (!transcript) return json(req, 502, { error: '받아쓴 글이 비어 있습니다. 소리가 너무 작거나 없을 수 있어요.' });

      // 2) 정리 (실패해도 받아쓴 글은 돌려준다 — 앱에서 '다시 정리'를 누를 수 있게)
      let summaryMd = '', summaryModel = '', summaryError = '';
      const usage = { stt: stt.tokens, summary: { input: 0, output: 0, total: 0 } };
      try {
        if (transcript.length > LIMIT.transcript) {
          summaryError = `받아쓴 글이 너무 길어(약 ${(transcript.length / 10000).toFixed(1)}만 자) 앞부분만 정리했습니다.`;
        }
        const s = await summarize(transcript.slice(0, LIMIT.transcript), category, customPrompt);
        summaryMd = s.summary_md; summaryModel = s.model; usage.summary = s.tokens;
      } catch (e) {
        console.error(FN, 'summary', String((e as Error)?.message ?? e).slice(0, 200));
        summaryError = hubFailure(e, 'summary').error;
      }

      return json(req, 200, {
        ok: true,
        category,
        transcript,
        summary_md: summaryMd,
        summary_error: summaryError,
        truncated: stt.truncated,
        stt_model: stt.model,
        summary_model: summaryModel,
        usage,
      });
    }

    // ---------- 이미 받아쓴 글을 다른 종류로 다시 정리 ----------
    if (path === '/summarize' && req.method === 'POST') {
      if (!user) return json(req, 401, { error: '로그인이 필요합니다.' });
      const raw = await req.text();
      if (raw.length > 400_000) return json(req, 413, { error: '요청이 너무 큽니다.' });
      let b: Record<string, unknown>;
      try { b = raw ? JSON.parse(raw) as Record<string, unknown> : {}; } catch { return json(req, 400, { error: 'JSON 형식이 아닙니다.' }); }
      const transcript = typeof b.transcript === 'string' ? b.transcript.trim() : '';
      if (!transcript) return json(req, 400, { error: '정리할 글이 없습니다.' });
      if (transcript.length > LIMIT.transcript) return json(req, 413, { error: '글이 너무 깁니다(6만 자까지).' });
      const category = readCategory(b.category);
      const customPrompt = typeof b.customPrompt === 'string' ? b.customPrompt.trim().slice(0, LIMIT.customPrompt) : '';
      if (category === 'custom' && customPrompt.length < 5) {
        return json(req, 400, { error: '직접 입력을 골랐다면 원하는 정리 형식을 5자 이상 적어 주세요.' });
      }
      try {
        const s = await summarize(transcript, category, customPrompt);
        return json(req, 200, { ok: true, category, summary_md: s.summary_md, model: s.model, usage: s.tokens });
      } catch (e) {
        console.error(FN, 'summarize', String((e as Error)?.message ?? e).slice(0, 200));
        const f = hubFailure(e, 'summary');
        return json(req, f.status, { error: f.error });
      }
    }

    if (!db) return json(req, 503, { error: '서버 설정이 아직 끝나지 않았습니다 (DB 연결 정보 없음).' });
    if (path === '/documents' && req.method === 'GET') {
      const c = new URL(req.url).searchParams.get('collection') ?? '';
      if (!c || c.length > 100) return json(req, 400, { error: 'collection 을 적어 주세요.' });
      // 함수는 표 주인 역할로 접속하므로 RLS 를 거치지 않는다 → 보여 줄 범위는 여기 코드에서 직접 정한다
      const rows = await db`select id, collection, data, owner, created_at from ${db(SCHEMA)}.documents
        where collection = ${c} order by created_at desc limit 20`;
      return json(req, 200, { documents: rows });
    }
    if (path === '/documents' && req.method === 'POST') {
      if (!user) return json(req, 401, { error: '로그인이 필요합니다.' });
      const t = await req.text();
      if (t.length > 16384) return json(req, 413, { error: '요청이 너무 큽니다.' });
      let b: { collection?: unknown; data?: unknown };
      try { b = JSON.parse(t); } catch { return json(req, 400, { error: 'JSON 형식이 아닙니다.' }); }
      if (typeof b.collection !== 'string' || !b.collection || b.collection.length > 100) return json(req, 400, { error: 'collection 형식이 올바르지 않습니다.' });
      if (typeof b.data !== 'object' || b.data === null || Array.isArray(b.data)) return json(req, 400, { error: 'data 는 JSON 객체여야 합니다.' });
      const [row] = await db`insert into ${db(SCHEMA)}.documents (collection, data, owner)
        values (${b.collection}, ${db.json(b.data as Record<string, never>)}, ${user.id}) returning id, collection, data, owner, created_at`;
      return json(req, 201, row);
    }
    return json(req, 404, { error: '없는 경로입니다.' });
  } catch (e) {
    console.error(FN, (e as { code?: string })?.code ?? '', (e as Error)?.message ?? e);
    return json(req, 500, { error: '서버 오류가 났습니다.', code: (e as { code?: string })?.code });
  }
});
