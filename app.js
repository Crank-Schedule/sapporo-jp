'use strict';

/* ───────────── 상태 저장 ───────────── */
const KEY = 'sapporo-jp-v1';
const todayStr = (d = new Date()) => {
  const z = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
};
const addDays = (s, n) => { const d = new Date(s + 'T00:00:00'); d.setDate(d.getDate() + n); return todayStr(d); };
const dayDiff = (a, b) => Math.round((new Date(b + 'T00:00:00') - new Date(a + 'T00:00:00')) / 86400000);

const defaults = () => ({
  hidePron: false,
  theme: 'auto',
  ttsRate: 0.85,
  tripDate: addDays(todayStr(), 30),
  completed: {},      // { day: 'YYYY-MM-DD' }
  activeDays: [],     // 학습 완료한 날짜들 (스트릭 계산)
  fav: [],            // 치트키 즐겨찾기 카드 id
  wrong: [],          // 오답 노트 카드 id
  session: null,      // { key, ids, queue, total }
  selDay: null,
  srs: {},            // 간격 반복 { id: {box, due, ok, ng} }
  xp: 0,
  xpByDay: {},
  speakQ: true,
  autoPlay: false,
  recall: true,       // 배운 카드는 답을 가리고 떠올리기
  sound: true,
  speakOffUntil: 0,
});
let S;
try { S = Object.assign(defaults(), JSON.parse(localStorage.getItem(KEY) || '{}')); }
catch { S = defaults(); }
if (Array.isArray(S.allergy)) S.allergy = S.allergy.filter((i) => ALLERGENS[i]); // 깨진 값 하나로 치트키 화면이 비지 않게
const save = () => localStorage.setItem(KEY, JSON.stringify(S));

/* ───────────── 카드 인덱스 ───────────── */
const CARDS = {};   // id → {id, jp, kana, pron, mean, clerk, day, week, cat}
CURRICULUM.forEach((d) => d.cards.forEach((c, i) => {
  const id = `${d.day}-${i}`;
  CARDS[id] = { id, jp: c[0], kana: c[1], pron: c[2], mean: c[3], clerk: c[4] === 'c', day: d.day, week: d.week, cat: d.cat };
}));
MENU.forEach((c, i) => {
  const id = `m-${i}`;
  CARDS[id] = { id, jp: c[0], kana: c[1], pron: c[2], mean: c[3], clerk: false, cat: '메뉴판', sub: c[4], menu: true };
});
CLERK.forEach((c, i) => {
  const id = `c-${i}`;
  CARDS[id] = { id, jp: c[0], kana: c[1], pron: c[2], mean: c[3], clerk: true, cat: '점원 말', drill: true, reply: c[4] };
});
DAILY.forEach((c, i) => {
  const id = `d-${i}`;
  CARDS[id] = { id, jp: c[0], kana: c[1], pron: c[2], mean: c[3], clerk: c[4] === 'c', cat: '🚫 소스 빼기', daily: true, core: i < DAILY_CORE, reply: c[5] };
});
PATTERNS.forEach((p) => p.ex.forEach((c, i) => {
  const id = `g-${p.k}-${i}`;
  CARDS[id] = { id, jp: c[0], kana: c[1], pron: c[2], mean: c[3], clerk: false, cat: '🧱 기본 문형', gram: true };
}));
CHEAT_EXTRA.forEach((c, i) => {
  const id = `x-${i}`;
  CARDS[id] = { id, jp: c[0], kana: c[1], pron: c[2], mean: c[3], clerk: false, cat: c[4], extra: true };
});
// 문장마다 어떤 기본 문형인지 표시 (점원의 '~ください'는 '기다려 주세요' 같은 존댓말이라 뺀다)
Object.values(CARDS).forEach((c) => {
  const p = c.menu ? null : PAT_ORDER.find((x) => x.re.test(c.kana));
  c.pat = p && !(c.clerk && p.k === 'kudasai') ? p.k : null;
});
// 예약 이름을 바꾸면 체크인 문장과 호텔 롤플레잉에 같이 반영한다 (원본은 キム)
const nameSlots = [];
Object.values(CARDS).filter((c) => c.kana.includes('キム')).forEach((c) => nameSlots.push([c, { ...c }]));
ROLEPLAY.forEach((s) => s.turns.forEach((t) => t.ok.filter((o) => o[1].includes('キム')).forEach((o) => nameSlots.push([o, o.slice()]))));
// 가타카나 → 한글 발음 (パク → 파쿠, チョン → 춍). 앱의 다른 발음 표기와 같은 방식
const KATA_KO = {};
[['アイウエオ', '아이우에오'], ['カキクケコ', '카키쿠케코'], ['ガギグゲゴ', '가기구게고'], ['サシスセソ', '사시스세소'],
  ['ザジズゼゾ', '자지즈제조'], ['タチツテト', '타치츠테토'], ['ダヂヅデド', '다지즈데도'], ['ナニヌネノ', '나니누네노'],
  ['ハヒフヘホ', '하히후헤호'], ['バビブベボ', '바비부베보'], ['パピプペポ', '파피푸페포'], ['マミムメモ', '마미무메모'],
  ['ヤユヨ', '야유요'], ['ラリルレロ', '라리루레로'], ['ワヲヴ', '와오부']].forEach(([k, h]) => [...k].forEach((ch, i) => (KATA_KO[ch] = h[i])));
function kataKo(kana) {
  const out = [];
  const last = () => { const s = (out[out.length - 1] || '').charCodeAt(0) - 0xac00; return s >= 0 && s < 11172 ? s : -1; };
  const set = (L, V, T) => (out[out.length - 1] = String.fromCharCode(0xac00 + (L * 21 + V) * 28 + T));
  for (const ch of kana) {
    const s = last(), L = Math.floor(s / 588), V = Math.floor((s % 588) / 28), T = s % 28;
    if (KATA_KO[ch]) out.push(KATA_KO[ch]);
    else if (ch === 'ー') out.push('-');
    else if (s < 0 || T) out.push(ch);
    else if (ch === 'ン') set(L, V, 4);
    else if (ch === 'ッ') set(L, V, 19);
    else if ('ャュョ'.includes(ch)) set(L, [2, 17, 12]['ャュョ'.indexOf(ch)], 0);
    else if ('ァィゥェォ'.includes(ch)) { const i = 'ァィゥェォ'.indexOf(ch); set(L, V === 13 ? [9, 16, 13, 15, 14][i] : [0, 20, 13, 5, 8][i], 0); }
    else out.push(ch);
  }
  return out.join('');
}
function applyName() {
  const ko = S.nameKo || '', kana = S.nameKana || 'キム';
  nameSlots.forEach(([o, base]) => Object.keys(base).forEach((k) => {
    if (typeof base[k] !== 'string') return;
    let v = base[k].replace('キム', kana);
    if (S.nameKana) v = v.replace('키무', kataKo(kana));
    if (S.nameKana && ko) v = v.replace('예약한 김', `예약한 ${ko}`);
    o[k] = v;
  }));
}
applyName();
const dayById = (n) => CURRICULUM.find((d) => d.day === n);
const shuffle = (a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

function deckIds(day) {
  const d = dayById(day);
  if (!d.review) return d.cards.map((_, i) => `${day}-${i}`);
  const pool = Object.values(CARDS).filter((c) => !c.extra && d.review.includes(c.week)).map((c) => c.id);
  const n = d.review.length > 1 ? 12 : 10;
  const due = dueTop(n, (id) => pool.includes(id)); // 복습할 때가 된 문장부터
  const rest = shuffle(pool.filter((id) => !due.includes(id)));
  return shuffle([...due, ...rest.filter(taught), ...rest.filter((id) => !taught(id))].slice(0, n)); // 건너뛴 날의 문장은 모자랄 때만
}
const currentDay = () => (CURRICULUM.find((d) => !S.completed[d.day]) || CURRICULUM[CURRICULUM.length - 1]).day;

/* ───────────── 유틸 ───────────── */
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
let toastT;
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.remove('hidden');
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.add('hidden'), 2200);
}

