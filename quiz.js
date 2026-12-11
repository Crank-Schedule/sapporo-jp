'use strict';
// 듀오링고식 시험 + 간격 반복(SRS) + XP
// app.js보다 먼저 로드된다. 여기 함수들은 app.js의 S·CARDS·speak 등을 호출 시점에만 쓴다.

const SRS_DAYS = [0, 1, 2, 4, 7, 15]; // 상자 번호별 다음 복습까지 일수
const DAILY_GOAL = 50;                // 하루 XP 목표

/* ───────────── 간격 반복 ───────────── */
function srsInit() {
  if (!S.srs) S.srs = {};
  if (S.xp == null) S.xp = 0;
  if (!S.xpByDay) S.xpByDay = {};
  // 이전 버전에서 끝낸 날의 카드는 '배운 문장'으로 옮긴다
  Object.keys(S.completed).forEach((day) => {
    const d = dayById(Number(day));
    if (d && !d.review) d.cards.forEach((_, i) => { const id = `${day}-${i}`; if (!S.srs[id]) S.srs[id] = { box: 1, due: todayStr(), ok: 0, ng: 0 }; });
  });
}
function srsSeen(id) { if (!S.srs[id]) S.srs[id] = { box: 0, due: todayStr(), ok: 0, ng: 0 }; }
function srsMark(id, ok) {
  const r = S.srs[id] || { box: 0, ok: 0, ng: 0 };
  if (ok) { r.box = Math.min(SRS_DAYS.length - 1, r.box + 1); r.ok++; }
  else { r.box = 0; r.ng++; if (!S.wrong.includes(id)) S.wrong.push(id); }
  r.due = addDays(todayStr(), SRS_DAYS[r.box]);
  S.srs[id] = r;
}
const learnedIds = () => Object.keys(S.srs).filter((id) => CARDS[id]);
const dueIds = () => learnedIds().filter((id) => S.srs[id].due <= todayStr());
const masteredCount = () => learnedIds().filter((id) => S.srs[id].box >= 4).length;
function addXp(n) { S.xp += n; const t = todayStr(); S.xpByDay[t] = (S.xpByDay[t] || 0) + n; }
const todayXp = () => (S.xpByDay && S.xpByDay[todayStr()]) || 0;

/* ───────────── 문장 조립용 조각 나누기 ───────────── */
const KEEP_WORDS = ['ありがとう', 'こんにちは', 'すみません', 'ごちそうさま', 'いらっしゃい', 'おかわり', 'おはし', 'かいせん',
  'ちかてつ', 'にほんご', 'にもつ', 'はらい', 'ぶんが', 'しちゃく', 'かんこくご', 'ジンギスカン', 'ふたりまえ', 'ひとりまえ', 'ほかの', 'ちゅうもん', 'いちど',
  'おねがい', 'できます', 'のは', 'ごちそうさまでした', 'でんしゃ'];
const ENDINGS = ['おねがいします', 'ください', 'ですか', 'です'];
const PARTICLES = 'はをにでがの';
function chunks(kana) {
  const out = [];
  kana.replace(/[、。]/g, ' ').split(/\s+/).filter(Boolean).forEach((seg0) => {
    let seg = seg0;
    const tail = [];
    for (let again = true; again;) {
      again = false;
      for (const e of ENDINGS) {
        if (seg.length > e.length + 1 && seg.endsWith(e)) { tail.unshift(e); seg = seg.slice(0, -e.length); again = true; break; }
      }
    }
    // 보호 단어 안쪽은 자르지 않는다
    const locked = new Set();
    KEEP_WORDS.forEach((k) => { let p = seg.indexOf(k); while (p >= 0) { for (let j = p; j < p + k.length - 1; j++) locked.add(j); p = seg.indexOf(k, p + 1); } });
    let cur = '';
    for (let i = 0; i < seg.length; i++) {
      cur += seg[i];
      const rest = seg.length - i - 1;
      if (PARTICLES.includes(seg[i]) && cur.length >= 3 && rest >= 2 && !locked.has(i)) { out.push(cur); cur = ''; }
    }
    if (cur) out.push(cur);
    out.push(...tail);
  });
  return out;
}

