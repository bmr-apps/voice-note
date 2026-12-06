// 녹음기 — 마이크로 녹음(일시정지·재개)하고 실시간 파형을 캔버스에 그린다.
// 파일은 blob 으로 만들고, 받아쓰기·보관은 record.js 쪽에서 다룬다.
const MIMES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];

export function pickMime() {
  if (typeof MediaRecorder === 'undefined' || !MediaRecorder.isTypeSupported) return '';
  for (const m of MIMES) {
    try { if (MediaRecorder.isTypeSupported(m)) return m; } catch { /* 다음 후보 */ }
  }
  return '';
}

export function micError(e) {
  const name = String(e?.name ?? '');
  if (name === 'NotAllowedError' || name === 'SecurityError') return '마이크 사용을 허용해 주세요. 주소창 옆 자물쇠에서 마이크를 켤 수 있습니다.';
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') return '마이크를 찾지 못했습니다. 이어폰·마이크가 연결되어 있는지 확인해 주세요.';
  if (name === 'NotReadableError') return '다른 앱이 마이크를 쓰고 있습니다. 그 앱을 닫고 다시 시도해 주세요.';
  if (/secure/i.test(name)) return '마이크는 https 주소에서만 쓸 수 있습니다.';
  return '마이크를 켜지 못했습니다. 잠시 뒤 다시 시도해 주세요.';
}

export class Recorder {
  constructor({ onTick, onWake } = {}) {
    this.onTick = onTick ?? (() => {});
    this.onWake = onWake ?? (() => {});
    this.state = 'idle';      // idle | recording | paused | stopping
    this.mime = '';
    this.chunks = [];
    this.accumMs = 0;
    this.startedAt = 0;
    this.stream = null;
    this.audioCtx = null;
    this.analyser = null;
    this.mr = null;
    this.levels = [];
    this.canvas = null;
    this.rafId = 0;
    this.timerId = 0;
    this._stopResolve = null;
    this._wake = null;       // 화면 꺼짐 방지(Screen Wake Lock)
    this._onVisible = null;
  }

  get elapsedMs() {
    return this.accumMs + (this.state === 'recording' ? performance.now() - this.startedAt : 0);
  }

  attach(canvas) {
    this.canvas = canvas;
    this.resize();
    this.draw();
    this._onResize = () => { this.resize(); this.draw(); };
    window.addEventListener('resize', this._onResize);
    return () => { window.removeEventListener('resize', this._onResize); };
  }

  resize() {
    const c = this.canvas;
    if (!c) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = c.clientWidth || 600;
    const h = c.clientHeight || 84;
    c.width = Math.round(w * dpr);
    c.height = Math.round(h * dpr);
    this._dpr = dpr;
    const bars = Math.max(24, Math.floor(w / 7));
    if (this.levels.length !== bars) this.levels = new Array(bars).fill(0);
  }