/* ───────────── 음성 (TTS / STT) ───────────── */
let jaVoice = null;
// 여러 사람 목소리: 폰에 일본어 음성이 여러 개면 모두 쓰고, 모자라면 높낮이와 빠르기를 바꿔 채운다
const TONES = [{ pitch: 1, pace: 1 }, { pitch: 0.7, pace: 0.96 }, { pitch: 1.3, pace: 1.06 }, { pitch: 0.85, pace: 1.1 }];
let people = TONES.map((t) => ({ ...t, voice: null }));
function pickVoice() {
  const vs = speechSynthesis.getVoices().filter((v) => /^ja/i.test(v.lang));
  jaVoice = vs.find((v) => /google/i.test(v.name)) || vs[0] || null;
  const all = [jaVoice, ...vs.filter((v) => v !== jaVoice)].slice(0, 6);
  people = Array.from({ length: Math.max(4, all.length) }, (_, i) => ({ ...(i < all.length ? TONES[0] : TONES[i % 4]), voice: all[i % all.length] }));
}
// 미리 만들어 둔 사람 목소리(voices.js + voice/*.bin). 한 사람이 파일 하나이고, 문장마다 잘라서 튼다
const VOICE_CACHE = 'sapporo-voice'; // 앱 파일 캐시(sapporo-jp-*)와 따로 둬서 앱을 고쳐도 다시 받지 않는다
const CLIP = new Map(VOICES.texts.map((t, i) => [t, i]));
let packs = null; // 모두 받은 뒤에만 쓴다: [Blob]
let packsBusy = false;
// 모바일 데이터에서는 저절로 받지 않는다. 와이파이에서 열거나 오프라인 점검 버튼을 누르면 받는다
const onCell = () => !!(navigator.connection && (navigator.connection.type === 'cellular' || navigator.connection.saveData));
async function loadPacks(force) {
  if (packs || packsBusy || !VOICES.packs.length) return;
  packsBusy = true;
  try {
    const cache = window.caches ? await caches.open(VOICE_CACHE) : null;
    const got = [];
    for (const p of VOICES.packs) {
      let r = cache && await cache.match(p.file);
      if (!r) {
        if (force !== true && onCell()) return;
        r = await fetch(p.file);
        if (!r.ok) throw new Error(p.file);
        if (cache) { await cache.put(p.file, r); r = await cache.match(p.file); }
      }
      const b = await r.blob();
      if (b.size !== p.off[p.off.length - 1]) { if (cache) await cache.delete(p.file); throw new Error('size'); }
      got.push(b);
    }
    packs = got;
    if (cache) for (const k of await cache.keys()) if (!VOICES.packs.some((p) => k.url.endsWith('/' + p.file))) await cache.delete(k);
  } catch {} finally { packsBusy = false; } // 못 받으면 폰 음성으로 들려주고 다음에 다시 시도
}
const crowd = () => (packs ? packs.length : people.length);
let lastWho = 0;
// 설정에서 한 사람을 골랐으면 그 번호, 번갈아 듣기면 -1
function fixedWho() {
  const m = S.voiceMode;
  return !m || m === 'mix' ? -1 : (Number(m) || 0) % crowd();
}
// 바로 앞과 다른 사람을 고른다
function someone() {
  if (fixedWho() >= 0) return fixedWho();
  return (lastWho + 1 + Math.floor(Math.random() * (crowd() - 1))) % crowd();
}
if ('speechSynthesis' in window) { pickVoice(); speechSynthesis.onvoiceschanged = pickVoice; }

// 익숙해진 점원 말은 실제처럼 조금 빠르게 들려준다
const rateOf = (c) => (c.clerk && S.srs[c.id] && S.srs[c.id].box >= 2 ? Math.min(1.2, S.ttsRate + 0.2) : S.ttsRate);
function ttsText(c) {
  if (c.kanaItem) return toKata(c.jp); // は·へ 한 글자가 조사(와·에)로 읽히지 않게 가타카나로 읽힌다
  return /[A-Za-z/]/.test(c.jp) ? c.kana.replace(/\s+/g, '、') : c.jp;
}
const player = new Audio();
let playerDone = null;
function stopClip() { player.pause(); if (playerDone) playerDone(); }
function hush() { stopClip(); if ('speechSynthesis' in window) speechSynthesis.cancel(); }
function playClip(who, k, rate) {
  return new Promise((res) => {
    const off = VOICES.packs[who].off, url = URL.createObjectURL(packs[who].slice(off[k], off[k + 1], 'audio/mpeg'));
    let t;
    const done = playerDone = () => { if (playerDone === done) playerDone = null; clearTimeout(t); URL.revokeObjectURL(url); res(); };
    t = setTimeout(done, 15000);
    player.onended = player.onerror = done;
    player.src = url;
    player.defaultPlaybackRate = player.playbackRate = rate;
    player.play().catch(done);
  });
}
let lastUtter = null; // 재생 중 가비지 컬렉션으로 onend가 사라지는 것 방지
function speak(text, rate = S.ttsRate, who = someone()) {
  if (fixedWho() >= 0) who = fixedWho();
  lastWho = who;
  hush();
  if (packs && CLIP.has(text)) return playClip(who % packs.length, CLIP.get(text), rate);
  const p = people[who % people.length];
  return new Promise((res) => {
    if (!('speechSynthesis' in window)) { toast('이 브라우저는 음성 듣기를 지원하지 않아요'); return res(); }
    speechSynthesis.cancel();
    const u = lastUtter = new SpeechSynthesisUtterance(text);
    u.lang = 'ja-JP'; u.rate = Math.max(0.5, rate * p.pace); u.pitch = p.pitch; if (p.voice) u.voice = p.voice;
    // 음성 엔진이 끝났다는 신호를 안 주는 폰에서도 멈추지 않게 제한 시간을 둔다
    const t = setTimeout(res, Math.min(15000, 2500 + (text.length * 350) / rate));
    u.onend = u.onerror = () => { clearTimeout(t); res(); };
    speechSynthesis.speak(u);
  });
}

const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let rec = null;
function listen({ onSpeechStart, onReady, onText } = {}) {
  return new Promise((res, rej) => {
    if (!SR) return rej(new Error('nosupport'));
    if (rec) try { rec.abort(); } catch {}
    const r = rec = new SR();
    r.lang = 'ja-JP'; r.interimResults = true; r.maxAlternatives = 5; r.continuous = false;
    let got = null;
    const done = () => { clearTimeout(limit); if (rec === r) rec = null; };
    const limit = setTimeout(() => { try { r.abort(); } catch {} done(); res(got || []); }, 15000);
    r.onstart = () => onReady && onReady();
    r.onspeechstart = () => onSpeechStart && onSpeechStart();
    // 말이 여러 토막으로 오면 이어 붙이고, 확정 전에 끊긴 폰에서는 마지막 중간 결과라도 쓴다
    r.onresult = (e) => {
      const rs = Array.from(e.results), whole = rs.map((x) => x[0].transcript).join('');
      got = [...new Set([whole, ...rs.filter((x) => x.isFinal).flatMap((x) => Array.from(x).map((a) => a.transcript))])].filter((x) => x.trim());
      if (onText && whole) onText(whole);
    };
    r.onerror = (e) => { if (e.error !== 'aborted' && e.error !== 'no-speech') { done(); rej(new Error(e.error)); } };
    r.onend = () => { done(); res(got || []); };
    try { r.start(); } catch (e) { done(); rej(e); }
  });
}
function stopListen() { if (rec) try { rec.stop(); } catch {} }

// 채점: 가타카나→히라가나, 숫자→한자, 기호·공백 제거 후 편집거리 유사도
const KANJI_NUM = '〇一二三四五六七八九';
function kanjiNumber(str) { // 1280 → 千二百八十 (음성 인식은 '100円'처럼 숫자로 돌려준다)
  const n = Number(str);
  if (!n || n > 99999999) return str.replace(/[0-9]/g, (d) => KANJI_NUM[d]);
  const four = (v) => ['千', '百', '十', ''].map((u, i) => {
    const d = Math.floor(v / 10 ** (3 - i)) % 10;
    return d ? (d === 1 && u ? '' : KANJI_NUM[d]) + u : '';
  }).join('');
  const man = Math.floor(n / 10000);
  return (man ? four(man) + '万' : '') + four(n % 10000);
}
function norm(s) {
  return s.normalize('NFKC').replace(/([0-9]),(?=[0-9]{3})/g, '$1')
    .replace(/[ァ-ヶ]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0x60))
    .replace(/[0-9]+/g, kanjiNumber)
    .replace(/[\s、。，．,.!?！？「」・/~〜-]/g, '')
    .toLowerCase();
}
// 개수·인원은 한 글자만 달라도 뜻이 달라지므로 따로 비교한다 (一つ ≠ 二つ)
const NUM_WORDS = { ひとり: '一', ひとつ: '一', いちにん: '一', ふたり: '二', ふたつ: '二', ににん: '二', さんにん: '三', みっつ: '三', さんばん: '三', よにん: '四', ごにん: '五' };
const NUM_RE = new RegExp(Object.keys(NUM_WORDS).join('|') + '|[一二三四五六七八九十百千万]', 'g');
const numKey = (s) => (norm(s).match(NUM_RE) || []).map((x) => NUM_WORDS[x] || x).join('');
// 채점(grade)은 speech.js
function speechErr(e) {
  if (e.message === 'nosupport') return '이 브라우저는 음성 인식을 지원하지 않아요 (안드로이드 크롬 권장)';
  if (e.message === 'service-not-allowed' || e.message === 'language-not-supported') return '이 브라우저에서는 일본어 음성 인식이 막혀 있어요. 크롬으로 열면 될 수 있어요';
  if (e.message === 'not-allowed') return '마이크 권한이 꺼져 있어요. 브라우저(앱) 설정에서 마이크를 허용해 주세요';
  if (e.message === 'network') return '음성 인식은 인터넷 연결이 필요해요';
  return '음성 인식 오류: ' + e.message;
}

