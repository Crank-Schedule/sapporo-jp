'use strict';
// 글자 트레이너 · 메뉴판 · 금액 듣기 · 여행 모드 도구
// quiz.js 다음, app.js 앞에 로드된다. 함수만 정의하고 실행은 app.js에서.

const APP_CACHE = 'sapporo-jp-v7'; // sw.js의 CACHE와 같게 유지
const APP_FILES = ['./', 'index.html', 'styles.css', 'data.js', 'voices.js', 'yomi.js', 'speech.js', 'quiz.js', 'tools.js', 'app.js', 'manifest.webmanifest'];

/* ───────────── 공용 도구 화면 ───────────── */
function openTool(title, html, bind) {
  $('#toolTitle').textContent = title;
  $('#toolBody').innerHTML = html;
  $('#toolOverlay').classList.remove('hidden');
  $('#toolBody').scrollTop = 0;
  if (bind) bind($('#toolBody'));
}
function closeTool() {
  hfStop();
  hush();
  $('#toolOverlay').classList.add('hidden');
}

/* ───────────── 흘려듣기 ───────────── */
// 손 안 대고 계속 듣기: 일본어 두 번 → 한국어 뜻 (또는 뜻 먼저 듣고 떠올리기)
let HF = null; // { ids, i, tok, playing, order, lock, pool }
const nap = (ms) => new Promise((r) => setTimeout(r, ms));
function hfPool() {
  const learned = learnedIds();
  if (learned.length < 4) return deckIds(currentDay()).filter((id) => CARDS[id]);
  const due = dueTop(40);
  const rest = learned.filter((id) => !due.includes(id)).sort((a, b) => S.srs[a].box - S.srs[b].box || Math.random() - 0.5);
  return shuffle([...due, ...rest].slice(0, 40));
}
function speakKo(text) {
  return new Promise((res) => {
    if (!('speechSynthesis' in window)) return setTimeout(res, 1500);
    speechSynthesis.cancel();
    const u = lastUtter = new SpeechSynthesisUtterance(text.replace(/\s*\/\s*/g, ', ')); // '저기요 / 죄송합니다'의 빗금을 읽지 않게
    const ko = speechSynthesis.getVoices().find((v) => /^ko/i.test(v.lang));
    u.lang = 'ko-KR'; u.rate = 1; if (ko) u.voice = ko;
    const t = setTimeout(res, 2500 + text.length * 300);
    u.onend = u.onerror = () => { clearTimeout(t); res(); };
    speechSynthesis.speak(u);
  });
}
function hfLock(on) {
  if (!HF) return;
  if (on && !HF.lock && navigator.wakeLock) navigator.wakeLock.request('screen').then((l) => { if (HF && HF.playing) HF.lock = l; else l.release(); }).catch(() => {});
  if (!on && HF.lock) { HF.lock.release().catch(() => {}); HF.lock = null; }
}
function hfDraw(stage) {
  const box = $('#hfCard');
  if (!HF || !box) return;
  const c = CARDS[HF.ids[HF.i]];
  const hideJp = HF.order === 'ko' && stage === 'think';
  box.innerHTML = `
    <div class="hf-no">${HF.i + 1} / ${HF.ids.length}${c.clerk ? ' · 점원 말' : ''}</div>
    <div class="hf-jp jp">${hideJp ? '<span class="hf-q">일본어로 뭐라고 할까요?</span>' : patHl(c, c.jp)}</div>
    ${hideJp ? '' : `<div class="hf-kana jp">${patHl(c, c.kana)}</div>${S.hidePron ? '' : `<div class="hf-pron">${esc(c.pron)}</div>`}`}
    <div class="hf-mean">${esc(qm(c))}</div>`;
  $('#hfPlay').textContent = HF.playing ? '⏸ 잠깐 멈춤' : '▶️ 계속 듣기';
}
async function hfLoop(tok) {
  const alive = () => HF && HF.tok === tok;
  while (alive()) {
    const c = CARDS[HF.ids[HF.i]];
    const jp = (n) => speak(ttsText(c), rateOf(c), n === 2 ? someone() : undefined);
    if (HF.order === 'ko') {
      hfDraw('think'); await speakKo(qm(c)); if (!alive()) return;
      await nap(2500); if (!alive()) return; // 떠올릴 시간
      hfDraw(); await jp(1); if (!alive()) return;
      await nap(800); if (!alive()) return;
      await jp(2);
    } else {
      hfDraw(); await jp(1); if (!alive()) return;
      await nap(800); if (!alive()) return;
      await jp(2); if (!alive()) return;
      await nap(500); if (!alive()) return;
      await speakKo(qm(c));
    }
    if (!alive()) return;
    await nap(1500); if (!alive()) return;
    if (++HF.i >= HF.ids.length) { HF.ids = HF.pool(); HF.i = 0; }
  }
}
function hfPlay() {
  if (!HF) return;
  HF.playing = true; hfLock(true);
  hfLoop(++HF.tok);
}
function hfPause() {
  if (!HF) return;
  HF.playing = false; HF.tok++; hush(); hfLock(false); hfDraw();
}
function hfStop() { if (HF) { HF.tok++; hfLock(false); HF = null; } }
function hfJump(d) {
  if (!HF) return;
  HF.i = (HF.i + d + HF.ids.length) % HF.ids.length;
  HF.tok++; hush();
  if (HF.playing) hfLoop(++HF.tok); else hfDraw();
}
function openHandsFree(pats) {
  hfStop();
  const pool = pats === true ? patPool : hfPool, ids = pool();
  if (!ids.length) return toast('아직 들을 문장이 없어요');
  HF = { ids, i: 0, tok: 0, playing: false, pool, order: S.hfOrder === 'ko' ? 'ko' : 'jp', lock: null };
  openTool(pats === true ? '🎧 문형 흘려듣기' : '🎧 흘려듣기', `
    <p class="tr-desc">${pats === true ? '기본 문형 예문을' : learnedIds().length >= 4 ? '배운 문장을 복습할 때가 된 것부터' : '오늘 배울 문장을'} 계속 들려줘요. 걷거나 쉬면서 귀로만 따라 해 보세요. 화면은 켜 둔 채로 두세요.</p>
    <div class="tr-chips">
      <button class="chip" data-o="jp">일본어 두 번 → 뜻</button>
      <button class="chip" data-o="ko">뜻 먼저 → 떠올리기</button>
    </div>
    <div class="hf-card" id="hfCard"></div>
    <div class="hf-ctrl">
      <button class="big-btn ghost" id="hfPrev" aria-label="이전">⏮</button>
      <button class="big-btn" id="hfPlay"></button>
      <button class="big-btn ghost" id="hfNext" aria-label="다음">⏭</button>
    </div>`, (body) => {
    const chips = () => body.querySelectorAll('[data-o]').forEach((b) => b.classList.toggle('on', b.dataset.o === HF.order));
    body.querySelectorAll('[data-o]').forEach((b) => (b.onclick = () => {
      if (!HF) return;
      HF.order = S.hfOrder = b.dataset.o; save(); chips(); hfJump(0);
    }));
    $('#hfPlay').onclick = () => (HF.playing ? hfPause() : hfPlay());
    $('#hfPrev').onclick = () => hfJump(-1);
    $('#hfNext').onclick = () => hfJump(1);
    chips(); hfDraw(); hfPlay();
  });
}
document.addEventListener('visibilitychange', () => { if (document.hidden && HF && HF.playing) hfPause(); });