/* ───────────── 문제 만들기 ───────────── */
// 시험용 뜻: 괄호 속 힌트(예: "(~쿠다사이)")는 정답을 흘리니 뺀다
const qm = (c) => c.mean.replace(/\s*\([^)]*\)/g, '').trim();
function pickOthers(card, key, n) {
  const val = (c) => (key === 'mean' ? qm(c) : c[key]);
  const pool = shuffle(Object.values(CARDS).filter((c) => c.id !== card.id && !c.extra && val(c) !== val(card)));
  const same = pool.filter((c) => c.cat === card.cat && c.clerk === card.clerk);
  const seen = new Set([val(card)]), out = [];
  for (const c of [...same, ...pool]) {
    if (!seen.has(val(c))) { seen.add(val(c)); out.push(val(c)); }
    if (out.length >= n) break;
  }
  return out;
}
const canSpeakQ = () => !!SR && S.speakQ !== false && Date.now() > (S.speakOffUntil || 0);
function typesFor(card) {
  if (card.clerk) return ['meaning', 'listen', 'listen', 'reverse']; // 점원 말은 알아듣기 위주
  const t = ['meaning', 'reverse', 'listen', 'pron'];
  if (chunks(card.kana).length >= 3) t.push('build', 'build');
  if (canSpeakQ()) t.push('speak');
  return t;
}
function makeItem(id, avoid) {
  let ts = typesFor(CARDS[id]);
  if (ts.some((t) => t !== avoid)) ts = ts.filter((t) => t !== avoid);
  return { id, type: ts[Math.floor(Math.random() * ts.length)] };
}

/* ───────────── 효과음 · 진동 ───────────── */
let actx = null;
function feedbackFx(ok) {
  if (S.sound !== false) {
    try {
      actx = actx || new (window.AudioContext || window.webkitAudioContext)();
      const t = actx.currentTime;
      (ok ? [660, 990] : [330, 220]).forEach((f, k) => {
        const o = actx.createOscillator(), g = actx.createGain(), s = t + k * 0.1;
        o.type = ok ? 'sine' : 'triangle'; o.frequency.value = f;
        g.gain.setValueAtTime(0.0001, s);
        g.gain.exponentialRampToValueAtTime(0.18, s + 0.015);
        g.gain.exponentialRampToValueAtTime(0.0001, s + 0.2);
        o.connect(g).connect(actx.destination); o.start(s); o.stop(s + 0.22);
      });
    } catch {}
  }
  if (navigator.vibrate) navigator.vibrate(ok ? 25 : [40, 60, 40]);
}

/* ───────────── 시험 진행 ───────────── */
let Q = null;
const PRAISE = ['정답!', '좋아요!', '완벽해요!', '그거예요!', 'すごい!', 'いいね!'];

function startQuiz(args) {
  const { ids, perCard = 1, extra = [] } = args;
  let items = [];
  ids.forEach((id) => { const a = makeItem(id); items.push(a); if (perCard > 1) items.push(makeItem(id, a.type)); });
  extra.forEach((id) => items.push(makeItem(id)));
  items = shuffle(items);
  for (let i = 1; i < items.length; i++) {           // 같은 문장 연달아 나오지 않게
    if (items[i].id === items[i - 1].id) {
      const j = items.findIndex((x, k) => k > i && x.id !== items[i].id && (!items[k + 1] || items[k + 1].id !== items[i].id));
      if (j > 0) [items[i], items[j]] = [items[j], items[i]];
    }
  }
  if (!items.length) return toast('시험 볼 문장이 없어요');
  Q = { args, items, total: items.length, done: 0, i: 0, firstOk: 0, wrongIds: new Set(), combo: 0, bestCombo: 0, xp: 0, start: Date.now() };
  $('#quiz').classList.remove('hidden');
  renderQ();
}

function closeQuiz() {
  stopListen(); if ('speechSynthesis' in window) speechSynthesis.cancel();
  $('#quiz').classList.add('hidden');
  Q = null;
  renderTop();
  const active = document.querySelector('.tab.active');
  if (active) showView(active.dataset.view);
}