/* ───────────── 상단 (D-Day · 스트릭 · 진행률) ───────────── */
function streakCount() {
  const set = new Set(S.activeDays);
  let d = todayStr();
  if (!set.has(d)) d = addDays(d, -1);
  let n = 0;
  while (set.has(d)) { n++; d = addDays(d, -1); }
  return n;
}
function renderTop() {
  const diff = dayDiff(todayStr(), S.tripDate);
  const trip = travelActive() && diff <= 0;
  $('#ddayNum').textContent = trip ? `${1 - diff}일째` : diff > 0 ? `D-${diff}` : diff === 0 ? 'D-DAY ✈️' : `D+${-diff}`;
  document.querySelector('.dday-label').textContent = trip ? '✈️ 삿포로' : S.tripSet ? '삿포로까지' : '출국일 확인';
  $('#streak').textContent = `🔥 ${streakCount()}일`;
  const xp = todayXp();
  $('#xpChip').textContent = xp >= DAILY_GOAL ? `🎯 ${xp}` : `⚡ ${xp}/${DAILY_GOAL}`;
  $('#xpChip').classList.toggle('goal', xp >= DAILY_GOAL);
  const s = S.session;
  const total = s ? s.total : 0, done = s ? sessionDone() : 0;
  $('#progressFill').style.width = total ? `${(done / total) * 100}%` : (S.completed[S.selDay] ? '100%' : '0');
  $('#progressText').textContent = total ? `${done}/${total}` : (S.completed[S.selDay] ? '완료' : '');
}

/* ───────────── 오늘의 학습 ───────────── */
function sessionKey(day) { return day === 'wrong' ? 'wrong' : `day-${day}`; }
function ensureSession(day) {
  const key = sessionKey(day);
  if (S.session && S.session.key === key) return;
  const ids = day === 'wrong' ? shuffle(S.wrong) : deckIds(day);
  // 처음 배우는 카드는 세 번 만난다: 보고 듣기 → 일본어 보고 뜻 떠올리기 → 뜻 보고 일본어 떠올리기
  const need = {};
  if (day !== 'wrong') ids.filter((id) => !taught(id)).forEach((id) => { need[id] = S.recall === false ? 2 : 3; });
  S.session = { key, ids: ids.slice(), queue: ids, need, step: {}, total: ids.reduce((n, id) => n + (need[id] || 1), 0) };
  save();
}
const needOf = (id) => (S.session && S.session.need && S.session.need[id]) || 1;
const stepOf = (id) => (S.session && S.session.step && S.session.step[id]) || 0;
const sessionDone = () => S.session.total - S.session.queue.reduce((n, id) => n + needOf(id) - stepOf(id), 0);

function renderDayStrip() {
  const cur = currentDay();
  const strip = $('#dayStrip');
  strip.innerHTML = CURRICULUM.map((d) => {
    const cls = ['day-chip'];
    if (S.completed[d.day]) cls.push('done');
    if (d.day === cur) cls.push('today');
    if (d.day === S.selDay) cls.push('sel');
    if (d.day > 1 && d.day % 7 === 1) cls.push('wk');
    return `<button class="${cls.join(' ')}" data-day="${d.day}">${S.completed[d.day] && d.day !== S.selDay ? '✓' : d.day}</button>`;
  }).join('');
  const sel = strip.querySelector('.sel');
  if (sel) sel.scrollIntoView({ inline: 'center', block: 'nearest' });
}

// 출국 전날까지 남은 날에 맞춘 진도. 밀렸을 때만 하루 몇 개인지 돌려준다
function pace() {
  const left = CURRICULUM.filter((d) => !S.completed[d.day]).length;
  const doneToday = CURRICULUM.filter((d) => S.completed[d.day] === todayStr()).length;
  const days = dayDiff(todayStr(), S.tripDate);
  if (days <= 0 || !left) return null;
  const perDay = Math.ceil((left + doneToday) / days);
  return { left, days, perDay, doneToday, more: Math.max(0, perDay - doneToday) };
}

function renderLearn() {
  if (S.selDay == null) S.selDay = currentDay();
  const isWrong = S.selDay === 'wrong';
  const d = isWrong ? null : dayById(S.selDay);
  const w = d ? WEEK_INFO[d.week] : null, pc = pace();
  $('#weekHead').innerHTML = d ? `<b>${d.week}주차 · ${w.name}${pc && pc.perDay > 1 ? `<span class="pace">🏃 하루 ${pc.perDay}일치</span>` : ''}</b><span class="wk-goal">${w.goal}</span>` : '<b>📒 오답 노트</b> — 왼쪽으로 넘긴 카드 모음';
  $('#deckTitle').textContent = d ? `Day ${d.day} · ${d.title}` : '오답 노트 복습';
  $('#wrongBtn').textContent = `📒 ${S.wrong.length}`;
  $('#wrongBtn').classList.toggle('on', isWrong);
  $('#dueBtn').textContent = `🔁 ${dueIds().length}`;
  renderDayStrip();

  if (isWrong && !S.wrong.length) { S.session = null; renderEmpty('오답 노트가 비어 있어요', '카드를 왼쪽으로 넘기면 여기에 모여요.'); return; }
  ensureSession(S.selDay);
  const s = S.session;
  $('#deckSub').textContent = d && d.review ? `랜덤 ${s.ids.length}장 · 카드 →암기 / ←다시` : Object.keys(s.need || {}).length ? `${s.ids.length}장 · 새 말은 세 번씩 나와요` : `${s.ids.length}장 · 오른쪽=암기, 왼쪽=다시 보기`;
  renderTop();
  renderStack();
}

function renderEmpty(title, msg) {
  $('#deckSub').textContent = '';
  $('#stack').classList.add('flow');
  $('#stack').innerHTML = `<div class="done-box"><div class="big">🗒️</div><h3>${title}</h3><p>${msg}</p></div>`;
  $('#swipeActions').classList.add('hidden');
  renderTop();
}

let lastSwipe = null; // 잘못 넘긴 카드 한 장 되돌리기용
// 한 번 배운 카드는 답을 가린다. 내가 할 말은 뜻만 보고 일본어를, 듣는 말·메뉴는 일본어만 보고 뜻을 떠올린다
const askOf = (c) => {
  if (S.recall === false || !taught(c.id)) return '';
  if (needOf(c.id) > 1 && stepOf(c.id) < 2) return stepOf(c.id) ? 'ask-mean' : ''; // 처음 배우는 날: 보기 → 뜻 → 일본어
  return c.clerk || c.menu ? 'ask-mean' : 'ask-jp';
};
function cardHTML(c, idx, total) {
  const pronMasked = S.hidePron, ask = askOf(c);
  const peek = (on, text) => (ask === on ? `<button class="peek" data-act="peek"><b>${text}</b><small>탭해서 확인</small></button>` : '');
  return `
    <div class="card-top">
      <span class="role ${c.clerk ? 'c' : ''}">${c.menu ? '📋 메뉴판·간판' : c.clerk ? '👂 점원이 하는 말' : '🗣️ 내가 하는 말'}</span>
      <span class="card-right">${lastSwipe ? '<button class="undo" data-act="undo">↩ 되돌리기</button>' : ''}${needOf(c.id) > 1 ? `<span class="dots" aria-label="${stepOf(c.id) + 1}번째">${'●'.repeat(stepOf(c.id) + 1)}${'○'.repeat(Math.max(0, needOf(c.id) - stepOf(c.id) - 1))}</span>` : ''}<span class="card-num">${idx}/${total}</span></span>
    </div>
    <div class="card-body"><div class="card-fit ${ask}">
      <div class="c-side jp-side">${peek('ask-jp', '일본어로 뭐였죠?')}
      ${c.jp !== c.kana ? `<div class="c-jp">${patHl(c, c.jp)}</div>` : ''}
      <div class="c-kana ${c.kana.length > 15 ? 'xlong' : c.kana.length > 10 ? 'long' : ''}">${patHl(c, c.kana)}</div>
      <div class="c-pron ${pronMasked ? 'masked' : ''}">${esc(c.pron)}</div>${c.clerk ? '' : patNote(c)}</div>
      <div class="c-side mean-side">${peek('ask-mean', '무슨 뜻이었죠?')}<div class="c-mean">${esc(c.mean)}</div>${c.clerk ? patNote(c) : ''}</div>
      ${wordsHtml(c)}
    </div></div>
    <div class="result"></div>
    <div class="card-tools">
      <button class="tool" data-act="play"><span class="ico">🔊</span>듣기</button>
      <button class="tool" data-act="slow"><span class="ico">🐢</span>천천히</button>
      <button class="tool" data-act="mic"><span class="ico">🎤</span>말하기</button>
    </div>
    <div class="stamp got">암기!</div>
    <div class="stamp again">다시</div>`;
}

function renderStack() {
  const s = S.session, stack = $('#stack');
  stopListen();
  if (!s.queue.length) return renderDone();
  $('#swipeActions').classList.remove('hidden');
  const done = sessionDone();
  stack.classList.remove('flow');
  stack.innerHTML = '';
  if (s.queue[1]) {
    const back = document.createElement('div');
    back.className = 'card back';
    back.innerHTML = cardHTML(CARDS[s.queue[1]], done + 2, s.total);
    stack.appendChild(back);
  }
  const c = CARDS[s.queue[0]];
  const el = document.createElement('div');
  el.className = 'card';
  el.innerHTML = cardHTML(c, done + 1, s.total);
  stack.appendChild(el);
  const st = needOf(c.id) > 1 ? stepOf(c.id) : -1;
  $('#againBtn').textContent = st < 0 ? '← 다시 보기' : st ? '← 아직 헷갈려요' : '← 어려워요';
  $('#gotBtn').textContent = st < 0 ? '암기 완료 →' : st ? '떠올랐어요 →' : '봤어요 →';
  bindCard(el, c);
  if (S.autoPlay && !noListen() && askOf(c) !== 'ask-jp') setTimeout(() => speak(ttsText(c)), 150); // 떠올리기 전에 소리로 답을 알려 주지 않는다
}