/* ───────────── 글자 트레이너 ───────────── */
const kanaMastered = (id) => { const r = (S.kana || {})[id]; return !!r && r.ok >= 2 && r.ok > r.ng * 2; };
const kanaWeak = (id) => { const r = (S.kana || {})[id]; return !!r && r.ng > 0 && r.ng * 2 >= r.ok; };
function kanaPool() {
  const script = S.kanaScript || 'h', set = S.kanaSet || 'basic';
  return Object.values(kanaCards()).filter((c) => c.script === script && (set === 'all' || c.set === set));
}

function renderTrainer(box) {
  const script = S.kanaScript || 'h', set = S.kanaSet || 'basic';
  const pool = kanaPool(), done = pool.filter((c) => kanaMastered(c.id)).length;
  const menuIds = Object.keys(CARDS).filter((id) => CARDS[id].menu);
  const menuLearned = menuIds.filter((id) => S.srs[id] && S.srs[id].box >= 2).length;
  const lv = S.priceLevel || 'easy';
  const clerkIds = Object.keys(CARDS).filter((id) => CARDS[id].clerk), clerkDone = clerkIds.filter((id) => S.srs[id] && S.srs[id].box >= 2).length;
  box.innerHTML = `
    <div class="sec-title">✍️ 점원 말 · 글자 · 메뉴판 · 금액</div>
    <div class="trainer">
      <div class="tr-card">
        <div class="tr-head"><b>점원 말 알아듣기</b></div>
        <p class="tr-desc">만석·현금만·포장 여부처럼 가게와 역에서 듣는 말 ${clerkIds.length}개. 대답도 같이 알려 줘요</p>
        <div class="tr-meter"><div class="mini-bar"><i style="width:${(clerkDone / clerkIds.length) * 100}%"></i></div><span>익힌 말 ${clerkDone}/${clerkIds.length}</span></div>
        <div class="row-btns"><button class="big-btn ghost" id="clerkListBtn">📋 목록</button><button class="big-btn" id="clerkQuizBtn">${noListen() ? '✏️' : '👂'} 10문제</button></div>
      </div>
      <div class="tr-card">
        <div class="tr-head"><b>글자 트레이너</b>
          <div class="seg">${[['h', 'ひらがな'], ['k', 'カタカナ']].map(([k, t]) => `<button class="${script === k ? 'on' : ''}" data-script="${k}">${t}</button>`).join('')}</div>
        </div>
        <div class="tr-chips">${[...Object.entries(KANA_SETS).map(([k, d]) => [k, d.name]), ['all', '전체']].map(([k, t]) => `<button class="chip ${set === k ? 'on' : ''}" data-set="${k}">${t}</button>`).join('')}</div>
        <div class="tr-meter"><div class="mini-bar"><i style="width:${pool.length ? (done / pool.length) * 100 : 0}%"></i></div><span>익힌 글자 ${done}/${pool.length}</span></div>
        <div class="row-btns"><button class="big-btn ghost" id="kanaChartBtn">📋 글자표</button><button class="big-btn" id="kanaQuizBtn">✏️ 15문제</button></div>
      </div>
      <div class="tr-card">
        <div class="tr-head"><b>메뉴판 · 간판 읽기</b></div>
        <p class="tr-desc">라멘집 · 이자카야 · 역 간판에 실제로 쓰이는 단어 ${menuIds.length}개</p>
        <div class="tr-meter"><div class="mini-bar"><i style="width:${(menuLearned / menuIds.length) * 100}%"></i></div><span>익힌 단어 ${menuLearned}/${menuIds.length}</span></div>
        <div class="row-btns"><button class="big-btn ghost" id="menuListBtn">📋 단어 보기</button><button class="big-btn" id="menuQuizBtn">✏️ 10문제</button></div>
      </div>
      <div class="tr-card">
        <div class="tr-head"><b>${noListen() ? '금액 · 시간 읽기' : '금액 · 시간 듣기'}</b><button class="chip" id="numGuideBtn">📋 읽는 법</button></div>
        <p class="tr-desc">${noListen() ? '히라가나로 적힌 금액과 시간을 읽고 맞히기' : '계산대에서 듣는 금액, 열차·조식·체크아웃 시간 알아듣기'}</p>
        <div class="tr-chips">${Object.entries(PRICE_LEVELS).map(([k, d]) => `<button class="chip ${lv === k ? 'on' : ''}" data-lv="${k}">${d.name}</button>`).join('')}</div>
        <div class="row-btns"><button class="big-btn" id="timeQuizBtn">🕐 시간 10문제</button><button class="big-btn" id="priceQuizBtn">💴 금액 10문제</button></div>
      </div>
    </div>`;
  box.querySelector('#clerkQuizBtn').onclick = startClerkQuiz;
  box.querySelector('#clerkListBtn').onclick = () => { cheatCat = '점원 말'; $('#cheatSearch').value = ''; showView('cheat'); };
  box.querySelectorAll('[data-script]').forEach((b) => (b.onclick = () => { S.kanaScript = b.dataset.script; save(); renderTrainer(box); }));
  box.querySelectorAll('[data-set]').forEach((b) => (b.onclick = () => { S.kanaSet = b.dataset.set; save(); renderTrainer(box); }));
  box.querySelectorAll('[data-lv]').forEach((b) => (b.onclick = () => { S.priceLevel = b.dataset.lv; save(); renderTrainer(box); }));
  $('#kanaChartBtn').onclick = openKanaChart;
  $('#kanaQuizBtn').onclick = startKanaQuiz;
  $('#menuQuizBtn').onclick = startMenuQuiz;
  $('#menuListBtn').onclick = () => { cheatCat = '메뉴판'; $('#cheatSearch').value = ''; showView('cheat'); };
  $('#numGuideBtn').onclick = () => openNumbers();
  $('#timeQuizBtn').onclick = () => withNumbers(() => startQuiz({ title: '시간 듣기', items: timeItems(10), regen: () => ({ items: timeItems(10) }) }));
  $('#priceQuizBtn').onclick = () => withNumbers(() => startPriceQuiz(S.priceLevel || 'easy'));
}

