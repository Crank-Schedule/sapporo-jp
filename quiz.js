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
    if (d && !d.review) d.cards.forEach((_, i) => { const id = `${day}-${i}`; if (!S.srs[id]) S.srs[id] = { box: 1, due: todayStr(), ok: 0, ng: 0 }; S.srs[id].t = 1; });
  });
  if (!S.teachV) {
    // 예전에는 시험에 한 번 나오기만 해도 '배운 문장'이 됐다. 카드로 본 것과 날을 두고 두 번 맞힌 것만 남긴다
    const ses = S.session, swiped = ses && ses.ids ? ses.ids.filter((id) => !ses.queue.includes(id)) : [];
    Object.entries(S.srs).forEach(([id, r]) => { if (r.box >= 2 || !(r.ok + r.ng) || swiped.includes(id)) r.t = 1; });
    S.teachV = 1;
  }
}
// t = 카드로 보고 배웠다는 표시. 이게 있어야 시험에 나온다
function srsSeen(id) { (S.srs[id] = S.srs[id] || { box: 0, due: todayStr(), ok: 0, ng: 0 }).t = 1; }
const taught = (id) => !!(S.srs[id] && S.srs[id].t);
const kanaKnown = (id) => !!((S.kana || {})[id] && S.kana[id].ok);
const isNew = (id) => (CARDS[id] ? !taught(id) : id.startsWith('k:') ? !kanaKnown(id) : id.startsWith('r:') && !replyKnown(id));
const wrongIds = () => S.wrong.filter((id) => CARDS[id] && taught(id));
function srsMark(id, ok) {
  const r = S.srs[id] || { box: 0, ok: 0, ng: 0 };
  if (ok) {
    r.ok++;
    // 복습일이 안 된 문장은 맞혀도 단계를 올리지 않는다 (하루에 여러 번 봐도 간격이 유지되게)
    if (r.due && r.due > todayStr()) { S.srs[id] = r; return; }
    r.box = Math.min(SRS_DAYS.length - 1, r.box + 1);
    if (r.box >= 2) S.wrong = S.wrong.filter((w) => w !== id); // 날을 두고 두 번 맞히면 오답 노트에서 뺀다
  }
  else { r.box = 0; r.ng++; if (!S.wrong.includes(id)) S.wrong.push(id); }
  r.due = addDays(todayStr(), SRS_DAYS[r.box]);
  S.srs[id] = r;
}
const learnedIds = () => Object.keys(S.srs).filter((id) => CARDS[id] && taught(id));
const dueIds = () => learnedIds().filter((id) => S.srs[id].due <= todayStr());
// 복습할 때가 된 것 중 급한 순서로 n개: 간격에 비해 많이 밀린 것, 메뉴 단어보다 문장을 먼저
function dueTop(n, test = () => true) {
  const t = todayStr();
  const score = (id) => {
    const r = S.srs[id], c = CARDS[id];
    return -(dayDiff(r.due, t) + 1) / (SRS_DAYS[r.box] + 1) - (c.menu ? 0 : 0.5) - Math.random() * 0.3;
  };
  return weakest(dueIds().filter((id) => test(id)), score, n);
}
const masteredCount = () => learnedIds().filter((id) => S.srs[id].box >= 4).length;
function addXp(n, t = todayStr()) { S.xp += n; S.xpByDay[t] = (S.xpByDay[t] || 0) + n; }
const todayXp = () => (S.xpByDay && S.xpByDay[todayStr()]) || 0;

/* ───────────── 문장 조립용 조각 나누기 ───────────── */
const KEEP_WORDS = ['ありがとう', 'こんにちは', 'すみません', 'ごちそうさま', 'いらっしゃい', 'おかわり', 'おはし', 'かいせん',
  'ちかてつ', 'にほんご', 'にもつ', 'はらい', 'ぶんが', 'しちゃく', 'かんこくご', 'ジンギスカン', 'ににんまえ', 'ほかの', 'ちゅうもん', 'いちど',
  'おねがい', 'できます', 'からいものは', 'のは', 'ごちそうさまでした', 'でんしゃ'];
const ENDINGS = ['もらえますか', 'できますか', 'おねがいします', 'ください', 'ですか', 'です'];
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

/* ───────────── 글자 · 금액 카드 ───────────── */
const toKata = (h) => h.replace(/[\u3041-\u3096]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) + 0x60));
let _kana = null;
function kanaCards() {
  if (_kana) return _kana;
  _kana = {};
  Object.entries(KANA_SETS).forEach(([set, def]) => def.rows.forEach((row) => row.forEach((cell) => {
    if (!cell) return;
    [['h', cell[0]], ['k', toKata(cell[0])]].forEach(([script, ch]) => {
      const id = `k:${ch}`;
      _kana[id] = { id, jp: ch, kana: ch, pron: cell[1], mean: cell[1], kanaItem: true, script, set };
    });
  })));
  return _kana;
}
const KANA_DIGIT = ['', 'いち', 'に', 'さん', 'よん', 'ご', 'ろく', 'なな', 'はち', 'きゅう'];
const KANA_HUND = ['', 'ひゃく', 'にひゃく', 'さんびゃく', 'よんひゃく', 'ごひゃく', 'ろっぴゃく', 'ななひゃく', 'はっぴゃく', 'きゅうひゃく'];
const KANA_THOU = ['', 'せん', 'にせん', 'さんぜん', 'よんせん', 'ごせん', 'ろくせん', 'ななせん', 'はっせん', 'きゅうせん'];
function yenKana(n) {
  const man = Math.floor(n / 10000), th = Math.floor(n / 1000) % 10, hu = Math.floor(n / 100) % 10, te = Math.floor(n / 10) % 10, on = n % 10;
  let s = '';
  if (man) s += KANA_DIGIT[man] + 'まん';
  s += KANA_THOU[th] + KANA_HUND[hu];
  if (te) s += (te === 1 ? '' : KANA_DIGIT[te]) + 'じゅう';
  if (on) s += on === 4 ? 'よ' : KANA_DIGIT[on];
  return s + 'えん';
}
const PRICE_LEVELS = {
  easy: { name: '쉬움 · 100~990엔', gen: () => (10 + Math.floor(Math.random() * 90)) * 10 },
  mid: { name: '보통 · 1,000~9,990엔', gen: () => (100 + Math.floor(Math.random() * 900)) * 10 },
  hard: { name: '어려움 · 1만~5만 엔', gen: () => (100 + Math.floor(Math.random() * 400)) * 100 + (Math.random() < 0.5 ? 0 : 50) },
};
const newPriceId = (level) => `p:${level}:${PRICE_LEVELS[level].gen()}`;
// 시간 듣기: 4·7·9시처럼 읽는 법이 특별한 것까지
const HOUR_KANA = ['', 'いちじ', 'にじ', 'さんじ', 'よじ', 'ごじ', 'ろくじ', 'しちじ', 'はちじ', 'くじ', 'じゅうじ', 'じゅういちじ', 'じゅうにじ'];
const MIN_KANA = { 0: '', 5: 'ごふん', 10: 'じゅっぷん', 15: 'じゅうごふん', 20: 'にじゅっぷん', 30: 'さんじゅっぷん', 40: 'よんじゅっぷん', 45: 'よんじゅうごふん', 50: 'ごじゅっぷん' };
const HOUR_NEAR = { 1: [7, 8], 7: [1, 11], 4: [1, 10], 9: [6, 10], 10: [9, 4], 11: [1, 12], 12: [2, 11], 2: [12, 5], 3: [4, 1], 5: [9, 6], 6: [9, 5], 8: [7, 1] };
const koTime = (h, m) => `${h}시${m ? ` ${m}분` : ''}`;
const sample = (a) => a[Math.floor(Math.random() * a.length)];
const timeItems = (n) => shuffle(Object.keys(HOUR_NEAR)).slice(0, n).map((h) => makeItem(`t:${h}:${sample(Object.keys(MIN_KANA))}`, 'tread'));
function timeOthers(c) {
  const h2 = shuffle(HOUR_NEAR[c.h]), m2 = shuffle(Object.keys(MIN_KANA).map(Number).filter((m) => m !== c.m));
  return [koTime(h2[0], c.m), koTime(c.h, m2[0]), koTime(h2[1], m2[1])];
}
// 한국어 발음 (숫자·시간)
const KO_DIGIT = ['', '이치', '니', '산', '욘', '고', '로쿠', '나나', '하치', '큐-'];
const KO_HUND = ['', '햐쿠', '니햐쿠', '산뱌쿠', '욘햐쿠', '고햐쿠', '롭퍄쿠', '나나햐쿠', '합퍄쿠', '큐-햐쿠'];
const KO_THOU = ['', '센', '니센', '산젠', '욘센', '고센', '로쿠센', '나나센', '핫센', '큐-센'];
const KO_HOUR = ['', '이치지', '니지', '산지', '요지', '고지', '로쿠지', '시치지', '하치지', '쿠지', '쥬-지', '쥬-이치지', '쥬-니지'];
const KO_MIN = { 0: '', 5: '고훙', 10: '쥽풍', 15: '쥬-고훙', 20: '니쥽풍', 30: '산쥽풍', 40: '욘쥽풍', 45: '욘쥬-고훙', 50: '고쥽풍' };
function yenKo(n) {
  const man = Math.floor(n / 10000), te = Math.floor(n / 10) % 10, on = n % 10;
  return [man ? `${KO_DIGIT[man]}망` : '', KO_THOU[Math.floor(n / 1000) % 10], KO_HUND[Math.floor(n / 100) % 10],
    te ? `${te === 1 ? '' : KO_DIGIT[te]}쥬-` : '', on ? (on === 4 ? '요' : KO_DIGIT[on]) : '', '엔'].filter(Boolean).join(' ');
}
function getCard(id) {
  if (id.startsWith('g:')) { const p = patBy(id.slice(2)); return p && { id, jp: p.form, kana: p.form, pron: p.pron, mean: p.mean, rule: p }; }
  if (id.startsWith('t:')) {
    const [h, m] = id.split(':').slice(1).map(Number);
    return { id, jp: `${h}時${m ? `${m}分` : ''}`, kana: HOUR_KANA[h] + MIN_KANA[m], pron: `${KO_HOUR[h]} ${KO_MIN[m]}`.trim(), mean: koTime(h, m), time: true, h, m };
  }
  if (id.startsWith('k:')) return kanaCards()[id];
  if (id.startsWith('r:')) {
    const x = replyTurn(id);
    return x && { id, jp: x[1].q[0], kana: x[1].q[1], pron: '', mean: x[1].q[2], rq: true, scene: x[0], ok: x[1].ok };
  }
  if (id.startsWith('p:')) {
    const [, level, n] = id.split(':'), v = Number(n);
    return { id, jp: `${v}円`, kana: yenKana(v), pron: yenKo(v), mean: `${v.toLocaleString()}엔`, price: v, level };
  }
  return CARDS[id];
}
function kanaOthers(card, key, n) {
  const all = Object.values(kanaCards()).filter((c) => c.script === card.script && c.id !== card.id && c.pron !== card.pron); // お/を, じ/ぢ처럼 소리가 같은 글자는 보기에서 제외
  const grp = KANA_CONFUSE.filter((g) => g.includes(card.jp)).join('');
  // 배운 글자를 보기로 먼저 쓴다
  const known = (c) => kanaKnown(c.id) || (Q && Q.taught.has(c.id));
  const learned = shuffle(all.filter(known));
  const conf = all.filter((c) => grp.includes(c.jp) && known(c));
  const same = shuffle(all.filter((c) => c.set === card.set));
  const seen = new Set([card[key]]), out = [];
  for (const c of [...shuffle(conf), ...learned.filter((c) => c.set === card.set), ...learned, ...same, ...shuffle(all)]) {
    if (!seen.has(c[key])) { seen.add(c[key]); out.push(c[key]); }
    if (out.length >= n) break;
  }
  return out;
}