// 글자가 자리보다 크면(작은 화면·폰 글자 크게·채점 결과 표시) 버튼 위로 겹치지 않게 줄인다
function fitCard(body) {
  const fit = body.firstElementChild;
  const over = () => fit.getBoundingClientRect().height > body.clientHeight;
  // 글자를 줄이기 전에 덜 중요한 것부터 접는다: 외우는 실마리 → 낱말 풀이 → 문형·한자
  let z = 1;
  fit.style.zoom = 1;
  fit.dataset.lite = 0;
  for (let k = 1; k <= 3 && over(); k++) {
    fit.style.zoom = 0.85;
    if (!over()) break;
    fit.style.zoom = 1; fit.dataset.lite = k;
  }
  while (z > 0.55 && fit.getBoundingClientRect().height > body.clientHeight) fit.style.zoom = z = Math.round((z - 0.05) * 100) / 100;
}
const fitWatch = new ResizeObserver((es) => es.forEach((e) => fitCard(e.target)));

function bindCard(el, c) {
  const cardBody = el.querySelector('.card-body');
  fitWatch.disconnect(); fitWatch.observe(cardBody); fitCard(cardBody);
  const res = el.querySelector('.result');
  el.querySelector('.c-pron').addEventListener('click', (e) => e.currentTarget.classList.remove('masked'));
  const fit = el.querySelector('.card-fit');
  const reveal = (quietly) => {
    if (!/ask-/.test(fit.className)) return;
    const jp = fit.classList.contains('ask-jp');
    fit.classList.remove('ask-jp', 'ask-mean');
    el.querySelectorAll('.peek').forEach((p) => p.remove());
    fitCard(cardBody);
    if (jp && !quietly && S.autoPlay && !noListen()) speak(ttsText(c));
  };
  const revealJp = () => { if (fit.classList.contains('ask-jp')) reveal(true); }; // 소리나 채점 결과가 답이 되면 글자도 같이 보여 준다
  if (el.querySelector('.peek')) el.querySelector('.peek').onclick = () => reveal();
  el.querySelector('[data-act=play]').onclick = () => { revealJp(); speak(ttsText(c)); };
  el.querySelector('[data-act=slow]').onclick = () => { revealJp(); speak(ttsText(c), Math.max(0.5, S.ttsRate - 0.3), lastWho); };
  const undo = el.querySelector('[data-act=undo]');
  if (undo) undo.onclick = () => {
    const b = lastSwipe; lastSwipe = null;
    if (!b || swiping || !S.session || S.session.key !== b.key) return renderStack();
    S.session.queue = b.queue; S.wrong = b.wrong;
    S.session.step = b.step;
    if (b.rec) S.srs[b.id] = b.rec; else delete S.srs[b.id];
    save(); renderTop(); $('#wrongBtn').textContent = `📒 ${S.wrong.length}`; renderStack();
  };
  const mic = el.querySelector('[data-act=mic]');
  let prev = null;
  mic.onclick = async () => {
    if (mic.classList.contains('rec')) return stopListen();
    hush();
    mic.classList.add('rec'); res.innerHTML = '듣고 있어요… 말해 보세요'; fitCard(cardBody);
    try {
      const heard = await listen({ onText: (t) => { res.innerHTML = `<span class="heard">${esc(t)}</span>`; } });
      if (!heard.length) { res.innerHTML = '못 들었어요. 폰을 가까이 대고 다시 눌러 주세요'; return; }
      const g = prev = gradeSaid(heard, [[c.jp, c.kana]], prev), ok = g.score >= PASS;
      logSaid(c.kana, g, ok ? 1 : 0); save();
      if (ok) feedbackFx(true);
      revealJp();
      res.innerHTML = ok ? `<span class="ok">✅ 잘 들렸어요!</span> <span class="heard">${esc(g.heard)}</span>` : saidHtml(g);
    } catch (e) { res.innerHTML = `<span class="ng">${esc(speechErr(e))}</span>`; }
    finally { mic.classList.remove('rec'); }
  };

  // 스와이프
  let x0 = null, y0 = 0, dx = 0, dragging = false;
  const stampGot = el.querySelector('.stamp.got'), stampAgain = el.querySelector('.stamp.again');
  el.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button:not(.peek), .c-pron')) return; // 가림판 위에서도 밀 수 있게
    x0 = e.clientX; y0 = e.clientY; dx = 0; dragging = false;
    el.setPointerCapture(e.pointerId);
  });
  el.addEventListener('pointermove', (e) => {
    if (x0 == null) return;
    dx = e.clientX - x0;
    if (!dragging && Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(e.clientY - y0)) dragging = true;
    if (!dragging) return;
    el.style.transform = `translateX(${dx}px) rotate(${dx / 20}deg)`;
    stampGot.style.opacity = Math.max(0, Math.min(1, dx / 90));
    stampAgain.style.opacity = Math.max(0, Math.min(1, -dx / 90));
  });
  const end = () => {
    if (x0 == null) return;
    x0 = null;
    if (dragging && Math.abs(dx) > 90) return swipe(dx > 0);
    el.classList.add('fly');
    el.style.transform = ''; stampGot.style.opacity = 0; stampAgain.style.opacity = 0;
    setTimeout(() => el.classList.remove('fly'), 300);
  };
  el.addEventListener('pointerup', () => { if (x0 != null && !dragging) reveal(); end(); });
  el.addEventListener('pointercancel', end);
}

let swiping = false;
function swipe(got) {
  if (swiping || !S.session || !S.session.queue.length) return;
  swiping = true;
  const el = $('#stack .card:not(.back)');
  const id = S.session.queue[0];
  if (el) {
    el.classList.add('fly');
    el.style.transform = `translateX(${got ? 520 : -520}px) rotate(${got ? 25 : -25}deg)`;
    el.style.opacity = 0;
  }
  setTimeout(() => {
    swiping = false;
    if (!S.session || S.session.queue[0] !== id) return; // 넘기는 사이 다른 날로 이동함
    const q = S.session.queue;
    lastSwipe = { key: S.session.key, id, queue: q.slice(), wrong: S.wrong.slice(), step: { ...S.session.step }, rec: S.srs[id] && { ...S.srs[id] } };
    q.shift();
    srsSeen(id);
    const need = needOf(id), step = stepOf(id);
    if (need > 1 && (!got || step + 1 < need)) { // 처음 배우는 말: 다른 카드 두 장 뒤에, 마지막 확인은 맨 뒤에
      if (got) S.session.step = Object.assign({}, S.session.step, { [id]: step + 1 });
      q.splice(got && step ? q.length : 2, 0, id);
    } else if (got) {
      if (S.selDay === 'wrong') S.wrong = S.wrong.filter((w) => w !== id);
    } else {
      q.push(id);                                   // 이번 세션 끝에 다시 나옴
      if (!S.wrong.includes(id)) S.wrong.push(id);  // 오답 노트에 저장
    }
    save();
    $('#wrongBtn').textContent = `📒 ${S.wrong.length}`;
    renderTop();
    renderStack();
  }, 220);
}

function markStudiedToday() {
  const t = todayStr();
  if (!S.activeDays.includes(t)) S.activeDays.push(t);
}

function startDayQuiz(day) {
  if (day >= 5 && !S.numSeen) return openNumbers(() => startDayQuiz(day)); // 금액 문제가 섞이기 전에 읽는 법부터
  startQuiz(dayQuizArgs(day));
}
function dayQuizArgs(day) {
  const d = dayById(day);
  const ids = (S.session && S.session.key === sessionKey(day) && S.session.ids) || deckIds(day);
  // 요즘 틀린 것부터, 남는 자리는 복습할 때가 된 문장으로
  const pickExtra = () => {
    const weak = focusIds(3, (id) => !ids.includes(id));
    return [...weak, ...dueTop(3 - weak.length, (id) => !ids.includes(id) && !weak.includes(id) && !CARDS[id].daily)];
  };
  const more = () => {
    const extra = pickExtra(), g = patItems([...ids, ...extra]);
    return { extra, pats: g.pats, extraItems: [...prices(), ...dailyItems(), ...g.items] };
  };
  // Day 5(가격) 이후로는 매일 금액 듣기를 한 문제 섞는다
  const prices = () => (day >= 5 ? priceItems(day >= 12 ? 'mid' : 'easy', 1) : []);
  return {
    title: `Day ${day} 시험`, day,
    ids, perCard: d.review ? 1 : 2, ...more(),
    regen: more,
    onFinish: () => { if (!S.completed[day]) S.completed[day] = todayStr(); save(); },
  };
}