// 점수가 낮은(약한) 순서로 n개. 점수는 한 번만 매겨야 정렬이 흔들리지 않는다
function weakest(list, score, n) {
  return list.map((x) => [score(x), x]).sort((a, b) => a[0] - b[0]).slice(0, n).map((p) => p[1]);
}
// 아는 것에서 먼저 고르고 새것은 newMax개까지만, 목록 순서대로 넣는다
function blend(known, fresh, n, newMax) {
  const add = fresh.slice(0, Math.min(newMax, n));
  return [...add, ...known(n - add.length)];
}
// 고른 것이 문제 수보다 적으면 형식을 바꿔 가며 되풀이해 n문제를 채운다
function fillItems(ids, n) {
  const out = [];
  for (let r = 0; r < 4 && out.length < n; r++) shuffle(ids).forEach((id) => { if (out.length < n) { const last = out.filter((x) => x.id === id).pop(); out.push(makeItem(id, last && last.type)); } });
  return out;
}
function pickKana(pool, n, newMax = 5) {
  const score = (c) => { const r = (S.kana || {})[c.id] || { ok: 0, ng: 0 }; return Math.min(r.ok, 6) - Math.min(r.ng, 4) * 1.5 + Math.random() * 3; };
  return blend((k) => weakest(pool.filter((c) => !isNew(c.id)), score, k).map((c) => c.id), pool.map((c) => c.id).filter(isNew), n, newMax);
}
function pickBy(test, n, newMax = 4) {
  const score = (id) => (S.srs[id] ? S.srs[id].box * 2 - Math.min(S.srs[id].ng, 4) : -1) + Math.random() * 3;
  const all = Object.keys(CARDS).filter((id) => test(CARDS[id]));
  return blend((k) => weakest(all.filter(taught), score, k), all.filter((id) => !taught(id) && !CARDS[id].day), n, newMax); // Day 문장은 그날 카드로 배운다
}
const pickMenu = (n, newMax) => pickBy((c) => c.menu, n, newMax);
const pickClerk = (n, newMax) => pickBy((c) => c.clerk, n, newMax);
function startClerkQuiz() {
  const pick = () => fillItems(pickClerk(10), 10);
  startQuiz({ title: '점원 말 알아듣기', items: pick(), regen: () => ({ items: pick() }) });
}
/* 매일 꼭 나오는 문장: 핵심 두 개는 그날 첫 시험에 반드시, 나머지는 오래 안 나온 것부터 돌아가며 */
const dailyOn = (id) => (S.dailyOn || {})[id];
const dailyDone = () => Object.values(CARDS).filter((c) => c.core).every((c) => dailyOn(c.id) === todayStr());
function pickDaily(n) {
  const t = todayStr();
  const score = (id) => {
    const on = dailyOn(id), k = Number(id.slice(2)) / 100;
    return on === t ? 100 + Math.random() : CARDS[id].core ? k : 10 - (on ? Math.min(8, dayDiff(on, t)) : 9) + k;
  };
  return weakest(Object.keys(CARDS).filter((id) => CARDS[id].daily), score, n);
}
const dailyItems = () => pickDaily(3).map((id) => makeItem(id));
function startDaily() {
  const pick = () => shuffle([...fillItems(pickDaily(4), 7), { id: 'r:sauce:0', type: 'reply' }, { id: 'r:sauce:1', type: 'reply' }]);
  startQuiz({ title: '매일 꼭 · 소스 빼기', items: pick(), regen: () => ({ items: pick() }) });
}
function startMix() {
  const build = () => {
    // 밀린 복습이 많으면 새 단어 대신 복습으로 채운다
    const weak = focusIds(5, (id) => !CARDS[id] || !CARDS[id].daily); // 요즘 틀린 것 먼저
    const plain = (id) => !CARDS[id].daily && !weak.includes(id);
    const due = dueTop(dueIds().length > 20 ? 11 : 7, plain);
    const fresh = (list, n) => list.filter((id) => !ids.includes(id)).slice(0, Math.max(0, n));
    const ids = [...due];
    ids.push(...fresh(shuffle(learnedIds().filter(plain)), 7 - ids.length));
    ids.push(...fresh(pickClerk(40, 1).filter(plain), Math.min(2, 10 - ids.length)));
    ids.push(...fresh(pickMenu(48, 1), 10 - ids.length));
    const script = S.kanaScript || 'h';
    ids.push(...pickKana(Object.values(kanaCards()).filter((c) => c.script === script && c.set === 'basic'), 13 - ids.length, 3));
    const nums = S.numSeen ? [...priceItems(S.priceLevel || 'easy', 1), ...timeItems(1)] : []; // 숫자 읽는 법을 본 뒤부터
    const reps = pickReply(2, 1); // 점원 질문에 대답하기
    const g = patItems([...weak, ...ids]);
    const must = [...weak.map((id) => makeItem(id)), ...dailyItems(), ...g.items, ...nums, ...reps];
    return { pats: g.pats, items: [...fillItems(ids.filter((id) => !weak.includes(id)), 20 - must.length), ...must] };
  };
  startQuiz(Object.assign({ title: QUIET[quietKey()].mix, regen: build }, build()));
}

function startReplyQuiz() {
  const pick = () => pickReply(10, 3);
  startQuiz({ title: '질문에 대답하기', items: pick(), regen: () => ({ items: pick() }) });
}

/* ───────────── 틀린 것 위주로 ───────────── */
// 요즘 틀린 것(최근에 틀릴수록 먼저)에서 n개. 서로 다른 날 3번 연속 맞히면 여기서 빠진다
function focusIds(n, test = () => true) {
  const weak = weakIds(200).filter(test), old = wrongIds().reverse().filter((id) => !weak.includes(id) && !/111$/.test((S.hist || {})[id] || '') && test(id));
  const all = [...weak, ...old], top = Math.ceil(n / 2); // 제일 많이 틀린 절반은 반드시, 나머지는 돌아가며
  return [...all.slice(0, top), ...shuffle(all.slice(top, n + 5)).slice(0, n - top)];
}
// 시험이 끝난 뒤 '틀린 것만 더': 형식을 바꿔 두세 번씩, 같은 문형의 다른 문장도 섞는다
function startMissed(missed) {
  const build = () => {
    const ids = missed.map((id) => (id.startsWith('p:') ? newPriceId(id.split(':')[1]) : id));
    const pats = [...new Set(missed.map((id) => CARDS[id] && CARDS[id].pat).filter(Boolean))];
    const kin = shuffle(learnedIds().filter((id) => pats.includes(CARDS[id].pat) && !CARDS[id].clerk && !missed.includes(id))).slice(0, 3);
    return { items: [...fillItems(ids, Math.min(15, Math.max(ids.length, Math.min(ids.length * 3, 9)))), ...kin.map((id) => makeItem(id))] };
  };
  startQuiz({ title: '틀린 것만 더', items: build().items, regen: build });
}

