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
  wrong: [],          // 오답 노트 카드 id
  session: null,      // { key, ids, queue, total }
  selDay: null,
  srs: {},            // 간격 반복 { id: {box, due, ok, ng} }
  xp: 0,
  xpByDay: {},
  speakQ: true,
  autoPlay: false,
  sound: true,
  speakOffUntil: 0,
});
let S;
try { S = Object.assign(defaults(), JSON.parse(localStorage.getItem(KEY) || '{}')); }
catch { S = defaults(); }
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
CHEAT_EXTRA.forEach((c, i) => {
  const id = `x-${i}`;
  CARDS[id] = { id, jp: c[0], kana: c[1], pron: c[2], mean: c[3], clerk: false, cat: c[4], extra: true };
});
const dayById = (n) => CURRICULUM.find((d) => d.day === n);
const shuffle = (a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

function deckIds(day) {
  const d = dayById(day);
  if (!d.review) return d.cards.map((_, i) => `${day}-${i}`);
  const pool = Object.values(CARDS).filter((c) => !c.extra && d.review.includes(c.week)).map((c) => c.id);
  const n = d.review.length > 1 ? 12 : 10;
  return shuffle(pool).slice(0, n);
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
function pickVoice() {
  const vs = speechSynthesis.getVoices().filter((v) => /^ja/i.test(v.lang));
  jaVoice = vs.find((v) => /google/i.test(v.name)) || vs[0] || null;
}
if ('speechSynthesis' in window) { pickVoice(); speechSynthesis.onvoiceschanged = pickVoice; }

function ttsText(c) { return /[A-Za-z/]/.test(c.jp) ? c.kana.replace(/\s+/g, '、') : c.jp; }
function speak(text, rate = S.ttsRate) {
  return new Promise((res) => {
    if (!('speechSynthesis' in window)) { toast('이 브라우저는 음성 듣기를 지원하지 않아요'); return res(); }
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'ja-JP'; u.rate = rate; if (jaVoice) u.voice = jaVoice;
    u.onend = u.onerror = () => res();
    speechSynthesis.speak(u);
  });
}

const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let rec = null;
function listen({ onSpeechStart } = {}) {
  return new Promise((res, rej) => {
    if (!SR) return rej(new Error('nosupport'));
    if (rec) try { rec.abort(); } catch {}
    rec = new SR();
    rec.lang = 'ja-JP'; rec.interimResults = false; rec.maxAlternatives = 5; rec.continuous = false;
    let got = null;
    rec.onspeechstart = () => onSpeechStart && onSpeechStart();
    rec.onresult = (e) => { got = Array.from(e.results[0]).map((a) => a.transcript); };
    rec.onerror = (e) => { if (e.error !== 'aborted' && e.error !== 'no-speech') rej(new Error(e.error)); };
    rec.onend = () => { rec = null; res(got || []); };
    rec.start();
  });
}
function stopListen() { if (rec) try { rec.stop(); } catch {} }

// 채점: 가타카나→히라가나, 숫자→한자, 기호·공백 제거 후 편집거리 유사도
const KANJI_NUM = '〇一二三四五六七八九';
function norm(s) {
  return s.normalize('NFKC')
    .replace(/[ァ-ヶ]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0x60))
    .replace(/[0-9]/g, (d) => KANJI_NUM[d])
    .replace(/[\s、。，．,.!?！？「」・/~〜-]/g, '')
    .toLowerCase();
}
function lev(a, b) {
  const m = a.length, n = b.length; if (!m) return n; if (!n) return m;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[n];
}
function similarity(a, b) { a = norm(a); b = norm(b); const L = Math.max(a.length, b.length) || 1; return 1 - lev(a, b) / L; }
// targets: [[jp, kana], ...]  heard: [문자열...]
function grade(heard, targets) {
  let best = { score: 0, heard: heard[0] || '', target: targets[0] };
  heard.forEach((h) => targets.forEach((t) => t.slice(0, 2).forEach((form) => {
    const s = similarity(h, form);
    if (s > best.score) best = { score: s, heard: h, target: t };
  })));
  return best;
}
const PASS = 0.8;
function speechErr(e) {
  if (e.message === 'nosupport') return '이 브라우저는 음성 인식을 지원하지 않아요 (안드로이드 크롬 권장)';
  if (e.message === 'not-allowed') return '마이크 권한이 꺼져 있어요. 주소창 자물쇠에서 허용해 주세요';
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
  document.querySelector('.dday-label').textContent = trip ? '✈️ 삿포로' : '삿포로까지';
  $('#streak').textContent = `🔥 ${streakCount()}일`;
  const xp = todayXp();
  $('#xpChip').textContent = xp >= DAILY_GOAL ? `🎯 ${xp}` : `⚡ ${xp}/${DAILY_GOAL}`;
  $('#xpChip').classList.toggle('goal', xp >= DAILY_GOAL);
  const s = S.session;
  const total = s ? s.total : 0, done = s ? s.total - s.queue.length : 0;
  $('#progressFill').style.width = total ? `${(done / total) * 100}%` : (S.completed[S.selDay] ? '100%' : '0');
  $('#progressText').textContent = total ? `${done}/${total}` : (S.completed[S.selDay] ? '완료' : '');
}

/* ───────────── 오늘의 학습 ───────────── */
function sessionKey(day) { return day === 'wrong' ? 'wrong' : `day-${day}`; }
function ensureSession(day) {
  const key = sessionKey(day);
  if (S.session && S.session.key === key) return;
  const ids = day === 'wrong' ? shuffle(S.wrong) : deckIds(day);
  S.session = { key, ids: ids.slice(), queue: ids, total: ids.length };
  save();
}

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

function renderLearn() {
  if (S.selDay == null) S.selDay = currentDay();
  const isWrong = S.selDay === 'wrong';
  const d = isWrong ? null : dayById(S.selDay);
  const w = d ? WEEK_INFO[d.week] : null;
  $('#weekHead').innerHTML = d ? `<b>${d.week}주차 · ${w.name}</b><span class="wk-goal">${w.goal}</span>` : '<b>📒 오답 노트</b> — 왼쪽으로 넘긴 카드 모음';
  $('#deckTitle').textContent = d ? `Day ${d.day} · ${d.title}` : '오답 노트 복습';
  $('#wrongBtn').textContent = `📒 ${S.wrong.length}`;
  $('#wrongBtn').classList.toggle('on', isWrong);
  $('#dueBtn').textContent = `🔁 ${dueIds().length}`;
  renderDayStrip();

  if (isWrong && !S.wrong.length) { S.session = null; renderEmpty('오답 노트가 비어 있어요', '카드를 왼쪽으로 넘기면 여기에 모여요.'); return; }
  ensureSession(S.selDay);
  const s = S.session;
  $('#deckSub').textContent = d && d.review ? `랜덤 ${s.total}장 · 카드 →암기 / ←다시` : `${s.total}장 · 오른쪽=암기, 왼쪽=다시 보기`;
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

function cardHTML(c, idx, total) {
  const pronMasked = S.hidePron;
  return `
    <div class="card-top">
      <span class="role ${c.clerk ? 'c' : ''}">${c.clerk ? '👂 점원이 하는 말' : '🗣️ 내가 하는 말'}</span>
      <span class="card-num">${idx}/${total}</span>
    </div>
    <div class="card-body">
      ${c.jp !== c.kana ? `<div class="c-jp">${esc(c.jp)}</div>` : ''}
      <div class="c-kana ${c.kana.length > 15 ? 'xlong' : c.kana.length > 10 ? 'long' : ''}">${esc(c.kana)}</div>
      <div class="c-pron ${pronMasked ? 'masked' : ''}">${esc(c.pron)}</div>
      <div class="c-mean">${esc(c.mean)}</div>
    </div>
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
  const done = s.total - s.queue.length;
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
  bindCard(el, c);
  if (S.autoPlay) setTimeout(() => speak(ttsText(c)), 150);
}

function bindCard(el, c) {
  const res = el.querySelector('.result');
  el.querySelector('.c-pron').addEventListener('click', (e) => e.currentTarget.classList.remove('masked'));
  el.querySelector('[data-act=play]').onclick = () => speak(ttsText(c));
  el.querySelector('[data-act=slow]').onclick = () => speak(ttsText(c), Math.max(0.5, S.ttsRate - 0.3));
  const mic = el.querySelector('[data-act=mic]');
  mic.onclick = async () => {
    if (mic.classList.contains('rec')) return stopListen();
    speechSynthesis.cancel();
    mic.classList.add('rec'); res.innerHTML = '듣고 있어요… 말해 보세요';
    try {
      const heard = await listen();
      if (!heard.length) { res.innerHTML = '<span class="ng">못 들었어요. 다시 눌러 말해 보세요</span>'; return; }
      const g = grade(heard, [[c.jp, c.kana]]);
      const pct = Math.round(g.score * 100);
      res.innerHTML = `인식: <span class="heard">${esc(g.heard)}</span><br>` +
        (g.score >= PASS ? `<span class="ok">✅ ${pct}% 통과!</span>` : `<span class="ng">${pct}% — 80% 넘으면 통과</span>`);
    } catch (e) { res.innerHTML = `<span class="ng">${esc(speechErr(e))}</span>`; }
    finally { mic.classList.remove('rec'); }
  };

  // 스와이프
  let x0 = null, y0 = 0, dx = 0, dragging = false;
  const stampGot = el.querySelector('.stamp.got'), stampAgain = el.querySelector('.stamp.again');
  el.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button, .c-pron')) return;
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
  el.addEventListener('pointerup', end);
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
    const q = S.session.queue;
    q.shift();
    srsSeen(id);
    if (got) {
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
  const d = dayById(day);
  const ids = (S.session && S.session.key === sessionKey(day) && S.session.ids) || deckIds(day);
  const pickExtra = () => shuffle(dueIds().filter((id) => !ids.includes(id))).slice(0, 4);
  // Day 5(가격) 이후로는 매일 금액 듣기 2문제를 섞는다
  const prices = () => (day >= 5 ? priceItems(day >= 12 ? 'mid' : 'easy', 2) : []);
  startQuiz({
    title: `Day ${day} 시험`,
    ids, perCard: d.review ? 1 : 2, extra: pickExtra(), extraItems: prices(),
    regen: () => ({ extra: pickExtra(), extraItems: prices() }),
    onFinish: () => { if (!S.completed[day]) S.completed[day] = todayStr(); save(); },
  });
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
        ${S.wrong.length ? '<button class="big-btn" id="wrongQuizBtn">😵 오답 테스트</button>' : ''}
        <button class="big-btn ghost" id="redoBtn">🃏 카드 다시 보기</button>
      </div>`;
    const wb = $('#wrongQuizBtn');
    if (wb) wb.onclick = () => startQuiz({ title: '오답 테스트', mode: 'wrong', ids: shuffle(S.wrong).slice(0, 15), regen: () => ({ ids: shuffle(S.wrong).slice(0, 15) }) });
    $('#redoBtn').onclick = () => { S.session = null; save(); renderLearn(); };
    return;
  }
  const day = S.selDay;
  const passed = !!S.completed[day];
  const next = currentDay();
  const allDone = CURRICULUM.every((d) => S.completed[d.day]);
  $('#stack').innerHTML = passed ? `
    <div class="done-box">
      <div class="big">${allDone ? '✈️' : '🎉'}</div>
      <h3>Day ${day} 완료!</h3>
      <p>🔥 연속 ${streakCount()}일 · 오늘 ${todayXp()} XP<br>${allDone ? '28일 과정 끝! 테스트 탭과 3초 모의고사로 유지하세요.' : `다음은 Day ${next} · ${dayById(next).title}`}</p>
      ${!allDone && next !== day ? `<button class="big-btn" id="nextDayBtn">Day ${next} 하기</button>` : ''}
      <div class="row-btns"><button class="big-btn ghost" id="quizAgainBtn">📝 시험 다시</button><button class="big-btn ghost" id="redoBtn">🃏 카드 다시</button></div>
    </div>` : `
    <div class="done-box">
      <div class="big">📝</div>
      <h3>카드 끝! 이제 시험</h3>
      <p>뜻 고르기 · 듣기 · 읽기 · 문장 조립 · 말하기가<br>랜덤으로 나와요. 틀린 문제는 끝에 다시 나옵니다.<br>시험을 끝내야 Day ${day} 완료!</p>
      <button class="big-btn" id="quizBtn">Day ${day} 시험 보기</button>
      <button class="big-btn ghost" id="redoBtn">카드 다시 보기</button>
    </div>`;
  const nb = $('#nextDayBtn');
  if (nb) nb.onclick = () => selectDay(next);
  const qb = $('#quizBtn') || $('#quizAgainBtn');
  if (qb) qb.onclick = () => startDayQuiz(day);
  $('#redoBtn').onclick = () => { S.session = null; save(); renderLearn(); };
}

function selectDay(day) {
  stopListen();
  if (S.selDay !== day) S.session = null;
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
  const pick = () => shuffle(dueIds()).slice(0, 15);
  if (!dueIds().length) return toast('오늘 복습할 문장이 없어요. 테스트 탭에서 랜덤 테스트!');
  startQuiz({ title: '복습 테스트', ids: pick(), regen: () => ({ ids: pick() }) });
};
$('#againBtn').onclick = () => swipe(false);
$('#gotBtn').onclick = () => swipe(true);

/* ───────────── 실전 롤플레잉 ───────────── */
const roleView = $('#view-role');
let RP = null; // { scene, turns, i, exam, score, log }

function renderRoleHome() {
  RP = null;
  roleView.innerHTML = `
    <button class="exam-btn" id="examBtn">
      <b>🎯 3초 음성 모의고사</b>
      <small>점원 질문 10개 랜덤 · 듣고 3초 안에 말하기 시작</small>
    </button>
    <div class="sec-title">상황별 연습 (힌트 보면서 천천히)</div>
    <div class="scene-grid">
      ${ROLEPLAY.map((s) => `
        <button class="scene" data-scene="${s.id}">
          <span class="ico">${s.icon}</span><b>${s.name}</b><small>질문 ${s.turns.length}개</small>
        </button>`).join('')}
    </div>`;
  $('#examBtn').onclick = () => startRole(null);
  roleView.querySelectorAll('[data-scene]').forEach((b) => (b.onclick = () => startRole(b.dataset.scene)));
}

function startRole(sceneId) {
  if (sceneId) {
    const sc = ROLEPLAY.find((s) => s.id === sceneId);
    RP = { title: `${sc.icon} ${sc.name}`, turns: sc.turns, i: 0, exam: false, score: 0, log: [] };
  } else {
    const all = ROLEPLAY.flatMap((s) => s.turns);
    RP = { title: '🎯 3초 모의고사', turns: shuffle(all).slice(0, 10), i: 0, exam: true, score: 0, log: [] };
  }
  renderTurn();
}

function bubbleClerk(t, showKo) {
  return `<div class="bubble clerk"><div class="who">점원</div>
    <div class="b-kana">${esc(t.q[1])}</div>
    ${t.q[0] !== t.q[1] ? `<div class="b-jp">${esc(t.q[0])}</div>` : ''}
    <div class="b-ko ${showKo ? '' : 'hidden'}" data-ko>${esc(t.q[2])}</div></div>`;
}

function renderTurn() {
  stopListen();
  if (RP.i >= RP.turns.length) return renderRoleResult();
  const t = RP.turns[RP.i];
  roleView.innerHTML = `
    <div class="chat">
      <div class="chat-head"><b>${RP.title}</b><span class="card-num">${RP.i + 1}/${RP.turns.length}${RP.exam ? ` · 정답 ${RP.score}` : ''}</span></div>
      ${bubbleClerk(t, !RP.exam)}
      <div id="meArea"></div>
      <div class="countdown" id="countdown"></div>
      <button class="mic-big" id="micBig" aria-label="말하기">🎤</button>
      <div class="result" id="rpResult">${RP.exam ? '점원 질문이 끝나면 3초 안에 말하기 시작!' : '🎤 눌러서 대답해 보세요'}</div>
      <div class="hint-box ${RP.exam ? 'hidden' : ''}" id="hintBox">
        <div class="sec-title" style="margin:0">이렇게 대답할 수 있어요</div>
        ${t.ok.map((o) => `<div class="h-item"><div><div class="h-kana">${esc(o[1])}</div><div class="h-pron">${S.hidePron ? '' : esc(o[2])}</div></div><button class="chip" data-say="${esc(o[0])}">🔊</button></div>`).join('')}
      </div>
      <div class="row-btns">
        <button class="big-btn ghost" id="rpReplay">🔊 다시 듣기</button>
        <button class="big-btn ghost" id="rpSkip">${RP.exam ? '모르겠어요 →' : '다음 →'}</button>
      </div>
      <button class="big-btn ghost" id="rpQuit">그만하기</button>
    </div>`;
  roleView.querySelectorAll('[data-say]').forEach((b) => (b.onclick = () => speak(b.dataset.say)));
  $('#rpReplay').onclick = () => speak(t.q[0]);
  $('#rpQuit').onclick = renderRoleHome;
  $('#rpSkip').onclick = () => { if (RP.exam) RP.log.push({ t, ok: false }); RP.i++; renderTurn(); };
  $('#micBig').onclick = () => answer(t, false);

  // 점원이 먼저 말한다
  const turnIdx = RP.i;
  setTimeout(async () => {
    await speak(t.q[0]);
    if (RP && RP.exam && RP.i === turnIdx && document.body.contains($('#micBig'))) answer(t, true);
  }, 350);
}

let countT = null;
async function answer(t, timed) {
  const mic = $('#micBig'), out = $('#rpResult'), cd = $('#countdown');
  if (mic.classList.contains('rec')) return stopListen();
  speechSynthesis.cancel();
  mic.classList.add('rec'); out.textContent = '듣고 있어요…';
  let started = false, timedOut = false;
  clearInterval(countT); cd.textContent = '';
  if (timed) {
    let n = 3; cd.textContent = n;
    countT = setInterval(() => {
      if (started) { clearInterval(countT); cd.textContent = ''; return; }
      n--; cd.textContent = n > 0 ? n : '';
      if (n <= 0) { clearInterval(countT); timedOut = true; stopListen(); }
    }, 1000);
  }
  let heard = [];
  try { heard = await listen({ onSpeechStart: () => { started = true; cd.textContent = ''; } }); }
  catch (e) { out.innerHTML = `<span class="ng">${esc(speechErr(e))}</span>`; mic.classList.remove('rec'); clearInterval(countT); return; }
  clearInterval(countT); cd.textContent = '';
  mic.classList.remove('rec');

  if (!heard.length) {
    out.innerHTML = timedOut ? '<span class="ng">⏰ 3초 초과! 다시 듣고 도전하거나 넘어가세요</span>' : '<span class="ng">못 들었어요. 다시 눌러 말해 보세요</span>';
    if (RP.exam) $('#hintBox').classList.remove('hidden');
    return;
  }
  const g = grade(heard, t.ok);
  const pass = g.score >= PASS;
  $('#meArea').innerHTML = `<div class="bubble me"><div class="b-kana">${esc(g.heard)}</div><div class="b-ko">${Math.round(g.score * 100)}% ${pass ? '통과' : ''}</div></div>`;
  roleView.querySelector('[data-ko]').classList.remove('hidden');
  if (pass) {
    out.innerHTML = `<span class="ok">✅ 통과! (${esc(g.target[1])})</span>`;
    if (RP.exam) { RP.score++; RP.log.push({ t, ok: true }); }
    setTimeout(() => { if (RP) { RP.i++; renderTurn(); } }, 1400);
  } else {
    out.innerHTML = `<span class="ng">${Math.round(g.score * 100)}% — 가장 가까운 답: ${esc(g.target[1])}</span>`;
    $('#hintBox').classList.remove('hidden');
  }
}

function renderRoleResult() {
  if (!RP.exam) {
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
      <button class="big-btn" id="rpAgain">한 번 더</button>
      <button class="big-btn ghost" id="rpBack">상황 목록으로</button>
    </div>`;
  $('#rpAgain').onclick = () => startRole(null);
  $('#rpBack').onclick = renderRoleHome;
}

/* ───────────── 치트키 사전 ───────────── */
const CATS = ['전체', '기본', '식당', '메뉴판', '이동', '편의점', '쇼핑', '숙소', '긴급'];
let cheatCat = '전체';
function renderCheat() {
  renderTravelBox();
  $('#cheatCats').innerHTML = CATS.map((c) => `<button class="chip ${c === cheatCat ? 'on' : ''}" data-cat="${c}">${c}</button>`).join('');
  const q = $('#cheatSearch').value.trim();
  const nq = q ? norm(q) : '';
  const seen = new Set();
  const items = Object.values(CARDS).filter((c) => {
    if (cheatCat !== '전체' && c.cat !== cheatCat) return false;
    if (seen.has(c.kana)) return false;
    if (q && !(c.mean.includes(q) || c.pron.includes(q) || norm(c.jp).includes(nq) || norm(c.kana).includes(nq))) return false;
    seen.add(c.kana);
    return true;
  });
  $('#cheatList').innerHTML = items.length ? items.map((c) => `
    <button class="cheat-item" data-id="${c.id}">
      <span class="ci-ko">${esc(c.mean)}</span>
      <span class="ci-kana">${esc(c.jp)}</span>
      <span class="ci-pron">${esc(c.pron)}</span>
    </button>`).join('') : '<p style="color:var(--muted);text-align:center">검색 결과가 없어요</p>';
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
  $('#showOverlay').classList.remove('hidden');
}
$('#showSpeak').onclick = () => showCard && speak(ttsText(showCard));
$('#showClose').onclick = () => { speechSynthesis.cancel(); $('#showOverlay').classList.add('hidden'); };

/* ───────────── 탭 ───────────── */
function showView(name) {
  stopListen();
  if ('speechSynthesis' in window) speechSynthesis.cancel();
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
  $('#travelMode').value = S.travelMode || 'auto';
  $('#ttsRate').value = S.ttsRate; $('#rateVal').textContent = `×${S.ttsRate}`;
  $('#theme').value = S.theme;
  $('#speakQ').checked = S.speakQ !== false;
  $('#autoPlay').checked = !!S.autoPlay;
  $('#sound').checked = S.sound !== false;
  const notes = [];
  notes.push(SR ? '🎤 음성 인식 사용 가능' : '🎤 이 브라우저는 음성 인식 미지원 (안드로이드 크롬 권장)');
  notes.push('speechSynthesis' in window ? `🔊 일본어 음성: ${jaVoice ? jaVoice.name : '기본 음성'}` : '🔊 음성 듣기 미지원');
  if (!window.isSecureContext) notes.push('⚠️ HTTPS가 아니라 마이크가 막힐 수 있어요');
  $('#speechNote').innerHTML = notes.join('<br>');
  $('#settingsOverlay').classList.remove('hidden');
}
$('#settingsBtn').onclick = openSettings;
$('#ddayBtn').onclick = openSettings;
$('#settingsClose').onclick = () => $('#settingsOverlay').classList.add('hidden');
$('#settingsOverlay').onclick = (e) => { if (e.target.id === 'settingsOverlay') e.target.classList.add('hidden'); };
$('#tripDate').onchange = (e) => { if (e.target.value) { S.tripDate = e.target.value; save(); renderTop(); } };
$('#returnDate').onchange = (e) => { S.returnDate = e.target.value || null; save(); renderTop(); };
$('#travelMode').onchange = (e) => { S.travelMode = e.target.value; save(); renderTop(); };
$('#ttsRate').oninput = (e) => { S.ttsRate = Number(e.target.value); $('#rateVal').textContent = `×${S.ttsRate}`; save(); };
$('#theme').onchange = (e) => { S.theme = e.target.value; save(); applyTheme(); };
['speakQ', 'autoPlay', 'sound'].forEach((k) => { $('#' + k).onchange = (e) => { S[k] = e.target.checked; if (k === 'speakQ') S.speakOffUntil = 0; save(); }; });
$('#resetBtn').onclick = () => {
  if (!confirm('진도·스트릭·오답 노트를 모두 지울까요? 되돌릴 수 없어요.')) return;
  const keep = { theme: S.theme, ttsRate: S.ttsRate, tripDate: S.tripDate, hidePron: S.hidePron, speakQ: S.speakQ, autoPlay: S.autoPlay, sound: S.sound };
  S = Object.assign(defaults(), keep); save();
  $('#settingsOverlay').classList.add('hidden');
  showView('learn');
};

/* ───────────── 시작 ───────────── */
applyTheme();
initQuiz();
save();
$('#toolClose').onclick = closeTool;
$('#toolOverlay').onclick = (e) => { if (e.target.id === 'toolOverlay') closeTool(); };
showView(travelActive() ? 'cheat' : 'learn');
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(() => {});
}