function renderDone() {
  $('#swipeActions').classList.add('hidden');
  const isWrong = S.selDay === 'wrong';
  renderTop();
  renderDayStrip();
  $('#stack').classList.add('flow');
  if (isWrong) {
    $('#stack').innerHTML = `
      <div class="done-box">
        <div class="big">🗒️</div><h3>오답 노트 한 바퀴 끝!</h3>
        <p>카드로 봤으니 이제 시험으로 확인해요.</p>
        ${wrongIds().length ? '<button class="big-btn" id="wrongQuizBtn">😵 오답 테스트</button>' : ''}
        <button class="big-btn ghost" id="redoBtn">🃏 카드 다시 보기</button>
      </div>`;
    const wb = $('#wrongQuizBtn');
    if (wb) wb.onclick = () => startQuiz({ title: '오답 테스트', mode: 'wrong', ids: shuffle(wrongIds()).slice(0, 15), regen: () => ({ ids: shuffle(wrongIds()).slice(0, 15) }) });
    $('#redoBtn').onclick = () => { S.session = null; lastSwipe = null; save(); renderLearn(); };
    return;
  }
  const day = S.selDay;
  const passed = !!S.completed[day];
  const next = currentDay();
  const allDone = CURRICULUM.every((d) => S.completed[d.day]);
  const pc = pace(), due = dueIds().length;
  const half = resumable(), left = half && half.day === day ? leftOf(half) : -1;
  const plan = !pc ? '' : pc.more ? `<p class="plan">🏃 출국까지 ${pc.days}일 · 남은 과정 ${pc.left}개<br>오늘 ${pc.more}개 더 하면 딱 맞아요</p>`
    : `<p class="plan">✅ 오늘 할 만큼 했어요<br>이 속도면 출국 전에 다 끝나요</p>`;
  $('#stack').innerHTML = passed ? `
    <div class="done-box">
      <div class="big">${allDone ? '✈️' : '🎉'}</div>
      <h3>Day ${day} 완료!</h3>
      <p>🔥 연속 ${streakCount()}일 · 오늘 ${todayXp()} XP<br>${allDone ? '28일 과정 끝! 테스트 탭과 3초 모의고사로 유지하세요.' : `다음은 Day ${next} · ${dayById(next).title}`}</p>
      ${plan}
      ${dailyDone() ? '' : '<button class="big-btn" id="doneDailyBtn">🚫 매일 꼭 · 소스 빼기</button>'}
      ${!allDone && next !== day ? `<button class="big-btn ${due && !(pc && pc.more) ? 'ghost' : ''}" id="nextDayBtn">Day ${next} 하기</button>` : ''}
      ${due ? `<button class="big-btn ${pc && pc.more ? 'ghost' : ''}" id="doneDueBtn">🔁 복습 ${Math.min(due, 15)}개 하기</button>` : ''}
      <div class="row-btns"><button class="big-btn ghost" id="quizAgainBtn">📝 시험 다시</button><button class="big-btn ghost" id="redoBtn">🃏 카드 다시</button></div>
    </div>` : `
    <div class="done-box">
      <div class="big">📝</div>
      <h3>카드 끝! 이제 시험</h3>
      <p>쉬운 문제부터 천천히 나와요.<br>막히면 💡 힌트를 눌러도 괜찮아요.<br>시험을 끝내야 Day ${day} 완료!</p>
      ${left >= 0 ? `<button class="big-btn" id="resumeBtn">⏯️ ${left ? `이어서 풀기 · ${left}문제 남음` : '시험 결과 보기'}</button>` : ''}
      <button class="big-btn ${left >= 0 ? 'ghost' : ''}" id="quizBtn">${left >= 0 ? '시험 처음부터' : `Day ${day} 시험 보기`}</button>
      <button class="big-btn ghost" id="redoBtn">카드 다시 보기</button>
    </div>`;
  const nb = $('#nextDayBtn');
  if (nb) nb.onclick = () => selectDay(next);
  if ($('#resumeBtn')) $('#resumeBtn').onclick = resumeQuiz;
  if ($('#doneDailyBtn')) $('#doneDailyBtn').onclick = startDaily;
  if ($('#doneDueBtn')) $('#doneDueBtn').onclick = $('#dueBtn').onclick;
  const qb = $('#quizBtn') || $('#quizAgainBtn');
  if (qb) qb.onclick = () => startDayQuiz(day);
  $('#redoBtn').onclick = () => { S.session = null; lastSwipe = null; save(); renderLearn(); };
}

function selectDay(day) {
  stopListen();
  if (S.selDay !== day) { S.session = null; lastSwipe = null; }
  S.selDay = day;
  save();
  renderLearn();
}

$('#dayStrip').addEventListener('click', (e) => {
  const b = e.target.closest('[data-day]');
  if (b) selectDay(Number(b.dataset.day));
});
$('#wrongBtn').onclick = () => selectDay(S.selDay === 'wrong' ? currentDay() : 'wrong');
$('#dueBtn').onclick = () => {
  const pick = () => dueTop(15);
  if (!dueIds().length) return toast('오늘 복습할 문장이 없어요. 테스트 탭에서 랜덤 테스트!');
  startQuiz({ title: '복습 테스트', ids: pick(), regen: () => ({ ids: pick() }) });
};
$('#againBtn').onclick = () => swipe(false);
$('#gotBtn').onclick = () => swipe(true);

/* ───────────── 실전 롤플레잉 ───────────── */
const roleView = $('#view-role');
let RP = null; // { scene, turns, i, exam, score, log }

// 모의고사에는 연습해 본 상황의 질문과 카드로 배운 점원 말만 나온다
const EXAM_MIN = 5;
function examTurns() {
  const heard = new Set(learnedIds().filter((id) => CARDS[id].clerk).map((id) => CARDS[id].kana));
  return ROLEPLAY.flatMap((s) => s.turns.filter((t) => (S.rpDone || {})[s.id] || heard.has(t.q[1])));
}
function renderRoleHome() {
  RP = null;
  const pool = examTurns().length, ready = pool >= EXAM_MIN, qn = Math.min(10, pool);
  const [exam, examSub] = {
    '': ['🎯 3초 음성 모의고사', '점원 질문 10개 랜덤 · 듣고 3초 안에 말하기 시작'],
    speak: ['🎯 듣고 고르기 모의고사', '점원 질문 10개 랜덤 · 듣고 알맞은 대답 고르기'],
    listen: ['🎯 읽고 말하기 모의고사', '점원 질문 10개 랜덤 · 읽고 바로 말하기'],
    both: ['🎯 읽고 고르기 모의고사', '점원 질문 10개 랜덤 · 소리 없이 알맞은 대답 고르기'],
  }[quietKey()];
  roleView.innerHTML = `
    <div id="roleQuiet"></div>
    <button class="exam-btn" id="examBtn" ${ready ? '' : 'disabled'}>
      <b>${exam}</b>
      <small>${ready ? examSub.replace('점원 질문 10개', `연습한 질문 ${qn}개`) : '아래 상황을 두세 개 연습하면 열려요. 연습한 질문만 나와요'}</small>
    </button>
    <div class="sec-title">상황별 연습 ${noSpeak() ? '(뜻 보면서 대답 고르기)' : '(힌트 보면서 천천히)'}</div>
    <div class="scene-grid">
      ${ROLEPLAY.map((s) => `
        <button class="scene" data-scene="${s.id}">
          <span class="ico">${s.icon}</span><b>${s.name}</b><small>${(S.rpDone || {})[s.id] ? '✓ 연습함' : `질문 ${s.turns.length}개`}</small>
        </button>`).join('')}
    </div>`;
  quietBox($('#roleQuiet'), renderRoleHome);
  $('#examBtn').onclick = () => startRole(null);
  roleView.querySelectorAll('[data-scene]').forEach((b) => (b.onclick = () => startRole(b.dataset.scene)));
}

// 고르기 보기: 다른 상황의 대답을 섞되, 그 질문에도 말이 되는 상황은 뺀다 (정답이 둘이 되지 않게)
const PICK_POOL = [['izakaya', '一人です'], ['izakaya', '予約していません'], ['order', '生ビール一つください'], ['order', '辛さは三番でお願いします'],
  ['jingis', '二人前ください'], ['jingis', '焼き方を教えてください'], ['kaikei', '別々でお願いします'], ['kaikei', 'カードで払います'],
  ['conbini', '袋をください'], ['conbini', '持っていません'], ['station', '札幌駅まで'], ['station', 'トイレはどこですか'],
  ['shop', '見ているだけです'], ['shop', 'パスポートです']];
const PICK_AVOID = { sauce: ['order', 'jingis', 'conbini'], order: ['jingis'], jingis: ['order'], kaikei: ['conbini', 'shop'], conbini: ['kaikei'], hotel: ['izakaya', 'conbini', 'shop'], cafe: ['order', 'jingis', 'conbini', 'kaikei'], taxi: ['station', 'kaikei', 'conbini'], station: ['shop'], shop: ['station', 'conbini', 'kaikei'] };
function pickAnswers(t) {
  const scene = ROLEPLAY.find((s) => s.turns.includes(t)).id;
  const skip = [scene, ...(PICK_AVOID[scene] || [])];
  const others = shuffle(PICK_POOL.filter(([s]) => !skip.includes(s))).slice(0, 3)
    .map(([s, jp]) => ROLEPLAY.find((r) => r.id === s).turns.flatMap((x) => x.ok).find((o) => o[0] === jp));
  return shuffle([shuffle(t.ok)[0], ...others]);
}

function startRole(sceneId, again) {
  if (again) {
    RP = { title: '🔁 틀린 질문 다시', turns: shuffle(again), i: 0, exam: true, score: 0, log: [] };
  } else if (sceneId) {
    const sc = ROLEPLAY.find((s) => s.id === sceneId);
    RP = { id: sc.id, title: `${sc.icon} ${sc.name}`, turns: sc.turns, i: 0, exam: false, score: 0, log: [] };
  } else {
    RP = { title: '🎯 모의고사', turns: shuffle(examTurns()).slice(0, 10), i: 0, exam: true, score: 0, log: [] };
  }
  renderTurn();
}