/* ───────────── 기본 문형 ───────────── */
const patCards = (k) => Object.values(CARDS).filter((c) => c.pat === k && !c.clerk && !c.extra && !c.daily).map((c) => c.id);
const patMiss = (k) => patCards(k).reduce((n, id) => n + tutorMiss(id), 0);
// 문장이 많은 문형이 늘 1등이 되지 않게, 푼 문장 수로 나눈 값으로 비교한다
const patWeak = (k) => { const n = patCards(k).filter((id) => (S.hist || {})[id]).length; return n ? patMiss(k) / Math.max(n, 3) : 0; };
// 오늘의 문형 2개: 하나는 아직 안 본 것(다 봤으면 오래된 것), 하나는 자주 틀리는 것. 하루 동안 바뀌지 않는다
function todayPats() {
  const t = todayStr();
  if (S.patDay && S.patDay.on === t && S.patDay.keys.every(patBy)) return S.patDay.keys;
  const on = S.patOn || {}, ks = PATTERNS.map((p) => p.k);
  const next = [...ks.filter((k) => !on[k]), ...ks.filter((k) => on[k]).sort((a, b) => (on[a] < on[b] ? -1 : on[a] > on[b] ? 1 : 0))];
  const weak = ks.filter((k) => on[k] && k !== next[0] && dayDiff(on[k], t) >= 2 && patWeak(k) >= 0.5).sort((a, b) => patWeak(b) - patWeak(a))[0]; // 이틀 연속 같은 문형은 피한다
  S.patDay = { on: t, keys: [next[0], weak || next[1]] };
  save();
  return S.patDay.keys;
}
const patDone = () => todayPats().every((k) => (S.patOn || {})[k] === todayStr());
// 문형 하나에서 n문장: 새 예문 하나 + 아는 문장 중 약한 것
function pickPat(k, n, avoid = [], newMax = 1) {
  const all = patCards(k).filter((id) => !avoid.includes(id));
  const score = (id) => (S.srs[id] ? S.srs[id].box * 2 : 0) - tutorMiss(id) * 2 + Math.random() * 3;
  const known = all.filter(taught), fresh = all.filter((id) => !taught(id) && CARDS[id].gram);
  return blend((m) => weakest(known, score, m), fresh, n, Math.max(newMax, n - known.length));
}
// 시험마다 오늘의 문형에서 두 문제씩: 하나는 끝말 고르기, 하나는 다른 형식
function patItems(avoid) {
  const pats = todayPats();
  return { pats, items: pats.flatMap((k) => pickPat(k, 2, avoid).map((id, i) => (i ? makeItem(id, 'fill') : { id, type: 'fill' }))) };
}
function startPat(keys) {
  const build = () => ({ pats: keys, items: keys.flatMap((k) => {
    const ids = pickPat(k, keys.length > 1 ? 3 : 5, [], 2);
    return [...ids.map((id) => ({ id, type: 'fill' })), ...ids.map((id) => makeItem(id, 'fill'))];
  }) });
  closeTool();
  startQuiz(Object.assign({ title: keys.length > 1 ? '매일 기본 문형' : `문형 ${patBy(keys[0]).form}`, regen: build }, build()));
}
// 문형 예문 흘려듣기: 오늘의 문형부터
function patPool() {
  const today = todayPats();
  return [...today, ...shuffle(PATTERNS.map((p) => p.k).filter((k) => !today.includes(k)))].flatMap((k) => PATTERNS.find((p) => p.k === k).ex.map((_, i) => `g-${k}-${i}`));
}
function openPatterns() {
  hush();
  const today = todayPats(), on = S.patOn || {};
  const row = (p) => {
    const h = patCards(p.k).map((id) => (S.hist || {})[id] || '').join('');
    return `<button class="pat-row" data-pat="${p.k}"><span><b class="jp">${esc(p.form)}</b><small>${esc(p.mean)} · ${esc(p.en)}</small></span><i>${!on[p.k] ? '🆕' : h ? `${Math.round(okRate(h) * 100)}%` : '✓'}</i></button>`;
  };
  openTool('🧱 기본 문형', `
    <p class="tr-desc">여행 말의 대부분은 이 ${PATTERNS.length}개 끝말로 만들어요. 앞의 단어만 바꾸면 돼요. 매일 2개씩 돌아가며 나와요.</p>
    <div class="row-btns"><button class="big-btn ghost" id="patHf" ${noListen() ? 'disabled' : ''}>🎧 흘려듣기</button><button class="big-btn" id="patGo">✏️ 오늘 문제</button></div>
    <div class="sec-title">오늘의 문형</div>${today.map((k) => row(patBy(k))).join('')}
    <div class="sec-title">전체</div>${PATTERNS.filter((p) => !today.includes(p.k)).map(row).join('')}`, (body) => {
    $('#patHf').onclick = () => openHandsFree(true);
    $('#patGo').onclick = () => startPat(today);
    body.querySelectorAll('[data-pat]').forEach((b) => (b.onclick = () => openPattern(b.dataset.pat)));
  });
}
function openPattern(k) {
  const p = patBy(k), own = p.ex.map((_, i) => `g-${k}-${i}`), more = patCards(k).filter((id) => !own.includes(id) && taught(id)).slice(0, 6);
  const line = (id) => { const c = CARDS[id]; return `<div class="tu-row"><div><div class="tu-jp jp">${patHl(c, c.kana)}</div><div class="tu-sub">${esc(S.hidePron ? c.mean : `${c.pron} · ${c.mean}`)}</div></div>${noListen() ? '' : `<button class="chip" data-tsay="${id}">🔊</button>`}</div>`; };
  openTool('🧱 기본 문형', `
    <div class="pat-top"><div class="pat-form jp">${esc(p.form)}</div><div class="teach-pron">${esc(p.pron)}</div><div class="q-ko">${esc(p.mean)}</div><div class="pat-en">${esc(p.en)}</div></div>
    <p class="tr-desc">${esc(p.tip)}</p>
    <div class="row-btns"><button class="big-btn ghost" id="patBack">← 목록</button><button class="big-btn" id="patOne">✏️ 문제 풀기</button></div>
    <div class="sec-title">단어만 바꿔 말하기</div>${own.map(line).join('')}
    ${more.length ? `<div class="sec-title">이미 배운 문장에도 있어요</div>${more.map(line).join('')}` : ''}`, (body) => {
    $('#patBack').onclick = openPatterns;
    $('#patOne').onclick = () => startPat([k]);
    body.querySelectorAll('[data-tsay]').forEach((b) => (b.onclick = () => { const c = CARDS[b.dataset.tsay]; speak(ttsText(c), rateOf(c)); }));
  });
}

