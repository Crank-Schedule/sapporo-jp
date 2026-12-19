'use strict';
// 글자 트레이너 · 메뉴판 · 금액 듣기 · 여행 모드 도구
// quiz.js 다음, app.js 앞에 로드된다. 함수만 정의하고 실행은 app.js에서.

const APP_CACHE = 'sapporo-jp-v6'; // sw.js의 CACHE와 같게 유지
const APP_FILES = ['./', 'index.html', 'styles.css', 'data.js', 'voices.js', 'quiz.js', 'tools.js', 'app.js', 'manifest.webmanifest'];

/* ───────────── 공용 도구 화면 ───────────── */
function openTool(title, html, bind) {
  $('#toolTitle').textContent = title;
  $('#toolBody').innerHTML = html;
  $('#toolOverlay').classList.remove('hidden');
  $('#toolBody').scrollTop = 0;
  if (bind) bind($('#toolBody'));
}
function closeTool() {
  hush();
  $('#toolOverlay').classList.add('hidden');
}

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
        <div class="tr-head"><b>${noListen() ? '금액 · 시간 읽기' : '금액 · 시간 듣기'}</b></div>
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
  $('#timeQuizBtn').onclick = () => startQuiz({ title: '시간 듣기', items: timeItems(10), regen: () => ({ items: timeItems(10) }) });
  $('#priceQuizBtn').onclick = () => startPriceQuiz(S.priceLevel || 'easy');
}

// 점수가 낮은(약한) 순서로 n개. 점수는 한 번만 매겨야 정렬이 흔들리지 않는다
function weakest(list, score, n) {
  return list.map((x) => [score(x), x]).sort((a, b) => a[0] - b[0]).slice(0, n).map((p) => p[1]);
}
function pickKana(pool, n) {
  const score = (c) => { const r = (S.kana || {})[c.id] || { ok: 0, ng: 0 }; return Math.min(r.ok, 6) - Math.min(r.ng, 4) * 1.5 + Math.random() * 3; };
  return weakest(pool, score, n).map((c) => c.id);
}
function pickBy(test, n) {
  const score = (id) => (S.srs[id] ? S.srs[id].box * 2 - Math.min(S.srs[id].ng, 4) : -1) + Math.random() * 3;
  return weakest(Object.keys(CARDS).filter((id) => test(CARDS[id])), score, n);
}
const pickMenu = (n) => pickBy((c) => c.menu, n);
const pickClerk = (n) => pickBy((c) => c.clerk, n);
function startClerkQuiz() {
  const pick = () => pickClerk(10);
  startQuiz({ title: '점원 말 알아듣기', ids: pick(), regen: () => ({ ids: pick() }) });
}
function startMix() {
  const build = () => {
    // 밀린 복습이 많으면 새 단어 대신 복습으로 채운다
    const due = dueTop(dueIds().length > 20 ? 11 : 7);
    const fresh = (list, n) => list.filter((id) => !ids.includes(id)).slice(0, Math.max(0, n));
    const ids = [...due];
    ids.push(...fresh(shuffle(learnedIds()), 7 - ids.length));
    ids.push(...fresh(pickClerk(34), Math.min(2, 10 - ids.length)));
    ids.push(...fresh(pickMenu(48), 10 - ids.length));
    const script = S.kanaScript || 'h';
    ids.push(...pickKana(Object.values(kanaCards()).filter((c) => c.script === script && c.set === 'basic'), 13 - ids.length));
    return { ids, extraItems: [...priceItems(S.priceLevel || 'easy', 1), ...timeItems(1)] };
  };
  startQuiz(Object.assign({ title: QUIET[quietKey()].mix, regen: build }, build()));
}

function startKanaQuiz() {
  const pick = () => pickKana(kanaPool(), 15);
  const name = (S.kanaScript || 'h') === 'h' ? '히라가나' : '가타카나';
  startQuiz({ title: `${name} 퀴즈`, ids: pick(), regen: () => ({ ids: pick() }) });
}
function startMenuQuiz() {
  const pick = () => pickMenu(10);
  startQuiz({ title: '메뉴판 읽기', ids: pick(), regen: () => ({ ids: pick() }) });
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