function bubbleClerk(t, showKo, earOnly) {
  return `<div class="bubble clerk ${earOnly ? 'ear-only' : ''}"><div class="who">점원</div>
    ${earOnly ? '<div class="ear-note">👂 듣고 맞혀 보세요</div>' : ''}
    <div class="b-kana">${esc(t.q[1])}</div>
    ${t.q[0] !== t.q[1] ? `<div class="b-jp">${esc(t.q[0])}</div>` : ''}
    <div class="b-ko ${showKo ? '' : 'hidden'}" data-ko>${esc(t.q[2])}</div></div>`;
}

function renderTurn() {
  stopListen();
  if (RP.i >= RP.turns.length) return renderRoleResult();
  const t = RP.turns[RP.i], pick = noSpeak(), mute = noListen();
  if (RP.who == null || RP.exam) RP.who = someone(); // 상황마다 점원 한 명, 모의고사는 질문마다 다른 점원
  const opts = pick ? pickAnswers(t) : null;
  roleView.innerHTML = `
    <div class="chat ${pick ? 'picking' : RP.exam ? '' : 'practice'}">
      <div class="chat-head"><b>${RP.title}</b><span class="card-num">${RP.i + 1}/${RP.turns.length}${RP.exam ? ` · 정답 ${RP.score}` : ''}</span></div>
      ${bubbleClerk(t, !RP.exam, RP.exam && pick && !mute)}
      <div id="meArea"></div>
      <div class="countdown" id="countdown"></div>
      ${pick ? `<div class="q-opts" id="rpOpts">${opts.map((o, k) => `<button class="q-opt jp" data-k="${k}">${esc(o[1])}${RP.exam || S.hidePron ? '' : `<small>${esc(o[2])}</small>`}</button>`).join('')}</div>`
    : '<button class="mic-big" id="micBig" aria-label="말하기">🎤</button>'}
      <div class="result" id="rpResult">${pick ? '알맞은 대답을 고르세요' : !RP.exam ? '🎤 눌러서 대답해 보세요' : mute ? '읽고 바로 말해 보세요. 곧 마이크가 켜져요' : '점원 질문이 끝나면 3초 안에 말하기 시작!'}</div>
      <div class="hint-box ${RP.exam || pick ? 'hidden' : ''}" id="hintBox">
        <div class="sec-title" style="margin:0">이렇게 대답할 수 있어요</div>
        ${t.ok.map((o) => `<div class="h-item"><div><div class="h-kana">${esc(o[1])}</div><div class="h-pron">${S.hidePron ? '' : esc(o[2])}</div></div>${mute ? '' : `<button class="chip" data-say="${esc(o[0])}">🔊</button>`}</div>`).join('')}
      </div>
      <div class="row-btns">
        ${mute ? '' : '<button class="big-btn ghost" id="rpReplay">🔊 다시 듣기</button>'}
        <button class="big-btn ghost" id="rpSkip">${RP.exam ? '모르겠어요 →' : '다음 →'}</button>
        <button class="big-btn ghost" id="rpQuit">그만하기</button>
      </div>

    </div>`;
  roleView.querySelectorAll('[data-say]').forEach((b) => (b.onclick = () => speak(b.dataset.say)));
  // 질문을 다시 듣거나 다른 화면으로 가면 이전 재생의 뒷처리는 무시한다
  const run = RP, turn = RP.i;
  let playId = 0;
  const play = async () => {
    const id = ++playId;
    if (mute) await new Promise((r) => setTimeout(r, 2500)); // 소리 대신 읽을 시간
    else await speak(t.q[0], S.ttsRate, run.who);
    if (!pick && RP === run && run.i === turn && id === playId && run.exam && run.missed !== turn) answer(t, true);
  };
  if (!mute) $('#rpReplay').onclick = play;
  $('#rpQuit').onclick = () => { stopListen(); hush(); renderRoleHome(); };
  $('#rpSkip').onclick = () => { if (run.exam) run.log.push({ t, ok: false }); run.i++; renderTurn(); };
  if (pick) {
    let done = false;
    roleView.querySelectorAll('#rpOpts .q-opt').forEach((b) => (b.onclick = () => {
      if (done || RP !== run) return;
      done = true;
      const ok = t.ok.includes(opts[b.dataset.k]);
      b.classList.add(ok ? 'right' : 'wrongpick');
      roleView.querySelectorAll('#rpOpts .q-opt').forEach((x) => { if (t.ok.includes(opts[x.dataset.k])) x.classList.add('right'); });
      roleView.querySelector('.bubble.clerk').classList.remove('ear-only');
      roleView.querySelector('[data-ko]').classList.remove('hidden');
      feedbackFx(ok);
      $('#rpResult').innerHTML = ok ? '<span class="ok">✅ 정답!</span>' : '<span class="ng">초록색이 알맞은 대답이에요</span>';
      if (ok) return passTurn(t);
      run.log.push({ t, ok: false });
      $('#rpSkip').textContent = '계속 →';
      $('#rpSkip').onclick = () => { run.i++; renderTurn(); }; // 틀리면 답을 볼 시간을 준다
    }));
  } else $('#micBig').onclick = () => { playId++; answer(t, false); };
  setTimeout(() => { if (RP === run && run.i === turn && !playId) { if (!mute || (run.exam && !pick)) play(); } }, 350); // 점원이 먼저 말한다
}

// 한 질문 통과. 모의고사는 첫 시도에 맞힌 것만 점수로 친다
function passTurn(t) {
  const run = RP, turn = run.i, first = run.missed !== turn;
  if (first) { run.score++; addXp(run.exam ? 10 : 5); save(); renderTop(); }
  if (run.exam) run.log.push({ t, ok: first });
  setTimeout(() => { if (RP === run && run.i === turn) { run.i++; renderTurn(); } }, 1400);
}

// 음성 인식이 안 되는 환경: 소리 내어 말하고 스스로 채점
function selfCheck(t, why) {
  const run = RP, turn = run.i, out = $('#rpResult');
  $('#hintBox').classList.remove('hidden');
  roleView.querySelector('[data-ko]').classList.remove('hidden');
  out.innerHTML = `${esc(why)}<br>소리 내어 말한 뒤 아래 답과 비교해 보세요
    <div class="row-btns self-btns"><button class="big-btn ghost" id="selfNo">못 했어요</button><button class="big-btn got" id="selfYes">말했어요</button></div>`;
  const go = (ok) => () => {
    if (RP !== run || run.i !== turn) return;
    if (!ok) run.missed = turn;
    feedbackFx(ok);
    out.innerHTML = ok ? '<span class="ok">✅ 좋아요!</span>' : '<span class="ng">다음에 다시 만나요</span>';
    passTurn(t);
  };
  $('#selfNo').onclick = go(false); $('#selfYes').onclick = go(true);
}

let countT = null;
async function answer(t, timed) {
  const run = RP, turn = run.i, live = () => RP === run && run.i === turn;
  const mic = $('#micBig'), out = $('#rpResult'), cd = $('#countdown');
  if (mic.classList.contains('rec')) return stopListen();
  hush();
  mic.classList.add('rec'); out.textContent = '듣고 있어요…';
  let started = false, timedOut = false;
  clearInterval(countT); cd.textContent = '';
  const startCount = () => { // 마이크가 실제로 켜진 순간부터 3초
    if (!timed || !live()) return;
    let n = 3; cd.textContent = n;
    countT = setInterval(() => {
      if (started || !live()) { clearInterval(countT); cd.textContent = ''; return; }
      n--; cd.textContent = n > 0 ? n : '';
      if (n <= 0) { clearInterval(countT); timedOut = true; stopListen(); }
    }, 1000);
  };
  let heard = [], err = null;
  try { heard = await listen({ onText: (x) => { if (live()) out.textContent = x; }, onReady: startCount, onSpeechStart: () => { started = true; cd.textContent = ''; } }); }
  catch (e) { err = e; }
  if (!live()) return;
  clearInterval(countT); cd.textContent = '';
  mic.classList.remove('rec');
  if (err) return selfCheck(t, speechErr(err));

  if (!heard.length) {
    out.innerHTML = timedOut ? '<span class="ng">⏰ 3초 초과! 아래 답을 보고 🎤로 다시 말해 보세요</span>' : '<span class="ng">못 들었어요. 다시 눌러 말해 보세요</span>';
    if (timedOut) { run.missed = turn; feedbackFx(false); }
    if (run.exam) $('#hintBox').classList.remove('hidden');
    return;
  }
  const g = run.said = gradeSaid(heard, t.ok, run.saidOn === turn ? run.said : null);
  run.saidOn = turn;
  const pass = g.score >= PASS;
  logSaid(g.target[1], g, pass ? 1 : 0); save();
  if (pass) feedbackFx(true);
  $('#meArea').innerHTML = `<div class="bubble me"><div class="b-kana">${esc(g.heard)}</div>${pass ? '<div class="b-ko">통과</div>' : ''}</div>`;
  roleView.querySelector('[data-ko]').classList.remove('hidden');
  if (pass) {
    out.innerHTML = `<span class="ok">✅ 통과! (${esc(g.target[1])})</span>`;
    passTurn(t);
  } else {
    const first = run.missed !== turn;
    run.missed = turn;
    out.innerHTML = `${saidHtml(g)}<button class="chip" id="rpMine">🙆 맞게 말했어요</button>`;
    $('#rpMine').onclick = () => {
      if (!live()) return;
      if (first) run.missed = null; // 첫 시도를 폰이 잘못 들은 것이면 점수도 돌려준다
      rememberSaid(g.target[1], g.raw); logSaid(g.target[1], g, 2); save();
      feedbackFx(true);
      out.innerHTML = '<span class="ok">✅ 기억했어요. 다음엔 바로 통과돼요</span>';
      passTurn(t);
    };
    $('#hintBox').classList.remove('hidden');
  }
}