/* ───────────── 튜터 ───────────── */
// 시험 기록(quiz.js의 logAnswer)을 보고 약한 영역·자주 틀리는 문장·헷갈리는 짝을 찾아 따로 가르친다
const SKILLS = {
  listen: ['👂', '듣기', '듣기가 제일 약해요. 🎧 흘려듣기와 🐢 천천히 듣기를 먼저 하세요. 문장 끝 "~마스카"가 들리면 질문이에요.', ['listen']],
  read: ['👀', '읽기', '글자 읽기에서 자주 막혀요. 글자 트레이너로 헷갈리는 글자부터 잡으면 문장도 빨리 읽혀요.', ['meaning', 'pron']],
  recall: ['💭', '뜻 → 일본어', '뜻을 보고 일본어를 떠올리는 게 약해요. 학습 카드에서 "답 가리고 떠올리기"로 먼저 입으로 말해 보세요.', ['reverse']],
  build: ['🧩', '문장 만들기', '문장 조립이 약해요. 끝말(です·ください·ますか)을 먼저 놓고 앞을 채우면 쉬워요. 🧱 기본 문형에서 끝말만 모아 연습할 수 있어요.', ['build', 'fill']],
  speak: ['🗣️', '말하기', '폰이 말을 잘 못 알아들어요. 🐢로 듣고, 끊지 말고 이어서 따라 해 보세요. 맞게 말했다면 아래에서 고칠 수 있어요.', ['speak']],
  reply: ['💬', '대답하기', '점원 질문에 대답하기가 약해요. 질문의 핵심 단어(何名様·袋·温め·お支払い)만 잡아도 대답이 정해져요.', []],
};
const okRate = (h) => (h && h.length ? [...h].filter((x) => x === '1').length / h.length : null);
function skillRows() {
  return Object.entries(SKILLS).map(([k, v]) => ({ k, v, h: (S.skill || {})[k] || '' })).filter((r) => r.h.length);
}
function weakSkill() {
  const rows = skillRows().filter((r) => r.h.length >= 8).sort((a, b) => okRate(a.h) - okRate(b.h));
  return rows.length && okRate(rows[0].h) < 0.8 ? rows[0] : null;
}
const knownId = (id) => !!getCard(id) && (!CARDS[id] || taught(id)) && (!id.startsWith('r:') || replyKnown(id));
function weakIds(n) {
  return Object.keys(S.hist || {}).filter(knownId).map((id) => [tutorMiss(id), id]).filter((p) => p[0] >= 1).sort((a, b) => b[0] - a[0]).slice(0, n).map((p) => p[1]);
}
const conquered = () => Object.entries(S.hist || {}).filter(([id, h]) => h.includes('0') && /111$/.test(h) && knownId(id)).map(([id]) => id);
// 최근 30일, 정답 A 자리에 B를 고른 짝
function confusions(n) {
  const cnt = new Map();
  (S.miss || []).filter((m) => m.p && dayDiff(m.t, todayStr()) <= 30).forEach((m) => {
    const k = [m.id, m.p].sort().join('|');
    cnt.set(k, (cnt.get(k) || 0) + 1);
  });
  return [...cnt].sort((a, b) => b[1] - a[1]).map(([k, c]) => [...k.split('|'), c]).filter(([a, b]) => knownId(a) && knownId(b)).slice(0, n);
}
// 내가 고른 것: 대답 문제는 고른 대답 그대로, 나머지는 그 말이 원래 어느 문장인지
const pickTxt = (m) => { const x = m.p && getCard(m.p); return m.ty === 'reply' && m.v ? m.v : x ? label(x) : ''; };
const lastMiss = (id) => (S.miss || []).filter((m) => m.id === id).pop();
const answers = () => skillRows().reduce((n, r) => n + r.h.length, 0);
function tutorTips() {
  if (answers() < 10) return ['아직 기록이 적어요. 시험을 몇 번 풀면 자주 틀리는 것을 찾아서 따로 가르쳐 줄게요.'];
  const tips = [], ws = weakSkill(), wk = weakIds(1)[0], cf = confusions(1)[0], cq = conquered().length;
  if (wk) { const c = getCard(wk), h = S.hist[wk]; tips.push(`「${c.rq || c.kanaItem ? c.kana || c.jp : face(c)}」를 최근 ${h.length}번 중 ${[...h].filter((x) => x === '0').length}번 틀렸어요. 맞춤 수업에 넣었어요.`); }
  const wp = PATTERNS.map((p) => [patWeak(p.k), p]).sort((a, b) => b[0] - a[0])[0];
  if (wp[0] >= 0.8) tips.push(`「${wp[1].form}」 문형을 자주 틀려요. ${wp[1].mean} (${wp[1].en}). ${wp[1].tip}`);
  if (ws) tips.push(`${ws.v[2]} (최근 정답률 ${Math.round(okRate(ws.h) * 100)}%)`);
  if (cf) { const [a, b] = [getCard(cf[0]), getCard(cf[1])]; tips.push(`「${label(a)}」와 「${label(b)}」를 헷갈려요. 둘을 나란히 놓고 비교해 보세요.`); }
  if (cq) tips.push(`틀렸던 것 중 ${cq}개는 이제 3번 연속 맞혔어요 👏`);
  if (!tips.length) tips.push('요즘 거의 안 틀려요. 이 기세로 복습만 이어 가세요 👍');
  return tips;
}
const label = (c) => (c.kanaItem ? c.jp : c.rq ? c.kana : face(c));
function tutorLine(c, extra = '') {
  const sub = c.rq ? `${c.mean} → 대답: ${c.ok[0][1]}` : c.kanaItem ? c.pron : `${c.pron} · ${qm(c)}`;
  return `<div class="tu-row"><div><div class="tu-jp jp">${esc(label(c))}</div><div class="tu-sub">${esc(sub)}</div>${extra}</div>${noListen() ? '' : `<button class="chip" data-tsay="${esc(c.id)}">🔊</button>`}</div>`;
}
// 맞춤 수업: 헷갈린 짝 → 자주 틀린 것(틀렸던 형식으로) → 약한 영역 → 대답하기, 모자라면 복습할 것
function tutorItems() {
  const items = [], used = new Set();
  const add = (id, type) => {
    if (items.length >= 14 || !knownId(id)) return;
    const ok = type && typesFor(getCard(id)).includes(type);
    if (used.has(id) && (!ok || items.some((x) => x.id === id && x.type === type))) return; // 같은 문장은 다른 형식일 때만 한 번 더
    items.push(ok ? { id, type } : makeItem(id)); used.add(id);
  };
  confusions(2).forEach(([a, b]) => { add(a, 'meaning'); add(b, 'meaning'); });
  weakIds(6).forEach((id) => { const m = lastMiss(id); add(id, m && m.ty); });
  const wp = PATTERNS.map((p) => [patWeak(p.k), p.k]).filter((x) => x[0] >= 0.5 && (S.patOn || {})[x[1]]).sort((a, b) => b[0] - a[0])[0];
  if (wp) pickPat(wp[1], 2, [...used], 0).forEach((id) => add(id, 'fill')); // 자주 틀리는 문형의 다른 문장
  const ws = weakSkill();
  if (ws && ws.k !== 'reply') shuffle(learnedIds()).filter((id) => !used.has(id)).slice(0, 12).forEach((id) => {
    const t = ws.v[3].find((x) => typesFor(CARDS[id]).includes(x));
    if (t && items.filter((x) => x.type === t).length < 4) add(id, t);
  });
  pickReply(ws && ws.k === 'reply' ? 4 : 2, 0).forEach((x) => { if (!used.has(x.id) && items.length < 14) { items.push(x); used.add(x.id); } });
  dueTop(12).forEach((id) => { if (items.length < 12 && !used.has(id)) add(id); });
  return items;
}
function startTutor() {
  const items = tutorItems();
  if (items.length < 3) return toast('맞춤 수업을 만들 기록이 아직 적어요');
  closeTool();
  startQuiz({ title: '튜터 맞춤 수업', coach: 4, items, regen: () => ({ items: tutorItems() }) });
}
// 말하기 기록: 폰이 뭐라고 들었는지 보여 주고, 잘못 들은 것은 '맞게 말했어요'로 고친다
function saidRows() {
  const last = new Map();
  (S.said || []).forEach((x) => last.set(x.k, x));
  const rows = [...last.values()].filter((x) => x.ok === 0 && !x.h.some((h) => saidOk(x.k, h))).slice(-6).reverse();
  if (!(S.said || []).length) return '';
  return `<div class="sec-title">🗣️ 폰이 잘못 알아들은 말</div>${rows.length ? `<p class="tr-desc">제대로 말했는데 안 됐다면 눌러 주세요. 다음부터 그렇게 들려도 통과돼요.</p>${rows.map((x) => `<div class="tu-row"><div><div class="tu-jp jp">${esc(x.k)}</div><div class="tu-sub">들린 말: <span class="jp">${esc(x.h[0] || '')}</span></div></div><button class="chip" data-mine="${esc(x.k)}">🙆 맞아요</button></div>`).join('')}` : '<p class="tr-desc">요즘은 다 잘 알아들었어요 👏</p>'}
    <button class="big-btn ghost" id="saidCopy">📋 발음 기록 복사</button>`;
}
function bindSaid(body) {
  body.querySelectorAll('[data-mine]').forEach((b) => (b.onclick = () => {
    const k = b.dataset.mine;
    rememberSaid(k, (S.said || []).filter((x) => x.k === k && x.ok === 0).flatMap((x) => x.h));
    const c = Object.values(CARDS).find((x) => x.kana === k && (S.miss || []).some((m) => m.id === x.id && m.ty === 'speak'));
    if (c) { S.miss.splice(S.miss.findLastIndex((m) => m.id === c.id && m.ty === 'speak'), 1); forgive(c.id); }
    save(); b.disabled = true; b.textContent = '✓ 기억함';
  }));
  if ($('#saidCopy')) $('#saidCopy').onclick = async () => {
    const text = (S.said || []).map((x) => `${x.t} ${['✗', '○', '△내가 맞다고 함'][x.ok]} ${x.k} ← ${x.h.join(' / ')} (${x.s})`).join('\n');
    try { await navigator.clipboard.writeText(text); toast('복사했어요. 붙여넣어 보내면 돼요'); } catch { toast('복사가 막혀 있어요'); }
  };
}
function openTutor() {
  const rows = skillRows(), weak = weakIds(5), cf = confusions(3), cq = conquered().slice(-6);
  const recent = (S.miss || []).slice(-15).reverse().filter((m) => getCard(m.id));
  const TY = { listen: '듣기', klisten: '듣기', tlisten: '시간 듣기', price: '금액 듣기', meaning: '뜻', pron: '읽기', kread: '글자 읽기', tread: '시간 읽기', reverse: '뜻→일본어', kpick: '소리→글자', build: '조립', fill: '문형', speak: '말하기', reply: '대답' };
  openTool('🧑‍🏫 튜터', `
    <div class="tu-tips">${tutorTips().map((t) => `<p>${esc(t)}</p>`).join('')}</div>
    <button class="big-btn" id="tuGo">🎯 맞춤 수업 시작</button>
    ${rows.length ? `<div class="sec-title">영역별 정답률 <small>(최근 40문제)</small></div>
    <div class="tu-skills">${rows.map((r) => { const p = Math.round(okRate(r.h) * 100); return `<div class="tu-skill"><span>${r.v[0]} ${r.v[1]}</span><div class="mini-bar"><i class="${p < 70 ? 'low' : ''}" style="width:${p}%"></i></div><b>${p}%</b></div>`; }).join('')}</div>` : ''}
    ${weak.length ? `<div class="sec-title">자주 틀리는 것</div>${weak.map((id) => { const h = S.hist[id], m = lastMiss(id), pk = m && pickTxt(m);
      return tutorLine(getCard(id), `<div class="tu-note">최근 ${h.length}번 중 ${[...h].filter((v) => v === '0').length}번 틀림${pk ? ` · ${m.ty === 'reply' ? '대답을 ' : ''}${esc(pk)}(으)로 착각` : m && m.v ? ` · ${m.ty === 'fill' ? '고른 끝말' : '들린 말'}: ${esc(m.v)}` : ''}</div>`); }).join('')}` : ''}
    ${cf.length ? `<div class="sec-title">헷갈리는 짝</div>${cf.map(([a, b, n]) => `<div class="tu-pair"><div class="tu-vs">${n}번 헷갈림</div>${tutorLine(getCard(a))}${tutorLine(getCard(b))}</div>`).join('')}` : ''}
    ${cq.length ? `<div class="sec-title">극복한 것 ✓ <small>(최근 3번 연속 정답)</small></div><div class="tr-chips">${cq.map((id) => `<span class="chip on jp">${esc(label(getCard(id)))}</span>`).join('')}</div>` : ''}
    ${saidRows()}
    ${recent.length ? `<div class="sec-title">최근 틀린 기록</div><div class="tu-log">${recent.map((m) => { const c = getCard(m.id), pk = pickTxt(m);
      return `<div><small>${m.t.slice(5).replace('-', '/')} · ${TY[m.ty] || ''}</small> <span class="jp">${esc(c.price ? c.mean : label(c))}</span>${pk ? ` ← <span class="jp">${esc(pk)}</span> 고름` : m.v ? ` ← ${esc(m.v)}${m.ty === 'speak' ? '(으)로 들림' : ''}` : ''}</div>`; }).join('')}</div>` : ''}`, (body) => {
    $('#tuGo').onclick = startTutor;
    bindSaid(body);
    body.querySelectorAll('[data-tsay]').forEach((b) => (b.onclick = () => { const c = getCard(b.dataset.tsay); speak(ttsText(c), rateOf(c)); }));
  });
}