/* ───────────── 질문에 대답하기 (롤플레잉 질문을 시험 문제로) ───────────── */
const replyTurn = (id) => { const [, s, i] = id.split(':'), sc = ROLEPLAY.find((x) => x.id === s); return sc && sc.turns[Number(i)] ? [sc, sc.turns[Number(i)]] : null; };
const replyAll = () => ROLEPLAY.flatMap((s) => s.turns.map((_, i) => `r:${s.id}:${i}`));
// 카드로 배운 말(질문이나 대답)이 들어 있거나, 그 상황을 연습했거나, 새로 배우기로 본 질문만 시험에 낸다
function replyKnown(id) {
  if ((S.rSeen || {})[id]) return true;
  const x = replyTurn(id);
  if (!x) return false;
  if ((S.rpDone || {})[x[0].id]) return true;
  const known = new Set(learnedIds().map((k) => CARDS[k].jp));
  return known.has(x[1].q[0]) || x[1].ok.some((o) => known.has(o[0]));
}
// 대답의 뜻: 같은 문장 카드가 있으면 그 뜻
const ansMean = (o) => { const k = Object.values(CARDS).find((x) => x.jp === o[0]); return k ? qm(k) : ''; };
// 보기: 다른 상황의 대답. 이 질문에도 말이 되는 상황은 빼서 정답이 둘이 되지 않게 한다 (롤플레잉과 같은 규칙)
function replyOpts(c) {
  const skip = [c.scene.id, ...(PICK_AVOID[c.scene.id] || [])], good = new Set(c.ok.map((o) => o[0]));
  const others = shuffle(PICK_POOL.filter(([s, jp]) => !skip.includes(s) && !good.has(jp))).slice(0, 3)
    .map(([s, jp]) => ROLEPLAY.find((r) => r.id === s).turns.flatMap((x) => x.ok).find((o) => o[0] === jp));
  const right = shuffle(c.ok)[0];
  return { right, opts: shuffle([right, ...others]) };
}
function pickReply(n, newMax = 1) {
  const all = shuffle(replyAll());
  const known = all.filter(replyKnown);
  const weak = (id) => -tutorMiss(id) + Math.random(); // 자주 틀린 질문부터
  return blend((k) => weakest(known, weak, k), all.filter((id) => !replyKnown(id)), n, newMax).map((id) => ({ id, type: 'reply' }));
}

/* ───────────── 튜터 기록 ───────────── */
// 영역별 최근 40번, 문장별 최근 8번의 정답(1)/오답(0)과, 틀린 문제 300개(무엇을 골랐는지)를 남긴다
const SKILL_OF = { listen: 'listen', klisten: 'listen', tlisten: 'listen', price: 'listen', meaning: 'read', pron: 'read', kread: 'read', tread: 'read',
  reverse: 'recall', kpick: 'recall', build: 'build', fill: 'build', speak: 'speak', reply: 'reply' };
function logAnswer(it, c, ok, picked) {
  if (c.daily) S.dailyOn = Object.assign({}, S.dailyOn, { [c.id]: todayStr() });
  const sk = SKILL_OF[it.type];
  if (!sk) return;
  S.skill = S.skill || {}; S.skill[sk] = ((S.skill[sk] || '') + (ok ? 1 : 0)).slice(-40);
  // 문장별 정답은 하루에 한 번만 센다. 방금 답을 보고 다시 맞힌 것은 익힌 것이 아니라서, 서로 다른 날 3번 맞혀야 '틀린 것'에서 빠진다
  const again = ok && (it.retry || it.hint || (S.histOk || {})[it.id] === todayStr());
  if (ok && !again) S.histOk = Object.assign(S.histOk || {}, { [it.id]: todayStr() });
  if (!it.id.startsWith('p:') && !again) { S.hist = S.hist || {}; S.hist[it.id] = ((S.hist[it.id] || '') + (ok ? 1 : 0)).slice(-8); }
  if (ok) return;
  const m = { t: todayStr(), id: it.id, ty: it.type };
  const p = pickedId(it, c, picked);
  if (p) m.p = p;
  const kana = c.rq && (ROLEPLAY.flatMap((r) => r.turns.flatMap((t) => t.ok)).find((o) => o[0] === picked) || [])[1]; // 고른 대답은 가나로
  if ((!p || c.rq) && picked != null && picked !== '') m.v = String(kana || picked).slice(0, 40); // 고른 대답, 말하기에서 들린 말, 금액 입력값
  (S.miss = S.miss || []).push(m);
  if (S.miss.length > 300) S.miss = S.miss.slice(-300);
}
// 최근에 틀릴수록 점수가 크다. 최근 3번 연달아 맞혔으면 극복한 것으로 본다
function tutorMiss(id) {
  const h = (S.hist || {})[id] || '';
  if (/111$/.test(h)) return 0;
  return [...h].reduce((n, x, i) => n + (x === '0' ? 1 + i / h.length : 0), 0);
}

/* ───────────── 기본 문형 ───────────── */
const patBy = (k) => PATTERNS.find((p) => p.k === k);
// 문장에서 문형 부분만 색을 입힌다
function patHl(c, text) {
  const m = c.pat && text.match(patBy(c.pat).re);
  return m ? `${esc(text.slice(0, m.index))}<b class="pt">${esc(m[0])}</b>` : esc(text);
}
const patNote = (c) => { const p = c.pat && patBy(c.pat); return p ? `<div class="pat-note">🧱 <span class="jp">${esc(p.form)}</span> = ${esc(p.mean)}</div>` : ''; };
// 빈칸 문제: 같은 자리에 오는 다른 끝말을 보기로 쓴다. 설명을 본 문형부터
function fillOpts(c) {
  const p = patBy(c.pat), m = c.kana.match(p.re), g = p.k === 'ii' && m[0] === 'いいですか' ? 'noun' : p.g;
  const seen = (x) => !!(S.patOn || {})[x.k];
  const others = shuffle(PATTERNS.filter((x) => x.g === g && x.k !== p.k && x.end !== m[0] && !(p.near || []).includes(x.k)));
  const ends = [...others.filter(seen), ...others.filter((x) => !seen(x))].slice(0, 3).map((x) => x.end);
  return { head: c.kana.slice(0, m.index), answer: m[0], g, opts: shuffle([m[0], ...ends]) };
}
const endMean = (end, g) => { const p = PATTERNS.find((x) => x.end === end && x.g === g); return p ? p.mean : ''; };
// 문형 설명 카드의 예문을 차례로 들려준다
async function sayPat(p, alive, rate) {
  for (const e of p.ex.slice(0, 3)) {
    if (!alive()) return;
    await speak(e[0], rate, Q ? Q.who : undefined);
    if (!alive()) return;
    await nap(500);
  }
}
const patExHtml = (p, n = p.ex.length) => p.ex.slice(0, n).map((e, i) => `<div class="pat-ex"><div class="jp">${patHl({ pat: p.k }, e[1])}</div><small>${esc(S.hidePron ? e[3] : `${e[2]} · ${e[3]}`)}</small></div>`).join('');