function renderRoleResult() {
  if (!RP.exam) {
    S.rpDone = Object.assign({}, S.rpDone, { [RP.id]: 1 }); save();
    roleView.innerHTML = `<div class="done-box" style="position:relative;flex:1"><div class="big">👏</div><h3>${RP.title} 끝!</h3><p>실전에서도 이대로만 하면 돼요.</p><button class="big-btn" id="rpBack">상황 목록으로</button></div>`;
    $('#rpBack').onclick = renderRoleHome;
    return;
  }
  const pct = Math.round((RP.score / RP.turns.length) * 100);
  if (pct >= 70) { markStudiedToday(); save(); renderTop(); }
  const missed = RP.log.filter((l) => !l.ok);
  roleView.innerHTML = `
    <div class="done-box" style="position:relative;flex:1">
      <div class="big">${pct >= 70 ? '🏆' : '💪'}</div>
      <h3>${RP.score} / ${RP.turns.length} 정답 (${pct}%)</h3>
      <p>${pct >= 70 ? '삿포로 점원 상대 가능! 오늘 학습으로 기록했어요.' : '70% 넘으면 오늘 학습으로 기록돼요.'}</p>
      ${missed.length ? `<p style="font-size:13px">틀린 질문: ${missed.map((m) => esc(m.t.q[2])).join(' · ')}</p>` : ''}
      ${missed.length ? `<button class="big-btn" id="rpMissed">🔁 틀린 ${missed.length}개만 다시</button>` : ''}
      <button class="big-btn ${missed.length ? 'ghost' : ''}" id="rpAgain">🎲 새 질문으로 또</button>
      <button class="big-btn ghost" id="rpBack">상황 목록으로</button>
    </div>`;
  if (missed.length) $('#rpMissed').onclick = () => startRole(null, missed.map((m) => m.t));
  $('#rpAgain').onclick = () => startRole(null);
  $('#rpBack').onclick = renderRoleHome;
}

/* ───────────── 치트키 사전 ───────────── */
const CATS = ['전체', '⭐ 즐겨찾기', '🚫 소스 빼기', '🧱 기본 문형', '점원 말', '기본', '식당', '메뉴판', '이동', '편의점', '쇼핑', '숙소', '긴급'];
let cheatCat = '전체';
function renderCheat() {
  renderTravelBox();
  $('#cheatCats').innerHTML = CATS.map((c) => `<button class="chip ${c === cheatCat ? 'on' : ''}" data-cat="${c}">${c}</button>`).join('');
  const q = $('#cheatSearch').value.trim();
  const nq = q ? norm(q) : '', kq = q.replace(/\s/g, '');
  const has = (s) => s.replace(/\s/g, '').includes(kq); // 띄어쓰기가 달라도 찾는다
  const seen = new Set();
  const items = Object.values(CARDS).filter((c) => {
    if (cheatCat === CATS[1] ? !S.fav.includes(c.id) : cheatCat !== '전체' && c.cat !== cheatCat) return false;
    if (seen.has(c.kana)) return false;
    if (q && !(has(c.mean) || has(c.pron) || norm(c.jp).includes(nq) || norm(c.kana).includes(nq))) return false;
    seen.add(c.kana);
    return true;
  });
  $('#cheatList').innerHTML = items.length ? items.map((c) => `
    <button class="cheat-item" data-id="${c.id}">
      <span class="ci-ko">${S.fav.includes(c.id) ? '⭐ ' : ''}${esc(c.mean)}</span>
      <span class="ci-kana">${esc(c.jp)}</span>
      <span class="ci-pron">${esc(c.pron)}</span>
    </button>`).join('') : `<p style="color:var(--muted);text-align:center">${cheatCat === CATS[1] && !q ? '문장을 열고 ☆를 누르면 여기에 모여요' : '검색 결과가 없어요'}</p>`;
}
$('#cheatCats').addEventListener('click', (e) => { const b = e.target.closest('[data-cat]'); if (b) { cheatCat = b.dataset.cat; renderCheat(); } });
$('#cheatSearch').addEventListener('input', renderCheat);
$('#cheatList').addEventListener('click', (e) => { const b = e.target.closest('[data-id]'); if (b) openShow(CARDS[b.dataset.id]); });

let showCard = null;
function openShow(c) {
  showCard = c;
  $('#showJp').textContent = c.jp;
  $('#showKana').textContent = c.jp !== c.kana ? c.kana : '';
  $('#showKo').textContent = `${c.pron} · ${c.mean}`;
  $('#showReply').innerHTML = c.reply ? `💬 대답: <b class="jp">${esc(c.reply[0])}</b><br>${esc(c.reply[1])} · ${esc(c.reply[2])}` : '';
  drawFav();
  $('#showOverlay').classList.remove('hidden');
}
function drawFav() {
  const on = S.fav.includes(showCard.id);
  $('#showFav').textContent = on ? '⭐ 즐겨찾기 빼기' : '☆ 즐겨찾기';
}
$('#showFav').onclick = () => {
  const id = showCard.id;
  S.fav = S.fav.includes(id) ? S.fav.filter((x) => x !== id) : [...S.fav, id];
  save(); drawFav(); renderCheat();
};
$('#showSpeak').onclick = () => showCard && speak(ttsText(showCard));
function closeShow() { hush(); $('#showOverlay').classList.add('hidden'); }
$('#showClose').onclick = closeShow;

/* ───────────── 탭 ───────────── */
function showView(name) {
  stopListen();
  hush();
  if (name !== 'role') RP = null; // 다른 탭에서 마이크가 켜지지 않게 롤플레잉을 끝낸다
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.dataset.view === name));
  document.querySelectorAll('.view').forEach((v) => v.classList.toggle('hidden', v.id !== `view-${name}`));
  renderTop();
  if (name === 'learn') renderLearn();
  if (name === 'test') renderTest();
  if (name === 'role') renderRoleHome();
  if (name === 'cheat') renderCheat();
}
document.querySelectorAll('.tab').forEach((t) => (t.onclick = () => showView(t.dataset.view)));