function startKanaQuiz() {
  const pick = () => fillItems(pickKana(kanaPool(), 15), 15);
  const name = (S.kanaScript || 'h') === 'h' ? '히라가나' : '가타카나';
  startQuiz({ title: `${name} 퀴즈`, items: pick(), regen: () => ({ items: pick() }) });
}
function startMenuQuiz() {
  const pick = () => fillItems(pickMenu(10), 10);
  startQuiz({ title: '메뉴판 읽기', items: pick(), regen: () => ({ items: pick() }) });
}
function priceItems(level, n) { return Array.from({ length: n }, () => ({ id: newPriceId(level), type: 'price' })); }
function startPriceQuiz(level) {
  startQuiz({ title: '금액 듣기', items: priceItems(level, 10), regen: () => ({ items: priceItems(level, 10) }) });
}

function openKanaChart() {
  const draw = (body) => {
    const script = S.kanaScript || 'h';
    const conv = (ch) => (script === 'h' ? ch : toKata(ch));
    body.innerHTML = `
      <div class="seg wide">${[['h', 'ひらがな 히라가나'], ['k', 'カタカナ 가타카나']].map(([k, t]) => `<button class="${script === k ? 'on' : ''}" data-script="${k}">${t}</button>`).join('')}</div>
      <p class="tr-desc">글자를 누르면 소리가 나요. <span class="lg good">초록</span> = 익힘, <span class="lg bad">빨강</span> = 자주 틀림</p>
      ${Object.values(KANA_SETS).map((def) => `
        <div class="sec-title">${def.name}</div>
        <div class="kana-grid" style="grid-template-columns:repeat(${def.cols},1fr)">
          ${def.rows.flat().map((cell) => {
            if (!cell) return '<div class="kana-cell empty"></div>';
            const ch = conv(cell[0]), id = `k:${ch}`;
            return `<button class="kana-cell ${kanaMastered(id) ? 'good' : kanaWeak(id) ? 'bad' : ''}" data-ch="${ch}"><span class="jp">${ch}</span><small>${cell[1]}</small></button>`;
          }).join('')}
        </div>`).join('')}`;
    body.querySelectorAll('[data-script]').forEach((b) => (b.onclick = () => { S.kanaScript = b.dataset.script; save(); draw(body); }));
    body.querySelectorAll('[data-ch]').forEach((b) => (b.onclick = () => speak(toKata(b.dataset.ch), Math.max(0.6, S.ttsRate - 0.1))));
  };
  openTool('글자표', '', draw);
}