/* ───────────── 낱말 풀이 · 코치 ───────────── */
const GLOSS_MAX = Math.max(...Object.keys(GLOSS).map((k) => k.length));
// 문장을 아는 낱말로 쪼갠다 (긴 것 먼저). います 속의 いま처럼 말 중간에 우연히 든 것은 뺀다
function wordsOf(c) {
  if (c.menu || c.kanaItem || c.rq || c.price || c.time) return [];
  const out = [], k = c.kana;
  for (let i = 0; i < k.length;) {
    let n = Math.min(GLOSS_MAX, k.length - i);
    while (n > 1 && !(Object.hasOwn(GLOSS, k.slice(i, i + n)) && (k.slice(i, i + n) !== 'いま' || !i))) n--;
    if (n > 1) { const w = k.slice(i, i + n); if (!out.some((x) => x.w === w)) out.push({ w, ko: GLOSS[w][0], cue: GLOSS[w][1] || '' }); }
    i += n;
  }
  return out.length === 1 && out[0].w === k && !out[0].cue ? [] : out;
}
// 카드에 붙는 작은 낱말 풀이. 실마리는 긴 문장에서 자리를 너무 먹지 않게 두 개까지
function wordsHtml(c) {
  const ws = wordsOf(c);
  if (!ws.length) return '';
  const cues = ws.filter((x) => x.cue).slice(0, 2);
  return `<div class="words"><div class="w-row">${ws.map((x) => `<span><b class="jp">${esc(x.w)}</b> ${esc(x.ko)}</span>`).join('')}</div>${cues.length ? `<div class="w-cue">💡 ${cues.map((x) => `${ws.length > 1 ? `<span class="jp">${esc(x.w)}</span>: ` : ''}${esc(x.cue)}`).join('<br>')}</div>` : ''}</div>`;
}
// 자주 틀리는 말을 다시 가르치는 카드: 어디서 막혔는지 → 낱말을 하나씩 눌러 듣기 → 헷갈린 말과 비교
function coachHtml(id, c) {
  const m = lastMiss(id), x = m && m.p && getCard(m.p), ws = wordsOf(c);
  const why = !m ? '' : m.ty === 'speak' ? '발음에서 자주 막혔어요. 🐢로 듣고, 낱말부터 하나씩 따라 말해 보세요.'
    : /listen$/.test(m.ty) ? '귀로 들을 때 자주 놓쳤어요. 🐢로 두 번 듣고 뜻을 떠올려 보세요.'
      : m.ty === 'build' || m.ty === 'fill' ? '순서와 끝말에서 막혔어요. 끝말을 먼저 정하고 앞을 채워 보세요.' : '';
  const vs = x && x.id !== id && !c.rq ? `<div class="co-vs"><small>이 말과 헷갈렸어요</small><div><b class="jp">${esc(label(x))}</b> ${esc(x.kanaItem ? x.pron : x.mean)}</div><div class="me"><b class="jp">${esc(label(c))}</b> ${esc(c.kanaItem ? c.pron : c.mean)}</div></div>` : '';
  return `<div class="coach">${why ? `<p>${why}</p>` : ''}${ws.length ? `<div class="co-words">${ws.map((w) => `<button data-word="${esc(w.w)}"><span><b class="jp">${esc(w.w)}</b> ${esc(w.ko)}</span>${w.cue ? `<small>${esc(w.cue)}</small>` : ''}</button>`).join('')}</div>` : ''}${vs}</div>`;
}

/* ───────────── 문제 만들기 ───────────── */
// 시험용 뜻: 괄호 속 힌트(예: "(~쿠다사이)")는 정답을 흘리니 뺀다
const qm = (c) => c.mean.replace(/\s*\([^)]*\)/g, '').trim();
// 문제에 보여줄 글자: 메뉴판은 실제 표기(한자·가타카나), 문장은 가나
const face = (c) => (c.menu ? c.jp : c.kana);
function pickOthers(card, key, n) {
  const val = (c) => (key === 'mean' ? qm(c) : key === 'face' ? face(c) : c[key]);
  const pool = shuffle(Object.values(CARDS).filter((c) => c.id !== card.id && !c.extra && !!c.menu === !!card.menu && val(c) !== val(card)));
  const same = pool.filter((c) => c.cat === card.cat && c.clerk === card.clerk);
  const seen = new Set([val(card)]), out = [];
  const old = (c) => taught(c.id); // 오답 보기도 배운 말부터
  for (const c of [...same.filter(old), ...pool.filter(old), ...same, ...pool]) {
    if (!seen.has(val(c))) { seen.add(val(c)); out.push(val(c)); }
    if (out.length >= n) break;
  }
  return out;
}
/* ───────────── 지금 상황 (말하기·듣기를 못 할 때) ───────────── */
const QUIET = {
  '': { name: '다 가능', desc: '말하기·듣기·읽기가 모두 섞여 나와요', mix: '오늘의 믹스' },
  speak: { name: '🤐 말 못 함', desc: '지하철·사무실에서 이어폰 꽂고. 듣고 고르기·읽기·문장 조립만 나와요', mix: '듣기 반복 연습' },
  listen: { name: '🔇 못 들음', desc: '이어폰이 없을 때. 소리 없이 읽고 말하기로 나와요', mix: '읽고 말하기 반복 연습' },
  both: { name: '🤫 둘 다 못 함', desc: '조용한 곳에서. 소리도 마이크도 없이 눈과 손으로만 풀어요', mix: '조용히 반복 연습' },
};
const noSpeak = () => S.quiet === 'speak' || S.quiet === 'both' || Date.now() < (S.speakOffUntil || 0);
const noListen = () => S.quiet === 'listen' || S.quiet === 'both' || Date.now() < (S.listenOffUntil || 0);
const quietKey = () => (noSpeak() && noListen() ? 'both' : noSpeak() ? 'speak' : noListen() ? 'listen' : '');
function quietBox(box, onChange) {
  const cur = quietKey();
  box.innerHTML = `<div class="sec-title">지금 상황</div>
    <div class="quiet-opts">${Object.entries(QUIET).map(([k, m]) => `<button class="${k === cur ? 'on' : ''}" aria-pressed="${k === cur}" data-quiet="${k}">${m.name}</button>`).join('')}</div>
    <p class="tr-desc">${QUIET[cur].desc}</p>`;
  box.querySelectorAll('[data-quiet]').forEach((b) => (b.onclick = () => {
    S.quiet = b.dataset.quiet; S.speakOffUntil = 0; S.listenOffUntil = 0; save();
    onChange();
  }));
}
const canSpeakQ = () => !!SR && S.speakQ !== false && !noSpeak();
function typesFor(card) {
  const ts = allTypes(card);
  return noListen() ? ts.filter((t) => !/listen$/.test(t)) : ts;
}
function allTypes(card) {
  if (card.kanaItem) return ['kread', 'kread', 'kpick', 'klisten'];
  if (card.rq) return ['reply'];
  if (card.price) return ['price'];
  if (card.time) return ['tlisten', 'tread'];
  if (card.menu) return ['meaning', 'pron', 'reverse', 'listen'];
  if (card.clerk) return ['meaning', 'listen', 'listen', 'reverse']; // 점원 말은 알아듣기 위주
  const t = ['meaning', 'reverse', 'listen', 'pron'];
  if (chunks(card.kana).length >= 3) t.push('build', 'build');
  if (card.pat && (S.patOn || {})[card.pat]) t.push('fill'); // 문형 설명을 본 뒤부터
  if (canSpeakQ()) t.push(...(noListen() ? ['speak', 'speak', 'speak'] : ['speak']));
  else if (noSpeak()) t.push('listen', 'listen'); // 말 못 할 땐 듣기를 더 자주
  return t;
}
function makeItem(id, avoid) {
  let ts = typesFor(getCard(id));
  if (ts.some((t) => t !== avoid)) ts = ts.filter((t) => t !== avoid);
  return { id, type: ts[Math.floor(Math.random() * ts.length)] };
}

// 아직 덜 외운 말은 보고 고르는 쉬운 문제부터. 떠올려서 만드는 문제는 그 뒤에
const EASY = ['meaning', 'listen', 'kread', 'klisten', 'tread', 'reply', 'price'];
const isRaw = (id) => !!CARDS[id] && !((S.srs[id] || {}).box >= 1);
function easyItem(id, avoid) {
  const ts = typesFor(getCard(id)).filter((t) => EASY.includes(t)), other = ts.filter((t) => t !== avoid);
  return ts.length ? { id, type: sample(other.length ? other : ts) } : makeItem(id, avoid);
}