const promptAudio = (c) => `<button class="q-audio" data-say>🔊</button><button class="q-audio slow" data-slow>🐢</button>`;

function renderQ() {
  stopListen();
  if (Q.i >= Q.items.length) return finishQuiz();
  const it = Q.items[Q.i], c = CARDS[it.id];
  Q.answered = false; Q.sel = []; Q.tries = 0;
  $('#qProg').style.width = `${(Q.done / Q.total) * 100}%`;
  $('#qCombo').textContent = Q.combo >= 2 ? `🔥 ${Q.combo}` : '';
  const foot = $('#qFoot');
  foot.className = 'q-foot'; foot.innerHTML = '';
  let h = it.retry ? '<div class="q-retry">↻ 아까 틀린 문장</div>' : '';
  let opts = null, answer = null, autoSay = false;

  if (it.type === 'meaning') {
    h += `<div class="q-label">이 말의 뜻은?</div>
      <div class="q-prompt"><div class="q-kana jp">${esc(c.kana)}</div>${c.jp !== c.kana ? `<div class="q-jp jp">${esc(c.jp)}</div>` : ''}
      <div class="q-audios">${promptAudio(c)}</div></div>`;
    answer = qm(c); opts = shuffle([qm(c), ...pickOthers(c, 'mean', 3)]); autoSay = true;
  } else if (it.type === 'listen') {
    h += `<div class="q-label">듣고 뜻을 고르세요</div>
      <div class="q-prompt"><button class="q-audio big" data-say>🔊</button><button class="q-audio slow" data-slow>🐢 천천히</button></div>`;
    answer = qm(c); opts = shuffle([qm(c), ...pickOthers(c, 'mean', 3)]); autoSay = true;
  } else if (it.type === 'reverse') {
    h += `<div class="q-label">일본어로 고르세요</div>
      <div class="q-prompt"><div class="q-ko">${esc(qm(c))}</div></div>`;
    answer = c.kana; opts = shuffle([c.kana, ...pickOthers(c, 'kana', 3)]);
  } else if (it.type === 'pron') {
    h += `<div class="q-label">어떻게 읽을까요? <small>(히라가나 읽기)</small></div>
      <div class="q-prompt"><div class="q-kana jp">${esc(c.kana)}</div></div>`;
    answer = c.pron; opts = shuffle([c.pron, ...pickOthers(c, 'pron', 3)]);
  } else if (it.type === 'build') {
    const ans = chunks(c.kana);
    const others = shuffle(Object.values(CARDS).filter((x) => x.id !== c.id && !x.extra).flatMap((x) => chunks(x.kana)))
      .filter((t, k, a) => !ans.includes(t) && a.indexOf(t) === k).slice(0, 2);
    Q.bank = shuffle([...ans, ...others]); Q.ans = ans.join('');
    h += `<div class="q-label">문장을 완성하세요</div>
      <div class="q-prompt"><div class="q-ko">${esc(qm(c))}</div></div>
      <div class="build-ans" id="bAns"></div>
      <div class="build-bank" id="bBank">${Q.bank.map((t, k) => `<button class="tile jp" data-k="${k}">${esc(t)}</button>`).join('')}</div>`;
    foot.innerHTML = '<button class="big-btn" id="qCheck" disabled>확인</button>';
  } else if (it.type === 'speak') {
    h += `<div class="q-label">일본어로 말해 보세요</div>
      <div class="q-prompt"><div class="q-ko">${esc(qm(c))}</div>
      <button class="chip" id="qHint">힌트 보기</button><div class="q-kana jp hidden" id="qHintText">${esc(c.kana)}</div></div>
      <button class="mic-big" id="qMic">🎤</button><div class="result" id="qSpeakRes">눌러서 말하기</div>`;
    foot.innerHTML = '<button class="big-btn ghost" id="qSkipSpeak">지금은 말할 수 없어요 (15분)</button>';
  }

  if (opts) h += `<div class="q-opts">${opts.map((o) => `<button class="q-opt ${it.type === 'reverse' ? 'jp' : ''}" data-o="${esc(o)}">${esc(o)}</button>`).join('')}</div>`;
  const body = $('#qBody');
  body.innerHTML = h;
  body.scrollTop = 0;

  body.querySelectorAll('[data-say]').forEach((b) => (b.onclick = () => speak(ttsText(c))));
  body.querySelectorAll('[data-slow]').forEach((b) => (b.onclick = () => speak(ttsText(c), Math.max(0.5, S.ttsRate - 0.3))));
  if (autoSay) setTimeout(() => { if (Q && Q.items[Q.i] === it) speak(ttsText(c)); }, 250);

  if (opts) body.querySelectorAll('.q-opt').forEach((b) => (b.onclick = () => {
    if (Q.answered) return;
    const ok = b.dataset.o === answer;
    b.classList.add(ok ? 'right' : 'wrongpick');
    if (!ok) body.querySelectorAll('.q-opt').forEach((x) => { if (x.dataset.o === answer) x.classList.add('right'); });
    showResult(ok);
  }));

  if (it.type === 'build') {
    const ansEl = $('#bAns'), bank = $('#bBank'), check = $('#qCheck');
    const draw = () => {
      ansEl.innerHTML = Q.sel.map((k) => `<button class="tile jp" data-k="${k}">${esc(Q.bank[k])}</button>`).join('');
      bank.querySelectorAll('.tile').forEach((t) => t.classList.toggle('used', Q.sel.includes(Number(t.dataset.k))));
      check.disabled = !Q.sel.length;
    };
    bank.onclick = (e) => { const t = e.target.closest('.tile'); if (!t || Q.answered || t.classList.contains('used')) return; Q.sel.push(Number(t.dataset.k)); draw(); };
    ansEl.onclick = (e) => { const t = e.target.closest('.tile'); if (!t || Q.answered) return; Q.sel = Q.sel.filter((k) => k !== Number(t.dataset.k)); draw(); };
    check.onclick = () => { if (!Q.answered) showResult(Q.sel.map((k) => Q.bank[k]).join('') === Q.ans); };
  }

  if (it.type === 'speak') {
    $('#qHint').onclick = (e) => { e.target.classList.add('hidden'); $('#qHintText').classList.remove('hidden'); };
    $('#qSkipSpeak').onclick = () => {
      S.speakOffUntil = Date.now() + 15 * 60 * 1000; save();
      Q.items[Q.i] = Object.assign(makeItem(it.id, 'speak'), { retry: it.retry });
      renderQ();
    };
    const mic = $('#qMic'), res = $('#qSpeakRes');
    mic.onclick = async () => {
      if (Q.answered) return;
      if (mic.classList.contains('rec')) return stopListen();
      speechSynthesis.cancel(); mic.classList.add('rec'); res.textContent = '듣고 있어요…';
      try {
        const heard = await listen();
        mic.classList.remove('rec');
        if (!heard.length) { res.innerHTML = '<span class="ng">못 들었어요. 다시 눌러 주세요</span>'; return; }
        const g = grade(heard, [[c.jp, c.kana]]);
        const pct = Math.round(g.score * 100);
        if (g.score >= PASS) { res.innerHTML = `<span class="ok">${esc(g.heard)} · ${pct}%</span>`; showResult(true); return; }
        Q.tries++;
        if (Q.tries >= 2) { res.innerHTML = `<span class="ng">${esc(g.heard)} · ${pct}%</span>`; showResult(false); }
        else res.innerHTML = `<span class="ng">${esc(g.heard)} · ${pct}% — 한 번 더!</span>`;
      } catch (e) { mic.classList.remove('rec'); res.innerHTML = `<span class="ng">${esc(speechErr(e))}</span>`; }
    };
  }
}

