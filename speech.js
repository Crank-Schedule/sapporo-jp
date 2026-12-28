'use strict';
// 말하기 채점: 음성 인식이 돌려준 글자를 '소리(박자)'로 바꿔서 비교한다.
// 같은 소리를 다른 한자로 받아 적거나(二時 ↔ 虹), 숫자·가나로 적어도 맞게 하기 위해서다. 한자 읽는 법은 yomi.js

const GOJUON = {
  '': 'あいうえお', k: 'かきくけこ', g: 'がぎぐげご', s: 'さ_すせそ', z: 'ざ_ずぜぞ', t: 'た__てと', d: 'だ__でど', n: 'なにぬねの',
  h: 'はひ_へほ', b: 'ばびぶべぼ', p: 'ぱぴぷぺぽ', m: 'まみむめも', y: 'や_ゆ_よ', r: 'らりるれろ', w: 'わ____',
};
const MORA = { し: ['sh', 'i'], ち: ['ch', 'i'], つ: ['ts', 'u'], じ: ['j', 'i'], ぢ: ['j', 'i'], づ: ['z', 'u'], ふ: ['f', 'u'], を: ['', 'o'], ん: ['N', ''], っ: ['Q', ''], ゔ: ['b', 'u'] };
Object.entries(GOJUON).forEach(([c, row]) => [...row].forEach((ch, i) => { if (ch !== '_') MORA[ch] = [c, 'aiueo'[i]]; }));
const SMALL = { ゃ: 'a', ゅ: 'u', ょ: 'o', ぁ: 'a', ぃ: 'i', ぅ: 'u', ぇ: 'e', ぉ: 'o' };
// 한국어 화자가 헷갈리기 쉽고 음성 인식도 자주 뒤바꾸는 소리끼리는 조금만 깎는다
const NEAR = ['k g ky gy', 't d', 's z sh', 'ts ch s z', 'z j', 'sh j ch', 'h b p f hy', 'n ny', 'm my', 'r ry', 'w h', 'b w'].map((x) => x.split(' '));

// 히라가나 → 박자 목록 [{ c: 자음, v: 모음, long: 장음, at: 원래 글자 위치, n: 글자 수 }]
function morae(kana) {
  const out = [];
  [...kana].forEach((ch, at) => {
    const last = out[out.length - 1];
    if (ch === 'ー') { if (last && last.v) out.push({ c: '', v: last.v, long: true, at, n: 1 }); return; }
    if (SMALL[ch]) {
      if (!last || !last.c || last.c === 'N' || last.c === 'Q') out.push({ c: '', v: SMALL[ch], at, n: 1 });
      else { if ('ゃゅょ'.includes(ch) && last.c.length === 1 && last.c !== 'j') last.c += 'y'; last.v = SMALL[ch]; last.n++; }
      return;
    }
    const m = MORA[ch];
    if (!m) { out.push({ c: ch, v: '?', at, n: 1 }); return; }
    const long = !m[0] && last && last.v && (last.v === m[1] || (last.v === 'o' && m[1] === 'u') || (last.v === 'e' && m[1] === 'i'));
    out.push({ c: m[0], v: long ? last.v : m[1], raw: m[1], long: !!long, at, n: 1 });
  });
  return out;
}
const weak = (m) => (m.long || m.c === 'Q' ? 0.25 : m.c === 'N' ? 0.5 : 1); // 장음·촉음은 빠져도 뜻이 통한다
function moraCost(a, b) {
  if (a.c === b.c && a.v === b.v) return 0;
  if (!a.c && !b.c && (a.long || b.long) && ((a.raw || a.v) === (b.raw || b.v))) return 0;
  if (a.v === '?' || b.v === '?' || !a.v || !b.v) return 1;
  if (a.v === b.v && NEAR.some((g) => g.includes(a.c) && g.includes(b.c))) return 0.3;
  if (a.c === b.c && a.c) return 0.6;
  return 1;
}