/* ───────────── 효과음 · 진동 ───────────── */
let actx = null;
const FX_MS = 480; // 효과음이 끝난 뒤에 정답 음성을 튼다
// 정답 = 밝게 올라가는 '딩동댕', 오답 = 부드럽게 내려가는 작은 '동-동'. 혼나는 느낌이 들지 않게 작고 둥근 소리만 쓴다
function fxTone(ctx, ok, t) {
  const out = ctx.createGain(); out.gain.value = ok ? 0.7 : 0.3; out.connect(ctx.destination);
  const notes = ok ? [[784, 0, 0.16], [1047, 0.1, 0.18], [1568, 0.2, 0.32]] : [[523, 0, 0.2], [440, 0.14, 0.32]];
  notes.forEach(([f, at, len]) => [['sine', 1, 0.8], ok ? ['triangle', 2, 0.2] : ['sine', 2, 0.08]].forEach(([type, mul, vol]) => {
    const o = ctx.createOscillator(), g = ctx.createGain(), s = t + at;
    o.type = type; o.frequency.value = f * mul;
    g.gain.setValueAtTime(0.0001, s);
    g.gain.exponentialRampToValueAtTime(vol, s + (ok ? 0.012 : 0.03));
    g.gain.exponentialRampToValueAtTime(0.0001, s + len);
    o.connect(g).connect(out); o.start(s); o.stop(s + len + 0.02);
  }));
}
const fxOn = () => S.sound !== false && !noListen();
function feedbackFx(ok) {
  if (navigator.vibrate) navigator.vibrate(ok ? 25 : 15);
  if (!fxOn()) return;
  try {
    if (!actx || actx.state === 'closed') actx = new (window.AudioContext || window.webkitAudioContext)();
    const play = () => fxTone(actx, ok, actx.currentTime + 0.01);
    // 앱을 내렸다 올리거나 마이크를 쓰면 폰이 소리 장치를 재운다. 깨운 뒤에 튼다
    if (actx.state === 'running') play(); else actx.resume().then(play).catch(() => {});
  } catch {}
}

/* ───────────── 시험 진행 ───────────── */
let Q = null;
const COMFORT = ['괜찮아요, 정답은', '아까워요, 정답은', '다시 보면 돼요. 정답은'];
const PRAISE = ['정답!', '좋아요!', '완벽해요!', '그거예요!', 'すごい!', 'いいね!'];

function startQuiz(args) {
  const { ids = [], perCard = 1, extra = [] } = args;
  let items = (args.items || []).slice();
  ids.forEach((id) => {
    const a = isRaw(id) ? easyItem(id) : makeItem(id);
    items.push(a);
    if (perCard > 1) items.push(Object.assign(makeItem(id, a.type), { late: true }));
  });
  extra.forEach((id) => items.push(isRaw(id) ? easyItem(id) : makeItem(id)));
  // 방금 새로 배운 말을 한 번만 물을 때는 쉬운 형식으로 (문형 빈칸은 그대로)
  (args.extraItems || []).forEach((it) => items.push(it));
  items = items.map((it) => (isNew(it.id) && CARDS[it.id] && it.type !== 'fill' ? Object.assign(easyItem(it.id), it.late && { late: true }) : it));
  // 같은 말의 두 번째(어려운) 문제는 뒤쪽으로 보낸다
  items = items.map((it) => [Math.random() + (it.late ? 0.6 : 0), it]).sort((a, b) => a[0] - b[0]).map(([, { late, ...it }]) => it);
  // 처음 보는 말은 문제로 내기 전에 카드로 먼저 보여 준다
  const fresh0 = [...new Set([...ids, ...extra, ...items.map((it) => it.id)])].filter(isNew);
  // 오늘의 문형은 이미 배웠어도 그날 처음엔 설명 카드를 다시 보여 주고, 바로 뒤에 그 문형의 새 예문을 붙인다
  const rules = (args.pats || []).filter((k) => (S.patOn || {})[k] !== todayStr());
  const mine = (k) => fresh0.filter((id) => id.startsWith(`g-${k}-`));
  const lead = rules.flatMap((k) => [`g:${k}`, ...mine(k)]);
  const fresh = fresh0.filter((id) => !lead.includes(id));
  for (let i = 1; i < items.length; i++) {           // 같은 문장 연달아 나오지 않게
    if (items[i].id === items[i - 1].id) {
      const j = items.findIndex((x, k) => k > i && x.id !== items[i].id && (!items[k + 1] || items[k + 1].id !== items[i].id));
      if (j > 0) [items[i], items[j]] = [items[j], items[i]];
    }
  }
  if (!items.length) return toast('시험 볼 문장이 없어요');
  const total = items.length;
  // 새 말은 한꺼번에 몰아서 보여 주지 않고, 제 문제가 나오기 두 문제 앞에서 하나씩 보여 준다
  const before = (id, card) => items.splice(Math.max(0, items.findIndex((it) => it.id === id && it.type !== 'teach') - 2), 0, card);
  // 한 번 묻고 끝나면 잊으니, 새 말 세 개까지는 조금 뒤에 한 번 더 (점수에는 안 들어간다)
  fresh.filter((id) => CARDS[id] && items.filter((it) => it.id === id).length === 1).slice(0, 3).forEach((id) => {
    const i = items.findIndex((it) => it.id === id), at = Math.min(items.length, i + 6);
    if (at - i > 2) items.splice(at, 0, Object.assign(easyItem(id, items[i].type), { drill: true }));
  });
  fresh.forEach((id) => before(id, { id, type: 'teach' }));
  // 자주 틀리는 말은 묻기 전에 먼저 다시 가르친다
  const hard = [...new Set(items.filter((it) => it.type !== 'teach').map((it) => it.id))].filter((id) => !isNew(id) && tutorMiss(id) >= 2).sort((a, b) => tutorMiss(b) - tutorMiss(a)).slice(0, args.coach || 2);
  hard.forEach((id) => before(id, { id, type: 'teach', coach: true }));
  Q = { args, items: [...lead.map((id) => ({ id, type: 'teach' })), ...items], total, taught: new Set(), hinted: new Set(), done: 0, i: 0, firstOk: 0, wrongIds: new Set(), seen: new Set(), before: new Set(), combo: 0, bestCombo: 0, xp: 0, start: Date.now() };
  openQuiz();
}
function openQuiz() {
  $('#quiz').classList.remove('hidden');
  if (quietKey()) toast(`${QUIET[quietKey()].name} 모드로 나와요`);
  renderQ();
}

/* 중간에 나간 시험 이어서 풀기 */
const quizRest = () => Q.items.slice(Q.i + (Q.answered ? 1 : 0));
const leftOf = (r) => r.items.filter((it) => it.type !== 'teach').length;
function keepRest() {
  S.resume = { title: Q.args.title, day: Q.args.day || null, mode: Q.args.mode || null, on: todayStr(), items: quizRest(), total: Q.total, done: Q.done, firstOk: Q.firstOk,
    best: Q.bestCombo, wrong: [...new Set([...Q.before, ...Q.wrongIds])], sec: Math.round((Date.now() - Q.start) / 1000) };
}
// 어제 풀던 것까지만 이어 준다. 더 지나면 새로 푸는 편이 낫다
function resumable() {
  const r = S.resume;
  return r && Array.isArray(r.items) && dayDiff(r.on, todayStr()) <= 1 && r.items.every((it) => getCard(it.id)) ? r : null;
}
function resumeQuiz() {
  const r = resumable();
  if (!r) return;
  const args = r.day ? dayQuizArgs(r.day) : { title: r.title, mode: r.mode };
  Q = { args, items: r.items.map((it) => ({ ...it })), total: r.total, taught: new Set(), hinted: new Set(), done: r.done, i: 0, firstOk: r.firstOk, wrongIds: new Set(), seen: new Set(), before: new Set(r.wrong),
    combo: 0, bestCombo: r.best, xp: 0, start: Date.now() - r.sec * 1000 };
  openQuiz();
}

function closeQuiz() {
  stopListen(); hush();
  if (Q && !Q.saved && Q.seen.size) {
    const left = quizRest().length;
    saveQuiz();
    if (!left) { markStudiedToday(); save(); if (Q.args.onFinish) Q.args.onFinish(); } // 마지막 문제까지 풀고 바로 닫은 경우
    toast(left ? '푼 만큼 저장했어요. 이어서 풀 수 있어요' : `시험 완료! +${Q.xp} XP`);
  }
  $('#quiz').classList.add('hidden');
  Q = null;
  renderTop();
  const active = document.querySelector('.tab.active');
  if (active) showView(active.dataset.view);
}

const promptAudio = (c) => noListen() ? '' : `<button class="q-audio" data-say>🔊</button><button class="q-audio slow" data-slow>🐢</button>`;