function showResult(ok) {
  Q.answered = true;
  const it = Q.items[Q.i], c = CARDS[it.id];
  feedbackFx(ok);
  let gain = 0;
  if (ok) {
    Q.done++; Q.combo++; Q.bestCombo = Math.max(Q.bestCombo, Q.combo);
    gain = it.retry ? 5 : 10;
    if (!it.retry) Q.firstOk++;
    if (Q.combo % 5 === 0) gain += 5;
    Q.xp += gain;
  } else {
    Q.combo = 0; Q.wrongIds.add(it.id);
    Q.items.push(Object.assign(makeItem(it.id, it.type), { retry: true })); // 끝에서 다른 형식으로 다시
  }
  $('#qProg').style.width = `${(Q.done / Q.total) * 100}%`;
  $('#qCombo').textContent = Q.combo >= 2 ? `🔥 ${Q.combo}` : '';
  const foot = $('#qFoot');
  foot.className = `q-foot ${ok ? 'is-ok' : 'is-ng'}`;
  foot.innerHTML = `
    <div class="fb">
      <div class="fb-title">${ok ? `✅ ${PRAISE[Math.floor(Math.random() * PRAISE.length)]} <small>+${gain} XP${Q.combo >= 5 && Q.combo % 5 === 0 ? ' 콤보 보너스!' : ''}</small>` : '❌ 정답은'}</div>
      <div class="fb-kana jp">${esc(c.kana)}</div>
      <div class="fb-sub">${esc(c.pron)} · ${esc(c.mean)}</div>
    </div>
    <button class="big-btn ${ok ? 'got' : 'again-solid'}" id="qNext">계속</button>`;
  speak(ttsText(c));
  $('#qNext').onclick = () => { Q.i++; renderQ(); };
  $('#qNext').focus();
}