/* ───────────── 한자 → 읽는 소리 ───────────── */
let _yomi = null;
function yomi() {
  if (_yomi) return _yomi;
  _yomi = new Map([['wifi', ['わいふぁい']], ['ok', ['おーけー']], ['suica', ['すいか']], ['l', ['える']], ['m', ['えむ']], ['s', ['えす']]]);
  YOMI.split(';').forEach((row) => { const [r, ws] = row.split(':'); ws.split(',').forEach((w) => { if (_yomi.has(w)) _yomi.get(w).push(r); else _yomi.set(w, [r]); }); });
  return _yomi;
}
const KANJI = /[一-鿿々〇]/;
// 들린 문장(한자 섞임)과 목표 문장(가나)을 소리로 맞춰 본다. 한자는 여러 읽기 중 목표와 가장 잘 맞는 것을 고른다
function soundMatch(heard, kana) {
  const h = norm(heard), T = morae(norm(kana)), dict = yomi();
  if (!h || !T.length) return { score: 0, hit: T.map(() => 1), T };
  const W = T.reduce((n, m) => n + weak(m), 0);
  const step = (row, m) => { // 들린 박자 하나를 더 읽었을 때
    const out = [{ c: row[0].c + weak(m), h: row[0].h }];
    for (let j = 1; j <= T.length; j++) {
      const s = moraCost(m, T[j - 1]);
      let best = { c: row[j - 1].c + s, h: row[j - 1].h.concat(s) };
      if (row[j].c + weak(m) < best.c) best = { c: row[j].c + weak(m), h: row[j].h };
      const skip = out[j - 1].c + weak(T[j - 1]);
      if (skip < best.c) best = { c: skip, h: out[j - 1].h.concat(1) };
      out.push(best);
    }
    return out;
  };
  const rows = Array(h.length + 1).fill(null);
  rows[0] = [{ c: 0, h: [] }];
  T.forEach((m, j) => rows[0].push({ c: rows[0][j].c + weak(m), h: rows[0][j].h.concat(1) }));
  const merge = (k, row) => { rows[k] = rows[k] ? rows[k].map((x, j) => (row[j].c < x.c ? row[j] : x)) : row; };
  for (let i = 0; i < h.length; i++) {
    if (!rows[i]) continue;
    const read = (len, r) => merge(i + len, morae(r).reduce(step, rows[i]));
    // 出口처럼 사전에 있는 한자말은 통째로만 읽는다 (出·口로 쪼개면 드문 읽기가 끼어든다). 숫자는 三番·二人前처럼 자유롭게 붙는다
    const whole = !/[一二三四五六七八九十百千万]/.test(h[i]) && KANJI.test(h[i]) && KANJI.test(h[i + 1] || '') && dict.has(h.slice(i, i + 2));
    for (let len = whole ? 2 : 1; len <= 6 && i + len <= h.length; len++) (dict.get(h.slice(i, i + len)) || []).forEach((r) => read(len, r));
    if (KANJI.test(h[i])) { if (!dict.has(h[i])) merge(i + 1, [{ c: '?', v: '?' }, { c: '?', v: '?' }].reduce(step, rows[i])); }
    else { // 가나는 이어진 데까지 한꺼번에 읽어야 장음·요음을 안다
      let j = i + 1;
      while (j < h.length && !KANJI.test(h[j])) { read(j - i, h.slice(i, j)); j++; }
      read(j - i, h.slice(i, j));
    }
  }
  const end = rows[h.length][T.length];
  return { score: Math.max(0, 1 - end.c / W), hit: end.h, T };
}

/* ───────────── 채점 ───────────── */
const PASS = 0.75;   // 이 이상이면 통과
const ALMOST = 0.5;  // 이 이상이면 '거의 됐어요'
// 두 박자 이상 이어서 전혀 다른 소리 = 낱말이 다르다 (出口 ↔ 入口). 뒤에 붙는 '~はどこですか'가 맞아도 통과시키지 않는다
function wordOff(m) {
  let run = 0;
  return m.T.some((t, i) => { run = m.hit[i] >= 0.9 && weak(t) >= 0.5 ? run + 1 : t.long || t.c === 'Q' ? run : 0; return run >= 2; });
}
// targets: [[jp, kana], ...]  heard: [문자열...]
function grade(heard, targets) {
  let best = { score: -1, heard: heard[0] || '', target: targets[0], hit: [], T: [] };
  heard.forEach((h) => targets.forEach((t) => {
    const m = soundMatch(h, t[1]);
    let s = m.score;
    if (norm(h) === norm(t[0]) || norm(h) === norm(t[1])) { s = 1; m.hit = m.T.map(() => 0); }
    else if (wordOff(m)) s = Math.min(s, 0.65);
    // 개수·인원은 한 글자만 달라도 뜻이 달라지므로 따로 비교한다 (一つ ≠ 二つ)
    const a = numKey(h), b = numKey(t[0]) || numKey(t[1]);
    const numOff = !!(a && b && a !== b);
    if (numOff) s = Math.min(s, 0.6);
    if (s > best.score) best = { score: s, heard: h, target: t, hit: m.hit, T: m.T, numOff };
  }));
  best.score = Math.max(0, best.score);
  return best;
}