// 숫자 문제는 읽는 법을 한 번 본 뒤에 낸다
function withNumbers(go) { if (S.numSeen) go(); else openNumbers(go); }
function openNumbers(go) {
  S.numSeen = true; save();
  const odd = { hu: [3, 6, 8], th: [3, 8], h: [4, 7, 9] }; // 소리가 바뀌는 것
  const cell = (say, top, kana, ko, hot) => `<button class="kana-cell num-cell ${hot ? 'hot' : ''}" data-say="${say}"><b>${top}</b><span class="jp">${kana}</span><small>${ko}</small></button>`;
  const nine = [1, 2, 3, 4, 5, 6, 7, 8, 9];
  const sec = (title, cells) => `<div class="sec-title">${title}</div><div class="kana-grid num-grid">${cells.join('')}</div>`;
  openTool('숫자 · 금액 · 시간 읽는 법', `
    <p class="tr-desc">누르면 소리가 나요. <span class="lg hot">주황</span>은 소리가 바뀌니 따로 외우세요. 큰 자리부터 이어 읽으면 돼요:<br><b>1,280엔 = ${yenKo(1280)}</b></p>
    ${go ? '<button class="big-btn" id="numGo">다 봤어요, 문제 풀기</button>' : ''}
    ${sec('1 ~ 10', [...nine.map((n) => cell(KANA_DIGIT[n], n, KANA_DIGIT[n], KO_DIGIT[n])), cell('じゅう', 10, 'じゅう', '쥬-')])}
    ${sec('백 단위', nine.map((n) => cell(`${n * 100}円`, n * 100, KANA_HUND[n], KO_HUND[n], odd.hu.includes(n))))}
    ${sec('천 · 만 단위', [...nine.map((n) => cell(`${n * 1000}円`, (n * 1000).toLocaleString(), KANA_THOU[n], KO_THOU[n], odd.th.includes(n))), cell('10000円', '10,000', 'いちまん', '이치망')])}
    ${sec('몇 시', KO_HOUR.slice(1).map((ko, i) => cell(`${i + 1}時`, `${i + 1}시`, HOUR_KANA[i + 1], ko, odd.h.includes(i + 1))))}
    ${sec('몇 분', Object.keys(MIN_KANA).filter(Number).map((m) => cell(`${m}分`, `${m}분`, MIN_KANA[m], KO_MIN[m])))}`, (body) => {
    body.querySelectorAll('[data-say]').forEach((b) => (b.onclick = () => speak(b.dataset.say)));
    if (go) $('#numGo').onclick = () => { closeTool(); go(); };
  });
}

/* ───────────── 여행 모드 ───────────── */
function travelActive() {
  const mode = S.travelMode || 'auto';
  if (mode === 'on') return true;
  if (mode === 'off') return false;
  const t = todayStr();
  return t >= S.tripDate && t <= (S.returnDate || addDays(S.tripDate, 6));
}

function renderTravelBox() {
  const box = $('#travelBox');
  const on = travelActive();
  const day = dayDiff(S.tripDate, todayStr()) + 1;
  box.innerHTML = `
    ${on ? `<div class="travel-banner">✈️ 여행 모드 ${day >= 1 ? `· 삿포로 ${day}일째` : ''}<small>급할 때 아래 카드를 점원에게 보여주세요</small></div>` : ''}
    <div class="tool-grid">
      <button class="tool-btn" data-tool="hotel"><span>🏨</span>호텔 주소<small>${S.hotelAddr ? '택시용 카드' : '아직 입력 안 함'}</small></button>
      <button class="tool-btn" data-tool="allergy"><span>⚠️</span>알레르기<small>${(S.allergy || []).length ? S.allergy.map((a) => ALLERGENS[a][0]).join('·') : '보여주기 카드'}</small></button>
      <button class="tool-btn" data-tool="money"><span>💴</span>환율 계산<small>${S.rate100 ? `100엔 = ${S.rate100}원` : '환율 입력 필요'}</small></button>
      <button class="tool-btn" data-tool="check"><span>📶</span>오프라인 점검<small>출국 전 꼭 확인</small></button>
    </div>
    <button class="sos-btn" data-tool="sos">🚨 긴급 · 경찰 110 / 구급차 119</button>`;
  box.querySelector('[data-tool=sos]').onclick = openSos;
  box.querySelector('[data-tool=hotel]').onclick = () => openHotel(false);
  box.querySelector('[data-tool=allergy]').onclick = openAllergy;
  box.querySelector('[data-tool=money]').onclick = openMoney;
  box.querySelector('[data-tool=check]').onclick = openCheck;
}

function openHotel(edit) {
  if (edit || !S.hotelAddr) {
    openTool('호텔 주소 입력', `
      <p class="tr-desc">구글 지도에서 호텔을 찾아 <b>일본어 주소</b>를 복사해 붙여 넣으세요. 택시 기사에게 그대로 보여줄 수 있어요.</p>
      <label class="field">호텔 이름<input class="txt" id="hName" placeholder="예: ホテル○○札幌" value="${esc(S.hotelName || '')}"></label>
      <label class="field">주소 (일본어)<textarea class="txt" id="hAddr" rows="3" placeholder="예: 北海道札幌市中央区北5条西…">${esc(S.hotelAddr || '')}</textarea></label>
      <label class="field">전화번호 (선택)<input class="txt" id="hTel" inputmode="tel" value="${esc(S.hotelTel || '')}"></label>
      <button class="big-btn" id="hSave">저장</button>`, () => {
      $('#hSave').onclick = () => {
        S.hotelName = $('#hName').value.trim(); S.hotelAddr = $('#hAddr').value.trim(); S.hotelTel = $('#hTel').value.trim();
        save(); renderTravelBox();
        if (S.hotelAddr) openHotel(false); else closeTool();
      };
    });
    return;
  }
  const say = `この住所までお願いします。${S.hotelAddr}`;
  openTool('택시 · 길 묻기용', `
    <div class="big-card">
      <div class="bc-note">택시 기사님께 보여주세요</div>
      <div class="bc-jp jp">この住所まで<br>お願いします。</div>
      ${S.hotelName ? `<div class="bc-name jp">${esc(S.hotelName)}</div>` : ''}
      <div class="bc-addr jp">${esc(S.hotelAddr)}</div>
      ${S.hotelTel ? `<div class="bc-tel">☎ ${esc(S.hotelTel)}</div>` : ''}
      <div class="bc-ko">이 주소까지 가 주세요 · 고노 쥬-쇼 마데 오네가이시마스</div>
    </div>
    <div class="row-btns"><button class="big-btn" id="hSay">🔊 읽어 주기</button><a class="big-btn ghost link-btn" target="_blank" rel="noopener" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(S.hotelAddr)}">🗺️ 지도</a></div>
    <button class="big-btn ghost" id="hEdit">✏️ 수정</button>`, () => {
    $('#hSay').onclick = () => speak(say);
    $('#hEdit').onclick = () => openHotel(true);
  });
}

function openAllergy() {
  const draw = (body) => {
    const sel = S.allergy || [];
    const jp = sel.map((i) => ALLERGENS[i][1]).join('、'), ko = sel.map((i) => ALLERGENS[i][0]).join(', ');
    body.innerHTML = `
      <p class="tr-desc">해당하는 것을 고르면 아래 카드가 만들어져요.</p>
      <div class="tr-chips">${ALLERGENS.map(([k], i) => `<button class="chip ${sel.includes(i) ? 'on' : ''}" data-a="${i}">${k}</button>`).join('')}</div>
      ${sel.length ? `
        <div class="big-card">
          <div class="bc-note">점원에게 보여주세요</div>
          <div class="bc-jp jp">私は<b>${esc(jp)}</b>の<br>アレルギーがあります。</div>
          <div class="bc-jp2 jp">この料理に入っていますか？</div>
          <div class="bc-ko">저는 ${esc(ko)} 알레르기가 있어요. 이 요리에 들어 있나요?</div>
        </div>
        <div class="tr-desc">대답 알아듣기: <b class="jp">入っています</b>(들어 있어요) · <b class="jp">入っていません</b>(안 들어 있어요)</div>
        <button class="big-btn" id="aSay">🔊 읽어 주기</button>` : ''}`;
    body.querySelectorAll('[data-a]').forEach((b) => (b.onclick = () => {
      const i = Number(b.dataset.a);
      S.allergy = sel.includes(i) ? sel.filter((x) => x !== i) : [...sel, i];
      save(); renderTravelBox(); draw(body);
    }));
    const sayBtn = body.querySelector('#aSay');
    if (sayBtn) sayBtn.onclick = () => speak(`私は${jp}のアレルギーがあります。この料理に入っていますか？`);
  };
  openTool('알레르기 카드', '', draw);
}