function finishQuiz() {
  const ids = [...new Set(Q.items.map((x) => x.id))];
  ids.forEach((id) => srsMark(id, !Q.wrongIds.has(id)));
  if (Q.args.mode === 'wrong') S.wrong = S.wrong.filter((id) => Q.wrongIds.has(id) || !ids.includes(id));
  addXp(Q.xp);
  markStudiedToday();
  save();
  const acc = Math.round((Q.firstOk / Q.total) * 100);
  if (Q.args.onFinish) Q.args.onFinish(acc);
  const sec = Math.round((Date.now() - Q.start) / 1000);
  const missed = ids.filter((id) => Q.wrongIds.has(id));
  $('#qProg').style.width = '100%';
  $('#qCombo').textContent = '';
  $('#qBody').innerHTML = `
    <div class="q-done">
      <div class="big">${acc >= 90 ? '🏆' : acc >= 70 ? '🎉' : '💪'}</div>
      <h3>${esc(Q.args.title)} 완료!</h3>
      <div class="stat-grid">
        <div class="stat"><b>+${Q.xp}</b><span>XP</span></div>
        <div class="stat"><b>${acc}%</b><span>한 번에 정답</span></div>
        <div class="stat"><b>${Q.bestCombo}</b><span>최고 콤보</span></div>
        <div class="stat"><b>${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}</b><span>걸린 시간</span></div>
      </div>
      <p class="goal-line">오늘 ${todayXp()} / ${DAILY_GOAL} XP ${todayXp() >= DAILY_GOAL ? '· 🎯 목표 달성!' : ''} · 🔥 ${streakCount()}일 연속</p>
      ${missed.length ? `<div class="missed"><div class="sec-title">틀렸던 문장 (복습 상자 1단계로)</div>${missed.map((id) => `<div class="missed-row"><span class="jp">${esc(CARDS[id].kana)}</span><small>${esc(CARDS[id].mean)}</small></div>`).join('')}</div>` : '<p class="goal-line">한 문장도 안 틀렸어요 👏</p>'}
    </div>`;
  const foot = $('#qFoot');
  foot.className = 'q-foot';
  foot.innerHTML = `<div class="row-btns"><button class="big-btn ghost" id="qAgain">🎲 새 문제로 또</button><button class="big-btn" id="qEnd">완료</button></div>`;
  const args = Q.args;
  $('#qAgain').onclick = () => startQuiz(Object.assign({}, args, typeof args.regen === 'function' ? args.regen() : {}));
  $('#qEnd').onclick = closeQuiz;
}