  async start() {
    if (this.state === 'recording' || this.state === 'paused') return;
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('이 브라우저는 녹음을 지원하지 않습니다. 크롬이나 사파리 최신 버전을 써 주세요.');
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
    });
    this.mime = pickMime();
    this.chunks = [];
    this.accumMs = 0;
    this.levels.fill?.(0);

    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC) {
      this.audioCtx = new AC();
      if (this.audioCtx.state === 'suspended') await this.audioCtx.resume().catch(() => {});
      const src = this.audioCtx.createMediaStreamSource(this.stream);
      this.analyser = this.audioCtx.createAnalyser();
      this.analyser.fftSize = 1024;
      this.analyser.smoothingTimeConstant = 0.5;
      src.connect(this.analyser);
      this._buf = new Uint8Array(this.analyser.fftSize);
    }

    const opts = { audioBitsPerSecond: 32_000 };
    if (this.mime) opts.mimeType = this.mime;
    this.mr = new MediaRecorder(this.stream, opts);
    this.mr.ondataavailable = (e) => { if (e.data && e.data.size) this.chunks.push(e.data); };
    this.mr.onstop = () => {
      const blob = new Blob(this.chunks, { type: this.mime || this.chunks[0]?.type || 'audio/webm' });
      const duration = this.elapsedMs / 1000;
      this.state = 'idle';
      this._teardown();
      this.draw();
      this._stopResolve?.({ blob, mime: blob.type || 'audio/webm', durationSec: Math.max(1, Math.round(duration)) });
      this._stopResolve = null;
    };
    this.mr.start(1000);

    this.state = 'recording';
    this.startedAt = performance.now();
    this._tickStart();
    this._loop();
    this._wakeOn();
  }

  pause() {
    if (this.state !== 'recording' || !this.mr) return;
    this.accumMs += performance.now() - this.startedAt;
    this.state = 'paused';
    try { this.mr.pause(); } catch { /* 무시 */ }
    this._releaseWake();
    this.draw();
    this.onTick(this.elapsedMs);
  }

  resume() {
    if (this.state !== 'paused' || !this.mr) return;
    this.state = 'recording';
    this.startedAt = performance.now();
    try { this.mr.resume(); } catch { /* 무시 */ }
    this._loop();
    this._wakeOn();
    this.onTick(this.elapsedMs);
  }

  /** 녹음 끝 → { blob, mime, durationSec } */
  stop() {
    if (!this.mr || this.state === 'idle' || this.state === 'stopping') return Promise.resolve(null);
    if (this.state === 'recording') this.accumMs += performance.now() - this.startedAt;
    this.state = 'stopping';
    this._releaseWake();
    this._tickStop();
    return new Promise((resolve) => {
      this._stopResolve = resolve;
      try { this.mr.stop(); } catch { this.state = 'idle'; this._teardown(); resolve(null); }
    });
  }

  /** 그냥 버리기 */
  cancel() {
    this._tickStop();
    this._releaseWake();
    if (this.stream) for (const t of this.stream.getTracks()) t.stop();
    try { this.mr?.stop(); } catch { /* 무시 */ }
    this.state = 'idle';
    this.chunks = [];
    this._teardown();
    this.draw();
  }

  _teardown() {
    this._tickStop();
    this._releaseWake();
    cancelAnimationFrame(this.rafId);
    this.rafId = 0;
    if (this.stream) for (const t of this.stream.getTracks()) t.stop();
    this.stream = null;
    if (this.audioCtx) { this.audioCtx.close().catch(() => {}); this.audioCtx = null; }
    this.analyser = null;
    this.mr = null;
  }

  _tickStart() {
    this._tickStop();
    this.timerId = setInterval(() => this.onTick(this.elapsedMs), 200);
  }

  _tickStop() {
    if (this.timerId) { clearInterval(this.timerId); this.timerId = 0; }
  }

  /** 녹음하는 동안 화면이 꺼지지 않게 붙잡아 둔다 (지원하지 않는 브라우저는 그냥 넘어감) */
  async _wakeOn() {
    if (!navigator.wakeLock?.request || this._wake || this.state !== 'recording') return;
    if (this._onVisible == null) {
      this._onVisible = () => { if (document.visibilityState === 'visible' && this.state === 'recording') this._wakeOn(); };
      document.addEventListener('visibilitychange', this._onVisible);
    }
    if (document.visibilityState !== 'visible') return;
    try {
      const lock = await navigator.wakeLock.request('screen');
      if (this.state !== 'recording') { lock.release?.(); return; }
      this._wake = lock;
      lock.addEventListener?.('release', () => {
        if (this._wake === lock) this._wake = null;
        this.onWake(false);
      });
      this.onWake(true);
    } catch {
      this._wake = null;
      this.onWake(false);
    }
  }

  _releaseWake() {
    if (this._onVisible) { document.removeEventListener('visibilitychange', this._onVisible); this._onVisible = null; }
    const lock = this._wake;
    this._wake = null;
    try { lock?.release?.(); } catch { /* 이미 풀렸으면 그만 */ }
    if (lock) this.onWake(false);
  }

  _loop() {
    cancelAnimationFrame(this.rafId);
    const step = () => {
      if (this.state !== 'recording') { this.rafId = 0; return; }
      this._sample();
      this.draw();
      this.rafId = requestAnimationFrame(step);
    };
    this.rafId = requestAnimationFrame(step);
  }

  _sample() {
    if (!this.analyser || !this._buf) return;
    this.analyser.getByteTimeDomainData(this._buf);
    let sum = 0;
    for (let i = 0; i < this._buf.length; i++) {
      const v = (this._buf[i] - 128) / 128;
      sum += v * v;
    }
    const rms = Math.sqrt(sum / this._buf.length);
    // 조용한 방에서도 조금은 움직이도록
    const level = Math.min(1, Math.pow(rms * 4.2, 0.7) + 0.03);
    this.levels.push(level);
    while (this.levels.length > Math.max(24, Math.floor((this.canvas?.clientWidth || 600) / 7))) this.levels.shift();
  }

  draw() {
    const c = this.canvas;
    if (!c || !c.getContext) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    const dpr = this._dpr || 1;
    const w = c.width / dpr;
    const h = c.height / dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const live = this.state === 'recording';
    const paused = this.state === 'paused';
    const mid = h / 2;
    const barW = 4;
    const gap = 3;

    // 가운데 기준선
    ctx.strokeStyle = '#dcdcd6';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, Math.round(mid) + 0.5);
    ctx.lineTo(w, Math.round(mid) + 0.5);
    ctx.stroke();

    if (!live && !paused) {
      ctx.fillStyle = '#b9b9b2';
      ctx.font = '800 12px Pretendard, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('녹음을 시작하면 소리가 여기에 보입니다', w / 2, mid - 12);
      return;
    }

    const n = this.levels.length || 1;
    const totalW = n * (barW + gap) - gap;
    const startX = Math.max(0, (w - totalW) / 2);

    for (let i = 0; i < n; i++) {
      const v = this.levels[i] ?? 0;
      const bh = Math.max(2, Math.min(h - 6, v * (h - 8)));
      const x = startX + i * (barW + gap);
      const y = mid - bh / 2;
      if (paused) ctx.fillStyle = '#c9c9c2';
      else ctx.fillStyle = v > 0.72 ? '#ff614a' : v > 0.4 ? '#0abbee' : '#121212';
      ctx.fillRect(Math.round(x), Math.round(y), barW, Math.round(bh));
    }
  }
}