/* ───────────── 내 발음 기억 ───────────── */
// 문장마다 '맞게 말했어요'라고 알려 준 인식 결과를 기억해 두고, 다음부터 같은 말로 들리면 통과시킨다
const saidOk = (key, h) => ((S.spkAs || {})[key] || []).includes(norm(h));
function rememberSaid(key, heard) {
  const all = [...new Set([...((S.spkAs || {})[key] || []), ...heard.map(norm).filter(Boolean)])].slice(-10);
  S.spkAs = Object.assign({}, S.spkAs, { [key]: all });
}
// 한 문장 채점. prev = 바로 앞 시도: 앞에서 됐던 소리는 다시 틀려도 된 것으로 친다
function gradeSaid(heard, targets, prev) {
  const known = targets.map((t) => [t, heard.find((h) => saidOk(t[1], h))]).find((x) => x[1]);
  if (known) return { score: 1, heard: known[1], target: known[0], hit: [], T: [], raw: heard };
  const g = grade(heard, targets);
  g.raw = heard;
  if (g.score < PASS && !g.numOff && prev && !prev.numOff && prev.target === g.target && prev.hit.length === g.hit.length) {
    g.hit = g.hit.map((x, i) => Math.min(x, prev.hit[i]));
    const W = g.T.reduce((n, m) => n + weak(m), 0), lost = g.T.reduce((n, m, i) => n + Math.min(1, g.hit[i]) * weak(m), 0);
    if (!wordOff(g)) g.score = Math.max(g.score, 1 - lost / W);
  }
  return g;
}
function logSaid(key, g, ok) { // ok: 1 통과, 0 못 알아들음, 2 내가 맞다고 표시
  S.said = [...(S.said || []), { t: todayStr(), k: key, h: (g.raw || [g.heard]).slice(0, 3), s: Math.round(g.score * 100), ok }].slice(-80);
}
// 예전 채점(글자 비교)으로 억울하게 틀린 말하기 기록을 새 채점으로 다시 매긴다
function forgive(id) {
  const cut = (h) => { const i = (h || '').lastIndexOf('0'); return i < 0 ? h || '' : h.slice(0, i) + h.slice(i + 1); };
  if (S.hist && S.hist[id]) S.hist[id] = cut(S.hist[id]);
  if (S.skill && S.skill.speak) S.skill.speak = cut(S.skill.speak);
  if (!((S.hist || {})[id] || '').includes('0') && !(S.miss || []).some((m) => m.id === id)) S.wrong = S.wrong.filter((w) => w !== id);
}
function regradeOld() {
  if (S.spkV) return 0;
  S.spkV = 1;
  const back = [];
  S.miss = (S.miss || []).filter((m) => {
    const c = m.ty === 'speak' && m.v && getCard(m.id);
    if (!c || grade([m.v], [[c.jp, c.kana]]).score < PASS) return true;
    back.push(m.id); return false;
  });
  back.forEach(forgive);
  return back.length;
}

/* ───────────── 발음 도움말 ───────────── */
const TIPS = [
  [(m) => m.c === 'ts', 'つ는 ‘츠’와 ‘쓰’ 사이예요. 혀끝을 윗니 뒤에 붙였다가 짧게 ‘쯔’처럼 터뜨려요.'],
  [(m) => m.c === 'z', 'ざ·ず·ぜ·ぞ는 ‘자’보다 혀를 떨어요. ‘ㅅ’ 자리에서 벌이 윙 하듯 ‘z’ 소리를 내요.'],
  [(m) => m.long, '긴소리예요. 한 박자 더 끌어 주세요. 짧게 끊으면 다른 말로 들려요.'],
  [(m) => m.c === 'Q', '작은 っ에서 한 박자 숨을 멈췄다가 다음 소리를 내요.'],
  [(m) => m.c === 'N', 'ん도 한 박자예요. 받침처럼 붙이지 말고 ‘응’을 한 박자 끌어 주세요.'],
  [(m, i) => i === 0 && /^[gdbj]y?$/.test(m.c), '첫소리를 울려 주세요. 앞에 작게 ‘으’를 붙이고 (으)가·(으)다처럼 시작하면 잘 들려요.'],
  [(m, i) => i === 0 && /^(k|t|ch)y?$/.test(m.c), '첫소리는 숨을 살짝 섞어 ‘카·타’처럼 내요.'],
  [(m) => m.c === 'f', 'ふ는 입술을 살짝 모으고 촛불 불듯 ‘후’ 해요.'],
  [(m) => m.c.startsWith('r'), 'ら행은 혀끝을 한 번만 톡 치는 ‘라’예요.'],
  [(m) => m.v === 'u', 'う는 입술을 내밀지 말고 ‘으’와 ‘우’ 사이로 내요.'],
];
function soundTip(g) {
  if (g.score >= ALMOST) for (const [test, tip] of TIPS) if (g.T.some((m, i) => g.hit[i] >= 0.3 && test(m, i))) return tip;
  return '한 글자씩 끊지 말고, 폰을 입 가까이 두고 한 번에 이어서 말해 보세요.';
}
// 목표 문장에서 들린 소리와 안 들린 소리를 색으로 보여 준다
function saidKana(g) {
  const raw = g.target[1].replace(/[\s、。，．,.!?！？「」・/~〜-]/g, '');
  if (!g.T.length) return esc(raw);
  let out = '', end = 0;
  g.T.forEach((m, i) => {
    out += esc(raw.slice(end, m.at)) + `<i class="${g.hit[i] < 0.3 ? 'hit' : 'off'}">${esc(raw.slice(m.at, m.at + m.n))}</i>`;
    end = m.at + m.n;
  });
  return out + esc(raw.slice(end));
}
function saidHtml(g) {
  return `<div class="said"><b>${g.score >= ALMOST ? '거의 됐어요!' : '조금 다르게 들렸어요'}</b> <small>폰이 들은 말: <span class="jp">${esc(g.heard)}</span></small>
    <div class="said-kana jp">${saidKana(g)}</div><small class="said-tip">💡 ${esc(soundTip(g))}</small></div>`;
}