/* ───────────── 테스트 탭 ───────────── */
function renderTest() {
  const view = $('#view-test');
  const learned = learnedIds().length, total = Object.values(CARDS).filter((c) => !c.extra).length;
  const due = dueIds().length, xp = todayXp();
  view.innerHTML = `
    <div class="stat-grid four">
      <div class="stat"><b>${xp}<small>/${DAILY_GOAL}</small></b><span>오늘 XP</span><div class="mini-bar"><i style="width:${Math.min(100, (xp / DAILY_GOAL) * 100)}%"></i></div></div>
      <div class="stat"><b>${streakCount()}</b><span>🔥 연속일</span></div>
      <div class="stat"><b>${learned}<small>/${total}</small></b><span>배운 문장</span></div>
      <div class="stat"><b>${masteredCount()}</b><span>🏅 마스터</span></div>
    </div>
    <div class="test-list">
      <button class="test-big primary" data-t="due" ${due ? '' : 'disabled'}>
        <span class="tb-ico">🔁</span><span><b>오늘의 복습 테스트</b><small>${due ? `복습할 때가 된 문장 ${due}개 · 맞히면 다음 복습이 1→2→4→7→15일 뒤로` : '오늘 복습할 문장 끝! 아래 랜덤 테스트로 더 해요'}</small></span>
      </button>
      <button class="test-big" data-t="random" ${learned >= 4 ? '' : 'disabled'}>
        <span class="tb-ico">🎲</span><span><b>랜덤 테스트</b><small>${learned >= 4 ? '배운 문장 중 10문제 · 원할 때마다 계속' : '카드를 4장 이상 넘기면 열려요'}</small></span>
      </button>
      <button class="test-big" data-t="wrong" ${S.wrong.length ? '' : 'disabled'}>
        <span class="tb-ico">😵</span><span><b>오답 테스트</b><small>${S.wrong.length ? `틀렸던 문장 ${S.wrong.length}개 · 맞히면 오답 노트에서 빠져요` : '오답 노트가 비어 있어요'}</small></span>
      </button>
      <button class="test-big" data-t="weak" ${learned >= 4 ? '' : 'disabled'}>
        <span class="tb-ico">🎯</span><span><b>약점 집중</b><small>자주 틀린 문장·복습 상자 낮은 문장 10개</small></span>
      </button>
    </div>
    <div class="sec-title">주차별 시험 (아직 안 배운 문장 포함)</div>
    <div class="week-tests">
      ${[1, 2, 3].map((w) => `<button class="chip" data-week="${w}">${w}주차 · ${WEEK_INFO[w].name}</button>`).join('')}
      <button class="chip" data-week="all">🔥 전체 15문제</button>
    </div>`;

  const go = (title, pick, extra = {}) => startQuiz(Object.assign({ title, regen: () => ({ ids: pick() }), ids: pick() }, extra));
  view.querySelector('[data-t=due]').onclick = () => go('복습 테스트', () => shuffle(dueIds()).slice(0, 15));
  view.querySelector('[data-t=random]').onclick = () => go('랜덤 테스트', () => shuffle(learnedIds()).slice(0, 10));
  view.querySelector('[data-t=wrong]').onclick = () => go('오답 테스트', () => shuffle(S.wrong.filter((id) => CARDS[id])).slice(0, 15), { mode: 'wrong' });
  view.querySelector('[data-t=weak]').onclick = () => go('약점 집중', () => {
    const score = (id) => { const r = S.srs[id]; return r.box * 2 - r.ng + Math.random(); };
    return learnedIds().sort((a, b) => score(a) - score(b)).slice(0, 10);
  });
  view.querySelectorAll('[data-week]').forEach((b) => (b.onclick = () => {
    const w = b.dataset.week;
    const pool = () => Object.values(CARDS).filter((c) => !c.extra && (w === 'all' || c.week === Number(w))).map((c) => c.id);
    go(w === 'all' ? '전체 시험' : `${w}주차 시험`, () => shuffle(pool()).slice(0, w === 'all' ? 15 : 12));
  }));
}

function initQuiz() {
  srsInit();
  $('#qClose').onclick = () => {
    if (Q && Q.i < Q.items.length && Q.done > 0 && !confirm('시험을 그만둘까요? 이번 시험 기록은 저장되지 않아요.')) return;
    closeQuiz();
  };
}