function openMoney() {
  const fmt = (n) => (isFinite(n) ? Math.round(n).toLocaleString() : '');
  openTool('환율 계산', `
    <label class="field">100엔 = 몇 원? <small>(오늘 환율을 은행 앱이나 검색으로 확인해 입력)</small>
      <input class="txt" id="mRate" inputmode="decimal" placeholder="예: 930" value="${S.rate100 || ''}"></label>
    <div class="money-row">
      <label class="field">엔 (円)<input class="txt big" id="mYen" inputmode="numeric" placeholder="0"></label>
      <span class="money-eq">⇄</span>
      <label class="field">원 (₩)<input class="txt big" id="mWon" inputmode="numeric" placeholder="0"></label>
    </div>
    <div class="sec-title">자주 보는 금액</div>
    <div class="money-table" id="mTable"></div>`, () => {
    const rate = () => Number($('#mRate').value) / 100;
    const table = () => {
      const r = rate();
      $('#mTable').innerHTML = r ? [100, 500, 1000, 1500, 3000, 5000, 10000, 20000].map((y) => `<div><span>${y.toLocaleString()}엔</span><b>${fmt(y * r)}원</b></div>`).join('') : '<p class="tr-desc">환율을 넣으면 표가 나와요.</p>';
    };
    const num = (el) => Number(el.value.replace(/[^0-9.]/g, ''));
    $('#mRate').oninput = () => { S.rate100 = Number($('#mRate').value) || null; save(); renderTravelBox(); table(); if ($('#mYen').value) $('#mWon').value = fmt(num($('#mYen')) * rate()); };
    $('#mYen').oninput = () => { const r = rate(); $('#mWon').value = r && $('#mYen').value ? fmt(num($('#mYen')) * r) : ''; };
    $('#mWon').oninput = () => { const r = rate(); $('#mYen').value = r && $('#mWon').value ? fmt(num($('#mWon')) / r) : ''; };
    table();
  });
}

function openSos() {
  const lines = ['救急車を呼んでください', '助けてください', '気分が悪いです', '財布をなくしました', '韓国語を話せる人はいますか'];
  const cards = lines.map((jp) => Object.values(CARDS).find((c) => c.jp === jp)).filter(Boolean);
  openTool('긴급 상황', `
    <div class="row-btns"><a class="big-btn link-btn sos" href="tel:119">🚑 119<br><small>구급차 · 화재</small></a><a class="big-btn link-btn sos" href="tel:110">🚓 110<br><small>경찰</small></a></div>
    <p class="tr-desc">일본 안에서 거는 번호예요. 누르면 전화 화면이 열리고, 통화 버튼은 직접 눌러야 걸려요.${S.hotelAddr ? ` 위치를 물으면 호텔 주소를 읽어 주세요: <b class="jp">${esc(S.hotelAddr)}</b>` : ''}</p>
    ${cards.map((c) => `<button class="cheat-item" data-sos="${c.id}"><span class="ci-ko">${esc(c.mean)}</span><span class="ci-kana">${esc(c.jp)}</span><span class="ci-pron">🔊 ${esc(c.pron)}</span></button>`).join('')}`, (body) => {
    body.querySelectorAll('[data-sos]').forEach((b) => (b.onclick = () => speak(ttsText(CARDS[b.dataset.sos]))));
  });
}

async function openCheck() {
  openTool('오프라인 점검', '<p class="tr-desc">확인 중…</p>');
  const rows = [];
  let cached = 0;
  try { for (const f of APP_FILES) if (await caches.match(f, { ignoreSearch: true })) cached++; } catch {}
  const ctrl = !!(navigator.serviceWorker && navigator.serviceWorker.controller);
  rows.push([cached === APP_FILES.length && ctrl, '앱 오프라인 저장',
    cached === APP_FILES.length && ctrl ? '인터넷 없이도 앱이 열려요' : `저장 ${cached}/${APP_FILES.length} — 인터넷 될 때 아래 버튼을 누르고, 앱을 닫았다 다시 여세요`]);
  const v = jaVoice;
  rows.push([!!v && v.localService !== false, '일본어 듣기(음성)',
    !v ? '일본어 음성이 없어요. 휴대폰 설정 → 일반 → 텍스트 음성 변환(TTS) → 엔진 설정에서 일본어 음성 데이터를 내려받으세요'
      : v.localService === false ? `${v.name} — 인터넷이 필요한 음성일 수 있어요. 휴대폰 TTS 설정에서 일본어 음성 데이터를 내려받으면 오프라인도 돼요`
      : `${v.name} — 오프라인 사용 가능`]);
  if (VOICES.packs.length) rows.push([!!packs, '사람 목소리', packs ? `${packs.length}명 저장됨 — 인터넷 없이도 나와요` : '아직 다 못 받았어요. 와이파이에서 앱을 잠시 켜 두세요']);
  rows.push([null, '말하기(음성 인식)', SR ? `인터넷이 필요해요 (지금 ${navigator.onLine ? '온라인' : '오프라인'}). 로밍·와이파이 없으면 말하기만 안 되고 나머지는 다 돼요` : '이 브라우저는 음성 인식을 지원하지 않아요']);
  rows.push([!!S.hotelAddr, '호텔 주소 카드', S.hotelAddr ? '입력됨' : '아직 입력 안 함 — 출국 전에 넣어 두세요']);
  rows.push([!!S.rate100, '환율', S.rate100 ? `100엔 = ${S.rate100}원` : '아직 입력 안 함']);
  rows.push([null, '진도 저장 위치', '이 폰에만 있어요. 앱을 지우면 사라지니 ⚙️ 설정 → 진도 저장으로 파일을 받아 두세요']);
  $('#toolBody').innerHTML = `
    <div class="check-list">${rows.map(([ok, t, d]) => `<div class="check-row"><span class="ck">${ok === null ? 'ℹ️' : ok ? '✅' : '⚠️'}</span><div><b>${t}</b><small>${esc(d)}</small></div></div>`).join('')}</div>
    <button class="big-btn" id="reCache">📥 지금 오프라인 저장 다시 하기</button>
    <button class="big-btn ghost" id="testVoice">🔊 일본어 음성 시험</button>`;
  $('#testVoice').onclick = () => speak('いらっしゃいませ。何名様ですか？');
  $('#reCache').onclick = async () => {
    try {
      const c = await caches.open(APP_CACHE);
      await c.addAll(APP_FILES.map((f) => new Request(f, { cache: 'reload' })));
      await loadPacks(true);
      const reg = navigator.serviceWorker && await navigator.serviceWorker.getRegistration();
      if (reg) reg.update();
      toast('저장 완료! 앱을 한 번 닫았다 열면 확실해요');
      openCheck();
    } catch { toast('저장 실패 — 인터넷 연결을 확인하세요'); }
  };
}