/* ───────────── 설정 ───────────── */
function applyTheme() {
  const dark = S.theme === 'dark' || (S.theme === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.querySelector('meta[name=theme-color]').content = dark ? '#0f172a' : '#f1f5f9';
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);

$('#hidePron').checked = S.hidePron;
$('#hidePron').onchange = (e) => {
  S.hidePron = e.target.checked; save();
  document.querySelectorAll('.c-pron').forEach((p) => p.classList.toggle('masked', S.hidePron));
  if (RP) renderTurn();
};

function openSettings() {
  $('#tripDate').value = S.tripDate;
  $('#returnDate').value = S.returnDate || addDays(S.tripDate, 6);
  $('#nameKo').value = S.nameKo || ''; $('#nameKana').value = S.nameKana || '';
  $('#travelMode').value = S.travelMode || 'auto';
  $('#ttsRate').value = S.ttsRate; $('#rateVal').textContent = `×${S.ttsRate}`;
  $('#theme').value = S.theme;
  $('#voiceMode').innerHTML = '<option value="mix">여러 사람 번갈아</option>' + (packs ? VOICES.packs.map((p, i) => `<option value="${i}">${p.ko}</option>`).join('') : '<option value="0">한 사람만</option>');
  $('#voiceMode').value = fixedWho() < 0 ? 'mix' : packs ? String(fixedWho()) : '0';
  $('#speakQ').checked = S.speakQ !== false;
  $('#autoPlay').checked = !!S.autoPlay;
  $('#recall').checked = S.recall !== false;
  $('#sound').checked = S.sound !== false;
  const notes = [];
  notes.push(SR ? '🎤 음성 인식 사용 가능' : '🎤 이 브라우저는 음성 인식 미지원 (안드로이드 크롬 권장)');
  notes.push('speechSynthesis' in window ? `🔊 일본어 음성: ${jaVoice ? jaVoice.name : '기본 음성'}${packs ? '' : ` · 목소리 ${people.length}명`}` : '🔊 음성 듣기 미지원');
  if (VOICES.packs.length) notes.push(packs ? `👥 사람 목소리 ${packs.length}명 (인터넷 없이도 나와요)` : `👥 사람 목소리는 ${onCell() ? '와이파이에 연결하면 받아요' : '받는 중이에요'}. 그동안은 폰 음성으로 나와요`);
  if (VOICES.packs.length) notes.push(`음성 제작: ${VOICES.packs.map((p) => `<span class="jp">VOICEVOX:${p.name}</span>`).join(', ')}`);
  if (!window.isSecureContext) notes.push('⚠️ HTTPS가 아니라 마이크가 막힐 수 있어요');
  $('#speechNote').innerHTML = notes.join('<br>');
  $('#settingsOverlay').classList.remove('hidden');
}
$('#settingsBtn').onclick = openSettings;
$('#ddayBtn').onclick = openSettings;
function closeSettings() {
  voiceDemo++; hush();
  $('#settingsOverlay').classList.add('hidden');
  S.tripSet = true; save(); // 설정을 열어 출국일을 한 번 봤으면 더 묻지 않는다
  const tab = document.querySelector('.tab.active').dataset.view;
  if (tab === 'learn' || tab === 'cheat') showView(tab); else renderTop(); // 날짜·이름 변경을 바로 반영
}
$('#settingsClose').onclick = closeSettings;
$('#settingsOverlay').onclick = (e) => { if (e.target.id === 'settingsOverlay') closeSettings(); };
$('#tripDate').onchange = (e) => { if (e.target.value) { S.tripDate = e.target.value; if (S.returnDate && S.returnDate < S.tripDate) S.returnDate = null; $('#returnDate').value = S.returnDate || addDays(S.tripDate, 6); save(); renderTop(); } };
$('#returnDate').onchange = (e) => { S.returnDate = e.target.value || null; save(); renderTop(); };
$('#nameKo').oninput = (e) => {
  S.nameKo = e.target.value.trim();
  S.nameKana = $('#nameKana').value = SURNAMES[S.nameKo[0]] || '';
  applyName(); save();
};
$('#nameKana').oninput = (e) => { S.nameKana = toKata(e.target.value.trim()); applyName(); save(); };
$('#travelMode').onchange = (e) => { S.travelMode = e.target.value; save(); renderTop(); };
$('#ttsRate').oninput = (e) => { S.ttsRate = Number(e.target.value); $('#rateVal').textContent = `×${S.ttsRate}`; save(); };
$('#voiceMode').onchange = (e) => { S.voiceMode = e.target.value; save(); };
let voiceDemo = 0;
$('#voiceTest').onclick = async () => {
  const id = ++voiceDemo;
  for (let i = 0; i < (fixedWho() >= 0 ? 1 : crowd()); i++) {
    if (id !== voiceDemo || $('#settingsOverlay').classList.contains('hidden')) return;
    await speak('いらっしゃいませ。何名様ですか', S.ttsRate, i);
  }
};
$('#theme').onchange = (e) => { S.theme = e.target.value; save(); applyTheme(); };
['speakQ', 'autoPlay', 'recall', 'sound'].forEach((k) => { $('#' + k).onchange = (e) => { S[k] = e.target.checked; if (k === 'speakQ') S.speakOffUntil = 0; save(); if (k === 'sound' && S.sound) feedbackFx(true); }; });
$('#resetBtn').onclick = () => {
  if (!confirm('진도·스트릭·오답 노트를 모두 지울까요? 되돌릴 수 없어요.')) return;
  const keep = { theme: S.theme, ttsRate: S.ttsRate, voiceMode: S.voiceMode, tripDate: S.tripDate, hidePron: S.hidePron, speakQ: S.speakQ, autoPlay: S.autoPlay, recall: S.recall, sound: S.sound, quiet: S.quiet, fav: S.fav };
  // 여행 준비로 넣어 둔 값은 진도가 아니므로 지우지 않는다
  ['tripSet', 'nameKo', 'nameKana', 'returnDate', 'travelMode', 'hotelName', 'hotelAddr', 'hotelTel', 'allergy', 'rate100'].forEach((k) => { if (S[k] != null) keep[k] = S[k]; });
  S = Object.assign(defaults(), keep); lastSwipe = null; srsInit(); save();
  $('#settingsOverlay').classList.add('hidden');
  showView('learn');
};

/* ───────────── 진도 백업 ───────────── */
$('#backupBtn').onclick = () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(S)], { type: 'application/json' }));
  a.download = `sapporo-jp-${todayStr()}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  toast('진도 파일을 저장했어요');
};
$('#restoreBtn').onclick = () => $('#restoreFile').click();
$('#restoreFile').onchange = async (e) => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  let d = null;
  try { d = JSON.parse(await f.text()); } catch {}
  const obj = (v) => v && typeof v === 'object' && !Array.isArray(v);
  if (!obj(d) || !obj(d.completed) || !obj(d.srs) || !Array.isArray(d.activeDays) || !Array.isArray(d.wrong)) return toast('이 앱의 진도 파일이 아니에요');
  if (!confirm(`지금 진도를 파일 내용으로 바꿀까요?\n파일: ${Object.keys(d.completed).length}일 완료 · ${d.xp || 0} XP`)) return;
  S = Object.assign(defaults(), d); S.session = null; save();
  location.reload();
};

/* ───────────── 뒤로 가기 ───────────── */
// 설치한 앱에서 뒤로 가기를 누르면 시험·카드가 통째로 꺼지던 것을, 맨 위 화면만 닫게 한다
let backArmed = false;
document.addEventListener('click', () => { if (!backArmed) { history.pushState({ guard: 1 }, ''); backArmed = true; } }, true);
window.addEventListener('popstate', () => {
  backArmed = false;
  const open = (id) => !$(id).classList.contains('hidden');
  if (open('#settingsOverlay')) return closeSettings();
  if (open('#toolOverlay')) return closeTool();
  if (open('#showOverlay')) return closeShow();
  if (Q) return closeQuiz();
  if (RP) { stopListen(); hush(); return renderRoleHome(); }
  const home = travelActive() ? 'cheat' : 'learn';
  if (document.querySelector('.tab.active').dataset.view !== home) return showView(home);
  toast('한 번 더 누르면 앱이 닫혀요');
});

/* ───────────── 시작 ───────────── */
// 어제 이전에 끝낸 날이 열려 있으면 다음 진도로 넘긴다
function rollDay() {
  const done = S.completed[S.selDay];
  if (S.selDay === 'wrong' || (done && done < todayStr())) { S.selDay = currentDay(); S.session = null; lastSwipe = null; }
}
applyTheme();
initQuiz();
restoreDraft();
const regraded = regradeOld();
if (regraded) { save(); toast(`발음 채점을 고쳤어요. 억울하게 틀렸던 말하기 ${regraded}개를 맞은 것으로 바꿨어요`); }
rollDay();
save();
$('#toolClose').onclick = closeTool;
$('#toolOverlay').onclick = (e) => { if (e.target.id === 'toolOverlay') closeTool(); };
showView(travelActive() ? 'cheat' : 'learn');
setTimeout(loadPacks, 1500); // 첫 화면을 먼저 띄우고 받는다

/* ───────────── 새 주소(집 NAS)로 이사 ───────────── */
// 진도는 주소의 # 뒤에 실어 폰 안에서만 넘긴다 (# 뒤는 서버로 전송되지 않는다)
const NEW_HOME = 'https://chunk.tail4db2d9.ts.net:10000/';
function moveUrl() {
  const bytes = new TextEncoder().encode(JSON.stringify(S));
  let bin = ''; bytes.forEach((x) => { bin += String.fromCharCode(x); });
  return `${NEW_HOME}#move=${btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}`;
}
function openMove() {
  openTool('📦 새 앱으로 이사', `
    <div class="tu-tips"><p>${S.movedAt ? '진도를 새 앱으로 보냈어요. 이제 새 앱을 쓰세요.' : '이제 기록이 집 NAS에 쌓이는 새 앱을 써요.'}</p>
    <p>${S.movedAt ? '아직 못 옮겼으면 다시 옮겨도 돼요.' : '버튼을 누르고 비밀번호를 넣으면 진도가 그대로 넘어가요. 그다음 새 앱을 홈 화면에 추가하세요.'}</p></div>
    ${S.movedAt ? '<button class="big-btn" id="mvOpen">새 앱 열기</button>' : ''}
    <button class="big-btn ${S.movedAt ? 'ghost' : ''}" id="mvGo">${S.movedAt ? '진도 다시 옮기기' : '진도 가지고 이사하기'}</button>`, () => {
    if ($('#mvOpen')) $('#mvOpen').onclick = () => { location.href = NEW_HOME; };
    $('#mvGo').onclick = () => { const u = moveUrl(); S.movedAt = todayStr(); save(); location.href = u; };
  });
}
// 새 앱이 켜져 있을 때만, 다른 것을 하고 있지 않으면 안내한다
fetch(NEW_HOME, { mode: 'no-cors', cache: 'no-store' }).then(() => {
  if (!Q && !RP && $('#toolOverlay').classList.contains('hidden') && $('#settingsOverlay').classList.contains('hidden')) openMove();
}).catch(() => {});
window.addEventListener('online', loadPacks);
if (navigator.connection && navigator.connection.addEventListener) navigator.connection.addEventListener('change', loadPacks);
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {}); // 저장 공간 부족 때 진도가 지워지지 않게 요청

let openedOn = todayStr();
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { hush(); stopListen(); keepDraft(); return; }
  if (openedOn === todayStr() || Q || RP) return;
  openedOn = todayStr(); // 켜 둔 채 날짜가 바뀐 경우
  rollDay(); save();
  showView(document.querySelector('.tab.active').dataset.view);
});

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  let touched = false;
  document.addEventListener('pointerdown', () => { touched = true; }, { once: true });
  navigator.serviceWorker.addEventListener('message', (e) => {
    if (e.data !== 'updated') return;
    if (touched) toast('새 버전을 받았어요. 다음에 열 때 적용돼요'); else location.reload();
  });
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' })
    .then(() => navigator.serviceWorker.ready)
    .then((reg) => reg.active.postMessage('refresh')).catch(() => {});
}