function renderQ() {
  stopListen();
  if (Q.i >= Q.items.length) return finishQuiz();
  let it = Q.items[Q.i];
  // 시험 도중 말하기·듣기를 끄면 남은 문제도 다른 형식으로 바꾼다
  if ((noListen() && /listen$/.test(it.type)) || (it.type === 'speak' && !canSpeakQ())) {
    it = Q.items[Q.i] = Object.assign(makeItem(it.id, it.type), { retry: it.retry, drill: it.drill });
  }
  const c = getCard(it.id);
  Q.answered = false; Q.sel = []; Q.tries = 0;
  const who = Q.who = someone(); // 문제마다 다른 사람, 같은 문제 안에서는 같은 사람
  $('#qProg').style.width = `${(Q.done / Q.total) * 100}%`;
  $('#qCombo').textContent = Q.combo >= 2 ? `🔥 ${Q.combo}` : '';
  const foot = $('#qFoot');
  foot.className = 'q-foot'; foot.innerHTML = '';
  let h = it.retry ? '<div class="q-retry">↻ 아까 틀린 문장</div>' : '';
  let opts = null, answer = null, autoSay = false;

  if (it.type === 'teach' && c.rule) {
    const p = c.rule;
    h += `<div class="q-label">🧱 오늘의 기본 문형 <small>(조금 뒤에 문제로 나와요)</small></div>
      <div class="q-prompt q-teach"><div class="pat-form jp">${esc(p.form)}</div><div class="teach-pron">${esc(p.pron)}</div>
      <div class="q-ko">${esc(p.mean)}</div><div class="pat-en">${esc(p.en)}</div>
      <div class="pat-exs">${patExHtml(p, 3)}</div><p class="tr-desc">${esc(p.tip)}</p>
      <div class="q-audios">${promptAudio(c)}</div></div>`;
    foot.innerHTML = `<button class="big-btn" id="qTeach">${(Q.items[Q.i + 1] || {}).type === 'teach' ? '다음' : '문제 풀기'}</button>`;
    autoSay = true;
  } else if (it.type === 'teach' && c.rq) {
    h += `<div class="q-label">${it.coach ? '🧑‍🏫 다시 배우기' : '🆕 새로 배우기'} <small>(조금 뒤에 문제로 나와요)</small></div>
      <div class="q-prompt q-teach"><div class="teach-kind">${c.scene.icon} ${esc(c.scene.name)} · 👂 점원이 이렇게 물어요</div>
      <div class="q-kana jp">${esc(c.kana)}</div><div class="q-ko">${esc(c.mean)}</div>
      <div class="q-audios">${promptAudio(c)}</div>
      <div class="teach-reply">💬 이렇게 대답해요<br>${c.ok.slice(0, 3).map((o) => `<span class="jp">${esc(o[1])}</span> · ${esc(o[2])}${ansMean(o) ? ` (${esc(ansMean(o))})` : ''}`).join('<br>')}</div></div>`;
    foot.innerHTML = `<button class="big-btn" id="qTeach">${(Q.items[Q.i + 1] || {}).type === 'teach' ? '다음' : '문제 풀기'}</button>`;
    autoSay = true;
  } else if (it.type === 'teach') {
    h += `<div class="q-label">${it.coach ? '🧑‍🏫 다시 배우기' : '🆕 새로 배우기'} <small>(조금 뒤에 문제로 나와요)</small></div>
      <div class="q-prompt q-teach"><div class="teach-kind">${c.kanaItem ? (c.script === 'h' ? '히라가나' : '가타카나') : c.menu ? '📋 메뉴판·간판' : c.clerk ? '👂 점원이 하는 말' : '🗣️ 내가 하는 말'}</div>
      ${c.kanaItem ? `<div class="q-char jp">${esc(c.jp)}</div>` : `<div class="q-kana jp">${patHl(c, c.jp)}</div>${c.jp !== c.kana ? `<div class="q-jp jp">${patHl(c, c.kana)}</div>` : ''}`}
      <div class="teach-pron">${esc(c.pron)}</div>${c.kanaItem ? '' : `<div class="q-ko">${esc(c.mean)}</div>`}${patNote(c)}${it.coach ? '' : wordsHtml(c)}
      ${c.reply ? `<div class="teach-reply">💬 대답: <span class="jp">${esc(c.reply[0])}</span><br>${esc(c.reply[1])} · ${esc(c.reply[2])}</div>` : ''}
      <div class="q-audios">${promptAudio(c)}</div></div>${it.coach ? coachHtml(it.id, c) : ''}`;
    foot.innerHTML = `<button class="big-btn" id="qTeach">${(Q.items[Q.i + 1] || {}).type === 'teach' ? '다음' : '문제 풀기'}</button>`;
    autoSay = true;
  } else if (it.type === 'meaning') {
    h += `<div class="q-label">이 말의 뜻은?</div>
      <div class="q-prompt"><div class="q-kana jp">${esc(face(c))}</div>${!c.menu && c.jp !== c.kana ? `<div class="q-jp jp">${esc(c.jp)}</div>` : ''}
      <div class="q-audios">${promptAudio(c)}</div></div>`;
    answer = qm(c); opts = shuffle([qm(c), ...pickOthers(c, 'mean', 3)]); autoSay = true;
  } else if (it.type === 'listen') {
    h += `<div class="q-label">듣고 뜻을 고르세요</div>
      <div class="q-prompt"><button class="q-audio big" data-say>🔊</button><button class="q-audio slow" data-slow>🐢 천천히</button></div>`;
    answer = qm(c); opts = shuffle([qm(c), ...pickOthers(c, 'mean', 3)]); autoSay = true;
  } else if (it.type === 'reverse') {
    h += `<div class="q-label">일본어로 고르세요</div>
      <div class="q-prompt"><div class="q-ko">${esc(qm(c))}</div></div>`;
    answer = face(c); opts = shuffle([face(c), ...pickOthers(c, 'face', 3)]);
  } else if (it.type === 'pron') {
    h += `<div class="q-label">어떻게 읽을까요? <small>(${c.menu ? '메뉴판·간판' : '히라가나'} 읽기)</small></div>
      <div class="q-prompt"><div class="q-kana jp">${esc(face(c))}</div></div>`;
    answer = c.pron; opts = shuffle([c.pron, ...pickOthers(c, 'pron', 3)]);
  } else if (it.type === 'build') {
    const ans = chunks(c.kana);
    const others = shuffle(Object.values(CARDS).filter((x) => x.id !== c.id && !x.extra && !x.menu)).sort((a, b) => taught(b.id) - taught(a.id)).flatMap((x) => chunks(x.kana))
      .filter((t, k, a) => !ans.includes(t) && a.indexOf(t) === k).slice(0, isRaw(c.id) ? 0 : 2);
    Q.bank = shuffle([...ans, ...others]); Q.ans = ans.join('');
    h += `<div class="q-label">문장을 완성하세요</div>
      <div class="q-prompt"><div class="q-ko">${esc(qm(c))}</div></div>
      <div class="build-ans" id="bAns"></div>
      <div class="build-bank" id="bBank">${Q.bank.map((t, k) => `<button class="tile jp" data-k="${k}">${esc(t)}</button>`).join('')}</div>`;
    foot.innerHTML = '<button class="big-btn" id="qCheck" disabled>확인</button>';
  } else if (it.type === 'fill') {
    const f = fillOpts(c);
    Q.fillG = f.g;
    h += `<div class="q-label">🧱 빈칸에 맞는 끝말은?</div>
      <div class="q-prompt"><div class="q-ko">${esc(qm(c))}</div><div class="q-kana jp">${esc(f.head)}<span class="blank">？</span></div></div>`;
    answer = f.answer; opts = f.opts;
  } else if (it.type === 'kread') {
    h += `<div class="q-label">이 글자는 어떻게 읽어요?</div>
      <div class="q-prompt"><div class="q-char jp">${esc(c.jp)}</div><div class="q-audios">${promptAudio(c)}</div></div>`;
    answer = c.pron; opts = shuffle([c.pron, ...kanaOthers(c, 'pron', 3)]);
  } else if (it.type === 'kpick') {
    h += `<div class="q-label">이 소리는 어느 글자? <small>(${c.script === 'h' ? '히라가나' : '가타카나'})</small></div>
      <div class="q-prompt"><div class="q-char">${esc(c.pron)}</div></div>`;
    answer = c.jp; opts = shuffle([c.jp, ...kanaOthers(c, 'jp', 3)]);
  } else if (it.type === 'klisten') {
    h += `<div class="q-label">듣고 글자를 고르세요 <small>(${c.script === 'h' ? '히라가나' : '가타카나'})</small></div>
      <div class="q-prompt"><button class="q-audio big" data-say>🔊</button></div>`;
    answer = c.jp; opts = shuffle([c.jp, ...kanaOthers(c, 'jp', 3)]); autoSay = true;
  } else if (it.type === 'tlisten' || it.type === 'tread') {
    const ear = it.type === 'tlisten';
    h += `<div class="q-label">${ear ? '몇 시인지 듣고 고르세요' : '몇 시일까요?'}</div>
      <div class="q-prompt">${ear ? '<button class="q-audio big" data-say>🔊</button><button class="q-audio slow" data-slow>🐢 천천히</button>' : `<div class="q-kana jp">${esc(c.kana)}</div>`}</div>`;
    answer = c.mean; opts = shuffle([c.mean, ...timeOthers(c)]); autoSay = ear;
  } else if (it.type === 'price') {
    Q.input = '';
    h += (noListen() ? `<div class="q-label">금액을 읽고 숫자로 입력하세요</div>
      <div class="q-prompt"><div class="q-kana jp">${esc(c.kana)}</div></div>` : `<div class="q-label">금액을 듣고 숫자로 입력하세요</div>
      <div class="q-prompt"><div class="q-audios"><button class="q-audio big" data-say>🔊</button></div><button class="q-audio slow" data-slow>🐢 천천히</button></div>`) + `
      <div class="price-display"><span id="pDisp">0</span><small>円</small></div>
      <div class="keypad" id="keypad">${['1', '2', '3', '4', '5', '6', '7', '8', '9', '00', '0', '⌫'].map((k) => `<button class="key" data-k="${k}">${k}</button>`).join('')}</div>`;
    foot.innerHTML = '<button class="big-btn" id="qCheck" disabled>확인</button>';
    autoSay = true;
  } else if (it.type === 'reply') {
    const r = replyOpts(c);
    Q.rRight = r.right;
    h += `<div class="q-label">💬 이렇게 물으면 뭐라고 대답할까요?</div>
      <div class="q-prompt"><div class="teach-kind">${c.scene.icon} ${esc(c.scene.name)}</div><div class="q-kana jp">${esc(c.kana)}</div>${c.jp !== c.kana ? `<div class="q-jp jp">${esc(c.jp)}</div>` : ''}
      <div class="q-audios">${promptAudio(c)}</div>
      <button class="chip" id="qHint">질문 뜻 보기</button><div class="q-ko hidden" id="qHintText">${esc(c.mean)}</div></div>
      <div class="q-opts">${r.opts.map((o) => `<button class="q-opt jp reply-opt" data-o="${esc(o[0])}">${esc(o[1])}${S.hidePron ? '' : `<small>${esc(o[2])}</small>`}</button>`).join('')}</div>`;
    answer = c.ok.map((o) => o[0]); opts = []; autoSay = true;
  } else if (it.type === 'speak') {
    // 아직 덜 외웠거나 자주 틀리는 말은 떠올리기 대신 보고 따라 말하기로
    const follow = isRaw(c.id) || tutorMiss(c.id) >= 2;
    h += `<div class="q-label">${follow ? '보고 따라 말해 보세요' : '일본어로 말해 보세요'}</div>
      <div class="q-prompt"><div class="q-ko">${esc(qm(c))}</div>
      ${follow ? '' : '<button class="chip" id="qHint">힌트 보기</button>'}<div class="q-kana jp ${follow ? '' : 'hidden'}" id="qHintText">${esc(c.kana)}<div class="teach-pron">${esc(c.pron)}</div></div></div>
      <div class="mic-row">${noListen() ? '' : '<button class="q-audio" id="qModel">🐢 듣기</button>'}<button class="mic-big" id="qMic" aria-label="말하기">🎤</button>${noListen() ? '' : '<span></span>'}</div><div class="result" id="qSpeakRes">눌러서 말하기</div>`;
    foot.innerHTML = '<button class="big-btn ghost" id="qSkipSpeak">지금은 말할 수 없어요 (15분)</button>';
    autoSay = follow;
  }

  if (/listen$/.test(it.type)) foot.innerHTML = '<button class="big-btn ghost" id="qSkipListen">지금은 들을 수 없어요 (15분)</button>';

  if (opts && opts.length) h += `<div class="q-opts">${opts.map((o) => `<button class="q-opt ${['reverse', 'fill', 'kpick', 'klisten'].includes(it.type) ? 'jp' : ''} ${['kpick', 'klisten'].includes(it.type) ? 'kana-opt' : ''}" data-o="${esc(o)}">${esc(o)}</button>`).join('')}</div>`;
  const body = $('#qBody');
  body.innerHTML = h;
  body.scrollTop = 0;
  if (!['teach', 'speak', 'price'].includes(it.type)) addHelp(it, c, [].concat(answer || []));

  let sayNo = 0; // 듣기를 다시 누르면 앞의 예문 읽기는 멈춘다
  const say = (rate) => {
    if (!c.rule) return speak(ttsText(c), rate, who);
    const no = ++sayNo;
    hush(); sayPat(c.rule, () => Q && Q.items[Q.i] === it && no === sayNo, rate);
  };
  body.querySelectorAll('[data-say]').forEach((b) => (b.onclick = () => say(rateOf(c))));
  body.querySelectorAll('[data-slow]').forEach((b) => (b.onclick = () => say(Math.max(0.5, S.ttsRate - 0.3))));
  body.querySelectorAll('[data-word]').forEach((b) => (b.onclick = () => { if (!noListen()) speak(b.dataset.word, Math.max(0.5, S.ttsRate - 0.2), who); }));
  if ($('#qTeach')) $('#qTeach').onclick = () => {
    Q.taught.add(it.id);
    if (c.rule) { hush(); S.patOn = Object.assign({}, S.patOn, { [c.rule.k]: todayStr() }); save(); }
    if (CARDS[it.id]) { srsSeen(it.id); save(); }
    if (c.rq) { S.rSeen = Object.assign({}, S.rSeen, { [it.id]: 1 }); save(); }
    Q.i++; renderQ();
  };
  if ($('#qHint')) $('#qHint').onclick = (e) => { e.target.classList.add('hidden'); $('#qHintText').classList.remove('hidden'); };
  if ($('#qSkipListen')) $('#qSkipListen').onclick = () => { S.listenOffUntil = Date.now() + 15 * 60 * 1000; save(); hush(); renderQ(); };
  if (autoSay && !noListen()) setTimeout(() => { if (Q && Q.items[Q.i] === it) say(rateOf(c)); }, 250);

  if (opts) body.querySelectorAll('.q-opt').forEach((b) => (b.onclick = () => {
    if (Q.answered) return;
    const right = [].concat(answer), ok = right.includes(b.dataset.o);
    b.classList.add(ok ? 'right' : 'wrongpick');
    if (!ok) body.querySelectorAll('.q-opt').forEach((x) => { if (right.includes(x.dataset.o)) x.classList.add('right'); });
    showResult(ok, b.dataset.o);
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

  if (it.type === 'price') {
    const disp = $('#pDisp'), check = $('#qCheck');
    $('#keypad').onclick = (e) => {
      const k = e.target.closest('.key'); if (!k || Q.answered) return;
      const v = k.dataset.k;
      if (v === '⌫') Q.input = Q.input.slice(0, -1);
      else if (Q.input.length < 6 && !(Q.input === '' && v.startsWith('0'))) Q.input += v;
      disp.textContent = Q.input ? Number(Q.input).toLocaleString() : '0';
      check.disabled = !Q.input;
    };
    check.onclick = () => { if (!Q.answered) showResult(Number(Q.input) === c.price, Q.input); };
  }

  if (it.type === 'speak') {
    $('#qSkipSpeak').onclick = () => {
      S.speakOffUntil = Date.now() + 15 * 60 * 1000; save();
      renderQ();
    };
    const mic = $('#qMic'), res = $('#qSpeakRes'), here = () => Q && Q.items[Q.i] === it && !Q.answered;
    let prev = null, all = [];
    const showWords = () => { if ($('#qHint')) $('#qHint').classList.add('hidden'); $('#qHintText').classList.remove('hidden'); };
    if ($('#qModel')) $('#qModel').onclick = () => { stopListen(); showWords(); speak(ttsText(c), Math.max(0.5, S.ttsRate - 0.3), who); };
    mic.onclick = async () => {
      if (Q.answered) return;
      if (mic.classList.contains('rec')) return stopListen();
      hush(); mic.classList.add('rec'); res.textContent = '듣고 있어요…';
      try {
        const heard = await listen({ onText: (t) => { if (here()) res.textContent = t; } });
        if (!here()) return; // 듣는 사이 다음 문제로 넘어감
        mic.classList.remove('rec');
        if (!heard.length) { res.textContent = '못 들었어요. 폰을 가까이 대고 다시 눌러 주세요'; return; }
        const g = prev = gradeSaid(heard, [[c.jp, c.kana]], prev);
        logSaid(c.kana, g, g.score >= PASS ? 1 : 0); save();
        if (g.score >= PASS) { res.innerHTML = `<span class="ok">✅ ${esc(g.heard)}</span>`; showResult(true); return; }
        // 폰이 잘못 들은 것일 수 있으니 저절로 틀린 것으로 하지 않는다. 어디가 안 들렸는지 보여 주고 다시 말하게 한다
        all.push(...heard); showWords();
        res.innerHTML = saidHtml(g);
        foot.innerHTML = '<div class="row-btns"><button class="big-btn ghost" id="qGiveUp">모르겠어요</button><button class="big-btn ghost" id="qMine">🙆 맞게 말했어요</button></div>';
        $('#qGiveUp').onclick = () => { stopListen(); if (here()) showResult(false, g.heard); };
        $('#qMine').onclick = () => { if (!here()) return; stopListen(); rememberSaid(c.kana, all); logSaid(c.kana, g, 2); showResult(true); };
      } catch (e) { mic.classList.remove('rec'); res.innerHTML = `<span class="ng">${esc(speechErr(e))}</span>`; }
    };
  }
}

// 💡 힌트: 고르기는 보기 두 개를 지우고, 조립은 발음을 보여 준다. 한 번 더 누르면 정답을 알려 준다
function addHelp(it, c, right) {
  const b = document.createElement('button');
  b.className = 'chip q-help'; b.id = 'qHelp'; b.textContent = '💡 힌트';
  $('#qBody .q-label').append(b);
  b.onclick = () => {
    if (Q.answered) return;
    if (it.hint) {
      document.querySelectorAll('#qBody .q-opt').forEach((x) => { if (right.includes(x.dataset.o)) x.classList.add('right'); });
      return showResult(false);
    }
    it.hint = true; Q.hinted.add(it.id);
    b.textContent = '정답 보기';
    if (it.type === 'build') $('#qBody .q-prompt').insertAdjacentHTML('beforeend', `<div class="teach-pron">${esc(c.pron)}</div>`);
    else shuffle([...document.querySelectorAll('#qBody .q-opt')].filter((x) => !right.includes(x.dataset.o))).slice(0, 2).forEach((x) => { x.classList.add('gone'); x.disabled = true; });
  };
}

// 틀렸을 때 내가 고른 것이 사실은 어느 문장(글자·시간·질문)이었는지
function pickedId(it, c, v) {
  if (v == null || c.price || ['speak', 'build', 'fill'].includes(it.type)) return null;
  if (c.time) { const m = String(v).match(/^(\d+)시(?: (\d+)분)?$/); return m ? `t:${m[1]}:${m[2] || 0}` : null; }
  if (c.kanaItem) {
    const x = Object.values(kanaCards()).find((k) => k.script === c.script && (it.type === 'kread' ? k.pron : k.jp) === v);
    return x ? x.id : null;
  }
  if (c.rq) {
    for (const s of ROLEPLAY) if (s.id !== c.scene.id) { const i = s.turns.findIndex((t) => t.ok.some((o) => o[0] === v)); if (i >= 0) return `r:${s.id}:${i}`; }
    return null;
  }
  const val = { meaning: qm, listen: qm, reverse: face, pron: (x) => x.pron }[it.type];
  const same = val ? Object.values(CARDS).filter((x) => !x.extra && !!x.menu === !!c.menu && val(x) === v) : [];
  const x = same.find((k) => taught(k.id)) || same[0];
  return x ? x.id : null;
}
function pickedNote(it, c, v) {
  if (v == null) return '';
  if (c.price) return `${Number(v).toLocaleString()}엔 = ${yenKo(Number(v))}`;
  if (it.type === 'fill') return `~${v} = ${endMean(v, Q.fillG)}`;
  const id = pickedId(it, c, v), x = id && getCard(id);
  if (!x) return '';
  if (c.time) return `${x.mean} = ${x.pron}`;
  if (c.kanaItem) return `${x.jp} = ${x.pron}`;
  if (c.rq) { const o = x.ok.find((k) => k[0] === v), m = ansMean(o); return `${o[1]} (${o[2]})${m ? ` = ${m}` : ''} → '${x.mean}'에 하는 대답`; }
  return `${face(x)} (${x.pron}) = ${qm(x)}`;
}

function showResult(ok, picked) {
  Q.answered = true;
  $('#toast').classList.add('hidden'); // 안내 말풍선이 정답을 가리지 않게
  Q.seen.add(Q.items[Q.i].id);
  const run = Q, it = Q.items[Q.i], c = getCard(it.id);
  hush(); // 문제 음성이 효과음과 겹치지 않게
  feedbackFx(ok);
  logAnswer(it, c, ok, picked);
  let gain = 0;
  if (ok) {
    if (!it.drill) Q.done++;
    Q.combo++; Q.bestCombo = Math.max(Q.bestCombo, Q.combo);
    gain = it.retry || it.drill || it.hint ? 5 : 10;
    if (!it.retry && !it.drill && !it.hint) Q.firstOk++;
    if (Q.combo % 5 === 0) gain += 5;
    Q.xp += gain;
  } else {
    Q.combo = 0; Q.wrongIds.add(it.id);
    // 다른 형식(금액은 새 숫자)으로 다시: 잊기 전에 몇 문제 뒤에 한 번(drill), 마지막에 한 번 더
    const again = (type) => Object.assign(c.price ? { id: newPriceId(c.level), type: 'price' } : makeItem(it.id, type), { retry: true });
    // 두 번째는 쉬운 형식으로 다시 익히고, 마지막에 다른 형식으로 확인한다
    const soon = c.price ? again() : Object.assign(easyItem(it.id, it.type), { retry: true });
    const at = [4, 5, 6].map((k) => Q.i + k).find((k) => k < Q.items.length && Q.items[k].id !== it.id && Q.items[k - 1].id !== it.id);
    if (at) Q.items.splice(at, 0, Object.assign(soon, { drill: true }));
    if (!c.price && !c.time && tutorMiss(it.id) >= 2 && !Q.items.some((x) => x.coach && x.id === it.id)) { // 자주 틀리는 말이면 다시 묻기 전에 풀어서 가르친다
      if (at) Q.items.splice(at, 0, { id: it.id, type: 'teach', coach: true });
      else Q.items.push({ id: it.id, type: 'teach', coach: true });
    }
    if (!it.drill) {
      let end = Q.items.length; // 같은 문장이 맨 끝에 이미 있으면 사이를 띄운다
      while (end > Q.i + 2 && (Q.items[end - 1].id === it.id || (Q.items[end] && Q.items[end].id === it.id))) end--;
      Q.items.splice(end, 0, again(at ? soon.type : it.type));
    }
  }
  $('#qProg').style.width = `${(Q.done / Q.total) * 100}%`;
  $('#qCombo').textContent = Q.combo >= 2 ? `🔥 ${Q.combo}` : '';
  const note = ok ? '' : pickedNote(it, c, picked);
  const foot = $('#qFoot');
  foot.className = `q-foot ${ok ? 'is-ok' : 'is-ng'}`;
  foot.innerHTML = `
    <div class="fb">
      <div class="fb-title">${ok ? `✅ ${PRAISE[Math.floor(Math.random() * PRAISE.length)]} <small>+${gain} XP${Q.combo >= 5 && Q.combo % 5 === 0 ? ' 콤보 보너스!' : ''}</small>` : sample(COMFORT)}</div>
      ${c.rq ? `<div class="fb-kana jp">${esc(Q.rRight[1])}</div>
      <div class="fb-sub">${esc([Q.rRight[2], ansMean(Q.rRight)].filter(Boolean).join(' · '))}</div>
      <div class="fb-sub">질문: <span class="jp">${esc(c.kana)}</span> = ${esc(c.mean)}</div>
      ${c.ok.length > 1 ? `<div class="fb-sub">이렇게도 OK: <span class="jp">${esc(c.ok.filter((o) => o !== Q.rRight).slice(0, 2).map((o) => o[1]).join(' / '))}</span></div>` : ''}` : `
      <div class="fb-kana jp">${esc(c.menu ? `${c.jp}（${c.kana}）` : c.price ? `${c.mean} · ${c.kana}` : '') || patHl(c, c.kana)}</div>
      <div class="fb-sub">${esc(c.kanaItem ? `${c.pron} · ${c.script === 'h' ? '히라가나' : '가타카나'}` : [c.pron, c.price ? '' : c.mean].filter(Boolean).join(' · '))}</div>
      ${patNote(c)}${ok ? '' : wordsHtml(c)}`}${c.reply ? `<div class="fb-sub">💬 대답: <span class="jp">${esc(c.reply[0])}</span> · ${esc(c.reply[1])}</div>` : ''}
      ${note ? `<div class="fb-pick">👆 내가 고른 것: <span class="jp">${esc(note)}</span></div>` : ''}
    </div>
    <button class="big-btn ${ok ? 'got' : 'again-solid'}" id="qNext">계속</button>`;
  const sayAfter = c.rq ? Q.rRight[0] : ttsText(c); // 대답 문제는 맞는 대답을 들려준다
  if (!noListen()) setTimeout(() => { if (Q === run && Q.answered && Q.items[Q.i] === it) speak(sayAfter, S.ttsRate, Q.who); }, fxOn() ? FX_MS : 0);
  $('#qNext').onclick = () => { Q.i++; renderQ(); };
  $('#qNext').focus({ preventScroll: true });
  const good = $('#qBody .q-opt.right'); // 아래 정답 칸이 커져서 맞는 보기가 가려지지 않게
  if (good) good.scrollIntoView({ block: 'nearest' });
}

// 푼 문제의 결과를 기록한다. 중간에 그만둬도 푼 만큼은 남는다
// 이어서 푸는 시험에서, 앞부분에 틀렸던 문제를 다시 맞힌 것은 새로 맞힌 것으로 치지 않는다
const quizIds = () => [...Q.seen].filter((id) => Q.wrongIds.has(id) || !Q.before.has(id)).filter((id) => Q.wrongIds.has(id) || !Q.hinted.has(id)); // 힌트를 보고 맞힌 것은 복습 단계를 올리지 않는다
function saveQuiz() {
  applyQuiz({ ids: quizIds(), wrong: [...Q.wrongIds], xp: Q.xp, mode: Q.args.mode });
  Q.saved = true;
  if (quizRest().length) keepRest();
  else if (S.resume && S.resume.title === Q.args.title) S.resume = null;
  S.draft = null;
  save();
}
// 앱이 뒤로 밀려나 꺼져도 푼 문제가 남게, 화면을 떠날 때 임시 저장하고 다음에 열 때 반영한다
function keepDraft() {
  if (!Q || Q.saved || !Q.seen.size) return;
  keepRest();
  S.draft = { ids: quizIds(), wrong: [...Q.wrongIds], xp: Q.xp, mode: Q.args.mode, day: todayStr() };
  save();
}
function restoreDraft() {
  const d = S.draft;
  if (!d) return;
  S.draft = null;
  applyQuiz(d, d.day);
  save();
  toast(`지난번에 풀던 ${d.ids.length}문제를 저장했어요 · +${d.xp} XP`);
}
function applyQuiz({ ids, wrong, xp, mode }, day) {
  if (!S.kana) S.kana = {};
  ids.forEach((id) => {
    const ok = !wrong.includes(id);
    if (CARDS[id]) srsMark(id, ok);
    else if (id.startsWith('k:')) { const r = S.kana[id] || { ok: 0, ng: 0 }; ok ? r.ok++ : r.ng++; S.kana[id] = r; }
  });
  if (mode === 'wrong') S.wrong = S.wrong.filter((id) => wrong.includes(id) || !ids.includes(id));
  addXp(xp, day);
}

function finishQuiz() {
  if (!Q.saved) saveQuiz();
  markStudiedToday();
  save();
  const acc = Math.round((Q.firstOk / Q.total) * 100);
  if (Q.args.onFinish) Q.args.onFinish(acc);
  const sec = Math.round((Date.now() - Q.start) / 1000);
  const missed = [...new Set([...Q.before, ...Q.wrongIds])];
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
      ${missed.some((id) => tutorMiss(id) >= 2) ? `<p class="goal-line">🧑‍🏫 자주 틀리는 문장은 튜터 맞춤 수업에서 다시 연습해요</p>` : ''}
      ${missed.length ? `<div class="missed"><div class="sec-title">틀렸던 문제</div>${missed.map((id) => { const m = getCard(id); return `<div class="missed-row"><span class="jp">${esc(m.menu ? m.jp : m.price ? m.mean : m.kana)}</span><small>${esc(m.price ? m.kana : m.mean)}</small></div>`; }).join('')}</div>` : '<p class="goal-line">한 문장도 안 틀렸어요 👏</p>'}
    </div>`;
  const foot = $('#qFoot');
  foot.className = 'q-foot';
  foot.innerHTML = `${missed.length ? `<button class="big-btn again-solid" id="qMissed">😵 틀린 ${missed.length}개 더 풀기</button>` : ''}<div class="row-btns">${Q.args.regen ? '<button class="big-btn ghost" id="qAgain">🎲 새 문제로 또</button>' : ''}<button class="big-btn" id="qEnd">완료</button></div>`;
  const args = Q.args;
  if (args.regen) $('#qAgain').onclick = () => startQuiz(Object.assign({}, args, args.regen()));
  if (missed.length) $('#qMissed').onclick = () => startMissed(missed);
  $('#qEnd').onclick = closeQuiz;
}

/* ───────────── 테스트 탭 ───────────── */
function renderTest() {
  const view = $('#view-test');
  const learned = learnedIds().filter((id) => CARDS[id].day).length, total = Object.values(CARDS).filter((c) => c.day).length;
  const due = dueIds().length, xp = todayXp(), wrongN = wrongIds().length;
  const half = resumable();
  const weekPool = (w) => learnedIds().filter((id) => CARDS[id].day && (w === 'all' || CARDS[id].week === Number(w)));
  view.innerHTML = `
    <div class="stat-grid four">
      <div class="stat"><b>${xp}<small>/${DAILY_GOAL}</small></b><span>오늘 XP</span><div class="mini-bar"><i style="width:${Math.min(100, (xp / DAILY_GOAL) * 100)}%"></i></div></div>
      <div class="stat"><b>${streakCount()}</b><span>🔥 연속일</span></div>
      <div class="stat"><b>${learned}<small>/${total}</small></b><span>배운 문장</span></div>
      <div class="stat"><b>${masteredCount()}</b><span>🏅 마스터</span></div>
    </div>
    <div id="quietBox"></div>
    <div class="test-list">
      ${half ? `<button class="test-big resume" data-t="resume">
        <span class="tb-ico">⏯️</span><span><b>이어서 풀기 · ${esc(half.title)}</b><small>${leftOf(half) ? `${leftOf(half)}문제 남았어요. 새로 시작하지 않아도 돼요` : '다 풀었어요. 눌러서 결과를 확인하세요'}</small></span>
      </button>` : ''}
      <button class="test-big tutor" data-t="tutor">
        <span class="tb-ico">🧑‍🏫</span><span><b>튜터 · 내 약점 수업</b><small>${esc(tutorTips()[0])}</small></span>
      </button>
      <button class="test-big wide" data-t="daily">
        <span class="tb-ico">🚫</span><span><b>매일 꼭 · 소스 빼기 ${dailyDone() ? '✓' : ''}</b><small>${dailyDone() ? '오늘 했어요. 또 해도 돼요' : '오늘 아직 안 했어요'} · 마요네즈·머스타드 빼 달라고 말하고 대답 알아듣기</small></span>
      </button>
      <button class="test-big wide" data-t="pat">
        <span class="tb-ico">🧱</span><span><b>매일 기본 문형 ${patDone() ? '✓' : ''}</b><small>오늘: ${todayPats().map((k) => `<span class="jp">${esc(patBy(k).form)}</span> ${esc(patBy(k).mean)}`).join(' · ')}</small></span>
      </button>
      <button class="test-big primary" data-t="mix">
        <span class="tb-ico">▶️</span><span><b>${QUIET[quietKey()].mix} · 20문제</b><small>요즘 틀린 것부터 배운 말을 섞어서 내요. 새 말은 카드로 먼저 보여 주고 물어봐요. 끝나면 '새 문제로 또'</small></span>
      </button>
      <button class="test-big" data-t="due" ${due ? '' : 'disabled'}>
        <span class="tb-ico">🔁</span><span><b>오늘의 복습 테스트</b><small>${due ? `${due > 15 ? `밀린 ${due}개 중 급한 15개부터` : `복습할 때가 된 문장 ${due}개`} · 맞히면 다음 복습이 1→2→4→7→15일 뒤로` : '오늘 복습할 문장 끝! 아래 랜덤 테스트로 더 해요'}</small></span>
      </button>
      <button class="test-big" data-t="random" ${learned >= 4 ? '' : 'disabled'}>
        <span class="tb-ico">🎲</span><span><b>랜덤 테스트</b><small>${learned >= 4 ? '배운 문장 중 10문제 · 틀렸던 문장이 더 자주 나와요' : '카드를 4장 이상 넘기면 열려요'}</small></span>
      </button>
      <button class="test-big" data-t="wrong" ${wrongN ? '' : 'disabled'}>
        <span class="tb-ico">😵</span><span><b>오답 테스트</b><small>${wrongN ? `틀렸던 문장 ${wrongN}개 · 맞히면 오답 노트에서 빠져요` : S.wrong.length ? '학습 탭 📒에서 카드로 먼저 보면 열려요' : '오답 노트가 비어 있어요'}</small></span>
      </button>
      <button class="test-big" data-t="weak" ${learned >= 4 ? '' : 'disabled'}>
        <span class="tb-ico">🎯</span><span><b>약점 집중</b><small>자주 틀린 문장·복습 상자 낮은 문장 10개</small></span>
      </button>
      <button class="test-big" data-t="reply" ${replyAll().some(replyKnown) || learned >= 4 ? '' : 'disabled'}>
        <span class="tb-ico">💬</span><span><b>질문에 대답하기</b><small>점원이 이렇게 물으면? 알맞은 대답 고르기 10문제 · 롤플레잉 안 해도 돼요</small></span>
      </button>
      <button class="test-big" data-t="hf" ${noListen() ? 'disabled' : ''}>
        <span class="tb-ico">🎧</span><span><b>흘려듣기</b><small>${noListen() ? '소리를 못 들을 때는 쉬어요' : '손 안 대고 계속 들어요 · 일본어 두 번 → 한국어 뜻'}</small></span>
      </button>
    </div>
    <div id="trainerBox"></div>
    <div class="sec-title">주차별 시험 (배운 문장에서만 나와요)</div>
    <div class="week-tests">
      ${[1, 2, 3].map((w) => `<button class="chip" data-week="${w}" ${weekPool(w).length >= 4 ? '' : 'disabled'}>${w}주차 · ${WEEK_INFO[w].name}</button>`).join('')}
      <button class="chip" data-week="all" ${weekPool('all').length >= 4 ? '' : 'disabled'}>🔥 전체 15문제</button>
    </div>`;

  const go = (title, pick, extra = {}) => startQuiz(Object.assign({ title, regen: () => ({ ids: pick() }), ids: pick() }, extra));
  view.querySelector('[data-t=mix]').onclick = startMix;
  view.querySelector('[data-t=hf]').onclick = openHandsFree;
  view.querySelector('[data-t=daily]').onclick = startDaily;
  view.querySelector('[data-t=pat]').onclick = openPatterns;
  view.querySelector('[data-t=tutor]').onclick = openTutor;
  view.querySelector('[data-t=reply]').onclick = startReplyQuiz;
  if (half) view.querySelector('[data-t=resume]').onclick = resumeQuiz;
  view.querySelector('[data-t=due]').onclick = () => go('복습 테스트', () => dueTop(15));
  view.querySelector('[data-t=random]').onclick = () => go('랜덤 테스트', () => { const f = focusIds(4, (id) => !!CARDS[id]); return [...f, ...shuffle(learnedIds().filter((id) => !f.includes(id))).slice(0, 10 - f.length)]; });
  view.querySelector('[data-t=wrong]').onclick = () => go('오답 테스트', () => shuffle(wrongIds()).slice(0, 15), { mode: 'wrong' });
  view.querySelector('[data-t=weak]').onclick = () => go('약점 집중', () => {
    const score = (id) => { const r = S.srs[id]; return r.box * 2 - r.ng + Math.random(); };
    return learnedIds().sort((a, b) => score(a) - score(b)).slice(0, 10);
  });
  view.querySelectorAll('[data-week]').forEach((b) => (b.onclick = () => {
    const w = b.dataset.week;
    go(w === 'all' ? '전체 시험' : `${w}주차 시험`, () => shuffle(weekPool(w)).slice(0, w === 'all' ? 15 : 12));
  }));
  quietBox($('#quietBox'), renderTest);
  renderTrainer($('#trainerBox'));
}

function initQuiz() {
  srsInit();
  $('#qClose').onclick = () => {
    if (Q && Q.i < Q.items.length && Q.done > 0 && !confirm('시험을 그만둘까요? 푼 만큼 저장되고 나중에 이어서 풀 수 있어요.')) return;
    closeQuiz();
  };
}
