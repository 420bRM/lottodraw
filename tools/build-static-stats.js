#!/usr/bin/env node
// 검색엔진용 정적 페이지 생성기. lotto-data.json 으로 표를 미리 그려 HTML 에 넣는다.
//
// 왜 필요한가: 홈의 통계는 브라우저에서 JS 로 그린다. 네이버 검색 로봇은 JS 를 거의
// 실행하지 않고, 구글도 늦게 실행한다. 그래서 검색에 걸릴 본문이 비어 있었다.
// 데이터가 바뀌는 주마다 이 스크립트가 같이 돌아 표·제목·설명을 최신 회차로 다시 쓴다
// (.github/workflows/update-lotto-data.yml).
//
// 제목과 표현은 구글·네이버 자동완성에서 실제로 많이 쓰이는 말로 골랐다.
// 예: "번호별 출현 횟수"보다 "많이 나온 번호 순위", "미출현"보다 "미출수",
// "함께 나온 쌍"보다 "궁합수", "회차별 당첨번호 조회", "로또 1241회 당첨번호".
//
// 만드는 것
//   statistics-*.html 12개   통계별 착지 페이지
//   round/<회차>.html        회차별 당첨번호 페이지 (전 회차)
//   draws.html               회차별 당첨번호 전체 조회
//   probability.html         등수별 당첨 확률
//   statistics-prize-2-3.html  2등·3등 당첨금 (prize-data.json 이 있을 때만)
//   statistics-stores.html   1등 판매점 (stores-data.json 이 있을 때만 — tools/update-stores.js)
//   statistics-repeat.html   당첨번호 중복 (회차와 회차를 통째로 견줌)
//   statistics-popular.html  사람들이 많이 사는 번호 + popularity.json · popularity.csv · combo-space.json (prize-data.json 이 있을 때만 — tools/popularity.js)
//   index.html · tax.html · top-prize.html   <!-- seo:... --> 표식 사이만 고친다
//   blog/                    블로그 목록과 글 (tools/build-blog.js 를 불러 만든다)
//   sitemap.xml
//
// 결제로 열리는 상세 분석(연속 회차 목록, 번호별 궁합수, 20회 당첨금 추이)은 싣지 않는다.
// 회차 페이지에는 그 회차 하나의 1등 당첨금만 적는다 — 동행복권이 공개하는 값이고,
// "로또 N회 당첨금"을 찾는 사람이 가장 먼저 보려는 값이다.
//
// 회차 페이지는 최신 회차에 따라 바뀌는 내용을 넣지 않는다. 그래야 매주 새 회차 한 쪽과
// 직전 회차 한 쪽만 바뀌고, 나머지 천여 쪽은 그대로 남는다.
//
// 사용: node tools/build-static-stats.js
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const SITE = 'https://www.lottodraw.kr';
// 공유 미리보기 이미지(1200x630). 정적 파일이라 회차와 무관하다.
const OG_IMAGE = `${SITE}/img/og-default.png`;
// 사이트를 한마디로 (2026-10-11). 머리글 문구(js/i18n-dict.js 'brand.tag') · 홈 설명 · 안내 문단 · 구조화 데이터 · About 이 같은 말을 쓴다
const SITE_KIND = '로또 데이터 플랫폼';
const SITE_KIND_EN = 'lotto data platform';
const LottoStats = require(path.join(ROOT, 'js', 'lotto-stats.js'));
// Cloudflare Web Analytics 비콘. DNS only(프록시 꺼짐)라 자동 주입이 안 되어 직접 심는다.
// 손으로 관리하는 페이지(index, about 등)의 </head> 앞에도 같은 줄이 들어 있다.
const CF_BEACON = `<!-- Cloudflare Web Analytics --><script type='module' src='https://static.cloudflareinsights.com/beacon.min.js' data-cf-beacon='{"token": "91c08d8a39d944e69c10024f2314b955"}'></script><!-- End Cloudflare Web Analytics -->`;
// 판매점 지도용: 지도를 움직일 때마다 주소 끝(#map=…)이 바뀌어 Cloudflare 가 그때마다 조회로 셌다(2026-10-27 — 하루 1,487회 중 대부분).
// "spa": false 로 페이지 안 주소 바뀜은 세지 않는다(처음 연 한 번만)
const CF_BEACON_MAP = CF_BEACON.replace('"token": "91c08d8a39d944e69c10024f2314b955"', '"token": "91c08d8a39d944e69c10024f2314b955", "spa": false');

const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
// 내용이 같으면 쓰지 않는다 — 수정 시각만 바뀌는 일을 막는다
function write(f, s) {
    const p = path.join(ROOT, f);
    if (fs.existsSync(p) && fs.readFileSync(p, 'utf8') === s) return false;
    if (!fs.existsSync(path.dirname(p))) fs.mkdirSync(path.dirname(p), { recursive: true });   // round/ · stores/<시도>/
    fs.writeFileSync(p, s);
    return true;
}

/* ───── 계산 준비 ───── */

const data = JSON.parse(read('lotto-data.json'));
const draws = data.draws.slice().sort((a, b) => b.round - a.round);
if (!draws.length) throw new Error('lotto-data.json 에 회차가 없다');

// 2~5등 · 판매액 (tools/update-lotto-data.js 가 prize-data.json 에 받는다). 파일이 없거나 그 회차가 아직 집계 전
// (5등 0게임 — 추첨 직후)이면 그 회차는 등수별 표를 빼고 1등만 쓴다
let prizeData = null;
try { prizeData = JSON.parse(read('prize-data.json')); } catch (e) { /* 아직 없다 */ }
const prizeOf = {};
(prizeData ? prizeData.draws : []).forEach(p => { if (p.w5 > 0) prizeOf[p.round] = p; });
// 회차 페이지에 등수별 표를 처음 넣은 날 — 그 전 회차들의 사이트맵 lastmod 를 이 날로 올려 검색엔진이 다시 읽게 한다
const PRIZE_TABLE_SINCE = '2026-10-10';
// 회차 페이지에 회차마다 다른 사실 · 메모를 넣은 날 (스팸 정책 점검). 그 전 회차들의 lastmod 를 이 날로 올린다
const ROUND_FACTS_SINCE = '2026-10-18';
// 회차 페이지에 '이번 회차 1등 판매점' 표를 넣은 날 (할 일 LX40). 판매점 자료가 있는 회차의 lastmod 를 이 날로 올린다
const ROUND_STORES_SINCE = '2026-11-09';
const FIRST_1000_WON = 88;   // 1~87회는 1게임 2,000원, 88회부터 1,000원

const stats = LottoStats.compute(draws, { pairTop: 20, trendTop: 10 });
const N = stats.rounds;
const LATEST = draws[0];
const UPDATED = LATEST.date;
const RANGE = `1~${N}회`;
const PERIOD = `${stats.oldestDate} ~ ${stats.latestDate}`;

const TOTAL = 8145060;                              // C(45,6)
const comb = (n, k) => {
    if (k < 0 || k > n) return 0;
    let r = 1;
    for (let i = 1; i <= k; i++) r = r * (n - k + i) / i;
    return Math.round(r);
};

// 한국어 문장 옆에 영문을 같이 싣는다. 화면의 KO/EN 단추가 이 속성을 읽어 바꿔 끼운다.
// 회차마다 값이 달라지는 문장이라 사전(js/i18n-dict.js)에 키로 둘 수 없다.
// "186회" 처럼 자주 나오는 꼴은 도우미로 묶는다
const labEn = r => (r.labelEn ? `<span data-i18n-en="${esc(r.labelEn)}">${esc(r.label)}</span>` : esc(r.label));
const rank = i => `<span data-i18n-en="#${i}">${i}위</span>`;
const times = n => `<span data-i18n-en="${n}×">${n}회</span>`;
const en = (ko, english) => `<span data-i18n-en="${esc(english)}">${ko}</span>`;
const pEn = (ko, english, cls) => `<p${cls ? ` class="${cls}"` : ''} data-i18n-en="${esc(english)}">${ko}</p>`;
const h2En = (ko, english) => `<h2 data-i18n-en="${esc(english)}">${ko}</h2>`;

const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const fmt = n => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
const pct = (a, b) => (b ? (a / b * 100).toFixed(1) : '0.0') + '%';
const f1 = v => (Math.round(v * 10) / 10).toFixed(1);
const asc = (a, b) => a - b;
const numsText = rows => rows.slice(0, 4).map(r => r.number).join('·') + '번'
    + (rows.length > 4 ? ` 외 ${rows.length - 4}개` : '');
const extremesOf = rows => {
    const counts = rows.map(r => r.count);
    const max = Math.max.apply(null, counts);
    const min = Math.min.apply(null, counts);
    return { max, min, top: rows.filter(r => r.count === max), bottom: rows.filter(r => r.count === min) };
};
const topBy = rows => rows.slice().sort((a, b) => b.count - a.count)[0];
const ball = n => `<span class="mball" data-band="${LottoStats.bandOf(n)}">${n}</span>`;
const bigBall = n => `<span class="ball filled" data-band="${LottoStats.bandOf(n)}">${n}</span>`;

// 1,628,391,980 → "16억 2,839만 원"
// 영문은 억·만 대신 bn/m 으로 적는다
function wonEn(amount) {
    if (!amount) return '0';
    return amount >= 1e9 ? (amount / 1e9).toFixed(2) + ' bn KRW' : Math.round(amount / 1e6) + 'm KRW';
}
// 원 단위까지 (2~5등은 만 원 아래도 의미가 있다)
const wonExact = n => `${fmt(n)}원`;
const wonExactEn = n => `${fmt(n)} KRW`;
// 만 원 단위로 반올림 (평균처럼 원 단위까지 적을 까닭이 없는 값). 영문은 백만 원(m) 단위
const wonAbout = n => won(Math.round(n / 1e4) * 1e4);
const wonAboutEn = n => (n >= 1e9 ? wonEn(n) : (n / 1e6).toFixed(n >= 1e7 ? 1 : 2) + 'm KRW');
function won(amount) {
    if (!amount) return '0원';
    const eok = Math.floor(amount / 1e8);
    const man = Math.floor((amount % 1e8) / 1e4);
    if (!eok) return `${fmt(man)}만 원`;
    return man ? `${fmt(eok)}억 ${fmt(man)}만 원` : `${fmt(eok)}억 원`;
}

// 복권 당첨금 세금 (소득세법 제129조). 구입비 1,000원을 뺀 금액에
// 3억 원까지 22%, 3억 원을 넘는 부분에만 33%. 200만 원 이하는 비과세.
// tax.html 의 계산기와 같은 식이다.
function lottoTax(prize) {
    if (prize <= 2000000) return 0;
    const base = Math.max(0, prize - 1000);
    return Math.floor(Math.min(base, 3e8) * 0.22 + Math.max(0, base - 3e8) * 0.33);
}

// 2등(5개 + 보너스)과 3등(5개 일치)의 1게임당 당첨금을 prize-data.json 으로 정리한다.
// 통계 12가지(STATS)에는 넣지 않는다 — 홈의 "통계 12가지"가 그대로이게, 확률 페이지처럼 목록 끝에 따로 잇는다.
// 1~87회는 1게임이 2,000원이라 금액이 훨씬 크다 — 평균 · 최고 · 최저 · 연도별 표는 88회부터 센다
const TIER_FILE = 'statistics-prize-2-3.html';
const TIER_SINCE = '2026-10-10';   // 2·3등 통계 페이지와 다른 페이지의 링크를 넣은 날
const ABOUT_SINCE = '2026-11-13';  // About 주요 기능 "사람들이 많이 사는 번호" · 생성기 남은 조합 · 회원 조건(2026-11-13). 그 전: "내 번호 · 추첨 결과 메일"(2026-10-17 "이번 주 생성 번호 메일"에서 바꿈) · "1등 판매점 통계" · 거리 삼각형 (2026-10-14: 한글 상호 "로또드로우", 2026-10-11: "로또 데이터 플랫폼" 소개 · 주요 기능 목록)
const mean = a => a.reduce((s, v) => s + v, 0) / Math.max(1, a.length);
const median = a => {
    const s = a.slice().sort(asc);
    const m = s.length >> 1;
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const andJoin = a => (a.length > 1 ? `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}` : String(a[0]));
const avg2 = list => mean(list.filter(p => p.w2 > 0).map(p => p.a2));
const avg3 = list => mean(list.filter(p => p.w3 > 0).map(p => p.a3));
const TIER = (() => {
    const drawn = new Set(draws.map(d => d.round));
    const all = Object.values(prizeOf).filter(p => drawn.has(p.round)).sort((a, b) => a.round - b.round);
    const now = all.filter(p => p.round >= FIRST_1000_WON);
    const s2 = now.filter(p => p.w2 > 0);
    const s3 = now.filter(p => p.w3 > 0);
    if (!s2.length || !s3.length) return null;   // 자료가 없으면 페이지도, 다른 페이지의 링크도 뺀다
    // 같으면 앞 회차
    const best = (list, key, dir) => list.slice().sort((a, b) => dir * (b[key] - a[key]) || a.round - b.round)[0];
    return {
        all, now, s2, s3, best, last: all[all.length - 1].round,
        mean2: avg2(s2), med2: median(s2.map(p => p.a2)),
        mean3: avg3(s3), med3: median(s3.map(p => p.a3)),
        max2: best(s2, 'a2', 1), min2: best(s2, 'a2', -1),
        max3: best(s3, 'a3', 1), min3: best(s3, 'a3', -1),
    };
})();

// 1등 판매점 통계의 자료 (페이지는 아래 storesPage — 설명은 그 위)
const STORES_FILE = 'statistics-stores.html';
const STORES_SINCE = '2026-10-17';   // 판매점 페이지와 링크를 넣은 날
const STORES = (() => {
    let d;
    try { d = JSON.parse(read('stores-data.json')); } catch (e) { return null; }
    const rounds = Object.keys(d.rounds).map(Number).sort(asc);
    if (rounds.length < 100) return null;
    const shop = id => d.shops[id] || ['(알 수 없음)', '', '', 0];
    const by = new Map();   // 판매점 → { n1, A, M, S, n2, rounds1:Set }
    const get = id => { if (!by.has(id)) by.set(id, { id, n1: 0, A: 0, M: 0, S: 0, n2: 0, r1: new Set() }); return by.get(id); };
    const method = { A: 0, M: 0, S: 0, '': 0 };
    let g1 = 0, g2 = 0, maxM = { round: 0, n: 0 };
    const sido = new Map();
    const addSido = (id, k) => { const s = shop(id)[1] || '기타'; if (!sido.has(s)) sido.set(s, { w1: 0, w2: 0 }); sido.get(s)[k]++; };
    for (const r of rounds) {
        const rec = d.rounds[r];
        let m = 0;
        for (const [id, how] of rec.w1) { const x = get(id); x.n1++; x.r1.add(r); if (how) x[how]++; method[how || '']++; g1++; addSido(id, 'w1'); if (how === 'M') m++; }
        for (const id of rec.w2) { get(id).n2++; g2++; addSido(id, 'w2'); }
        if (m > maxM.n) maxM = { round: r, n: m };
    }
    const all = [...by.values()].map(x => Object.assign(x, { name: shop(x.id)[0], sido: shop(x.id)[1], gu: shop(x.id)[2], closed: !!shop(x.id)[3] }));
    const with1 = all.filter(x => x.n1 > 0);
    // 1등 횟수 묶음별 판매점 수와 판매점당 평균 2등 횟수
    const groups = [[1, 1, '1회', '1'], [2, 2, '2회', '2'], [3, 4, '3~4회', '3–4'], [5, 9, '5~9회', '5–9'], [10, Infinity, '10회 이상', '10+']].map(([lo, hi, ko, en]) => {
        const xs = with1.filter(x => x.n1 >= lo && x.n1 <= hi);
        return { ko, en, shops: xs.length, avg1: mean(xs.map(x => x.n1)), avg2: mean(xs.map(x => x.n2)) };
    }).filter(g => g.shops);
    const no1 = all.filter(x => !x.n1);
    const top = with1.slice().sort((a, b) => (b.n1 - a.n1) || (b.n2 - a.n2) || (a.id < b.id ? -1 : 1));
    const net = by.get('51100000') || null;
    const netFirst = net ? rounds.find(r => d.rounds[r].w1.some(([id]) => id === '51100000') || d.rounds[r].w2.includes('51100000')) : null;
    const last = rounds[rounds.length - 1];
    return { d, rounds, first: rounds[0], last, g1, g2, method, maxM, sido, all, with1, groups, no1, top, net, netFirst, shop };
})();

// 지금 로또를 파는 곳 전부(tools/update-all-shops.js). 판매점 지도 · 시군구 쪽 · 판매점 쪽이 쓴다
const ALL_SHOPS = (() => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'shops-all.json'), 'utf8')); } catch (e) { return null; } })();

// 회차 페이지용: 회차 → 1등 줄마다 "그 판매점의 몇 번째 1등인가"(그 회차까지 누적, 같은 회차 여러 게임이면 차례로)
const ROUND_SHOP_NTH = (() => {
    if (!STORES) return null;
    const seen = new Map(), out = {};
    for (const r of STORES.rounds) {
        out[r] = STORES.d.rounds[r].w1.map(([id]) => { const n = (seen.get(id) || 0) + 1; seen.set(id, n); return n; });
    }
    return out;
})();

// 당첨번호 중복 — 회차와 회차를 통째로 견준다 (페이지는 아래 repeatPage). lotto-data.json 만 쓰므로 늘 만든다
const REPEAT_FILE = 'statistics-repeat.html';
// 공지사항(2026-11-30 사장님): notices.json(손으로 · PR 로 더한다) → notice.html. 머리글 종 단추 · 첫 화면 한 줄은 js/theme.js 가 같은 파일을 읽는다
const NOTICE_FILE = 'notice.html';
const NOTICES = (() => { try { return JSON.parse(read('notices.json')).items || []; } catch (e) { return []; } })();
const REPEAT_SINCE = '2026-10-18';   // 중복 페이지와 링크 · 확률 페이지 문단을 넣은 날
const REPEAT = (() => {
    const order = draws.slice().sort((a, b) => a.round - b.round);
    const byK = new Array(7).fill(0);   // 겹친 번호 수 → 회차 쌍 수
    const close = [];                   // 5개 이상 같은 쌍
    let seven = 0;                      // 보너스까지 7개가 같은 쌍
    const key7 = d => d.numbers.concat(d.bonus).sort(asc).join(',');
    order.forEach((a, i) => {
        const has = new Array(46).fill(false);
        a.numbers.forEach(n => { has[n] = true; });
        for (let j = i + 1; j < order.length; j++) {
            const b = order[j];
            let k = 0;
            for (const n of b.numbers) if (has[n]) k++;
            byK[k]++;
            if (k < 5) continue;
            if (key7(a) === key7(b)) seven++;
            close.push({ a, b, k, same: b.numbers.filter(n => has[n]).sort(asc),
                onlyA: a.numbers.filter(n => !b.numbers.includes(n)), onlyB: b.numbers.filter(n => !has[n]) });
        }
    });
    close.sort((x, y) => y.b.round - x.b.round || y.a.round - x.a.round);
    // 한쪽 회차 번호 6개가 다른 회차의 당첨번호 5개 + 보너스에 다 들어 있으면, 그 번호로 그 회차를 샀을 때 2등
    const second = [];
    close.filter(c => c.k === 5).forEach(c => {
        if (c.onlyA[0] === c.b.bonus) second.push({ from: c.a, to: c.b });
        if (c.onlyB[0] === c.a.bonus) second.push({ from: c.b, to: c.a });
    });
    // 생일 문제: n회 동안 6개가 같은 쌍이 하나도 없을 확률 p = (1 − 1/T)(1 − 2/T)…(1 − (n−1)/T)
    let p = 1, n = 1, chance = null, half = null;
    while (chance === null || half === null) {
        if (n === order.length) chance = 1 - p;
        if (half === null && p <= 0.5) half = n;
        p *= 1 - n / TOTAL;
        n++;
    }
    const last = order[order.length - 1];
    // 매주 한 번 추첨이 이어진다고 보고 half 회차가 되는 해
    const halfYear = new Date(Date.parse(last.date) + (half - last.round) * 7 * 864e5).getUTCFullYear();
    const distinct = new Set(order.map(d => d.numbers.slice().sort(asc).join(','))).size;
    return {
        pairs: order.length * (order.length - 1) / 2, byK, close, seven, second, chance, half, halfYear, distinct,
        pK: k => comb(6, k) * comb(39, 6 - k) / TOTAL,   // 두 회차가 k개 겹칠 확률
    };
})();


// 구매자 번호 선호도(2026-11-13) — 2~5등 당첨 게임 수로 사람들이 어떤 번호를 많이 사는지 거꾸로 셈한다(tools/popularity.js).
// 페이지는 아래 popularPage. 자료: popularity.json · popularity.csv(공개 — 누구나 가져다 쓴다), combo-space.json(홈 생성기 "남은 조합" 표).
// prize-data.json 이 있어야 한다. 815만 조합을 두 번 훑어(점수 분포 · 남은 조합 표) 몇 초 걸린다
const POPULAR_FILE = 'statistics-popular.html';
const POPULAR_SINCE = '2026-11-13';
const ComboSpace = require(path.join(ROOT, 'js', 'combo-space.js'));
const POP = prizeData ? require(path.join(__dirname, 'popularity.js')).fitPopularity({ draws, prizes: prizeData.draws, comboSpace: ComboSpace, latest: LATEST }) : null;

function runsOf(numbers) {
    const nums = numbers.slice().sort(asc);
    const groups = [];
    let run = [nums[0]];
    for (let i = 1; i < nums.length; i++) {
        if (nums[i] === nums[i - 1] + 1) run.push(nums[i]);
        else { if (run.length > 1) groups.push(run); run = [nums[i]]; }
    }
    if (run.length > 1) groups.push(run);
    return groups;
}

function acValue(nums) {
    const diffs = {};
    for (let i = 0; i < nums.length; i++) {
        for (let j = i + 1; j < nums.length; j++) diffs[Math.abs(nums[i] - nums[j])] = true;
    }
    return Object.keys(diffs).length - (nums.length - 1);
}

const tailSum = nums => nums.reduce((a, n) => a + n % 10, 0);

function table(head, rows, cls) {
    return [
        '<div class="table-scroll">',
        `<table class="data-table${cls ? ' ' + cls : ''}">`,
        '<thead><tr>' + head.map(h => Array.isArray(h)
            ? `<th scope="col" data-i18n-en="${esc(h[1])}">${esc(h[0])}</th>`
            : `<th scope="col">${esc(h)}</th>`).join('') + '</tr></thead>',
        '<tbody>',
        rows.map(r => '<tr>' + r.map(c => `<td>${c}</td>`).join('') + '</tr>').join('\n'),
        '</tbody>',
        '</table>',
        '</div>',
    ].join('\n');
}

function rankList(rows, label) {
    return '<ol class="ball-list">' + rows.map((r, i) =>
        `<li><span class="lead" data-i18n-en="#${i + 1}">${i + 1}위</span>${ball(r.number)}<span class="tail">${label(r)}</span></li>`
    ).join('') + '</ol>';
}

/* ───── 공통 틀 ───── */

// 메뉴 6개(2026-11-12 사장님 — 머리글에 "최근 5개월 통계" 단추가 있어 메뉴의 "5개월 통계"는 뺐다. 바닥글에는 남긴다)
const NAV = [
    ['index.html', '생성기 · 통계', 'nav.index'],
    ['draws.html', '당첨번호', 'nav.draws'],
    ['top-prize.html', 'TOP 50 당첨금', 'nav.topPrize'],
    ['tax.html', '실수령액 계산', 'nav.tax'],
    ['blog/index.html', '블로그', 'nav.blog'],
    ['about.html', 'ABOUT', 'nav.about'],
];

// 언어 전환 단추. 사전과 엔진은 js/i18n-dict.js · js/i18n.js 에 있다.
const langSwitch = `<div class="lang-switch" role="group" aria-label="Language">
                <button type="button" data-lang-btn="ko">KO</button><button type="button" data-lang-btn="en">EN</button>
            </div>`;

const latestCallout = `제${LATEST.round}회 ${LATEST.numbers.join(' ')} <span class="bonus-sep">+</span> ${LATEST.bonus}`;
const latestCalloutEn = `Draw ${LATEST.round}: ${LATEST.numbers.join(' ')} <span class="bonus-sep">+</span> ${LATEST.bonus}`;

// base: 하위 폴더 페이지에서 쓰는 경로 앞머리 ('' 또는 '../')
// mainClass: 본문에 더 붙일 클래스 (블로그의 'blog-index' · 'blog-post')
// note: 맨 위 주석을 바꿀 때 (블로그는 원고에서 만든다)
// hero: 제목 · 범위 · 첫 문단 대신 넣을 머리 카드(판매점 쪽 — h1 을 그 안에 둔다)
// 머리말의 탭 아이콘(favicon.ico · favicon.svg · apple-touch-icon.png)은 사이트 맨 위 폴더에 있다. 손으로 관리하는 페이지(index 등)에도 같은 세 줄이 있다
function shell(o) {
    const base = o.base || '';
    const title = `${o.title} | lottodraw.kr`;
    const crumbs = [['index.html', '홈', 'crumb.home']].concat(o.crumbs || []);
    // 마지막 조각은 그 페이지 이름이다. 영문은 en: 으로 같이 받아 data-i18n-en 에 싣는다.
    const crumbHtml = crumbs.map(([href, name, key, en], i) => {
        const i18n = key ? ` data-i18n="${key}"` : (en ? ` data-i18n-en="${esc(en)}"` : '');
        return i === crumbs.length - 1 && !href
            ? `<span${i18n}>${esc(name)}</span>`
            : `<a href="${base}${href}"${i18n}>${esc(name)}</a>`;
    }).join(' › ');
    const ld = {
        '@context': 'https://schema.org',
        '@graph': [].concat(o.ld || [], [{
            '@type': 'BreadcrumbList',
            itemListElement: crumbs.map(([href, name], i) => ({
                '@type': 'ListItem', position: i + 1, name: name,
                item: href ? `${SITE}/${href === 'index.html' ? '' : href}` : `${SITE}/${o.file}`,
            })),
        }]),
    };
    return `<!DOCTYPE html>
<!-- ${o.note || '이 파일은 tools/build-static-stats.js 가 매주 다시 만든다. 직접 고치면 덮어쓰인다.'} -->
<html lang="ko">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>${esc(title)}</title>
    <meta name="description" content="${esc(o.desc)}">
    <link rel="canonical" href="${SITE}/${o.file}">
    <meta property="og:title" content="${esc(title)}">
    <meta property="og:description" content="${esc(o.desc)}">
    <meta property="og:type" content="article">
    <meta property="og:url" content="${SITE}/${o.file}">
    <meta property="og:site_name" content="lottodraw.kr">
    <meta property="og:image" content="${o.ogImage || OG_IMAGE}">
    <meta name="twitter:card" content="summary_large_image">
    <meta name="twitter:title" content="${esc(title)}">
    <meta name="twitter:description" content="${esc(o.desc)}">
    <meta name="twitter:image" content="${o.ogImage || OG_IMAGE}">
    <meta name="google-adsense-account" content="ca-pub-9372871176021283">
    <link rel="icon" href="/favicon.ico" sizes="32x32">
    <link rel="icon" href="/favicon.svg" type="image/svg+xml">
    <link rel="apple-touch-icon" href="/apple-touch-icon.png">
    <link rel="stylesheet" href="${base}css/site.css">
    <script src="${base}js/i18n-dict.js"></script>
    <script src="${base}js/i18n.js"></script>
    <script type="application/ld+json">${JSON.stringify(ld)}</script>
${o.head ? o.head + '\n' : ''}    ${CF_BEACON}
</head>
<body>
<div class="page">
    <header class="banner">
        <a class="brand" href="${base}index.html">
            <span class="brand-name">LOTTODRAW.KR</span>
            <span class="brand-tag" data-i18n="brand.tag">당첨번호부터 통계·당첨금까지, 로또 데이터 플랫폼</span>
        </a>
        <div class="banner-right">
${o.callout === false ? '' : `            <p class="latest-callout" data-i18n-en="${esc(latestCalloutEn)}">${latestCallout}</p>
`}            <a class="sticker" href="${base}statistics.html" data-i18n-html="header.sticker">최근 <b>5개월</b> 통계</a>
            ${langSwitch}
        </div>
    </header>

    <nav class="nav" aria-label="주 메뉴" data-i18n-attr="aria-label:nav.aria">
        <ul>
${NAV.map(([href, name, key]) => `            <li><a href="${base}${href}"${href === o.navCurrent ? ' aria-current="page"' : ''} data-i18n="${key}">${name}</a></li>`).join('\n')}
        </ul>
    </nav>

    <main class="prose stat-page${o.mainClass ? ' ' + o.mainClass : ''}">
        <nav class="breadcrumb" aria-label="현재 위치" data-i18n-attr="aria-label:crumb.aria">${crumbHtml}</nav>
${o.hero ? o.hero + '\n' : `        <h1${o.h1En ? ` data-i18n-en="${esc(o.h1En)}"` : ''}>${esc(o.h1)}</h1>
${o.scope ? `        <p class="stat-scope">${o.scope}</p>\n` : ''}${o.lead ? `        <p class="stat-lead">${o.lead}</p>\n` : ''}`}
${o.body.filter(Boolean).join('\n\n')}

${o.disclaimer === false ? '' : `        <p class="page-disclaimer" data-i18n="disclaimer.page">지난 추첨 기록을 정리한 것이며 다음 회차를 예측하지 않습니다. 어떤 6개를 고르든 1등 확률은 1/8,145,060으로 같습니다. 당첨번호 출처: 동행복권.</p>
`}    </main>

    <footer class="footer">
        <ul class="footer-nav">
            <li><a href="${base}index.html" data-i18n="footer.home">HOME</a></li>
            <li><a href="${base}draws.html" data-i18n="nav.draws">당첨번호</a></li>
            <li><a href="${base}statistics.html" data-i18n="nav.statistics">5개월 통계</a></li>
            <li><a href="${base}top-prize.html" data-i18n="footer.top">TOP 50</a></li>
            <li><a href="${base}tax.html" data-i18n="footer.tax">실수령액</a></li>
            <li><a href="${base}blog/index.html" data-i18n="nav.blog">블로그</a></li>
            <li><a href="${base}about.html" data-i18n="nav.about">ABOUT</a></li>
        </ul>
        <p><a href="${base}privacy.html" data-i18n="footer.privacy">개인정보 처리방침</a> · <a href="${base}terms.html" data-i18n="footer.terms">이용약관</a> · <a href="${base}contact.html" data-i18n="footer.contact">문의</a></p>
        <p data-i18n-html="footer.copy">&copy; 2026 lottodraw.kr · 당첨번호 출처: 동행복권</p>
    </footer>
</div>
<script src="${base}js/draw-countdown.js" defer></script>
${(o.scripts || []).map(src => `<script src="${base}${src}" defer></script>\n`).join('')}${o.script ? `<script>\n${o.script}\n</script>\n` : ''}<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-9372871176021283" crossorigin="anonymous"></script>
</body>
</html>
`;
}

/* ───── 공지사항 ───── */

// 맨 위가 가장 최근. 공지마다 id(n-날짜) 를 달아 첫 화면 한 줄 · 종 단추가 그 자리로 보낸다. 영어는 data-i18n-en
function noticePage() {
    // 게시판 꼴(2026-12-01 사장님 — "다 풀어놓지 말고 누르면 펼쳐지게, 게시판처럼"): 번호 · 제목 · 날짜 줄, 누르면 내용이 펼쳐진다.
    // 첫 화면 한 줄 · 종 단추로 #n-날짜 를 달고 오면 그 글만 펼쳐 둔다(아래 script)
    const total = NOTICES.length;
    const items = NOTICES.map((n, i) => `            <details class="notice-item" id="n-${esc(n.id)}">
                <summary><span class="notice-no">${total - i}</span><span class="notice-title" data-i18n-en="${esc(n.en.title)}">${esc(n.ko.title)}</span><time datetime="${esc(n.date)}">${esc(n.date.replace(/-/g, '.'))}</time></summary>
                <ul class="notice-body">
${n.ko.body.map((t, j) => `                    <li data-i18n-en="${esc(n.en.body[j] || '')}">${esc(t)}</li>`).join('\n')}
                </ul>
            </details>`).join('\n');
    return shell({
        file: NOTICE_FILE, title: '공지사항', h1: '공지사항', h1En: 'Notices',
        desc: 'lottodraw.kr 공지사항 — 새 기능 · 바뀐 점 · 운영 안내를 알립니다.',
        crumbs: [[null, '공지사항', null, 'Notices']],
        lead: '<span data-i18n-en="New features, changes and announcements, newest first. Tap a title to read it.">새 기능 · 바뀐 점 · 운영 안내를 최근 것부터 알립니다. 제목을 누르면 펼쳐집니다.</span>',
        disclaimer: false,
        body: [`        <div class="notice-board">
            <div class="notice-board-head" aria-hidden="true"><span data-i18n-en="No.">번호</span><span data-i18n-en="Title">제목</span><span data-i18n-en="Date">날짜</span></div>
${items}
        </div>`],
        script: `(function () {
    function openHash() { var id = decodeURIComponent(location.hash.slice(1)); var d = id && document.getElementById(id); if (d && d.tagName === 'DETAILS') { d.open = true; d.scrollIntoView(); } }
    openHash();
    window.addEventListener('hashchange', openHash);
})();`,
    });
}

/* ───── 통계 12종 ───── */

const EXP_NUM = N * 6 / 45;
const SD_NUM = Math.sqrt(N * (6 / 45) * (39 / 45));
const EXP_BONUS = N / 45;
const PAIR_EXP = N * 123410 / TOTAL;               // C(43,4)/C(45,6)
const CONSEC_P = 1 - comb(40, 6) / TOTAL;

// sd 를 주면 기대에서 몇 표준편차 떨어졌는지 한 칸 더 적는다
function numberTable(rows, expected, sd) {
    const signed = v => (v >= 0 ? '+' : '') + v;
    return table([['번호', 'Number'], ['출현 횟수', 'Appearances'], ['회차 대비', 'Share of draws'], ['기대보다', 'vs expected']]
        .concat(sd ? [['표준편차', 'Std. deviations']] : []), rows.map(r => {
        const diff = r.count - expected;
        const row = [ball(r.number), times(fmt(r.count)), pct(r.count, N), signed(f1(diff))];
        return sd ? row.concat([signed((diff / sd).toFixed(2)) + 'σ']) : row;
    }));
}

/* ───── 정규분포 그래프 ───── */
// 홈 카드와 달리 여기서는 SVG 를 미리 그려 넣는다 — JS 없이도 보이고 검색 로봇도 읽는다.

// 표준정규 누적분포. Abramowitz–Stegun 7.1.26 근사, 오차 1.5e-7
function normCdf(z) {
    const t = 1 / (1 + 0.3275911 * Math.abs(z) / Math.SQRT2);
    const erf = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-z * z / 2);
    return z >= 0 ? (1 + erf) / 2 : (1 - erf) / 2;
}
const normPdf = z => Math.exp(-z * z / 2) / Math.sqrt(2 * Math.PI);

function niceStep(max, want) {
    const raw = max / want;
    const mag = Math.pow(10, Math.floor(Math.log10(raw)));
    return [1, 2, 5, 10].map(k => k * mag).find(s => s >= raw);
}

// 정수값 히스토그램 + 이론 정규곡선 + 평균±1σ 음영.
// o.bins: [{ lo, hi, count, numbers? }] — lo~hi 는 정수 구간(양끝 포함), 폭이 모두 같아야 한다.
// numbers 가 있으면 막대 대신 번호 공을 쌓는다.
function normalChart(o) {
    const L = 40, R = 12, T = 22, B = 40;
    const width = o.bins[0].hi - o.bins[0].lo + 1;
    const x0 = o.bins[0].lo - 0.5;
    const x1 = o.bins[o.bins.length - 1].hi + 0.5;
    // 곡선 높이 = 구간 하나에 기대되는 개수
    const curveAt = v => o.total * width * normPdf((v - o.mean) / o.sd) / o.sd;
    const peak = Math.max(curveAt(o.mean), ...o.bins.map(b => b.count));
    const step = o.numbers ? 1 : niceStep(peak, 5);
    const yMax = Math.ceil(peak * 1.08 / step) * step;
    // 공을 쌓는 그래프는 공 한 칸 높이가 먼저 정해져야 번호가 읽힌다
    const W = o.numbers ? 560 : 680;
    const H = o.numbers ? T + B + yMax * 24 : 300;
    const X = v => L + (v - x0) / (x1 - x0) * (W - L - R);
    const Y = v => H - B - v / yMax * (H - T - B);
    const r2 = v => Math.round(v * 10) / 10;
    const out = [];

    const lo1 = Math.max(x0, o.mean - o.sd);
    const hi1 = Math.min(x1, o.mean + o.sd);
    out.push(`<rect class="dist-band" x="${r2(X(lo1))}" y="${T}" width="${r2(X(hi1) - X(lo1))}" height="${H - T - B}"/>`);
    out.push(`<line class="dist-mean" x1="${r2(X(o.mean))}" x2="${r2(X(o.mean))}" y1="${T}" y2="${H - B}"/>`);

    const yStep = o.numbers ? Math.max(1, niceStep(yMax, 5)) : step;
    for (let v = 0; v <= yMax; v += yStep) {
        out.push(`<line class="dist-grid" x1="${L}" x2="${W - R}" y1="${r2(Y(v))}" y2="${r2(Y(v))}"/>`);
        out.push(`<text class="dist-tick" x="${L - 6}" y="${r2(Y(v) + 4)}" text-anchor="end">${fmt(v)}</text>`);
    }

    // 공은 곡선 위에 얹어 번호가 가려지지 않게, 막대는 곡선 아래에 둔다
    const pts = [];
    for (let i = 0; i <= 120; i++) {
        const v = x0 + (x1 - x0) * i / 120;
        pts.push(`${r2(X(v))},${r2(Y(curveAt(v)))}`);
    }
    const curve = `<polyline class="dist-curve" points="${pts.join(' ')}"/>`;
    if (o.numbers) out.push(curve);

    const bw = X(width) - X(0);
    o.bins.forEach(b => {
        const left = X(b.lo - 0.5);
        const range = b.lo === b.hi ? `${b.lo}` : `${b.lo}~${b.hi}`;
        if (o.numbers) {
            const size = Math.min(bw - 4, Y(0) - Y(1) - 2);
            b.numbers.forEach((n, i) => {
                const cy = Y(i + 0.5);
                // data-n · data-c: js/dist-balls.js 가 짚은 공 위에 "34번 · 187회"를 바로 띄운다
                out.push(`<g class="dist-ball" data-band="${LottoStats.bandOf(n)}" data-n="${n}" data-c="${b.counts[i]}" role="img" aria-label="${n}번: ${fmt(b.counts[i])}회">`
                    + `<circle cx="${r2(left + bw / 2)}" cy="${r2(cy)}" r="${r2(size / 2)}"/>`
                    + `<text x="${r2(left + bw / 2)}" y="${r2(cy + 4)}" text-anchor="middle">${n}</text></g>`);
            });
        } else if (b.count) {
            out.push(`<rect class="dist-bar" x="${r2(left + 1)}" y="${r2(Y(b.count))}" width="${r2(bw - 2)}" height="${r2(Y(0) - Y(b.count))}" data-tip="${range}: ${fmt(b.count)}${o.unit} (${pct(b.count, o.total)})" role="img" aria-label="${range}: ${fmt(b.count)}${o.unit} (${pct(b.count, o.total)})"></rect>`);
        }
    });
    if (!o.numbers) out.push(curve);
    [[o.mean - o.sd, '−1σ', '−1σ'], [o.mean, '평균', 'mean'], [o.mean + o.sd, '+1σ', '+1σ']].forEach(([v, name, nameEn]) => {
        if (v < x0 || v > x1) return;
        out.push(`<text class="dist-mark" x="${r2(X(v))}" y="${T - 7}" text-anchor="middle" data-i18n-en="${nameEn} ${f1(v)}">${name} ${f1(v)}</text>`);
    });

    out.push(`<line class="dist-axis" x1="${L}" x2="${W - R}" y1="${H - B}" y2="${H - B}"/>`);
    const every = Math.max(1, Math.ceil(o.bins.length / 12));
    o.bins.forEach((b, i) => {
        if (i % every) return;
        out.push(`<text class="dist-tick" x="${r2(X(b.lo - 0.5))}" y="${H - B + 16}" text-anchor="middle">${b.lo}</text>`);
    });
    out.push(`<text class="dist-tick" x="${r2(X(x1))}" y="${H - B + 16}" text-anchor="end">${o.bins[o.bins.length - 1].hi + 1}</text>`);
    out.push(`<text class="dist-label" x="${r2((L + W - R) / 2)}" y="${H - 4}" text-anchor="middle"${o.xLabelEn ? ` data-i18n-en="${esc(o.xLabelEn)}"` : ''}>${esc(o.xLabel)}</text>`);

    return [
        `<figure class="dist-figure${o.numbers ? ' is-dots' : ''}">`,
        `<svg class="dist-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(o.aria)}">`,
        out.join('\n'),
        '</svg>',
        '<figcaption class="dist-legend">',
        `<span><i class="key-bar${o.numbers ? ' key-ball' : ''}"></i><span${o.barLabelEn ? ` data-i18n-en="${esc(o.barLabelEn)}"` : ''}>${esc(o.barLabel)}</span></span>`,
        '<span><i class="key-curve"></i><span data-i18n-en="theoretical normal curve">이론 정규분포</span></span>',
        '<span><i class="key-band"></i><span data-i18n-en="mean ±1σ (about 68%)">평균 ±1σ (약 68%)</span></span>',
        '</figcaption>',
        '</figure>',
    ].join('\n');
}

// 값 목록을 폭 width 인 정수 구간으로 나눈다. 시작은 width 의 배수.
function binsOf(values, width) {
    const lo = Math.floor(Math.min(...values) / width) * width;
    const hi = Math.floor(Math.max(...values) / width) * width;
    const bins = [];
    for (let s = lo; s <= hi; s += width) bins.push({ lo: s, hi: s + width - 1, count: 0 });
    values.forEach(v => bins[Math.floor((v - lo) / width)].count++);
    return bins;
}

const within = (values, mean, sd, k) => values.filter(v => Math.abs(v - mean) <= k * sd).length;

const STATS = [];
// About 페이지에 맛보기로 옮겨 싣는 그림 두 개(많이 나온 번호 · 번호 합계). 통계 페이지와 같은 그림을 쓴다
const ABOUT = {};

(() => {
    const e = extremesOf(stats.frequency);
    const ranked = stats.frequency.slice().sort((a, b) => b.count - a.count || a.number - b.number);

    // 번호 45개가 각자 몇 번 나왔는지를 하나의 분포로 본다. 공 하나가 번호 하나다.
    const counts = stats.frequency.map(r => r.count);
    const bins = binsOf(counts, 5);
    bins.forEach(b => {
        const inBin = stats.frequency.filter(r => r.count >= b.lo && r.count <= b.hi).sort((p, q) => p.count - q.count || p.number - q.number);
        b.numbers = inBin.map(r => r.number);
        b.counts = inBin.map(r => r.count);
    });
    const actualMean = counts.reduce((a, b) => a + b, 0) / counts.length;
    const actualSd = Math.sqrt(counts.reduce((a, c) => a + (c - actualMean) ** 2, 0) / (counts.length - 1));
    const in1 = within(counts, EXP_NUM, SD_NUM, 1);
    const in2 = within(counts, EXP_NUM, SD_NUM, 2);
    const distBlock = [
        pEn(`번호 하나가 한 회차에 뽑힐 확률은 6/45입니다. ${fmt(N)}회를 추첨하면 번호마다 출현 횟수는 평균 ${f1(EXP_NUM)}회, 표준편차 ${f1(SD_NUM)}회인 정규분포에 가깝게 흩어져야 합니다. 아래 공 하나가 번호 하나입니다.`,
            `A given number has a 6-in-45 chance of being drawn. Over ${fmt(N)} draws, the counts should scatter close to a normal distribution with a mean of ${f1(EXP_NUM)} and a standard deviation of ${f1(SD_NUM)}. Each ball below is one number.`),
        (ABOUT.freq = { figure: normalChart({
            bins, numbers: true, total: 45, mean: EXP_NUM, sd: SD_NUM, unit: '개',
            xLabel: '출현 횟수 (5회 단위)', xLabelEn: 'Appearances (bands of 5)',
            barLabel: '번호 (공 1개 = 번호 1개)', barLabelEn: 'numbers (one ball = one number)',
            aria: `번호 45개의 출현 횟수 분포. 이론 평균 ${f1(EXP_NUM)}회, 표준편차 ${f1(SD_NUM)}회`,
        }) }).figure,
        table([['항목', 'Measure'], ['이론 (정규분포)', 'Theory (normal)'], [`실제 (${RANGE})`, `Actual (draws 1–${N})`]], [
            [en('평균', 'Mean'), times(f1(EXP_NUM)), times(f1(actualMean))],
            [en('표준편차', 'Standard deviation'), times(f1(SD_NUM)), times(f1(actualSd))],
            [en(`평균 ±1σ (${f1(EXP_NUM - SD_NUM)}~${f1(EXP_NUM + SD_NUM)}회)`, `Within ±1σ (${f1(EXP_NUM - SD_NUM)}–${f1(EXP_NUM + SD_NUM)})`),
                en('68.3% · 약 31개', '68.3% · about 31 numbers'), en(`${pct(in1, 45)} · ${in1}개`, `${pct(in1, 45)} · ${in1} numbers`)],
            [en(`평균 ±2σ (${f1(EXP_NUM - 2 * SD_NUM)}~${f1(EXP_NUM + 2 * SD_NUM)}회)`, `Within ±2σ (${f1(EXP_NUM - 2 * SD_NUM)}–${f1(EXP_NUM + 2 * SD_NUM)})`),
                en('95.4% · 약 43개', '95.4% · about 43 numbers'), en(`${pct(in2, 45)} · ${in2}개`, `${pct(in2, 45)} · ${in2} numbers`)],
        ], 'kv-table'),
        pEn(`${in2 === 45 ? '45개 번호가 모두' : `45개 중 ${in2}개가`} 평균 ±2σ 안에 있습니다. "많이 나온 번호"도 우연으로 충분히 나올 만큼만 많이 나왔다는 뜻입니다.`,
            `${in2 === 45 ? 'All 45 numbers sit' : `${in2} of the 45 numbers sit`} within ±2σ of the mean. In other words, even the "frequent" numbers are only as frequent as chance alone would produce.`),
    ].join('\n');

    STATS.push({
        file: 'statistics-frequency.html', anchor: 'stat-frequency', short: '많이 나온 번호 순위', shortEn: 'Most frequent numbers',
        title: `로또 많이 나온 번호 순위 · 번호별 출현 횟수 (${RANGE})`,
        h1: '로또 많이 나온 번호 순위', h1En: 'Most Frequent Lotto Numbers',
        // "많이 나온 숫자 순위" 로 찾는 사람이 있어(서치어드바이저 2026-10) 설명과 소제목에 '숫자'를 함께 쓴다. 제목은 "많이 나온 번호 순위" 그대로 둔다
        desc: `로또 역대 ${RANGE} 가장 많이 나온 번호·숫자 순위와 1~45번 번호별 출현 횟수. 제일 많이 나온 번호는 ${numsText(e.top)} ${e.max}회, 가장 적게 나온 번호는 ${numsText(e.bottom)} ${e.min}회.`,
        fact: `1위 ${numsText(e.top)} ${e.max}회 · 최소 ${numsText(e.bottom)} ${e.min}회`,
        factEn: `top ${e.top.map(r => r.number).join('·')} ${e.max}× · lowest ${e.bottom.map(r => r.number).join('·')} ${e.min}×`,
        lead: `역대 ${RANGE} 동안 제일 많이 나온 번호는 <strong>${numsText(e.top)}(${e.max}회)</strong>, 가장 적게 나온 번호는 <strong>${numsText(e.bottom)}(${e.min}회)</strong>입니다. 한 회차에 6개를 뽑으므로 번호 하나의 기대 출현 횟수는 ${f1(EXP_NUM)}회입니다.`,
        leadEn: `Across draws 1–${N}, the number drawn most often is <strong>${e.top.map(r => r.number).join('·')} (${e.max} times)</strong> and the one drawn least often is <strong>${e.bottom.map(r => r.number).join('·')} (${e.min} times)</strong>. Six numbers are drawn each time, so a single number is expected to appear ${f1(EXP_NUM)} times.`,
        body: [
            h2En('많이 나온 번호·숫자 순위 Top 10', 'Top 10 most frequent numbers'),
            rankList(ranked.slice(0, 10), r => times(fmt(r.count))),
            h2En('적게 나온 번호 Top 10', 'Top 10 least frequent numbers'),
            rankList(ranked.slice(-10).reverse(), r => times(fmt(r.count))),
            h2En('출현 횟수의 정규분포', 'How the counts are distributed'),
            distBlock,
            h2En('1~45번 번호별 출현 횟수', 'Appearances for every number, 1 to 45'),
            numberTable(stats.frequency, EXP_NUM, SD_NUM),
            pEn(`표준편차는 약 ${f1(SD_NUM)}회입니다. 가장 많이 나온 번호는 기대보다 ${f1(e.max - EXP_NUM)}회(+${f1((e.max - EXP_NUM) / SD_NUM)} 표준편차), 가장 적게 나온 번호는 ${f1(EXP_NUM - e.min)}회(-${f1((EXP_NUM - e.min) / SD_NUM)} 표준편차) 벗어나 있습니다. 번호 45개를 한꺼번에 보면 공평한 추첨에서도 양 끝이 이 정도로 벌어집니다.`,
                `The standard deviation is about ${f1(SD_NUM)}. The top number sits ${f1(e.max - EXP_NUM)} above expectation (+${f1((e.max - EXP_NUM) / SD_NUM)} SD) and the lowest sits ${f1(EXP_NUM - e.min)} below it (−${f1((EXP_NUM - e.min) / SD_NUM)} SD). Looking at all 45 numbers together, a perfectly fair draw spreads its extremes about this far apart.`),
        ],
    });
})();

(() => {
    const e = extremesOf(stats.bonus);
    const ranked = stats.bonus.slice().sort((a, b) => b.count - a.count || a.number - b.number);
    STATS.push({
        file: 'statistics-bonus.html', anchor: 'stat-bonus', short: '보너스 번호', shortEn: 'Bonus ball',
        title: `로또 보너스 번호란? 역대 보너스 번호 통계 (${RANGE})`,
        h1: '로또 보너스 번호 통계', h1En: 'Bonus Ball Statistics',
        desc: `로또 보너스 번호의 의미(2등 판정)와 역대 ${RANGE} 보너스 번호별 출현 횟수. 가장 많이 나온 보너스 번호는 ${numsText(e.top)} ${e.max}회.`,
        fact: `최다 ${numsText(e.top)} ${e.max}회 · 최소 ${numsText(e.bottom)} ${e.min}회`,
        factEn: `most ${e.top.map(r => r.number).join('·')} ${e.max}× · fewest ${e.bottom.map(r => r.number).join('·')} ${e.min}×`,
        lead: `보너스 번호는 당첨번호 6개를 뽑은 뒤 하나 더 뽑는 번호입니다. 한 회차에 하나뿐이라 번호 하나의 기대 출현 횟수는 ${f1(EXP_BONUS)}회이고, 역대 가장 많이 나온 보너스 번호는 <strong>${numsText(e.top)}(${e.max}회)</strong>입니다.`,
        leadEn: `The bonus ball is drawn after the six winning numbers. Only one is drawn each time, so a given number is expected to appear ${f1(EXP_BONUS)} times; the most frequent bonus ball so far is <strong>${e.top.map(r => r.number).join('·')} (${e.max} times)</strong>.`,
        body: [
            h2En('보너스 번호는 언제 쓰이나', 'When the bonus ball matters'),
            table([['맞힌 개수', 'Numbers matched'], ['보너스 번호', 'Bonus ball'], ['등수', 'Prize tier']], [
                [en('6개', '6 numbers'), en('상관없음', 'not used'), en('1등', '1st prize')],
                [en('5개', '5 numbers'), en('<strong>일치</strong>', '<strong>matched</strong>'), en('2등', '2nd prize')],
                [en('5개', '5 numbers'), en('불일치', 'not matched'), en('3등', '3rd prize')],
                [en('4개', '4 numbers'), en('상관없음', 'not used'), en('4등', '4th prize')],
                [en('3개', '3 numbers'), en('상관없음', 'not used'), en('5등', '5th prize')],
            ]),
            pEn('보너스 번호는 2등과 3등을 가를 때만 봅니다. 당첨번호 4개에 보너스 번호가 맞아도 4등이고, 3개에 보너스가 맞아도 5등입니다.',
                'The bonus ball only separates second prize from third. Matching four numbers plus the bonus is still fourth prize, and three plus the bonus is still fifth.'),
            h2En('많이 나온 보너스 번호 Top 10', 'Top 10 bonus balls'),
            rankList(ranked.slice(0, 10), r => times(fmt(r.count))),
            h2En('보너스 번호별 전체 표', 'Every bonus ball in one table'),
            numberTable(stats.bonus, EXP_BONUS),
        ],
    });
})();

(() => {
    const top = topBy(stats.oddEven);
    const rows = stats.oddEven.map(r => {
        const odd = Number(r.label.match(/\d/)[0]);
        const theory = comb(23, odd) * comb(22, 6 - odd) / TOTAL;
        return [labEn(r), times(fmt(r.count)), pct(r.count, N), (theory * 100).toFixed(1) + '%'];
    });
    STATS.push({
        file: 'statistics-even-odd.html', anchor: 'stat-even-odd', short: '홀짝 비율', shortEn: 'Odd / even split',
        title: `로또 홀짝 비율 통계 · 홀짝 분석 (${RANGE})`,
        h1: '로또 홀짝 비율', h1En: 'Odd / Even Split',
        desc: `로또 ${RANGE} 당첨번호 6개의 홀수·짝수 비율을 이론 확률과 나란히 분석했습니다. 가장 많은 형태는 ${top.label}(${pct(top.count, N)}).`,
        fact: `최다 ${top.label} ${pct(top.count, N)}`,
        factEn: `most common ${top.labelEn || top.label} ${pct(top.count, N)}`,
        lead: `${RANGE} 중 가장 많이 나온 형태는 <strong>${esc(top.label)}</strong>(${fmt(top.count)}회, ${pct(top.count, N)})입니다. 1~45에는 홀수 23개, 짝수 22개가 있어 이론상으로도 홀3 짝3이 가장 흔합니다.`,
        leadEn: `The most common shape across draws 1–${N} is <strong>${esc(top.labelEn || top.label)}</strong>, seen ${fmt(top.count)} times (${pct(top.count, N)}). Of the numbers 1–45, 23 are odd and 22 are even, so three odd and three even is also the most likely shape in theory.`,
        body: [
            table([['형태', 'Shape'], ['나온 횟수', 'Draws'], ['비율', 'Share'], ['이론 확률', 'Theoretical']], rows),
            pEn('이론 확률은 45개 중 6개를 뽑을 때 해당 형태가 나올 확률입니다. 실제 비율이 이론값에 가까울수록 추첨이 고르게 이뤄졌다는 뜻입니다.',
                'The theoretical figure is the chance of that shape when six numbers are drawn from 45. The closer the actual share sits to it, the more even the draws have been.'),
        ],
    });
})();

(() => {
    const top = topBy(stats.lowHigh);
    const rows = stats.lowHigh.map(r => {
        const low = Number(r.label.match(/\d/)[0]);
        const theory = comb(22, low) * comb(23, 6 - low) / TOTAL;
        return [labEn(r), times(fmt(r.count)), pct(r.count, N), (theory * 100).toFixed(1) + '%'];
    });
    STATS.push({
        file: 'statistics-low-high.html', anchor: 'stat-low-high', short: '저고 비율', shortEn: 'Low / high split',
        title: `로또 저고(고저) 비율 통계 (${RANGE})`,
        h1: '로또 저고 비율', h1En: 'Low / High Split',
        desc: `로또 ${RANGE} 당첨번호의 낮은 번호(1~22)와 높은 번호(23~45) 비율을 이론 확률과 함께 정리했습니다. 최다 형태 ${top.label}.`,
        fact: `최다 ${top.label} ${pct(top.count, N)}`,
        factEn: `most common ${top.labelEn || top.label} ${pct(top.count, N)}`,
        lead: `1~22를 저번호, 23~45를 고번호로 나눴습니다. ${RANGE} 중 가장 많은 형태는 <strong>${esc(top.label)}</strong>(${fmt(top.count)}회, ${pct(top.count, N)})입니다.`,
        leadEn: `Numbers 1–22 count as low and 23–45 as high. The most common shape across draws 1–${N} is <strong>${esc(top.labelEn || top.label)}</strong>, seen ${fmt(top.count)} times (${pct(top.count, N)}).`,
        body: [
            table([['형태', 'Shape'], ['나온 횟수', 'Draws'], ['비율', 'Share'], ['이론 확률', 'Theoretical']], rows),
            pEn('저번호 22개, 고번호 23개라 이론상 저3 고3이 가장 흔하고, 한쪽으로 6개가 몰리는 경우는 드뭅니다.',
                'There are 22 low numbers and 23 high ones, so three of each is the most likely shape in theory, and all six falling on one side is rare.'),
        ],
    });
})();

(() => {
    const withRun = N - stats.consecutive[0].count;
    const rows = stats.consecutive.map(r => [labEn(r), times(fmt(r.count)), pct(r.count, N)]);
    STATS.push({
        file: 'statistics-consecutive.html', anchor: 'stat-consecutive', short: '연속번호', shortEn: 'Consecutive numbers',
        title: `로또 연속번호 통계 · 연속번호 확률 (${RANGE})`,
        h1: '로또 연속번호 통계', h1En: 'Consecutive Numbers',
        desc: `로또 ${RANGE} 중 연속번호가 포함된 회차는 ${fmt(withRun)}회(${pct(withRun, N)})입니다. 연속번호 확률과 2연속·3연속 이상 비율을 정리했습니다.`,
        fact: `연속번호 포함 ${pct(withRun, N)} (이론 ${(CONSEC_P * 100).toFixed(1)}%)`,
        factEn: `with a run ${pct(withRun, N)} (theory ${(CONSEC_P * 100).toFixed(1)}%)`,
        lead: `${RANGE} 중 <strong>${fmt(withRun)}회(${pct(withRun, N)})</strong>에서 이어지는 번호가 하나 이상 나왔습니다. 6개를 무작위로 뽑을 때 연속번호가 하나라도 섞일 확률은 ${(CONSEC_P * 100).toFixed(1)}%로, 절반이 넘습니다.`,
        leadEn: `In <strong>${fmt(withRun)} of draws 1–${N} (${pct(withRun, N)})</strong> at least one pair of consecutive numbers came up. Drawing six numbers at random, the chance of any run appearing is ${(CONSEC_P * 100).toFixed(1)}% \u2014 more than half the time.`,
        body: [
            table([['가장 긴 연속', 'Longest run'], ['나온 횟수', 'Draws'], ['비율', 'Share']], rows),
            pEn('한 회차에서 가장 길게 이어진 묶음을 기준으로 셉니다. 예를 들어 3·4·5와 20·21이 함께 나오면 3연속으로 셉니다. 각 회차에 어떤 번호가 이어졌는지는 <a href="draws.html">회차별 당첨번호</a>에서 회차를 눌러 볼 수 있습니다.',
                'Each draw is counted by its longest run. If 3·4·5 and 20·21 both appear, the draw counts as a run of three. To see which numbers ran consecutively in a given draw, open it from <a href="draws.html">the list of past draws</a>.'),
        ],
    });
})();

(() => {
    const top = topBy(stats.sum);
    const sums = draws.map(d => d.numbers.reduce((a, b) => a + b, 0));
    const avg = sums.reduce((a, b) => a + b, 0) / sums.length;
    const rows = stats.sum.map(r => [labEn(r), times(fmt(r.count)), pct(r.count, N)]);

    // 1~45 에서 6개를 뽑은 합: 평균 6×23, 분산 6·(45²−1)/12·(45−6)/(45−1) (비복원 추출)
    const MEAN = 6 * 23;
    const SD = Math.sqrt(6 * (45 * 45 - 1) / 12 * 39 / 44);
    const sd = Math.sqrt(sums.reduce((a, s) => a + (s - avg) ** 2, 0) / (sums.length - 1));
    const in1 = within(sums, MEAN, SD, 1);
    const in2 = within(sums, MEAN, SD, 2);
    const lo1 = Math.ceil(MEAN - SD), hi1 = Math.floor(MEAN + SD);
    const lo2 = Math.ceil(MEAN - 2 * SD), hi2 = Math.floor(MEAN + 2 * SD);
    const theory = (a, b) => normCdf((b + 0.5 - MEAN) / SD) - normCdf((a - 0.5 - MEAN) / SD);
    const distBlock = [
        h2En('합계는 정규분포를 따른다', 'The sum follows a normal distribution'),
        pEn(`번호 6개를 더한 값은 여러 수를 더한 값이라 가운데로 모이고 좌우가 대칭인 정규분포에 가까워집니다. 1~45에서 6개를 뽑으면 이론상 평균 ${MEAN}, 표준편차 ${f1(SD)}입니다. 막대는 실제 ${RANGE}의 합계를 10 단위로 센 것이고, 곡선은 이론 정규분포입니다.`,
            `Adding six numbers together pulls the result toward the middle, giving a roughly symmetrical, normal-looking distribution. Drawing six numbers from 1–45 gives a theoretical mean of ${MEAN} and a standard deviation of ${f1(SD)}. The bars count the actual sums from draws 1–${N} in steps of 10; the curve is the theoretical distribution.`),
        (ABOUT.sum = { figure: normalChart({
            bins: binsOf(sums, 10), total: N, mean: MEAN, sd: SD, unit: '회',
            xLabel: '당첨번호 6개의 합계 (10 단위)', xLabelEn: 'Sum of the six numbers (bands of 10)',
            barLabel: `실제 ${RANGE}`, barLabelEn: `actual, draws 1–${N}`,
            aria: `당첨번호 합계 분포. 실제 평균 ${f1(avg)}, 이론 평균 ${MEAN}, 표준편차 ${f1(SD)}`,
        }) }).figure,
        table([['항목', 'Measure'], ['이론 (정규분포)', 'Theory (normal)'], [`실제 (${RANGE})`, `Actual (draws 1–${N})`]], [
            [en('평균', 'Mean'), String(MEAN), f1(avg)],
            [en('표준편차', 'Standard deviation'), f1(SD), f1(sd)],
            [en(`합계 ${lo1}~${hi1} (평균 ±1σ)`, `Sum ${lo1}–${hi1} (±1σ)`), pct(theory(lo1, hi1), 1),
                en(`${pct(in1, N)} · ${fmt(in1)}회`, `${pct(in1, N)} · ${fmt(in1)} draws`)],
            [en(`합계 ${lo2}~${hi2} (평균 ±2σ)`, `Sum ${lo2}–${hi2} (±2σ)`), pct(theory(lo2, hi2), 1),
                en(`${pct(in2, N)} · ${fmt(in2)}회`, `${pct(in2, N)} · ${fmt(in2)} draws`)],
        ], 'kv-table'),
        pEn(`전체 회차의 약 3분의 2는 합계가 <strong>${lo1}~${hi1}</strong> 사이였고, ${lo2}보다 작거나 ${hi2}보다 큰 합계는 ${fmt(N - in2)}회(${pct(N - in2, N)})뿐이었습니다. 다만 합계가 가운데인 조합은 그만큼 <em>개수가 많을</em> 뿐, 조합 하나하나의 1등 확률은 모두 같습니다.`,
            `About two thirds of all draws summed to between <strong>${lo1} and ${hi1}</strong>, and only ${fmt(N - in2)} draws (${pct(N - in2, N)}) fell below ${lo2} or above ${hi2}. Note that a middling sum is common only because <em>more combinations</em> add up to it — each individual combination still has exactly the same chance.`),
    ].join('\n');

    STATS.push({
        file: 'statistics-sum.html', anchor: 'stat-sum', short: '번호 합계', shortEn: 'Sum of numbers',
        title: `로또 번호 합계 분포 통계 (${RANGE})`,
        h1: '로또 당첨번호 합계 분포', h1En: 'Distribution of the Sum of Winning Numbers',
        desc: `로또 ${RANGE} 당첨번호 6개의 합계 분포입니다. 평균 ${f1(avg)}, 가장 많은 구간은 ${top.label}(${pct(top.count, N)}).`,
        fact: `평균 ${f1(avg)} · 최다 구간 ${top.label}`,
        factEn: `average ${f1(avg)} · most common band ${top.label}`,
        lead: `${RANGE} 당첨번호 합계의 평균은 <strong>${f1(avg)}</strong>이고, 가장 많이 나온 구간은 <strong>${esc(top.label)}</strong>(${pct(top.count, N)})입니다. 이론 평균은 138입니다.`,
        leadEn: `Across draws 1–${N} the winning numbers add up to <strong>${f1(avg)}</strong> on average, and the most common band is <strong>${esc(top.label)}</strong> (${pct(top.count, N)}). The theoretical average is 138.`,
        body: [
            distBlock,
            h2En('합계 구간별 나온 횟수', 'How often each sum band came up'),
            table([['합계 구간', 'Sum band'], ['나온 횟수', 'Draws'], ['비율', 'Share']], rows),
            pEn(`가장 작은 합계는 ${Math.min.apply(null, sums)}, 가장 큰 합계는 ${Math.max.apply(null, sums)}였습니다. 합계는 가운데로 몰리는 값이라 양 끝 구간은 드물게 나옵니다.`,
                `The smallest sum was ${Math.min.apply(null, sums)} and the largest ${Math.max.apply(null, sums)}. Sums cluster in the middle, so the bands at either end come up rarely.`),
        ],
    });
})();

(() => {
    const zero = stats.winners[0].count;
    const top = topBy(stats.winners);
    const known = draws.filter(d => typeof d.firstPrizeWinners === 'number');
    const avg = known.reduce((a, d) => a + d.firstPrizeWinners, 0) / Math.max(1, known.length);
    const most = known.slice().sort((a, b) => b.firstPrizeWinners - a.firstPrizeWinners)[0];
    const rows = stats.winners.map(r => [labEn(r), times(fmt(r.count)), pct(r.count, N)]);
    STATS.push({
        file: 'statistics-prize.html', anchor: 'stat-prize', short: '1등 당첨자 수', shortEn: 'First-prize winners',
        title: `로또 1등 당첨자 수 통계 · 이월 횟수 (${RANGE})`,
        h1: '로또 1등 당첨자 수 통계', h1En: 'Number of First-Prize Winners',
        desc: `로또 ${RANGE} 회차별 1등 당첨자 수 분포입니다. 1등이 없어 이월된 회차 ${zero}회, 회차당 평균 ${f1(avg)}명.`,
        fact: `이월 ${zero}회 · 평균 ${f1(avg)}명`,
        factEn: `${zero} rollovers · ${f1(avg)} winners on average`,
        lead: `${RANGE} 동안 1등 당첨자는 회차당 평균 <strong>${f1(avg)}명</strong>이었습니다. 1등이 한 명도 없어 당첨금이 이월된 회차는 <strong>${zero}회</strong>입니다. 가장 흔한 구간은 ${esc(top.label)}입니다.`,
        leadEn: `Across draws 1–${N} there were <strong>${f1(avg)} first-prize winners</strong> per draw on average. In <strong>${zero} draws</strong> nobody won first prize and the money rolled over. The most common band is ${esc(top.labelEn || top.label)}.`,
        body: [
            table([['1등 당첨자 수', 'First-prize winners'], ['회차 수', 'Draws'], ['비율', 'Share']], rows),
            most ? pEn(`1등이 가장 많이 나온 회차는 <a href="round/${most.round}.html">${most.round}회</a>(${most.date})로 ${most.firstPrizeWinners}명이었습니다. 당첨자가 많을수록 1인당 당첨금은 줄어듭니다. 역대 1인당 당첨금 순위는 <a href="top-prize.html" data-i18n-en="the Top 50 jackpots">1등 당첨금 TOP 50</a>에서 볼 수 있습니다.`,
                `The draw with the most first-prize winners was <a href="round/${most.round}.html">draw ${most.round}</a> (${most.date}), with ${most.firstPrizeWinners} of them. The more winners there are, the smaller each share. The largest individual payouts are listed in <a href="top-prize.html">the Top 50 jackpots</a>.`) : '',
            TIER ? pEn(`2등과 3등은 회차마다 수십에서 수천 게임이 나눠 받습니다. 평균 금액과 기록은 <a href="${TIER_FILE}">2등·3등 당첨금 통계</a>에 있습니다.`,
                `2nd and 3rd prize are shared by dozens to thousands of games each draw. Their averages and records are in <a href="${TIER_FILE}">2nd and 3rd prize statistics</a>.`) : '',
            STORES ? pEn(`1등이 어느 판매점에서 나왔는지는 <a href="${STORES_FILE}">1등 판매점 통계</a>에 정리했습니다(${STORES.first}회부터).`,
                `Which retailers sold the 1st-prize tickets is in <a href="${STORES_FILE}">1st-prize retailer statistics</a> (from draw ${STORES.first}).`) : '',
        ],
    });
})();

(() => {
    const t = stats.trend;
    const rows = list => list.map((r, i) => [rank(i + 1), ball(r.number), times(fmt(r.recent)), times(fmt(r.overall))]);
    STATS.push({
        file: 'statistics-trend.html', anchor: 'stat-trend', short: `최근 ${t.window}회 많이·적게`, shortEn: `Hot and cold, last ${t.window} draws`,
        title: `로또 최근 ${t.window}회 많이 나온 번호 · 적게 나온 번호`,
        h1: `로또 최근 ${t.window}회 많이 나온 번호와 적게 나온 번호`, h1En: `Most and Least Frequent Lotto Numbers in the Last ${t.window} Draws`,
        desc: `로또 최근 ${t.window}회(${stats.latestRound - t.window + 1}~${stats.latestRound}회) 동안 많이 나온 번호와 적게 나온 번호 Top 10. 최다 ${t.hot[0].number}번 ${t.hot[0].recent}회.`,
        fact: `최다 ${t.hot[0].number}번 ${t.hot[0].recent}회 · 최소 ${t.cold[0].number}번 ${t.cold[0].recent}회`,
        factEn: `most ${t.hot[0].number} (${t.hot[0].recent}×) · fewest ${t.cold[0].number} (${t.cold[0].recent}×)`,
        lead: `최근 ${t.window}회(${stats.latestRound - t.window + 1}~${stats.latestRound}회) 동안 가장 많이 나온 번호는 <strong>${t.hot[0].number}번(${t.hot[0].recent}회)</strong>, 가장 적게 나온 번호는 <strong>${t.cold[0].number}번(${t.cold[0].recent}회)</strong>입니다. ${t.window}회 동안 한 번호의 기대 출현 횟수는 ${f1(t.window * 6 / 45)}회입니다.`,
        leadEn: `Over draws ${stats.latestRound - t.window + 1}\u2013${stats.latestRound} (${t.window} draws), the most frequent number is <strong>${t.hot[0].number} (${t.hot[0].recent} times)</strong> and the least frequent is <strong>${t.cold[0].number} (${t.cold[0].recent} times)</strong>. Over ${t.window} draws a number is expected to appear ${f1(t.window * 6 / 45)} times.`,
        body: [
            h2En('많이 나온 번호', 'Most frequent numbers'),
            table([['순위', 'Rank'], ['번호', 'Number'], [`최근 ${t.window}회`, `Last ${t.window} draws`], ['전 회차', 'All draws']], rows(t.hot)),
            h2En('적게 나온 번호', 'Least frequent numbers'),
            table([['순위', 'Rank'], ['번호', 'Number'], [`최근 ${t.window}회`, `Last ${t.window} draws`], ['전 회차', 'All draws']], rows(t.cold)),
            pEn('최근 기간은 표본이 작아 순위가 매주 크게 바뀝니다. 전 회차 열과 함께 보면 일시적인 쏠림인지 알 수 있습니다.',
                'A short window is a small sample, so this ranking moves a lot from week to week. Reading it beside the all-draws column shows whether a lead is only temporary.'),
        ],
    });
})();

(() => {
    const p = stats.pairs;
    const rows = p.map((r, i) => [rank(i + 1), ball(r.a) + ' ' + ball(r.b), times(fmt(r.count))]);
    STATS.push({
        file: 'statistics-pair.html', anchor: 'stat-pair', short: '궁합수 순위', shortEn: 'Number pairs',
        title: `로또 궁합수 순위 · 함께 나온 번호 Top ${p.length} (${RANGE})`,
        h1: '로또 궁합수 (함께 나온 번호) 순위', h1En: 'Numbers That Appear Together',
        desc: `로또 ${RANGE} 한 회차에 같이 나온 번호 쌍, 궁합수 순위 Top ${p.length}. 1위 ${p[0].a}·${p[0].b}번 ${p[0].count}회.`,
        fact: `1위 ${p[0].a}·${p[0].b}번 ${p[0].count}회`,
        factEn: `top pair ${p[0].a}\u00b7${p[0].b}, ${p[0].count}×`,
        lead: `궁합수는 한 회차에 자주 같이 나온 번호 쌍입니다. ${RANGE} 동안 가장 자주 같이 나온 쌍은 <strong>${p[0].a}번과 ${p[0].b}번(${p[0].count}회)</strong>입니다. 특정 두 번호가 ${RANGE} 동안 같은 회차에 함께 나올 기대 횟수는 ${f1(PAIR_EXP)}회입니다.`,
        leadEn: `These are the pairs of numbers that have come up together most often. Across draws 1–${N} the most frequent pair is <strong>${p[0].a} and ${p[0].b} (${p[0].count} times)</strong>. Any given pair is expected to appear together ${f1(PAIR_EXP)} times.`,
        body: [
            table([['순위', 'Rank'], ['번호 쌍', 'Pair'], ['함께 나온 횟수', 'Times together']], rows),
            pEn('쌍은 모두 990가지라 그중 가장 많은 쌍은 기대값보다 꽤 높게 나오는 게 보통입니다. 번호 하나를 골라 그 번호의 궁합수를 보는 기능은 <a href="index.html#detail-head">홈의 상세 분석</a>(이용권)에 있습니다.',
                'There are 990 possible pairs, so the busiest one normally sits well above the expected count. To pick a number and see the numbers drawn with it, use <a href="index.html#detail-head">the detailed analysis on the home page</a> (paid).'),
            pEn(`번호 두 개 대신 회차 두 개를 통째로 견주면, ${RANGE}에서 6개가 모두 같은 회차${REPEAT.byK[6] ? `가 ${REPEAT.byK[6]}쌍,` : '는 아직 없고'} 5개가 같은 회차는 ${REPEAT.byK[5]}쌍입니다. 회차끼리 견준 기록은 <a href="${REPEAT_FILE}">당첨번호 중복</a>에 있습니다.`,
                `Compare whole draws instead of two numbers and, across draws 1–${N}, ${REPEAT.byK[6] ? `${REPEAT.byK[6]} pair${REPEAT.byK[6] > 1 ? 's' : ''} of draws had all six numbers in common` : 'no two draws have had all six numbers in common yet'}, while ${REPEAT.byK[5]} pairs share five. The draw-by-draw comparison is in <a href="${REPEAT_FILE}">repeated winning numbers</a>.`),
        ],
    });
})();

(() => {
    const g = stats.gaps.slice(0, 15);
    const lastSeen = n => {
        const d = draws.find(x => x.numbers.indexOf(n) !== -1);
        return d ? `<a href="round/${d.round}.html" data-i18n-en="Draw ${d.round}">${d.round}회</a> (${d.date})` : en('없음', 'never');
    };
    const rows = g.map((r, i) => [rank(i + 1), ball(r.number),
        r.gap === 0 ? en('지난 회차', 'the last draw') : en(`${r.gap}회차째`, `${r.gap} draws`), lastSeen(r.number)]);
    STATS.push({
        file: 'statistics-gap.html', anchor: 'stat-gap', short: '미출수 (장기 미출현)', shortEn: 'Longest absences',
        title: `로또 미출수 · 장기 미출현 번호 순위 (${stats.latestRound}회 기준)`,
        h1: '로또 미출수 (오래 안 나온 번호)', h1En: 'Numbers Absent the Longest',
        // 검색은 붙여 쓴 "장기미출수" 가 대부분이다(서치어드바이저 2026-10). 설명 · 첫 문단에 그대로 쓴다
        desc: `로또 ${stats.latestRound}회 기준 장기미출수, 가장 오래 안 나온 번호 순위입니다. 1위 ${g[0].number}번은 ${g[0].gap}회차째 나오지 않았습니다.`,
        fact: `1위 ${g[0].number}번 · ${g[0].gap}회차째 미출현`,
        factEn: `${g[0].number} \u2014 absent for ${g[0].gap} draws`,
        lead: `미출수는 최근에 나오지 않은 번호이고, 그 기간이 긴 번호를 장기미출수라고 부릅니다. ${stats.latestRound}회 기준으로 가장 오래 안 나온 번호는 <strong>${g[0].number}번</strong>으로, ${g[0].gap}회차째 나오지 않았습니다.`,
        leadEn: `These are the numbers that have not come up recently. As of draw ${stats.latestRound}, the longest absence belongs to <strong>${g[0].number}</strong>, which has not appeared for ${g[0].gap} draws.`,
        body: [
            table([['순위', 'Rank'], ['번호', 'Number'], ['안 나온 기간', 'Absent for'], ['마지막으로 나온 회차', 'Last seen in draw']], rows),
            pEn('매 회차 번호가 뽑힐 확률은 이전 결과와 상관없이 같습니다. 오래 쉬었다고 다음에 나올 확률이 올라가지는 않습니다.',
                'Each draw is independent of the ones before it. A long absence does not make a number any more likely to appear next.'),
        ],
    });
})();

// 차이(거리) 삼각형 — AC값 페이지 계산기(브라우저)와 About(빌드 때 미리 그림)가 같이 쓴다. 페이지에는 소스를 그대로 싣는다(ES5, 바깥 값을 쓰지 않는다).
// 맨 위 줄은 번호 6개, 아래로 한 줄씩 내려갈수록 더 멀리 떨어진 두 번호의 차이(1칸 → 5칸). 칸은 두 번호의 한가운데 아래라 거꾸로 선 삼각형이 된다.
// acTri: 칸 15개 · 값별 짝 · 겹친 값과 그 색. acTriSvg: 그림(겹친 값은 같은 색 칸 + 두 번호로 잇는 선). row(k) → [줄 이름, <text> 에 더할 속성]
function acTri(nums) {
    var COLORS = ['#e8590c', '#0c8599', '#7048e8', '#d6336c', '#5c940d', '#1971c2'];
    var cells = [], byD = {}, color = {};
    for (var k = 1; k < 6; k++) for (var i = 0; i + k < 6; i++) {
        var d = nums[i + k] - nums[i];
        cells.push({ k: k, i: i, d: d });
        (byD[d] = byD[d] || []).push([nums[i], nums[i + k]]);
    }
    var reps = Object.keys(byD).map(Number).filter(function (v) { return byD[v].length > 1; }).sort(function (a, b) { return a - b; });
    reps.forEach(function (v, j) { color[v] = COLORS[j % COLORS.length]; });
    var distinct = Object.keys(byD).length;
    return { cells: cells, byD: byD, reps: reps, color: color, distinct: distinct, ac: distinct - 5 };
}
function acTriSvg(nums, row, aria) {
    var t = acTri(nums);
    var band = function (n) { return n <= 10 ? 1 : n <= 20 ? 2 : n <= 30 ? 3 : n <= 40 ? 4 : 5; };
    var S = 54, L = 40, T = 20, RH = 31, CW = 34, CH = 22;
    var X = function (pos) { return L + S * pos; };
    var W = L + S * 5 + 20, H = T + RH * 5 + 16;
    var links = [], body = [], rows = [];
    t.cells.forEach(function (c) {
        var cx = X(c.i + c.k / 2), cy = T + RH * c.k, col = t.color[c.d];
        if (col) links.push('<path class="ac-tri-link" stroke="' + col + '" fill="none" d="M' + X(c.i) + ',' + (T + 13) + ' L' + cx + ',' + (cy - CH / 2) + ' L' + X(c.i + c.k) + ',' + (T + 13) + '"/>');
        body.push('<g class="ac-tri-cell' + (col ? ' is-rep' : '') + '"><rect x="' + (cx - CW / 2) + '" y="' + (cy - CH / 2) + '" width="' + CW + '" height="' + CH + '" rx="4"'
            + (col ? ' style="fill:' + col + ';fill-opacity:.14;stroke:' + col + ';stroke-width:1.5"' : '') + '/>'
            + '<text x="' + cx + '" y="' + (cy + 4) + '" text-anchor="middle"' + (col ? ' style="fill:' + col + '"' : '') + '>' + c.d + '</text></g>');
    });
    for (var k = 1; k < 6; k++) { var r = row(k); rows.push('<text class="ac-tri-row" x="4" y="' + (T + RH * k + 4) + '"' + (r[1] || '') + '>' + r[0] + '</text>'); }
    var balls = nums.map(function (n, j) {
        return '<g class="ac-tri-num"><circle cx="' + X(j) + '" cy="' + T + '" r="13" style="fill:var(--ball-' + band(n) + ')"/><text x="' + X(j) + '" y="' + (T + 4) + '" text-anchor="middle">' + n + '</text></g>';
    });
    return '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + String(aria).replace(/&/g, '&amp;').replace(/"/g, '&quot;') + '">'
        + links.join('') + rows.join('') + body.join('') + balls.join('') + '</svg>';
}

// AC값 계산기 (statistics-ac.html 의 인라인 스크립트, acTri · acTriSvg 와 함께 싣는다).
// 번호 6개를 받아 AC값을 적고, 계산기 위 #ac-tri 에 차이 삼각형을 그린다. 아래 목록에 겹침마다
// "같은 간격 두 쌍"(차이가 둘씩 겹친다)인지 "3항 등차"(하나)인지 적는다. 처음엔 data-example(최근 회차)로 그린다
function acCalculator() {
    var input = document.getElementById('ac-input');
    var out = document.getElementById('ac-out');
    var box = document.getElementById('ac-tri');
    var EN = !!(window.I18N && window.I18N.lang === 'en');
    var esc = function (s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;'); };
    function draw(nums, caption) {
        if (!box) return;
        var t = acTri(nums), byD = t.byD, reps = t.reps, color = t.color;
        var distinct = t.distinct, ac = t.ac;
        var aria = EN ? 'Difference triangle of ' + nums.join(', ') + ': ' + distinct + ' distinct differences, AC value ' + ac
            : nums.join(', ') + '의 차이 삼각형: 서로 다른 차이 ' + distinct + '개, AC값 ' + ac;
        var html = [];
        if (caption) html.push('<p class="ac-tri-cap">' + esc(caption) + '</p>');
        html.push(acTriSvg(nums, function (k) { return [EN ? k + ' apart' : k + '칸']; }, aria));
        html.push('<p class="ac-tri-cap">' + (EN ? 'Top: the six numbers. Each row down: the difference between numbers that many places apart (bottom = largest − smallest). Same colour = same value.'
            : '맨 위: 번호 6개 · 한 줄 내려갈수록 더 멀리 떨어진 두 번호의 차이(맨 아래 = 가장 큰 번호 − 가장 작은 번호) · 같은 색 = 같은 값') + '</p>');
        html.push('<p class="ac-tri-sum">' + (EN ? 'Of the 15 differences, <strong>' + distinct + '</strong> are distinct → ' + distinct + ' − 5 = <strong>AC ' + ac + '</strong>'
            : '차이 15개 중 서로 다른 값 <strong>' + distinct + '개</strong> → ' + distinct + ' − 5 = <strong>AC ' + ac + '</strong>') + '</p>');
        var why = '';
        if (!reps.length) {
            html.push('<p class="ac-tri-why">' + (EN ? 'No difference repeats, so all 15 count: AC 10. A set like this is called a Golomb ruler.'
                : '겹치는 차이가 없어 15개가 모두 다릅니다(AC 10). 이런 조합을 골롬 자(Golomb ruler)라고 부릅니다.') + '</p>');
        } else {
            var items = reps.map(function (d) {
                var ps = byD[d], chain = false, apart = false;
                for (var a = 0; a < ps.length; a++) for (var b = a + 1; b < ps.length; b++) {
                    var p = ps[a], q = ps[b];
                    if (p[1] === q[0] || q[1] === p[0]) chain = true;
                    else if (p[0] !== q[0] && p[1] !== q[1]) {
                        apart = true;
                        if (!why) {
                            var lo = p[0] < q[0] ? p : q, hi = lo === p ? q : p;
                            why = EN ? lo.join('·') + ' and ' + hi.join('·') + ' share the gap ' + d + ', so ' + lo[0] + '·' + hi[0] + ' and ' + lo[1] + '·' + hi[1] + ' automatically share a gap too (' + (hi[0] - lo[0]) + '). That is why coincidences come in twos and the AC value drops by 2.'
                                : '두 쌍 ' + lo.join('·') + ', ' + hi.join('·') + '의 간격이 똑같으니(' + d + '), ' + lo[0] + '·' + hi[0] + ', ' + lo[1] + '·' + hi[1] + '의 간격도 저절로 똑같아집니다(' + (hi[0] - lo[0]) + '). 이렇게 겹침이 둘씩 생겨 AC값이 2씩 줄어듭니다.';
                        }
                    }
                }
                var tag = chain && apart ? (EN ? 'evenly spaced + matching pairs' : '3항 등차 · 같은 간격 두 쌍')
                    : chain ? (EN ? 'evenly spaced (3-term progression)' : '3항 등차') : (EN ? 'two pairs, same gap' : '같은 간격 두 쌍');
                return '<li><span class="ac-tri-sw" style="color:' + color[d] + ';border-color:' + color[d] + '">' + d + '</span>'
                    + ps.map(function (x) { return x.join('·'); }).join(', ') + ' — ' + tag + (EN ? ' (' + ps.length + '×, counted once)' : ' (' + ps.length + '번, 한 번만 셈)') + '</li>';
            });
            html.push('<ul class="ac-tri-list">' + items.join('') + '</ul>');
            if (why) html.push('<p class="ac-tri-why">' + why + '</p>');
        }
        box.innerHTML = html.join('');
    }
    function run() {
        var nums = (input.value.match(/[0-9]+/g) || []).map(Number);
        var uniq = nums.filter(function (v, i, a) { return a.indexOf(v) === i; });
        if (uniq.length !== 6 || uniq.some(function (n) { return n < 1 || n > 45; })) {
            out.textContent = EN ? 'Enter six different numbers between 1 and 45.' : '1~45 사이의 서로 다른 번호 6개를 넣어 주세요.';
            return;
        }
        uniq.sort(function (a, b) { return a - b; });
        var diffs = {};
        for (var i = 0; i < 6; i++) for (var j = i + 1; j < 6; j++) diffs[uniq[j] - uniq[i]] = true;
        var ac = Object.keys(diffs).length - 5;
        var joined = uniq.join(', ');
        out.textContent = EN ? ('AC value of ' + joined + ' is ' + ac + '.') : (joined + '의 AC값은 ' + ac + '입니다.');
        draw(uniq, '');
    }
    document.getElementById('ac-btn').addEventListener('click', run);
    input.addEventListener('keydown', function (e) { if (e.key === 'Enter') run(); });
    if (box && box.dataset.example) {
        var ex = box.dataset.example.split(' ').map(Number);
        if (ex.length === 6) draw(ex, EN ? 'Example: draw ' + box.dataset.round : '예시: ' + box.dataset.round + '회 당첨번호');
    }
}

// 1~45 에서 6개를 고르는 8,145,060조합을 AC값(0~10)별로 센 수 — 전부 세어 얻은 값이라 바뀌지 않는다
const AC_COMBOS = [180, 858, 7873, 26292, 103461, 239998, 823318, 1148170, 2675680, 1609174, 1510056];
// 그중 "같은 간격 두 쌍"(a·b 와 c·d 의 간격이 같다 — 그러면 a·c 와 b·d 간격도 저절로 같다)이 하나뿐이고 3항 등차는 없는 조합 수.
// 차이가 한 번에 2개 겹쳐 모두 AC 8 이다(AC 8 이 튀어나오고 9 가 움푹한 까닭). 역시 전부 세어 얻은 값
const AC_ONE_PAIR = 2141646;
(() => {
    const top = topBy(stats.ac);
    const total = AC_COMBOS.reduce((a, b) => a + b, 0);
    const theory = v => (AC_COMBOS[v] / total * 100).toFixed(1) + '%';
    const sorted = nums => nums.slice().sort((a, b) => a - b);
    // 값마다 예시: 그 AC값이 나온 가장 최근 회차. 당첨번호에 없는 값은 사전순으로 가장 앞선 조합(1·2·3·4·5·6 = AC 0 …)
    function firstWithAc(v) {
        const a = [1, 2, 3, 4, 5, 6];
        for (;;) {
            if (acValue(a) === v) return a.slice();
            let i = 5;
            while (i >= 0 && a[i] === 40 + i) i--;
            if (i < 0) return null;
            a[i]++;
            for (let j = i + 1; j < 6; j++) a[j] = a[j - 1] + 1;
        }
    }
    const example = v => {
        const d = draws.find(x => acValue(sorted(x.numbers)) === v);
        if (d) return `<a href="round/${d.round}.html" data-i18n-en="Draw ${d.round}">${d.round}회</a> ${sorted(d.numbers).join(' ')}`;
        const c = firstWithAc(v);
        return c ? `${c.join(' ')} <small>${en('(당첨번호 중에는 없음)', '(never drawn)')}</small>` : '';
    };
    const rows = stats.ac.map((r, v) => [labEn(r), times(fmt(r.count)), pct(r.count, N), theory(v), example(v)]);
    // 계산 예: 가장 최근 회차
    const last = draws[0];
    const ln = sorted(last.numbers);
    const pairs = [];
    for (let i = 0; i < 6; i++) for (let j = i + 1; j < 6; j++) pairs.push(ln[j] - ln[i]);
    const distinct = new Set(pairs).size;
    const dupes = [...new Set(pairs.filter((d, i) => pairs.indexOf(d) !== i))].sort((a, b) => a - b);
    const lastAc = distinct - 5;
    const high = [7, 8, 9, 10].reduce((a, v) => a + AC_COMBOS[v], 0) / total * 100;
    // 이론 분포의 모양과 실제와의 견줌 (2026-10-18): 평균 · 표준편차, 값마다 기대 횟수와 우연 범위(이항분포 ±2σ)
    const ACX = (() => {
        const mean = AC_COMBOS.reduce((a, c, v) => a + c * v, 0) / total;
        const sd = Math.sqrt(AC_COMBOS.reduce((a, c, v) => a + c * (v - mean) ** 2, 0) / total);
        const expect = AC_COMBOS.map(c => {
            const p = c / total, e = N * p, s = Math.sqrt(N * p * (1 - p));
            return { e, lo: Math.max(0, e - 2 * s), hi: e + 2 * s };
        });
        const outside = stats.ac.map((r, v) => (r.count < expect[v].lo || r.count > expect[v].hi ? v : -1)).filter(v => v >= 0);
        return { mean, sd, expect, outside, inside: AC_COMBOS.length - outside.length, num: x => (x < 10 ? f1(x) : fmt(Math.round(x))) };
    })();
    // AC값과 1등 당첨자 수 (2026-10-16): 회차마다 판매량으로 "무작위로 샀다면 나왔을 1등 인원"(기대 인원 = 판매 게임 수 ÷ C(45,6))을
    // 어림해 실제 인원과 견준다. 1게임 1,000원이 된 88회부터. 판매량이 시기마다 달라 인원을 그대로 견주면 안 된다
    const share = (() => {
        const rows = draws.filter(d => d.round >= 88 && prizeOf[d.round] && prizeOf[d.round].sales > 0).map(d => {
            const p = prizeOf[d.round], games = p.sales / 1000;
            return { round: d.round, ac: acValue(sorted(d.numbers)), w1: d.firstPrizeWinners, a1: d.firstPrizeAmount, w2: p.w2, w3: p.w3,
                e1: games / TOTAL, e2: games * 6 / TOTAL, e3: games * 228 / TOTAL };
        });
        if (rows.length < 100) return null;
        const pooled = (sel, k) => sel.reduce((a, x) => a + x['w' + k], 0) / sel.reduce((a, x) => a + x['e' + k], 0);
        const median = v => { const o = v.slice().sort((x, y) => x - y), m = o.length >> 1; return o.length % 2 ? o[m] : (o[m - 1] + o[m]) / 2; };
        // 95% 범위: 회차를 다시 뽑는 부트스트랩. 씨앗을 고정해 자료가 같으면 쪽도 같게
        let seed = 20261016;
        const rand = () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
        const boot = sel => { const v = []; for (let b = 0; b < 2000; b++) { const pick = sel.map(() => sel[Math.floor(rand() * sel.length)]); v.push(pooled(pick, 1)); } v.sort((x, y) => x - y); return [v[50], v[1949]]; };
        const band = (label, labelEn, f) => {
            const sel = rows.filter(x => f(x.ac));
            const won1 = sel.filter(x => x.w1 > 0);
            return { label, labelEn, n: sel.length, r1: sel.length ? pooled(sel, 1) : 0, med: won1.length ? median(won1.map(x => x.a1)) : 0, sel };
        };
        const bands = [band('AC 0~5', 'AC 0–5', a => a <= 5)].concat([6, 7, 8, 9, 10].map(v => band('AC ' + v, 'AC ' + v, a => a === v)));
        const all = band('전체', 'All', () => true);
        const low = bands[0].sel, rest = rows.filter(x => x.ac > 5);
        const fine = [band('AC 0~3', 'AC 0–3', a => a <= 3), band('AC 4', 'AC 4', a => a === 4), band('AC 5', 'AC 5', a => a === 5)];
        // 1인당 금액이 '기대 인원이 나눴을 때'의 몇 배였나(중앙값) = 기대 ÷ 실제
        const perHead = sel => median(sel.filter(x => x.w1 > 0).map(x => x.e1 / x.w1));
        const top = rows.slice().sort((x, y) => y.w1 / y.e1 - x.w1 / x.e1 || x.round - y.round).slice(0, 3);
        const perAc = AC_COMBOS.map((c, v) => band('AC ' + v, 'AC ' + v, a => a === v));
        return { n: rows.length, bands, all, fine, perAc, ci: boot(low), lowR: pooled(low, 1), restR: pooled(rest, 1),
            low2: pooled(low, 2), rest2: pooled(rest, 2), low3: pooled(low, 3), rest3: pooled(rest, 3),
            headLow: perHead(low), headRest: perHead(rest), top };
    })();
    const eokShort = a => en(`${f1(a / 1e8)}억`, `${(a / 1e9).toFixed(2)}bn`);
    // AC값별 그래프 셋 (2026-10-16) — 번호 합계와 같은 SVG 모양(dist-*). x축은 셋 다 AC값 0~10 으로 같고, y축은 그래프마다 하나(0부터).
    // 단위가 다른 값(회차 수 · 배 · 억)을 한 그림에 겹치면 y축이 둘 셋이 되어 헷갈린다 — 위아래로 쌓고 단추로 하나씩 켜고 끈다.
    // ① 출현 횟수(1회~, 주황 선) ② 1등 당첨자 기대 대비(88회~, 1배 점선) ③ 1등 1인당 중앙값(88회~, 전체 중앙값 점선) — 처음부터 셋 다 켠다.
    // 막대 없이 선으로, 점 사이는 곡선으로 잇는다 — 단조 3차 곡선(Fritsch–Carlson, d3 의 curveMonotoneX 와 같다)이라
    // 두 점 사이에서 값보다 튀어 오르거나 0 아래로 내려가는 가짜 봉우리가 생기지 않는다.
    // 선 · 점은 셋 다 주황, 점은 작게(반지름 2.5 — 선을 가리지 않게). 그 AC값 세로 칸을 짚거나 누르면 점이 커지고 세로 안내선과 함께 js/dist-balls.js 가 data-tip 글을 띄운다
    // (풍선은 js/dist-balls.js — SVG <title> 은 넣지 않는다: 쪽마다 <title> 이 하나여야 한다, 네이버 진단). 표본이 10회 미만인 값에 닿는 구간은 옅은 선 — 오차가 크다
    const ACC_STYLE = `.ac-figure { margin: 16px 0 12px; }
.acc-toggles { display: flex; flex-wrap: wrap; gap: 8px; margin: 0 0 12px; }
.acc-toggles button { padding: 4px 12px; border: 1px solid var(--line); border-radius: 999px; background: var(--surface, #fff); color: var(--muted); font: var(--fs-4)/var(--lh-tight) var(--font); cursor: pointer; }
.acc-toggles button[aria-pressed="true"] { border-color: var(--brand-bg, var(--brand)); background: var(--brand-bg, var(--brand)); color: #fff; font-weight: bold; }
.acc-panel { margin: 0 0 16px; }
.acc-panel[hidden] { display: none; }
.acc-ptitle { margin: 0 0 4px; color: var(--text); font-size: var(--fs-3); font-weight: bold; }
.acc-ptitle small { margin-left: 8px; color: var(--muted); font-size: var(--fs-5); font-weight: normal; }
.acc-line { fill: none; stroke: var(--ball-3); stroke-width: 3; stroke-linecap: round; stroke-linejoin: round; }
.acc-line.is-few { stroke: #f9b4b4; }
.acc-area { fill: var(--brand); opacity: .08; }
.acc-theory { fill: var(--brand); opacity: .13; }
.acc-range { fill: none; stroke: var(--brand); stroke-width: 1.5; opacity: .5; }
.dist-dot circle { fill: var(--ball-3); stroke: var(--surface, #fff); stroke-width: 1; transform-box: fill-box; transform-origin: center; transition: transform .12s ease-out; }
.dist-dot.is-few circle { fill: var(--surface, #fff); stroke: #f08a8a; stroke-width: 1.2; }
.dist-dot .acc-guide { stroke: var(--faint-line, #888); stroke-width: 1; opacity: 0; transition: opacity .12s ease-out; }
.dist-dot .acc-hit { fill: transparent; }
.dist-dot { cursor: pointer; }
.dist-dot:hover circle, .dist-dot.is-on circle { transform: scale(1.8); }
.dist-dot:hover .acc-guide, .dist-dot.is-on .acc-guide { opacity: .45; }
.acc-val { fill: var(--text); font-size: 12px; /* 예외: 그래프 속 글자(SVG) */ font-weight: bold; }
.ac-figure .dist-legend .key-line { height: 0; border-top: 3px solid var(--ball-3); background: none; }
.ac-figure .dist-legend .key-line.key-few { border-top-color: #f9b4b4; }
.ac-figure .dist-legend .key-mean { height: 0; border-top: 2px dashed var(--brand); background: none; opacity: .6; }
.ac-figure .dist-legend .key-theory { background: var(--brand); opacity: .2; }
.ac-figure .dist-legend .key-range { width: 10px; height: 12px; background: linear-gradient(var(--brand), var(--brand)) center / 1.5px 100% no-repeat; opacity: .6; }
@media (prefers-reduced-motion: reduce) { .dist-dot circle, .dist-dot .acc-guide { transition: none; } }`;
    const acChart = S => {
        const few = 10;
        const W = 680, H = 220, L = 52, R = 16, T = 26, B = 40;
        const slot = (W - L - R) / 11;
        const cx = v => L + slot * (v + 0.5);
        const r2 = v => Math.round(v * 10) / 10;
        // 단조 3차 곡선: [x, y] 점들 → 구간마다 베지어 조각 [{ i, d }] (점 사이에서 값의 범위를 넘지 않는다)
        const monotone = pts => {
            const n = pts.length;
            if (n < 2) return [];
            const d = [], m = new Array(n);
            for (let i = 0; i < n - 1; i++) d.push((pts[i + 1][1] - pts[i][1]) / (pts[i + 1][0] - pts[i][0]));
            m[0] = d[0]; m[n - 1] = d[n - 2];
            for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
            for (let i = 0; i < n - 1; i++) {
                if (d[i] === 0) { m[i] = 0; m[i + 1] = 0; continue; }
                const a = m[i] / d[i], b = m[i + 1] / d[i], h = a * a + b * b;
                if (h > 9) { const t = 3 / Math.sqrt(h); m[i] = t * a * d[i]; m[i + 1] = t * b * d[i]; }
            }
            const segs = [];
            for (let i = 0; i < n - 1; i++) {
                const [x0, y0] = pts[i], [x1, y1] = pts[i + 1], dx = (x1 - x0) / 3;
                segs.push(`C${r2(x0 + dx)},${r2(y0 + m[i] * dx)} ${r2(x1 - dx)},${r2(y1 - m[i + 1] * dx)} ${r2(x1)},${r2(y1)}`);
            }
            return segs;
        };
        // 값이 이어진 구간(빈 값에서 끊는다)마다 [{ v, y }]
        const runs = vals => {
            const out = []; let cur = [];
            vals.forEach((y, v) => { if (y == null) { if (cur.length) out.push(cur); cur = []; } else cur.push({ v, y }); });
            if (cur.length) out.push(cur);
            return out;
        };
        const panel = o => {
            const yMax = o.yMax, Y = y => T + (H - T - B) * (1 - y / yMax);
            const out = [];
            for (let y = 0; y <= yMax + 1e-9; y += o.yStep) {
                out.push(`<line class="dist-grid" x1="${L}" x2="${W - R}" y1="${r2(Y(y))}" y2="${r2(Y(y))}"/>`);
                out.push(`<text class="dist-tick" x="${L - 6}" y="${r2(Y(y) + 4)}" text-anchor="end"${o.tickEn ? ` data-i18n-en="${esc(o.tickEn(y))}"` : ''}>${o.tick(y)}</text>`);
            }
            if (o.ref) out.push(`<line class="dist-mean" x1="${L}" x2="${W - R}" y1="${r2(Y(o.ref.y))}" y2="${r2(Y(o.ref.y))}"/>`);
            if (o.under) out.push(...o.under(Y));   // 선 아래에 깔 것(출현 횟수의 이론 막대 · 우연 범위)
            const dots = [], labels = [];
            o.series.forEach(sr => {
                runs(sr.vals).forEach(run => {
                    const pts = run.map(p => [cx(p.v), Y(p.y)]);
                    const segs = monotone(pts);
                    if (sr.area && segs.length) {
                        out.push(`<path class="acc-area${sr.cls ? ' ' + sr.cls : ''}" d="M${r2(pts[0][0])},${r2(Y(0))} L${r2(pts[0][0])},${r2(pts[0][1])} ${segs.join(' ')} L${r2(pts[pts.length - 1][0])},${r2(Y(0))} Z"/>`);
                    }
                    // 구간마다 따로 그려, 표본이 작은 점(10회 미만)에 닿는 구간만 옅게
                    segs.forEach((seg, i) => {
                        const faint = sr.few && (sr.few[run[i].v] || sr.few[run[i + 1].v]);
                        out.push(`<path class="acc-line${sr.cls ? ' ' + sr.cls : ''}${faint ? ' is-few' : ''}" d="M${r2(pts[i][0])},${r2(pts[i][1])} ${seg}"/>`);
                    });
                    if (!sr.tips) return;
                    run.forEach((p, i) => {
                        const isFew = sr.few && sr.few[p.v];
                        const x = pts[i][0];
                        dots.push(`<g class="dist-dot${sr.cls ? ' ' + sr.cls : ''}${isFew ? ' is-few' : ''}" data-tip="${esc(sr.tips[p.v])}" data-tip-en="${esc(sr.tipsEn[p.v])}" role="img" aria-label="${esc(sr.tips[p.v])}">`
                            + `<line class="acc-guide" x1="${r2(x)}" x2="${r2(x)}" y1="${T}" y2="${H - B}"/>`
                            + `<circle cx="${r2(x)}" cy="${r2(pts[i][1])}" r="2.5"/>`
                            + `<rect class="acc-hit" x="${r2(x - slot / 2)}" y="${T}" width="${r2(slot)}" height="${H - T - B}"/></g>`);
                    });
                });
                // 이 그래프에서 말하고 싶은 점 하나에만 값을 적는다(나머지는 점을 짚으면)
                if (sr.label != null) {
                    const v = sr.label, y = Y(sr.vals[v]);
                    labels.push(`<text class="acc-val" x="${r2(cx(v))}" y="${r2(y - 12)}" text-anchor="middle" data-i18n-en="${esc(sr.labelEn)}">${sr.labelKo}</text>`);
                }
            });
            // 기준선 이름은 왼쪽 끝에 — 오른쪽 끝(AC 10)에는 점과 선이 있어 겹친다. AC 0 · 1 은 당첨번호가 없어 비어 있다
            if (o.ref) out.push(`<text class="dist-mark" x="${L + 6}" y="${r2(Y(o.ref.y) - 6)}" text-anchor="start" data-i18n-en="${esc(o.ref.labelEn)}">${o.ref.label}</text>`);
            out.push(`<line class="dist-axis" x1="${L}" x2="${W - R}" y1="${H - B}" y2="${H - B}"/>`);
            for (let v = 0; v <= 10; v++) out.push(`<text class="dist-tick" x="${r2(cx(v))}" y="${H - B + 16}" text-anchor="middle">${v}</text>`);
            out.push(`<text class="dist-label" x="${r2((L + W - R) / 2)}" y="${H - 4}" text-anchor="middle" data-i18n-en="AC value">AC값</text>`);
            return [
                `<div class="acc-panel" data-panel="${o.id}"${o.on ? '' : ' hidden'}>`,
                `<p class="acc-ptitle"><span data-i18n-en="${esc(o.titleEn)}">${o.title}</span><small data-i18n-en="${esc(o.subEn)}">${o.sub}</small></p>`,
                `<svg class="dist-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(o.aria)}">`,
                out.concat(labels, dots).join('\n'),
                '</svg>',
                o.legend.length ? `<div class="dist-legend">${o.legend.join('')}</div>` : '',
                '</div>',
            ].join('\n');
        };
        const key = (cls, ko, english) => `<span><i class="${cls}"></i><span data-i18n-en="${esc(english)}">${ko}</span></span>`;
        const fewKey = key('key-line key-few', `옅은 선: 표본 ${few}회 미만(오차가 큼)`, `Faded line: sample under ${few} draws (wide margin of error)`);
        const argmax = (vals, ok) => vals.reduce((best, y, v) => (y != null && (!ok || ok(v)) && (best < 0 || y > vals[best]) ? v : best), -1);
        // ① 출현 횟수 (전 회차) + 이론 기대 횟수 막대 · 우연 범위(2026-10-18). 한 회차의 AC값이 v 일 확률 p = 그런 조합 수 ÷ 8,145,060 이고,
        // N회 중 나온 횟수는 이항분포(평균 Np, 표준편차 √(Np(1−p)))를 따른다 — 실제 점이 막대 위 세로선(±2σ, 약 95%) 안이면 우연으로 충분히 나올 만한 값
        const counts = stats.ac.map(r => r.count);
        const cTop = argmax(counts);
        const exp = ACX.expect;
        const cMax = Math.max(...counts, ...exp.map(x => x.hi));
        const cStep = niceStep(cMax, 4);
        const theoryUnder = Y => exp.flatMap((x, v) => {
            const bw = slot * 0.5, cap = slot * 0.16, X = cx(v), yLo = r2(Y(x.lo)), yHi = r2(Y(x.hi));
            return [
                `<rect class="acc-theory" x="${r2(X - bw / 2)}" y="${r2(Y(x.e))}" width="${r2(bw)}" height="${r2(Y(0) - Y(x.e))}"/>`,
                `<path class="acc-range" d="M${r2(X - cap)},${yLo} H${r2(X + cap)} M${r2(X)},${yLo} V${yHi} M${r2(X - cap)},${yHi} H${r2(X + cap)}"/>`,
            ];
        });
        const countPanel = panel({
            id: 'count', on: true,
            title: 'AC값별 출현 횟수', titleEn: 'Draws by AC value', sub: `1~${N}회`, subEn: `draws 1–${N}`,
            aria: `AC값별 출현 횟수와 이론 기대 횟수. 가장 많은 값은 AC ${cTop}(${fmt(counts[cTop])}회), 11개 값 중 ${ACX.inside}개가 우연 범위 안`,
            yMax: Math.ceil(cMax * 1.08 / cStep) * cStep, yStep: cStep, tick: y => fmt(y),
            under: theoryUnder,
            series: [
                { vals: counts,
                  tips: counts.map((c, v) => `AC ${v} · ${fmt(c)}회 (${pct(c, N)}) · 기대 ${ACX.num(exp[v].e)}회, 우연 범위 ${ACX.num(exp[v].lo)}~${ACX.num(exp[v].hi)}회`),
                  tipsEn: counts.map((c, v) => `AC ${v} · ${fmt(c)} draws (${pct(c, N)}) · expected ${ACX.num(exp[v].e)}, chance range ${ACX.num(exp[v].lo)}–${ACX.num(exp[v].hi)}`),
                  label: cTop, labelKo: `AC ${cTop} · ${fmt(counts[cTop])}회`, labelEn: `AC ${cTop} · ${fmt(counts[cTop])}` },
            ],
            legend: [key('key-line', '실제 출현 횟수', 'Actual draws'), key('key-theory', '막대: 이론상 기대 횟수', 'Bars: expected by theory'),
                key('key-range', '세로선: 우연 범위(±2σ, 약 95%)', 'Whiskers: chance range (±2σ, about 95%)')],
        });
        // ② 1등 당첨자 기대 대비 (88회~). 값을 적는 점은 믿을 만한(10회 이상) 점 중 가장 높은 것
        const ratios = S.perAc.map(b => (b.n ? b.r1 : null));
        const fewMask = S.perAc.map(b => b.n > 0 && b.n < few);
        const rTop = argmax(ratios, v => !fewMask[v]);
        const rMax = Math.max(2, Math.ceil(Math.max(...ratios.filter(v => v != null)) * 1.1 * 2) / 2);
        const ratioPanel = panel({
            id: 'ratio', on: true,
            title: '1등 당첨자 수 (기대 대비)', titleEn: 'First-prize winners (vs expected)', sub: `88~${N}회`, subEn: `draws 88–${N}`,
            aria: `AC값별 1등 당첨자 수의 기대 대비 배수. AC 0~5 는 ${S.lowR.toFixed(2)}배`,
            yMax: rMax, yStep: 0.5, tick: y => `${y}배`, tickEn: y => `${y}×`,
            ref: { y: 1, label: '기대 1배', labelEn: 'expected 1×' },
            series: [{ vals: ratios, few: fewMask,
                tips: S.perAc.map((b, v) => `AC ${v} · ${fmt(b.n)}회 · 1등 당첨자가 기대의 ${b.r1.toFixed(2)}배${b.n < few ? ` · 표본 ${few}회 미만이라 오차가 큼` : ''}`),
                tipsEn: S.perAc.map((b, v) => `AC ${v} · ${fmt(b.n)} draws · ${b.r1.toFixed(2)}× the expected winners${b.n < few ? ` · sample under ${few} draws, wide margin of error` : ''}`),
                label: rTop, labelKo: `${ratios[rTop].toFixed(2)}배`, labelEn: `${ratios[rTop].toFixed(2)}×` }],
            legend: [key('key-line', '실제 ÷ 기대(판매량으로 어림)', 'Actual ÷ expected (from ticket sales)'), key('key-mean', '1배 = 기대만큼', '1× = as expected'), fewKey],
        });
        // ③ 1등 1인당 중앙값 (88회~, 당첨자가 있던 회차)
        const meds = S.perAc.map(b => (b.n && b.med ? b.med / 1e8 : null));
        const mMax = Math.max(...meds.filter(v => v != null), S.all.med / 1e8);
        const mStep = niceStep(mMax, 4);
        const mLow = argmax(meds.map(v => (v == null ? null : -v)), v => !fewMask[v]);
        const moneyPanel = panel({
            id: 'money', on: true,
            title: '1등 1인당 당첨금 (중앙값)', titleEn: 'First prize per winner (median)', sub: `88~${N}회`, subEn: `draws 88–${N}`,
            aria: `AC값별 1등 1인당 당첨금 중앙값. 전체 ${f1(S.all.med / 1e8)}억`,
            yMax: Math.ceil(mMax * 1.1 / mStep) * mStep, yStep: mStep, tick: y => `${fmt(y)}억`, tickEn: y => `${(y / 10).toFixed(y % 10 ? 1 : 0)}bn`,
            ref: { y: S.all.med / 1e8, label: `전체 ${f1(S.all.med / 1e8)}억`, labelEn: `all draws ${(S.all.med / 1e9).toFixed(2)}bn` },
            series: [{ vals: meds, few: fewMask,
                tips: S.perAc.map((b, v) => `AC ${v} · 1인당 중앙값 ${f1(b.med / 1e8)}억 (${fmt(b.n)}회)${b.n < few ? ` · 표본 ${few}회 미만이라 오차가 큼` : ''}`),
                tipsEn: S.perAc.map((b, v) => `AC ${v} · median ${(b.med / 1e9).toFixed(2)}bn KRW per winner (${fmt(b.n)} draws)${b.n < few ? ` · sample under ${few} draws, wide margin of error` : ''}`),
                label: mLow, labelKo: `${f1(meds[mLow])}억`, labelEn: `${(meds[mLow] / 10).toFixed(2)}bn` }],
            legend: [key('key-line', '그 AC값 회차의 1인당 1등 금액 중앙값', 'Median first prize per winner in those draws'), key('key-mean', '전체 회차 중앙값', 'Median across all draws'), fewKey],
        });
        const btn = (id, on, ko, english) => `<button type="button" data-panel="${id}" aria-pressed="${on}" data-i18n-en="${esc(english)}">${ko}</button>`;
        return [
            `<style>\n${ACC_STYLE}\n</style>`,
            '<figure class="dist-figure ac-figure">',
            `<div class="acc-toggles" role="group" aria-label="보일 그래프 고르기">${btn('count', true, '출현 횟수', 'Draws')}${btn('ratio', true, '1등 당첨자 (기대 대비)', 'First-prize winners vs expected')}${btn('money', true, '1인당 당첨금', 'Prize per winner')}</div>`,
            countPanel, ratioPanel, moneyPanel,
            '</figure>',
        ].join('\n');
    };
    const shareBody = !share ? [] : (() => {
        const S = share, x2 = v => v.toFixed(2);
        const strong = S.ci[0] > 1 && S.lowR > S.restR;
        const pctLess = Math.round((1 - S.headLow / S.headRest) * 100);
        const flat23 = [S.low2, S.rest2, S.low3, S.rest3].every(v => v > 0.94 && v < 1.06);
        const topHigh = S.top.filter(t => t.ac >= 6).length;
        const topKo = S.top.map(t => `<a href="round/${t.round}.html">${t.round}회</a> ${t.w1}명(기대 ${f1(t.e1)}명, AC ${t.ac})`).join(' · ');
        const topEn = S.top.map(t => `<a href="round/${t.round}.html">draw ${t.round}</a>, ${t.w1} winners (expected ${f1(t.e1)}, AC ${t.ac})`).join('; ');
        return [
            h2En('AC값과 1등 당첨자 수', 'AC value and first-prize winners'),
            pEn(`AC값이 낮은 조합은 사람이 손으로 고르기 쉬워 1등을 여럿이 나눠 가지지 않을까요? 88회(1게임 1,000원) 이후 ${fmt(S.n)}회를 회차마다 견줬습니다. 그 회차에 팔린 게임 수를 전체 조합 수(${fmt(TOTAL)})로 나누면 무작위로 샀을 때 나왔을 1등 인원(기대 인원)이 나오고, 실제 인원이 이보다 많으면 그 조합을 고른 사람이 많았다는 뜻입니다.`,
                `Do low-AC sets, the kind people pick by hand, end up shared by more first-prize winners? We compared all ${fmt(S.n)} draws since draw 88 (1,000 KRW per game). Dividing the games sold in a draw by ${fmt(TOTAL)} gives the number of first-prize winners to expect if everyone picked at random; more actual winners than that means more people chose that set.`),
            acChart(S),   // 그래프는 "기대 인원" 뜻을 푼 설명 바로 아래, 표 위에
            table([['AC값', 'AC value'], ['회차 수', 'Draws'], ['1등 당첨자 (기대 대비)', 'First-prize winners (vs expected)'], ['1등 1인당 (중앙값)', 'Per winner (median)']],
                S.bands.concat([S.all]).map(b => [en(b.label, b.labelEn), en(`${fmt(b.n)}회`, fmt(b.n)), en(`${x2(b.r1)}배`, `${x2(b.r1)}×`), eokShort(b.med)]), 'ac-table'),
            strong
                ? pEn(`AC 0~5 회차는 1등이 기대보다 <strong>${x2(S.lowR)}배</strong> 나왔습니다(AC 6~10은 ${x2(S.restR)}배, 95% 범위 ${x2(S.ci[0])}~${x2(S.ci[1])}배). 1인당 금액은 기대 인원이 나눴을 때의 ${x2(S.headLow)}배(중앙값)로, AC 6~10(${x2(S.headRest)}배)보다 ${pctLess}%쯤 적었습니다. 낮을수록 더 몰렸습니다 — ${S.fine.map(f => `${f.label} ${fmt(f.n)}회 ${x2(f.r1)}배`).join(', ')}.`,
                    `In AC 0–5 draws there were <strong>${x2(S.lowR)} times</strong> as many first-prize winners as expected (AC 6–10: ${x2(S.restR)} times; 95% range ${x2(S.ci[0])}–${x2(S.ci[1])}). Each winner got ${x2(S.headLow)} times the expected share (median), about ${pctLess}% less than in AC 6–10 draws (${x2(S.headRest)}). The lower the value, the bigger the crowd: ${S.fine.map(f => `${f.labelEn} ${fmt(f.n)} draws ${x2(f.r1)}×`).join(', ')}.`)
                : pEn(`AC 0~5 회차의 1등은 기대의 ${x2(S.lowR)}배, AC 6~10은 ${x2(S.restR)}배로 뚜렷한 차이는 없습니다(AC 0~5의 95% 범위 ${x2(S.ci[0])}~${x2(S.ci[1])}배).`,
                    `First-prize winners came to ${x2(S.lowR)} times the expected number in AC 0–5 draws and ${x2(S.restR)} times in AC 6–10 draws — no clear difference (95% range for AC 0–5: ${x2(S.ci[0])}–${x2(S.ci[1])}).`),
            pEn(`${flat23 ? `2등(AC 0~5 ${x2(S.low2)}배 · 6~10 ${x2(S.rest2)}배)과 3등(${x2(S.low3)}배 · ${x2(S.rest3)}배)은 거의 차이가 없습니다. 모양 있는 조합을 통째로 고른 사람들이 6개를 다 맞혀 1등에서만 몰리는 것으로 보입니다.` : `2등은 AC 0~5 ${x2(S.low2)}배 · 6~10 ${x2(S.rest2)}배, 3등은 ${x2(S.low3)}배 · ${x2(S.rest3)}배입니다.`} 기대보다 가장 많이 나눈 회차는 ${topKo}입니다.${topHigh ? ' AC가 높아도 다른 까닭으로 사람이 몰리는 회차가 있어, AC값만으로 나눠 가질 사람 수를 가늠할 수는 없습니다.' : ''} AC 0~5 회차는 ${fmt(S.bands[0].n)}회뿐이라 수치가 앞으로 꽤 흔들릴 수 있고, 어느 조합이든 1등 확률은 같습니다.`,
                `${flat23 ? `Second prize (AC 0–5 ${x2(S.low2)}×, 6–10 ${x2(S.rest2)}×) and third prize (${x2(S.low3)}×, ${x2(S.rest3)}×) barely differ — it looks as if people who pick a patterned set whole match all six, so the crowding shows up only in first prize.` : `Second prize: AC 0–5 ${x2(S.low2)}×, 6–10 ${x2(S.rest2)}×; third prize: ${x2(S.low3)}×, ${x2(S.rest3)}×.`} The draws shared most beyond expectation were ${topEn}.${topHigh ? ' High-AC sets can draw a crowd for other reasons too, so the AC value alone cannot tell you how many people you would share with.' : ''} There are only ${fmt(S.bands[0].n)} AC 0–5 draws, so these figures may still move, and every set has the same chance of winning.`),
        ];
    })();
    STATS.push({
        file: 'statistics-ac.html', anchor: 'stat-ac', short: 'AC값', shortEn: 'AC value',
        title: `로또 AC값 통계 · AC값 계산기 (${RANGE})`,
        h1: '로또 AC값 통계와 계산기', h1En: 'AC Values, with a Calculator',
        desc: `로또 AC값(산술적 복잡도) 계산 방법과 계산기, 역대 ${RANGE} AC값 분포. 가장 많은 값은 ${top.label}(${pct(top.count, N)}).`,
        fact: `최다 ${top.label} ${pct(top.count, N)}`,
        factEn: `most common ${top.label} ${pct(top.count, N)}`,
        lead: `AC값은 번호 6개에서 두 개씩 짝지은 15쌍의 차이 가운데 서로 다른 값이 몇 개인지 세어 5를 뺀 값입니다. 0~10 사이이고, 높을수록 번호가 고르게 흩어진 조합입니다. ${RANGE} 중 가장 많은 값은 <strong>${esc(top.label)}</strong>(${pct(top.count, N)})입니다.`,
        leadEn: `The AC value counts the distinct differences among the 15 pairs formed from six numbers, minus 5. It runs from 0 to 10, and the higher it is, the more spread out the numbers are. Across draws 1–${N} the most common value is <strong>${esc(top.label)}</strong> (${pct(top.count, N)}).`,
        body: [
            h2En('AC값 계산기', 'AC value calculator'),
            [
                // 차이 삼각형(계산기 위): 스크립트가 그린다. 처음엔 가장 최근 회차로, 번호를 넣고 계산하면 그 번호로 다시 그린다
                `<div class="ac-tri" id="ac-tri" data-example="${ln.join(' ')}" data-round="${last.round}"></div>`,
                '<div class="calc-form">',
                '    <label for="ac-input">번호 6개</label>',
                '    <input type="text" id="ac-input" inputmode="numeric" autocomplete="off" placeholder="예: 7 13 16 23 24 43">',
                '    <button type="button" class="btn" id="ac-btn">계산하기</button>',
                '</div>',
                '<p class="calc-result" id="ac-out" role="status" aria-live="polite"></p>',
            ].join('\n'),
            h2En('역대 AC값 분포', 'AC values across all draws'),
            table([['AC값', 'AC value'], ['나온 횟수', 'Draws'], ['비율', 'Share'], ['이론 확률', 'Theoretical'], ['예시 (가장 최근 회차)', 'Example (latest draw)']], rows, 'ac-table'),
            `<h3 data-i18n-en="How to read the AC value">AC값 읽는 법</h3>`,
            pEn(`<strong>계산 예</strong> — ${last.round}회 당첨번호 ${ln.join(' · ')}`,
                `<strong>Worked example</strong> — draw ${last.round}: ${ln.join(' · ')}`),
            [
                '<ol>',
                `<li data-i18n-en="${esc(`Take the difference for each of the 15 pairs: ${pairs.join(', ')}`)}">두 개씩 짝지은 15쌍의 차이를 구합니다: ${pairs.join(', ')}</li>`,
                dupes.length
                    ? `<li data-i18n-en="${esc(`Count the distinct values, counting repeats (${dupes.join(', ')}) once: ${distinct}`)}">서로 다른 값만 셉니다: 겹친 값(${dupes.join(', ')})은 한 번씩만 세어 ${distinct}개</li>`
                    : `<li data-i18n-en="${esc('Count the distinct values: none repeat, so all 15 count')}">서로 다른 값만 셉니다: 겹치는 값이 없어 15개</li>`,
                `<li data-i18n-en="${esc(`Subtract 5: ${distinct} − 5 = AC value ${lastAc}`)}">5를 뺍니다: ${distinct} − 5 = AC값 ${lastAc}</li>`,
                '</ol>',
            ].join('\n'),
            pEn('5를 빼는 까닭: 번호 6개면 가장 작은 번호와 나머지 5개의 차이가 모두 달라 서로 다른 차이가 적어도 5개는 나옵니다. 그래서 5를 빼 0부터 셉니다. 1·2·3·4·5·6은 차이가 1~5 다섯 가지뿐이라 AC값이 0입니다.',
                'Why subtract 5: with six numbers, the gaps from the smallest number to the other five are all different, so there are always at least five distinct differences. Subtracting 5 makes the scale start at 0. 1·2·3·4·5·6 only produces the differences 1 to 5, so its AC value is 0.'),
            pEn(`<strong>낮을수록</strong> 번호 사이 간격이 되풀이되는 조합입니다 — 1·2·3·4·5·6처럼 붙어 있거나 5·10·15·20·25·30처럼 같은 간격이거나 한쪽에 몰린 조합. <strong>높을수록</strong> 간격이 제각각인 조합입니다. 사람이 손으로 고른 규칙적인 조합은 낮은 쪽에 몰리기 쉽고, 무작위로 뽑은 조합은 ${high.toFixed(1)}%가 AC 7 이상입니다.`,
                `<strong>Low</strong> values mean the gaps between numbers repeat — runs like 1·2·3·4·5·6, even steps like 5·10·15·20·25·30, or numbers bunched together. <strong>High</strong> values mean the gaps all differ. Regular hand-picked sets tend to sit low, while ${high.toFixed(1)}% of random sets come out at AC 7 or above.`),
            pEn(`이론 확률은 45개 중 6개를 고르는 ${fmt(total)}조합 가운데 그 AC값인 조합의 비율입니다. AC 8(${theory(8)})·AC 10(${theory(10)})이 자주 나오는 것은 그런 조합이 원래 많기 때문이고, 실제 비율도 이론값과 거의 같습니다. 어느 조합이든 1등 확률은 1/${fmt(total)}로 같습니다.`,
                `The theoretical share is the fraction of all ${fmt(total)} ways to choose six of 45 numbers that have that AC value. AC 8 (${theory(8)}) and AC 10 (${theory(10)}) come up often simply because there are more such combinations, and the actual shares sit close to theory. Every combination has the same 1 in ${fmt(total)} chance of winning first prize.`),
            (() => {
                const out = ACX.outside, few = out.length > 0 && out.length <= 2;
                const chartKo = share ? ` 아래 "AC값별 출현 횟수" 그래프의 막대가 이 이론값이고, 실제 ${fmt(N)}회는 11개 값 중 ${ACX.inside}개가 우연 범위 안에 있습니다${out.length ? `(벗어난 값: AC ${out.join('·')}${few ? ' — 범위가 95%라 11개 중 한두 개는 우연으로도 벗어납니다' : ''})` : ''}.` : '';
                const chartEn = share ? ` The bars in the "Draws by AC value" chart below are these theoretical values; in the actual ${fmt(N)} draws, ${ACX.inside} of the 11 values sit inside the chance range${out.length ? ` (outside: AC ${out.join(', ')}${few ? ' — with a 95% range, one or two of eleven fall outside by chance alone' : ''})` : ''}.` : '';
                return pEn(`<strong>AC값은 종 모양(정규분포)이 아닙니다.</strong> 위쪽이 10에서 막혀 낮은 쪽으로 꼬리가 길고(이론 평균 ${ACX.mean.toFixed(2)}, 표준편차 ${ACX.sd.toFixed(2)}), AC 8이 튀어나오고 9가 움푹합니다. 차이가 겹치는 방식이 두 가지뿐이기 때문입니다. 3·8과 20·25처럼 <strong>같은 간격이 두 쌍</strong> 생기면 3·20과 8·25의 간격(17)도 저절로 같아져 서로 다른 차이가 한 번에 2개 줄고(AC 10 → 8), 5·12·19처럼 <strong>세 수가 같은 간격</strong>(3항 등차)이면 1개만 줄어듭니다(AC 10 → 9). 무작위 조합의 ${(AC_ONE_PAIR / total * 100).toFixed(1)}%가 앞의 겹침 하나만 가진 조합이라 AC 8이 가장 흔합니다. 겹침이 하나도 없는 AC 10 조합을 수학에서는 골롬 자(Golomb ruler)라고 부릅니다.${chartKo}`,
                    `<strong>The AC value is not bell-shaped (not a normal distribution).</strong> It is capped at 10, so it has a long tail toward low values (theoretical mean ${ACX.mean.toFixed(2)}, standard deviation ${ACX.sd.toFixed(2)}), and AC 8 sticks out while 9 dips. That is because differences can coincide in only two ways. When <strong>two pairs share a gap</strong>, like 3·8 and 20·25, the gaps 3·20 and 8·25 (17) automatically match too, so two distinct differences vanish at once (AC 10 → 8). When <strong>three numbers are evenly spaced</strong>, like 5·12·19, only one vanishes (AC 10 → 9). ${(AC_ONE_PAIR / total * 100).toFixed(1)}% of random sets have exactly one coincidence of the first kind, which makes AC 8 the most common value. An AC 10 set, with no coincidence at all, is what mathematicians call a Golomb ruler.${chartEn}`);
            })(),
            ...shareBody,
            `<p><a class="btn" href="index.html#gen-ac" data-i18n-en="Generate numbers with an AC value filter">AC값 조건으로 번호 뽑으러 가기</a></p>`,
            pEn('홈 번호 생성기의 "AC값" 막대로 AC값이 5~10, 6~10 … 10인 조합만 뽑을 수 있고, 옆의 "이 값만"을 누르면 AC 8처럼 딱 한 값인 조합만 뽑습니다(로그인하면 무료).',
                'The "AC value" slider in the home generator keeps only sets with an AC value of 5–10, 6–10 … or 10; press "exact" beside it to keep a single value, such as AC 8 only (free with sign-in).'),
        ],
        script: [
            `(function () {\n${acTri.toString()}\n${acTriSvg.toString()}\n(${acCalculator.toString()}());\n}());`,
            // AC값별 그래프 켜고 끄기: 단추마다 그래프 하나(aria-pressed). 막대 풍선은 js/dist-balls.js
            '(function () {',
            "    var fig = document.querySelector('.ac-figure');",
            '    if (!fig) return;',
            "    fig.querySelectorAll('.acc-toggles button').forEach(function (b) {",
            "        b.addEventListener('click', function () {",
            "            var on = b.getAttribute('aria-pressed') !== 'true';",
            "            b.setAttribute('aria-pressed', on ? 'true' : 'false');",
            "            var p = fig.querySelector('.acc-panel[data-panel=' + b.dataset.panel + ']');",
            '            if (p) p.hidden = !on;',
            '        });',
            '    });',
            '}());',
        ].join('\n'),
    });
})();

(() => {
    const best = stats.tail.slice().sort((a, b) => b.per - a.per)[0];
    const rows = stats.tail.map(r => [labEn(r), en(`${r.candidates}개`, `${r.candidates}`),
        times(fmt(r.count)), en(`평균 ${f1(r.per)}회`, `${f1(r.per)} on average`)]);
    const sums = draws.map(d => tailSum(d.numbers));
    const avg = sums.reduce((a, b) => a + b, 0) / sums.length;
    const bins = [[0, 14], [15, 19], [20, 24], [25, 29], [30, 34], [35, 54]];
    const counted = bins.map(([lo, hi]) => ({
        label: lo === 0 ? `${hi} 이하` : hi === 54 ? `${lo} 이상` : `${lo}~${hi}`,
        labelEn: lo === 0 ? `${hi} or less` : hi === 54 ? `${lo} or more` : `${lo}–${hi}`,
        count: sums.filter(s => s >= lo && s <= hi).length,
    }));
    const topBin = topBy(counted).label;
    STATS.push({
        file: 'statistics-tail.html', anchor: 'stat-tail', short: '끝수 · 끝수합', shortEn: 'Last digits',
        title: `로또 끝수 통계 · 끝수합 분포 (${RANGE})`,
        h1: '로또 끝수 통계와 끝수합', h1En: 'Last Digits and Their Sum',
        desc: `로또 ${RANGE} 끝수(끝자리) 0~9별 출현 횟수와 번호당 평균, 끝수합 분포(평균 ${f1(avg)}). 번호당 평균이 가장 높은 끝수는 ${best.digit}.`,
        fact: `끝수합 평균 ${f1(avg)} · 끝수 ${best.digit} 최다`,
        factEn: `last-digit sum averages ${f1(avg)} · digit ${best.digit} most frequent`,
        lead: `끝수는 번호의 일의 자리입니다. 끝수 1~5에는 번호가 5개(예: 1·11·21·31·41), 0과 6~9에는 4개씩 있어서 <strong>번호 1개당 평균</strong>으로 비교합니다. ${RANGE} 기준으로 번호당 평균이 가장 높은 끝수는 <strong>${best.digit}</strong>(${f1(best.per)}회)입니다.`,
        leadEn: `The last digit is the ones place of a number. Digits 1\u20135 have five numbers each (1\u00b711\u00b721\u00b731\u00b741), while 0 and 6\u20139 have four, so the comparison is made <strong>per number</strong>. Across draws 1–${N} the highest average belongs to digit <strong>${best.digit}</strong> (${f1(best.per)} times).`,
        body: [
            h2En('끝수별 출현 횟수', 'Appearances by last digit'),
            table([['끝수', 'Last digit'], ['해당 번호 수', 'Numbers with it'], ['출현 합계', 'Total appearances'], ['번호 1개당', 'Per number']], rows),
            pEn('총 횟수만 보면 끝수 1~5가 늘 많아 보입니다. 해당하는 번호가 하나 더 있기 때문이지 더 잘 나와서가 아닙니다.',
                'Raw totals always make digits 1–5 look busier. That is because one more number ends in each of them, not because they come up more readily.'),
            h2En('끝수합 분포', 'Distribution of the last-digit sum'),
            pEn(`끝수합은 당첨번호 6개의 끝수를 모두 더한 값입니다. 예를 들어 7·13·16·23·24·43의 끝수합은 7+3+6+3+4+3 = 26입니다. ${RANGE} 평균은 <strong>${f1(avg)}</strong>, 가장 많은 구간은 <strong>${topBin}</strong>입니다.`,
                `The last-digit sum adds the ones place of all six numbers. For 7·13·16·23·24·43 that is 7+3+6+3+4+3 = 26. Across draws 1–${N} the average is <strong>${f1(avg)}</strong>, and the most common band is <strong>${topBin}</strong>.`),
            table([['끝수합', 'Sum of last digits'], ['나온 횟수', 'Draws'], ['비율', 'Share']], counted.map(c => [labEn(c), times(fmt(c.count)), pct(c.count, N)])),
        ],
    });
})();

// 목록 순서(홈 "통계별 자세히 보기", 통계 페이지의 "다른 로또 통계", 사이트맵)를 홈 카드 순서(js/stats-render.js)와 맞춘다.
// 홀짝 · 저고 비율은 뒤로(2026-10-11)
const STATS_ORDER = ['frequency', 'bonus', 'consecutive', 'sum', 'prize', 'trend', 'pair', 'gap', 'even-odd', 'low-high', 'ac', 'tail'];
STATS.sort((a, b) => STATS_ORDER.indexOf(a.anchor.replace('stat-', '')) - STATS_ORDER.indexOf(b.anchor.replace('stat-', '')));
if (STATS.some(p => STATS_ORDER.indexOf(p.anchor.replace('stat-', '')) < 0)) throw new Error('STATS_ORDER 에 없는 통계가 있다');

/* ───── 회차별 당첨번호 ───── */

// 이 회차까지의 누적 출현 횟수. 최신 회차에 따라 바뀌지 않도록 회차마다 따로 센다.
const cumulative = {};
(() => {
    const counts = new Array(46).fill(0);
    draws.slice().sort((a, b) => a.round - b.round).forEach(d => {
        d.numbers.forEach(n => { counts[n]++; });
        cumulative[d.round] = counts.slice();
    });
})();

const byRound = {};
draws.forEach(d => { byRound[d.round] = d; });

// 회차마다 다른 사실 (2026-10-18 스팸 정책 점검 — 숫자만 바뀐 틀 문장 대신 표 칸 · 링크 · 해당될 때만 나오는 문장).
// 모두 "그 회차 당시" 기준이라 새 회차가 나와도 옛 회차 페이지는 바뀌지 않는다.
const RECORD_FROM = 10;   // 1~9회는 무엇이든 "당시 기록"이 되므로 기록 문장을 달지 않는다
const roundFacts = {};
(() => {
    const order = draws.slice().sort((x, y) => x.round - y.round);
    const lastSeen = {};
    const amounts = [];   // 지금까지 1등이 나온 회차의 1인당 금액
    let maxW = 0, maxA = 0, minA = Infinity, maxW2 = 0, maxSales = 0, rollover = 0;
    order.forEach((d, i) => {
        const prev = order[i - 1];
        const p = prizeOf[d.round];
        const w = d.firstPrizeWinners;
        const a = d.firstPrizeAmount || 0;
        let best = 0, bestRound = null;
        for (let j = 0; j < i; j++) {
            const c = d.numbers.filter(n => order[j].numbers.includes(n)).length;
            if (c >= best) { best = c; bestRound = order[j].round; }   // 같으면 가까운 회차
        }
        const f = {
            gaps: d.numbers.map(n => ({ n, prev: lastSeen[n] || null })),
            withPrev: prev ? d.numbers.filter(n => prev.numbers.includes(n)).sort(asc) : null,
            best: bestRound ? { count: best, round: bestRound, nums: d.numbers.filter(n => byRound[bestRound].numbers.includes(n)).sort(asc) } : null,
            rolloverBefore: rollover,
            rank: null, ranked: 0, records: [],
        };
        if (w > 0) {
            amounts.push(a);
            f.rank = amounts.filter(x => x > a).length + 1;
            f.ranked = amounts.length;
        }
        if (d.round >= RECORD_FROM) {
            if (w > maxW) f.records.push('winners');
            if (w > 0 && a > maxA) f.records.push('high');
            if (w > 0 && a < minA) f.records.push('low');
            if (p && p.w2 > maxW2) f.records.push('second');
            if (p && p.sales > maxSales) f.records.push('sales');
        }
        if (typeof w === 'number') maxW = Math.max(maxW, w);
        if (w > 0) { maxA = Math.max(maxA, a); minA = Math.min(minA, a); }
        if (p) { maxW2 = Math.max(maxW2, p.w2); maxSales = Math.max(maxSales, p.sales); }
        rollover = w === 0 ? rollover + 1 : 0;
        d.numbers.forEach(n => { lastSeen[n] = d.round; });
        roundFacts[d.round] = f;
    });
})();

// 사람이 쓴 회차 메모 (content/round-notes.md). "## 회차" 다음 한국어 한 줄, "EN:" 영어 한 줄
const roundNotes = {};
(() => {
    let src = '';
    try { src = read('content/round-notes.md'); } catch (e) { return; }
    src = src.replace(/<!--[\s\S]*?-->/g, '');
    src.split(/^## +(\d+)\s*$/m).slice(1).forEach((v, i, arr) => {
        if (i % 2) return;
        const lines = arr[i + 1].split('\n').map(s => s.trim()).filter(Boolean);
        const ko = lines.filter(s => !/^EN:/.test(s)).join(' ');
        const enLine = (lines.find(s => /^EN:/.test(s)) || '').replace(/^EN:\s*/, '');
        if (ko) roundNotes[Number(v)] = { ko, en: enLine };
    });
})();

/* 회차 페이지의 "이번 회차 1등 판매점" (할 일 LX40 · 판매점 지도 검색 계획 ①)
 * stores-data.json 에 그 회차가 있을 때만. 판매점 이름은 그 판매점 쪽(stores/shop/번호.html), 블록 칸은 로땅 블록 번호 → lottohex.html?shop=번호
 * (2026-12-12 사장님 — "판매점 지도로 갈 게 아니라 개별 판매점 페이지로, 블록 메뉴를 넣고 블록 번호를 로땅 링크로").
 * 숫자는 기록 그대로 쓰고 예측처럼 읽히는 말은 붙이지 않는다.
 */
function roundStores(d, winners) {
    const rec = STORES && STORES.d.rounds[d.round];
    if (!rec) return [];
    const nth = ROUND_SHOP_NTH[d.round];
    const mapReady = STORE_MAP_READY();
    const shopCell = id => {
        const s = STORES.shop(id);
        const name = id === NET_ID ? en('동행복권 인터넷 판매', 'Donghaeng Lottery online')
            : esc(s[0]) + (s[3] ? ` <span class="muted" data-i18n-en="(closed)">(폐점)</span>` : '');
        return SHOP_PAGES ? `<a href="../${shopFile(id)}">${name}</a>` : name;
    };
    const blockCell = id => {
        const b = id !== NET_ID && SHOP_NEAR ? (SHOP_NEAR(id).block || null) : null;
        return b && mapReady ? `<a href="../${LOTTOHEX_FILE}?shop=${id}">${esc(b.no)}</a>` : '—';
    };
    const area = id => { const s = STORES.shop(id); return s[1] === '인터넷' ? en('인터넷', 'Online') : esc([s[1], s[2]].filter(Boolean).join(' ')) || '—'; };
    const how = h => h === 'A' ? en('자동', 'Auto') : h === 'M' ? en('수동', 'Manual') : h === 'S' ? en('반자동', 'Semi-auto') : '—';
    const ord = n => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
    const out = [h2En(`${d.round}회 1등 판매점`, `1st-prize retailers, draw ${d.round}`)];
    if (rec.w1.length) {
        out.push(table([['판매점', 'Retailer'], ['지역', 'Area'], ['방식', 'Method'], ['누적 1등', 'Its 1st prizes'], ['로땅 블록', 'LottoHex block']],
            rec.w1.map(([id, h], i) => [shopCell(id), area(id), how(h),
                nth[i] === 1 ? en('첫 1등', 'first') : en(`${nth[i]}번째`, ord(nth[i])), blockCell(id)]), 'tier-stat round-stores'));
    } else if (winners === 0) {
        out.push(pEn('이 회차는 1등이 없어 1등 판매점도 없습니다.', 'Nobody won 1st prize, so there are no 1st-prize retailers for this draw.'));
    }
    // 2등: 시도별 게임 수. 판매점 자료의 게임 수가 등수별 당첨금 표(prize-data)와 다르면 "판매점 자료로 확인된"을 붙인다
    const bySido = new Map();
    for (const id of rec.w2) { const k = STORES.shop(id)[1] || '기타'; bySido.set(k, (bySido.get(k) || 0) + 1); }
    const sidoList = [...bySido.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
    const sidoKo = sidoList.map(([k, v]) => `${k === '기타' ? '주소 없음' : esc(k)} ${v}`).join(' · ');
    const sidoEn = sidoList.map(([k, v]) => `${k === '인터넷' ? 'online' : k === '기타' ? 'no address' : esc(k)} ${v}`).join(' · ');
    const n1 = rec.w1.length, n2 = rec.w2.length;
    const s1 = new Set(rec.w1.map(([id]) => id)).size, s2 = new Set(rec.w2).size;
    const p = prizeOf[d.round];
    const part1 = typeof winners === 'number' && winners !== n1, part2 = !!p && p.w2 !== n2;
    const gamesEn = (n, tier) => n === 1 ? `The only ${tier}-prize game` : `The ${fmt(n)} ${tier}-prize games`;
    const fromEn = s => `came from ${fmt(s)} retailer${s === 1 ? '' : 's'}`;
    const ko = (n1 ? `${part1 ? '판매점 자료로 확인된 ' : ''}1등 ${fmt(n1)}게임은 ${fmt(s1)}곳에서 나왔습니다. ` : '')
        + (n2 ? `${part2 ? '판매점 자료로 확인된 ' : ''}2등 ${fmt(n2)}게임은 ${fmt(s2)}곳에서 나왔습니다(${sidoKo}). ` : '')
        + (n1 ? `'누적 1등'은 그 판매점에서 ${STORES.first}회부터 이 회차까지 나온 1등 가운데 이번이 몇 번째인지를 뜻합니다. 판매점별 순위는 <a href="../${STORES_FILE}">1등 판매점 통계</a>, 위치는 <a href="../${STORE_MAP_FILE}">로또 판매점 지도</a>에 있습니다.`
            : `판매점 위치는 <a href="../${STORE_MAP_FILE}">로또 판매점 지도</a>, 판매점별 순위는 <a href="../${STORES_FILE}">1등 판매점 통계</a>에 있습니다.`);
    const english = (n1 ? `${part1 ? '(Retailer data) ' : ''}${gamesEn(n1, '1st')} ${fromEn(s1)}. ` : '')
        + (n2 ? `${part2 ? '(Retailer data) ' : ''}${gamesEn(n2, '2nd')} ${fromEn(s2)} (${sidoEn}). ` : '')
        + (n1 ? `"Its 1st prizes" shows which 1st prize this was for that retailer, counting from draw ${STORES.first} up to this draw. Rankings are in <a href="../${STORES_FILE}">1st-prize retailer statistics</a>; locations are on <a href="../${STORE_MAP_FILE}">the lotto retailer map</a>.`
            : `Retailer locations are on <a href="../${STORE_MAP_FILE}">the lotto retailer map</a>; rankings are in <a href="../${STORES_FILE}">1st-prize retailer statistics</a>.`);
    out.push(pEn(ko, english, 'note'));
    return out;
}

function roundPage(d) {
    const nums = d.numbers.slice().sort(asc);
    const odd = nums.filter(n => n % 2).length;
    const low = nums.filter(n => n <= 22).length;
    const sum = nums.reduce((a, b) => a + b, 0);
    const runs = runsOf(nums);
    const winners = typeof d.firstPrizeWinners === 'number' ? d.firstPrizeWinners : null;
    const amount = d.firstPrizeAmount || 0;
    const prev = byRound[d.round - 1];
    const next = byRound[d.round + 1];
    const bands = [[1, 10], [11, 20], [21, 30], [31, 40], [41, 45]]
        .map(([lo, hi]) => `${lo}~${hi}: ${nums.filter(n => n >= lo && n <= hi).length}`).join(' · ');

    const prizeText = winners === 0
        ? en('1등 당첨자가 없어 당첨금이 다음 회차로 이월됐습니다.', 'Nobody won first prize, so the money rolled over to the next draw.')
        : winners
            ? en(`1등 ${winners}명, 1인당 ${won(amount)}${amount ? ` (세후 약 ${won(amount - lottoTax(amount))})` : ''}`,
                `${winners} first-prize winners, ${wonEn(amount)} each${amount ? ` (about ${wonEn(amount - lottoTax(amount))} after tax)` : ''}`)
            : en('1등 당첨 정보가 아직 없습니다.', 'First-prize details are not available yet.');
    const descPrize = winners === 0 ? '1등 없음(이월)' : winners ? `1등 ${winners}명 · 1인당 ${won(amount)}` : '1등 정보 확인 중';
    // 등수별 당첨금 (2~5등이 집계된 회차만)
    const p = prizeOf[d.round];
    const descSecond = p ? (p.w2 ? ` · 2등 ${fmt(p.w2)}게임 · 1게임당 ${won(p.a2)}` : ' · 2등 없음') : '';
    const after = a => (a ? a - lottoTax(a) : 0);
    const tierRow = (no, ko, enLabel, games, per) => [
        en(`${no}등`, `${['1st', '2nd', '3rd', '4th', '5th'][no - 1]}`),
        en(ko, enLabel),
        games ? en(`${fmt(games)}게임`, fmt(games)) : en('없음', 'none'),
        games && per ? `<strong>${en(wonExact(per), wonExactEn(per))}</strong>` : '—',
        games && per ? en(wonExact(after(per)), wonExactEn(after(per))) : '—',
    ];
    const prizeTable = p ? [
        h2En(`${d.round}회 등수별 당첨금`, `Draw ${d.round} prizes by tier`),
        table([['등수', 'Tier'], ['당첨 조건', 'To win'], ['당첨 게임 수', 'Winning games'], ['1게임당 당첨금', 'Prize per game'], ['세후 (지금 세법)', 'After tax (current law)']], [
            tierRow(1, '6개 번호 일치', 'all 6 numbers', winners || 0, amount),
            tierRow(2, '5개 번호 + 보너스', '5 numbers + bonus', p.w2, p.a2),
            tierRow(3, '5개 번호 일치', '5 numbers', p.w3, p.a3),
            tierRow(4, '4개 번호 일치', '4 numbers', p.w4, p.a4),
            tierRow(5, '3개 번호 일치', '3 numbers', p.w5, p.a5),
        ], 'tier-table'),
        pEn(`${d.round}회 총 판매액은 <strong>${wonExact(p.sales)}</strong>입니다.`
            + (d.round < FIRST_1000_WON ? ' 이 회차는 1게임이 2,000원이던 때(1~87회)입니다. 5등도 지금(5,000원)의 두 배인 10,000원이었습니다. 세후 칸은 지금 1게임 1,000원 기준으로 셉니다.' : '')
            + (TIER ? ` 88회 이후 2등·3등의 평균과 기록은 <a href="../${TIER_FILE}">2등·3등 당첨금 통계</a>에 있습니다.` : ''),
            `Total sales for draw ${d.round} were <strong>${wonExactEn(p.sales)}</strong>.`
            + (d.round < FIRST_1000_WON ? ' Back then (draws 1–87) one game cost 2,000 KRW, and 5th prize paid 10,000 KRW, twice today\'s 5,000. The after-tax column uses today\'s 1,000 KRW game.' : '')
            + (TIER ? ` Averages and records for 2nd and 3rd prize since draw 88 are in <a href="../${TIER_FILE}">2nd and 3rd prize statistics</a>.` : ''), 'note'),
    ] : [];

    const cum = cumulative[d.round];
    const f = roundFacts[d.round];
    const roundLink = r => `<a href="${r}.html" data-i18n-en="Draw ${r}">${r}회</a>`;
    const factRows = [];
    if (prev && f.withPrev) {
        factRows.push([en('직전 회차와 같은 번호', 'Shared with the draw before'),
            `${f.withPrev.length ? f.withPrev.join(', ') : en('없음', 'none')} · ${roundLink(prev.round)}`]);
    }
    if (f.best) {
        factRows.push([en('번호가 가장 많이 겹친 지난 회차', 'Past draw with the most overlap'),
            `${roundLink(f.best.round)} · ${en(`${f.best.count}개`, `${f.best.count}`)} (${f.best.nums.join(', ')})`]);
    }
    if (f.rank) {
        factRows.push([en('1인당 1등 당첨금 순위 (당시)', 'Jackpot per winner, rank at the time'),
            en(`1등이 나온 ${fmt(f.ranked)}회 중 ${fmt(f.rank)}위`, `#${fmt(f.rank)} of ${fmt(f.ranked)}`)]);
    }
    const gapRows = nums.map(n => {
        const g = f.gaps.find(x => x.n === n);
        return [ball(n), times(fmt(cum[n])),
            g.prev ? roundLink(g.prev) : en('처음', 'first time'),
            g.prev ? en(`${d.round - g.prev}회 만에`, `${d.round - g.prev} draw${d.round - g.prev > 1 ? 's' : ''} later`) : '—'];
    });
    // 해당될 때만 나오는 문장 — 사람이 쓴 메모가 먼저
    const notes = [];
    const note = roundNotes[d.round];
    if (note) {
        const rel = h => h.replace(/href="\//g, 'href="../');
        notes.push(note.en ? pEn(rel(note.ko), rel(note.en)) : `<p>${rel(note.ko)}</p>`);
    }
    const items = [];
    if (winners > 0 && f.rolloverBefore) {
        items.push([`이 회차 1등 당첨금에는 ${f.rolloverBefore === 1 ? '직전 회차에서' : `직전 ${f.rolloverBefore}회 연속`} 이월된 금액이 더해졌습니다(${roundLink(prev.round)}).`,
            `This draw's jackpot included money rolled over from ${f.rolloverBefore === 1 ? 'the previous draw' : `the previous ${f.rolloverBefore} draws`} (<a href="${prev.round}.html">draw ${prev.round}</a>).`]);
    }
    if (winners === 0 && f.rolloverBefore) {
        items.push([`직전 회차에 이어 ${f.rolloverBefore + 1}회 연속 이월입니다.`, `That made ${f.rolloverBefore + 1} rollovers in a row.`]);
    }
    if (f.records.includes('winners')) items.push([`1등 당첨자 ${winners}명은 그때까지의 회차 가운데 가장 많았습니다.`, `${winners} first-prize winners was the most of any draw up to then.`]);
    if (f.records.includes('high')) items.push([`1인당 1등 당첨금 ${won(amount)}은 그때까지의 회차 가운데 가장 큰 금액이었습니다.`, `${wonEn(amount)} per winner was the largest jackpot share up to then.`]);
    if (f.records.includes('low')) items.push([`1인당 1등 당첨금 ${won(amount)}은 그때까지의 회차 가운데 가장 적은 금액이었습니다.`, `${wonEn(amount)} per winner was the smallest jackpot share up to then.`]);
    if (f.records.includes('second')) items.push([`2등 ${fmt(p.w2)}게임은 그때까지의 회차 가운데 가장 많았습니다.`, `${fmt(p.w2)} second-prize games was the most of any draw up to then.`]);
    if (f.records.includes('sales')) items.push([`총 판매액 ${won(p.sales)}은 그때까지의 회차 가운데 가장 많았습니다.`, `Sales of ${wonEn(p.sales)} were the highest of any draw up to then.`]);
    if (f.best && f.best.count >= 5) {
        // 5개가 같고 그 회차의 남은 번호가 이 회차 보너스면, 그 회차 번호로 이 회차를 샀을 때 2등이다
        const left = byRound[f.best.round].numbers.find(n => !d.numbers.includes(n));
        const second = f.best.count === 5 && left === d.bonus;
        items.push([(f.best.count === 6
            ? `당첨번호 6개가 모두 ${roundLink(f.best.round)} 당첨번호와 같습니다.`
            : `당첨번호 6개 중 ${f.best.count}개(${f.best.nums.join(', ')})가 ${roundLink(f.best.round)} 당첨번호와 같습니다.`)
            + (second ? ` ${f.best.round}회의 남은 번호 하나(${left})가 이 회차 보너스 번호여서, ${f.best.round}회 번호를 이 회차에 그대로 샀다면 2등이었습니다.` : '')
            + ` 회차끼리 번호가 겹친 기록은 <a href="../${REPEAT_FILE}">당첨번호 중복</a>에 있습니다.`,
            (f.best.count === 6
                ? `All six numbers match <a href="${f.best.round}.html">draw ${f.best.round}</a>.`
                : `${f.best.count} of the six numbers (${f.best.nums.join(', ')}) match <a href="${f.best.round}.html">draw ${f.best.round}</a>.`)
            + (second ? ` Draw ${f.best.round}'s remaining number (${left}) is this draw's bonus ball, so replaying draw ${f.best.round}'s numbers here would have won 2nd prize.` : '')
            + ` Every draw-to-draw overlap is in <a href="../${REPEAT_FILE}">repeated winning numbers</a>.`]);
    }
    const highlights = notes.length || items.length ? [
        h2En('이 회차에서 눈여겨볼 점', 'What stands out in this draw'),
        ...notes,
        items.length ? '<ul>\n' + items.map(([ko, english]) => `<li data-i18n-en="${esc(english)}">${ko}</li>`).join('\n') + '\n</ul>' : '',
    ].filter(Boolean) : [];
    return shell({
        file: `round/${d.round}.html`,
        base: '../',
        callout: false,
        navCurrent: 'draws.html',
        crumbs: [['draws.html', '회차별 당첨번호', null, 'All draws'], [null, `${d.round}회`, null, `Draw ${d.round}`]],
        title: `로또 ${d.round}회 당첨번호 (${d.date}) ${nums.join(' ')} + ${d.bonus}`,
        h1: `로또 ${d.round}회 당첨번호`, h1En: `Lotto Draw ${d.round}`,
        desc: `로또 6/45 제${d.round}회(${d.date}) 당첨번호는 ${nums.join(', ')}, 보너스 ${d.bonus}. ${descPrize}${descSecond}. ${p ? '등수별 당첨금과 ' : ''}홀짝·합계·연속번호·AC값 분석.`,
        scope: en(`${d.date} 추첨`, `Drawn on ${d.date}`),
        body: [
            `<div class="round-balls" aria-label="당첨번호 ${nums.join(', ')} 보너스 ${d.bonus}">${nums.map(bigBall).join('')}<span class="plus">+</span>${bigBall(d.bonus)}</div>`,
            `<p class="stat-lead">${prizeText}</p>`,   // prizeText 안에 영문이 같이 들어 있다
            ...prizeTable,
            h2En('이 회차 번호 분석', 'A look at this draw'),
            table([['항목', 'Item'], ['값', 'Value']], [
                [en('홀짝', 'Odd / even'), en(`홀${odd} 짝${6 - odd}`, `${odd} odd / ${6 - odd} even`)],
                [en('저고 (1~22 / 23~45)', 'Low / high (1–22 / 23–45)'), en(`저${low} 고${6 - low}`, `${low} low / ${6 - low} high`)],
                [en('번호 합계', 'Sum of numbers'), String(sum)],
                [en('연속번호', 'Consecutive runs'), runs.length ? runs.map(g => g.join('·')).join(', ') : en('없음', 'none')],
                // AC값 · 끝수합은 설명 없이 쓰면 낯선 말이라 뜻을 푼 통계 페이지로 잇는다(2026-11-13 문장 검수). 링크는 언어 전환 span 바깥이라 영어 화면에도 남는다
                [`<a href="../statistics-ac.html">${en('AC값', 'AC value')}</a>`, String(acValue(nums))],
                [`<a href="../statistics-tail.html">${en('끝수합', 'Sum of last digits')}</a>`, String(tailSum(nums))],
                [en('번호대', 'By band'), bands],
                ...factRows,
            ], 'kv-table'),
            ...highlights,
            ...roundStores(d, winners),
            h2En(`${d.round}회 번호별 출현 기록`, `How often draw ${d.round}'s numbers had appeared`),
            table([['번호', 'Number'],
                d.round > 1 ? [`1~${d.round}회 출현`, `Appearances in draws 1–${d.round}`] : ['1회 출현', 'Appearances in draw 1'],
                ['직전 출현', 'Previous draw'], ['간격', 'Gap']], gapRows),
            [
                '<nav class="round-nav" aria-label="회차 이동">',
                prev ? `    <a class="btn btn-secondary" href="${prev.round}.html" data-i18n-en="← Draw ${prev.round}">← ${prev.round}회</a>` : '',
                '    <a class="btn btn-secondary" href="../draws.html" data-i18n-en="All draws">전체 회차</a>',
                next ? `    <a class="btn btn-secondary" href="${next.round}.html" data-i18n-en="Draw ${next.round} →">${next.round}회 →</a>` : '',
                '</nav>',
            ].filter(Boolean).join('\n'),
            pEn('세후 금액은 지금 세법으로 계산한 추정치입니다. 세율과 2022년까지의 옛 기준은 <a href="../tax.html">실수령액 계산기</a>에 있습니다.',
                'After-tax figures are estimates under current law. Tax rates, and the older rule used until 2022, are in <a href="../tax.html">the after-tax calculator</a>.'),
        ],
    });
}

function drawsPage() {
    const rows = draws.map(d => {
        const nums = d.numbers.slice().sort(asc);
        const w = typeof d.firstPrizeWinners === 'number' ? d.firstPrizeWinners : null;
        return [
            `<a href="round/${d.round}.html" data-i18n-en="Draw ${d.round}">${d.round}회</a>`,
            d.date,
            `<span class="row-balls">${nums.map(ball).join('')}<span class="plus">+</span>${ball(d.bonus)}</span>`,
            w === 0 ? en('이월', 'rollover') : w === null ? '-' : en(`${w}명`, `${w}`),
            w ? en(won(d.firstPrizeAmount), wonEn(d.firstPrizeAmount)) : '-',
        ];
    });
    const latestNums = LATEST.numbers.slice().sort(asc);
    return shell({
        file: 'draws.html',
        navCurrent: 'draws.html',
        crumbs: [[null, '회차별 당첨번호', null, 'All winning numbers']],
        title: `로또 회차별 당첨번호 전체 조회 (${RANGE})`,
        h1: '로또 회차별 당첨번호 전체 조회', h1En: 'Every Winning Number, Draw by Draw',
        desc: `로또 6/45 ${RANGE} 회차별 당첨번호 전체 보기. 최신 ${LATEST.round}회(${LATEST.date}) 당첨번호 ${latestNums.join(', ')} + ${LATEST.bonus}. 회차별 1등 당첨자 수와 1인당 당첨금.`,
        scope: en(`${RANGE} · ${PERIOD} · 매주 추첨 후 자동 갱신`, `Draws 1–${N} · ${PERIOD} · updated automatically after each draw`),
        lead: en(`최신 <a href="round/${LATEST.round}.html"><strong>${LATEST.round}회</strong></a>(${LATEST.date}) 당첨번호는 <strong>${latestNums.join(', ')}</strong>, 보너스 <strong>${LATEST.bonus}</strong>입니다. 회차를 누르면 그 회차의 번호 분석을 볼 수 있습니다.`,
            `The latest draw, <a href="round/${LATEST.round}.html"><strong>${LATEST.round}</strong></a> (${LATEST.date}), came out <strong>${latestNums.join(', ')}</strong> with bonus <strong>${LATEST.bonus}</strong>. Open any draw to see how its numbers break down.`),
        body: [
            [
                '<form class="calc-form" id="round-go">',
                '    <label for="round-input">회차로 바로 가기</label>',
                `    <input type="number" id="round-input" min="1" max="${LATEST.round}" inputmode="numeric" placeholder="예: ${LATEST.round}">`,
                '    <button type="submit" class="btn">보기</button>',
                '</form>',
                '<p class="calc-error" id="round-error" role="alert"></p>',
            ].join('\n'),
            table([['회차', 'Draw'], ['추첨일', 'Date'], ['당첨번호 + 보너스', 'Winning numbers + bonus'], ['1등', 'First-prize winners'], ['1인당 1등 당첨금', 'First prize per winner']], rows, 'draws-table'),
        ],
        script: [
            '(function () {',
            `    var MAX = ${LATEST.round};`,
            "    document.getElementById('round-go').addEventListener('submit', function (e) {",
            '        e.preventDefault();',
            "        var n = Number(document.getElementById('round-input').value);",
            '        if (!n || n < 1 || n > MAX || Math.floor(n) !== n) {',
            "            document.getElementById('round-error').textContent = '1부터 ' + MAX + ' 사이의 회차를 넣어 주세요.';",
            '            return;',
            '        }',
            "        location.href = 'round/' + n + '.html';",
            '    });',
            '}());',
        ].join('\n'),
    });
}

function probabilityPage() {
    const ranks = [
        [en('1등', '1st'), en('6개 일치', 'all 6 matched'), 1],
        [en('2등', '2nd'), en('5개 + 보너스', '5 + bonus'), comb(6, 5)],
        [en('3등', '3rd'), en('5개 일치', '5 matched'), comb(6, 5) * comb(38, 1)],
        [en('4등', '4th'), en('4개 일치', '4 matched'), comb(6, 4) * comb(39, 2)],
        [en('5등', '5th'), en('3개 일치', '3 matched'), comb(6, 3) * comb(39, 3)],
    ];
    const any = ranks.reduce((a, r) => a + r[2], 0);
    const oneIn = ways => fmt(Math.round(TOTAL / ways));
    const percent = ways => {
        const v = ways / TOTAL * 100;
        return (v >= 0.01 ? v.toFixed(2) : v.toPrecision(2)) + '%';
    };
    const rows = ranks.map(([rank, cond, ways]) => [rank, cond, fmt(ways), `1 / ${oneIn(ways)}`, percent(ways)]);
    const years = Math.round(TOTAL / 52);
    return shell({
        file: 'probability.html',
        crumbs: [['index.html#sec-stats', '로또 통계', null, 'Lotto statistics'], [null, '로또 확률', null, 'Lotto odds']],
        title: '로또 확률 계산 · 1등부터 5등까지 등수별 당첨 확률',
        h1: '로또 확률 · 등수별 당첨 확률', h1En: 'Lotto Odds by Prize Tier',
        desc: `로또 6/45 1등 확률 1/${oneIn(1)}, 2등 1/${oneIn(6)}, 3등 1/${oneIn(228)}, 4등 1/${oneIn(11115)}, 5등 1/${oneIn(182780)}. 계산 공식과 자동·수동 확률 차이, 확률을 높이는 방법의 진실.`,
        scope: en('45개 번호 중 6개를 고르는 조합 수 C(45,6) = 8,145,060 기준', 'Based on C(45,6) = 8,145,060 possible combinations'),
        lead: en(`로또 6/45는 1~45 중 6개를 고르는 게임이라 가능한 조합이 <strong>8,145,060가지</strong>입니다. 한 게임(1,000원)으로 1등에 당첨될 확률은 <strong>8,145,060분의 1</strong>입니다.`,
            'Lotto 6/45 asks for six numbers out of 45, which makes <strong>8,145,060</strong> possible combinations. A single game (1,000 KRW) therefore has a <strong>1 in 8,145,060</strong> chance of the first prize.'),
        body: [
            h2En('등수별 당첨 확률', 'Odds by prize tier'),
            table([['등수', 'Tier'], ['조건', 'Condition'], ['해당 조합 수', 'Combinations'], ['확률', 'Odds'], ['백분율', 'Percent']], rows),
            pEn(`한 게임으로 5등 이상 어느 등수든 당첨될 확률은 약 1/${f1(TOTAL / any)}입니다.`,
                `The chance that a single game wins anything at all (fifth prize or better) is about 1 in ${f1(TOTAL / any)}.`),
            h2En('계산 방법', 'How these are calculated'),
            '<ul>',
            `<li data-i18n-en="${esc('<strong>1st prize</strong>: only one combination matches all six → 1 / C(45,6)')}"><strong>1등</strong>: 6개를 모두 맞히는 조합은 1가지 → 1 / C(45,6)</li>`,
            `<li data-i18n-en="${esc('<strong>2nd prize</strong>: five of the six winning numbers × the bonus ball = C(6,5) × 1 = 6')}"><strong>2등</strong>: 당첨번호 6개 중 5개 × 보너스 번호 1개 = C(6,5) × 1 = 6가지</li>`,
            `<li data-i18n-en="${esc('<strong>3rd prize</strong>: five winning numbers × one of the 38 others = 6 × 38 = 228')}"><strong>3등</strong>: 당첨번호 중 5개 × 당첨·보너스가 아닌 38개 중 1개 = 6 × 38 = 228가지</li>`,
            `<li data-i18n-en="${esc('<strong>4th prize</strong>: four winning numbers × two of the remaining 39 = 15 × 741 = 11,115')}"><strong>4등</strong>: 당첨번호 중 4개 × 나머지 39개 중 2개 = 15 × 741 = 11,115가지</li>`,
            `<li data-i18n-en="${esc('<strong>5th prize</strong>: three winning numbers × three of the remaining 39 = 20 × 9,139 = 182,780')}"><strong>5등</strong>: 당첨번호 중 3개 × 나머지 39개 중 3개 = 20 × 9,139 = 182,780가지</li>`,
            '</ul>',
            h2En('얼마나 드문 일일까', 'How rare is it, really'),
            pEn(`매주 한 게임씩 사서 모든 조합을 한 번씩 다 사려면 ${fmt(TOTAL)}주, 약 ${fmt(years)}년이 걸립니다.`,
                `Buying one game a week, covering every combination would take ${fmt(TOTAL)} weeks — roughly ${fmt(years)} years.`),
            // 회차에 따라 바뀌지 않는 숫자만 쓴다 (이 페이지는 매주 바뀌지 않는다)
            pEn(`조합이 이렇게 많아서 같은 당첨번호가 두 번 나오는 일도 드뭅니다. 다만 생일 문제처럼 회차가 쌓일수록 가능성이 빠르게 커져, 약 ${fmt(REPEAT.half)}회가 되면 6개가 모두 같은 두 회차가 한 번이라도 나왔을 확률이 50%를 넘습니다. 지금까지의 기록은 <a href="${REPEAT_FILE}">당첨번호 중복</a>에 있습니다.`,
                `With this many combinations, the same winning numbers coming up twice is rare too. But as with the birthday problem the chance grows quickly as draws pile up: by about draw ${fmt(REPEAT.half)} it passes 50% that some two draws have matched all six. The record so far is in <a href="${REPEAT_FILE}">repeated winning numbers</a>.`),
            h2En('자동과 수동, 확률이 다를까', 'Quick pick or self-pick: any difference?'),
            pEn('같습니다. 자동은 기계가 번호를 고르고 수동은 사람이 고를 뿐, 한 게임이 8,145,060개 조합 중 하나라는 점은 똑같습니다. 많이 나온 번호나 안 나온 번호를 골라도 확률은 달라지지 않습니다.',
                'They are the same. A quick pick lets the machine choose and a self-pick lets you choose, but either way one game is one of 8,145,060 combinations. Picking frequent or absent numbers does not change that.'),
            h2En('확률을 높이는 방법이 있을까', 'Is there any way to improve the odds?'),
            pEn('확률을 올리는 방법은 서로 다른 조합을 더 많이 사는 것뿐이고, 그만큼 비용도 늘어납니다. 다만 번호 선택은 <strong>당첨됐을 때 나눠 가질 사람 수</strong>에 영향을 줍니다. 1·2·3·4·5·6이나 생일 날짜(1~31)처럼 많은 사람이 고르는 조합은 당첨자가 여럿 나와 1인당 금액이 줄어듭니다. <a href="index.html" data-i18n-en="The number generator">번호 생성기</a>는 이런 특수 패턴을 걸러냅니다.',
                'The only way to raise the odds is to buy more distinct combinations, which costs proportionally more. What your choice does affect is <strong>how many people you would share a prize with</strong>. Combinations many people pick — 1·2·3·4·5·6, or dates from 1 to 31 — tend to produce several winners and a smaller share each. <a href="index.html">The number generator</a> filters out patterns like these.'),
            pEn(`관련 통계: <a href="statistics-frequency.html">많이 나온 번호 순위</a> · <a href="${REPEAT_FILE}">당첨번호 중복</a> · <a href="statistics-prize.html">1등 당첨자 수</a>`
                + (TIER ? ` · <a href="${TIER_FILE}">2등·3등 당첨금</a>` : '') + (STORES ? ` · <a href="${STORES_FILE}">1등 판매점</a>` : '') + ' · <a href="tax.html">실수령액 계산기</a>',
                `Related: <a href="statistics-frequency.html">most frequent numbers</a> · <a href="${REPEAT_FILE}">repeated winning numbers</a> · <a href="statistics-prize.html">first-prize winners</a>`
                + (TIER ? ` · <a href="${TIER_FILE}">2nd and 3rd prizes</a>` : '') + (STORES ? ` · <a href="${STORES_FILE}">1st-prize retailers</a>` : '') + ' · <a href="tax.html">after-tax calculator</a>'),
        ],
    });
}

/* ───── 2등 · 3등 당첨금 ───── */

// 숫자는 위의 TIER(prize-data.json)에서 온다. 매주 자료가 바뀌어도 문장이 맞도록 사실마다 조건을 걸어 둔다
function prizeTierPage() {
    const T = TIER;
    const { all, now, s2, s3, last } = T;
    const recent = all.slice(-52);   // 최근 1년
    const early = all.filter(p => p.round < FIRST_1000_WON);
    const noSecond = all.filter(p => !p.w2).map(p => p.round);
    const link = r => `<a href="round/${r}.html">${r}회</a>`;
    const linkEn = r => `<a href="round/${r}.html">draw ${r}</a>`;
    const roundCell = r => `<a href="round/${r}.html" data-i18n-en="Draw ${r}">${r}회</a>`;
    const about = n => en(wonAbout(n), wonAboutEn(n));
    const games = n => en(`${fmt(n)}게임`, fmt(n));
    // 칸 안 둘째 줄(작고 옅게). 휴대폰에서 표가 옆으로 밀리지 않게 긴 설명은 여기로 내린다
    const sub = t => `<span class="sub">${t}</span>`;
    const exact = (p, key) => en(`${wonExact(p[key])}${sub(link(p.round))}`, `${wonExactEn(p[key])}${sub(linkEn(p.round))}`);
    const tax2 = lottoTax(T.mean2);
    const tax3 = lottoTax(T.mean3);
    const after = (m, t) => (t
        ? en(`${wonAbout(m - t)}${sub(`세금 약 ${wonAbout(t)}`)}`, `${wonAboutEn(m - t)}${sub(`about ${wonAboutEn(t)} tax`)}`)
        : en(`${wonAbout(m)}${sub('비과세')}`, `${wonAboutEn(m)}${sub('tax-free')}`));

    const glance = [
        h2En('한눈에 보기', 'At a glance'),
        table([['항목', 'Measure'], ['2등', '2nd prize'], ['3등', '3rd prize']], [
            [en('당첨 조건', 'To win'), en('5개 번호 + 보너스', '5 numbers + bonus'), en('5개 번호 일치', '5 numbers')],
            [en('1게임 당첨 확률', 'Odds per game'), `1 / ${fmt(Math.round(TOTAL / 6))}`, `1 / ${fmt(Math.round(TOTAL / 228))}`],
            [en('1게임당 평균', 'Average per game'), `<strong>${about(T.mean2)}</strong>`, `<strong>${about(T.mean3)}</strong>`],
            [en('중앙값', 'Median'), about(T.med2), about(T.med3)],
            [en(`최근 52회 평균${sub(`${recent[0].round}~${last}회`)}`, `Average, last 52 draws${sub(`draws ${recent[0].round}–${last}`)}`), about(avg2(recent)), about(avg3(recent))],
            [en('최고', 'Highest'), exact(T.max2, 'a2'), exact(T.max3, 'a3')],
            [en('최저', 'Lowest'), exact(T.min2, 'a2'), exact(T.min3, 'a3')],
            [en('회차당 평균 당첨 게임', 'Winning games per draw (avg)'), games(Math.round(mean(now.map(p => p.w2)))), games(Math.round(mean(now.map(p => p.w3))))],
            [en('평균 금액의 세후', 'Average after tax'), after(T.mean2, tax2), after(T.mean3, tax3)],
        ], 'tier-stat tier-glance'),
        pEn(`88회부터 ${last}회까지 ${fmt(now.length)}회 기준입니다.`
            + (early.length ? ` 1게임이 2,000원이던 1~87회는 2등 평균 ${wonAbout(avg2(early))}, 3등 평균 ${wonAbout(avg3(early))}으로 훨씬 컸습니다${noSecond.length ? `(2등이 한 게임도 없던 ${noSecond.join('·')}회는 2등 평균에서 뺍니다)` : ''}.` : '')
            + ' 회차마다의 금액은 <a href="draws.html">회차별 당첨번호</a>에서 회차를 누르면 나오는 등수별 표에 있습니다.',
            `Based on the ${fmt(now.length)} draws from 88 to ${last}.`
            + (early.length ? ` In draws 1–87, when a game cost 2,000 KRW, the averages were much higher: ${wonAboutEn(avg2(early))} for 2nd and ${wonAboutEn(avg3(early))} for 3rd${noSecond.length ? ` (draw${noSecond.length > 1 ? 's' : ''} ${andJoin(noSecond.map(String))} had no 2nd-prize winner and ${noSecond.length > 1 ? 'are' : 'is'} left out of that average)` : ''}.` : '')
            + ' Each draw\'s amounts are in the prize table on its own page — open any draw from <a href="draws.html">all winning numbers</a>.', 'note'),
    ];

    // 2등과 3등은 같은 12.5% 를 받는다 — 총액이 같은지 자료로 맞춰 본다. 1게임당 금액을 원 단위로 끊으면 게임 수만큼 자투리가 남는다
    const both = now.filter(p => p.w2 > 0 && p.w3 > 0);
    const gapOf = p => Math.abs(p.a2 * p.w2 - p.a3 * p.w3);
    const maxGap = both.reduce((m, p) => Math.max(m, gapOf(p)), 0);
    const crumbsOnly = both.every(p => gapOf(p) <= p.w2 + p.w3);
    const ratioMed = median(both.map(p => p.a2 / p.a3));
    const how = [
        h2En('2등과 3등 당첨금은 어떻게 정해질까', 'How the 2nd and 3rd prizes are set'),
        pEn('로또 판매액의 50%가 당첨금입니다. 금액이 정해진 4등(5만 원)과 5등(5,000원)을 먼저 주고, 남은 돈을 1등 75%, 2등 12.5%, 3등 12.5%로 나눕니다. 각 등수의 몫을 그 등수에 당첨된 게임 수로 나눈 것이 1게임당 당첨금이라, 2등과 3등 금액도 1등처럼 회차마다 달라집니다.',
            'Half of the ticket sales go into prizes. The fixed 4th (50,000 KRW) and 5th (5,000 KRW) prizes are paid first, and what is left is split 75% to 1st, 12.5% to 2nd and 12.5% to 3rd. Each tier\'s share is divided by the number of winning games in that tier, so the 2nd and 3rd prizes change from draw to draw, just like the jackpot.'),
        pEn(`2등과 3등은 똑같이 12.5%씩 받으므로 <strong>두 등수의 총액은 매 회차 같습니다</strong>. 88회 이후 ${fmt(both.length)}회를 이 사이트 자료로 맞춰 보니 2등 총액과 3등 총액의 차이는 가장 큰 회차도 ${fmt(maxGap)}원이었습니다${crumbsOnly ? '. 1게임당 금액을 원 단위로 끊으며 남는 자투리입니다' : ''}. 3등이 되는 조합은 228가지로 2등(6가지)의 38배라, 3등 게임도 보통 38배쯤 나오고 3등 1게임 금액은 2등의 약 38분의 1이 됩니다. 실제 회차별 비율의 중앙값은 ${f1(ratioMed)}분의 1입니다.`,
            `Because 2nd and 3rd prize each get the same 12.5%, <strong>the two tiers pay out the same total every draw</strong>. Checking all ${fmt(both.length)} draws since draw 88 in this site's data, the largest gap between the two totals was ${fmt(maxGap)} KRW${crumbsOnly ? ' — just the leftovers from cutting each prize to a whole won' : ''}. There are 228 third-prize combinations, 38 times the 6 for second, so third prize usually has about 38 times as many winning games and pays about 1/38 as much per game. The actual median across draws is 1/${f1(ratioMed)}.`),
        pEn('400회(2010년 7월 31일)까지는 4등도 금액이 정해져 있지 않았습니다. 5등을 주고 남은 돈을 1등 60%, 2등 10%, 3등 10%, 4등 20%로 나눴고, 이때도 2등과 3등의 총액은 같았습니다. 401회부터 4등이 5만 원으로 고정됐습니다.',
            'Up to draw 400 (31 July 2010), 4th prize was not a fixed amount either. After 5th prize, the rest was split 60% to 1st, 10% to 2nd, 10% to 3rd and 20% to 4th — and 2nd and 3rd still paid the same total. From draw 401, 4th prize has been fixed at 50,000 KRW.'),
    ];

    // 2등 게임 수 어림: 팔린 게임 수(판매액 ÷ 1,000원) × 6 / C(45,6). 88회부터라 1게임 1,000원이다
    const expected = p => p.sales / 1000 * 6 / TOTAL;
    const ratioAll = now.reduce((a, p) => a + p.w2, 0) / now.reduce((a, p) => a + expected(p), 0);
    const close = ratioAll > 0.9 && ratioAll < 1.1;
    const over = now.filter(p => p.sales > 0).sort((a, b) => b.w2 / expected(b) - a.w2 / expected(a) || a.round - b.round).slice(0, 5);
    const crowd = [
        h2En('2등이 기대보다 많이 나온 회차', 'Draws with far more 2nd-prize winners than expected'),
        pEn(`2등이 될 확률은 1게임에 ${fmt(Math.round(TOTAL / 6))}분의 1이므로, 이 확률을 그 회차에 팔린 게임 수(판매액 ÷ 1,000원)에 곱하면 2등이 몇 게임쯤 나올지(기대 게임 수) 어림할 수 있습니다. 88회 이후 전체로는 실제 2등 게임 수가 이 기대 게임 수의 ${ratioAll.toFixed(2)}배${close ? '로 거의 맞았습니다' : '였습니다'}. 그런데 아래 회차들은 기대보다 몇 배나 많이 나와 1게임당 금액이 크게 줄었습니다.`,
            `The chance of 2nd prize is 1 in ${fmt(Math.round(TOTAL / 6))} per game, so multiplying it by the games sold in a draw (sales ÷ 1,000 KRW) gives a rough estimate of how many 2nd-prize wins to expect. Across all draws since 88, the actual number came to ${ratioAll.toFixed(2)} times that estimate${close ? ' — close to spot on' : ''}. In the draws below, though, there were several times as many, and each game's share shrank accordingly.`),
        table([['회차', 'Draw'], ['기대 2등 게임', 'Expected 2nd-prize games'], ['실제', 'Actual'], ['2등 1게임당', '2nd prize per game']],
            over.map(p => [
                roundCell(p.round),
                en(`${f1(expected(p))}게임`, f1(expected(p))),
                en(`${fmt(p.w2)}게임${sub(`${f1(p.w2 / expected(p))}배`)}`, `${fmt(p.w2)}${sub(`${f1(p.w2 / expected(p))}×`)}`),
                en(wonExact(p.a2), wonExactEn(p.a2)),
            ]), 'tier-stat'),
        pEn('같은 번호를 고른 게임이 많을수록(한 사람이 같은 번호를 여러 장 산 경우도 포함) 당첨 게임이 늘어 1게임 몫이 줄어듭니다. 확률은 어떤 번호든 같지만, 나눠 가질 게임 수는 번호마다 다릅니다. 자세한 이야기는 <a href="blog/why-jackpots-split.html">사람이 직접 고르면 왜 당첨금이 쪼개지나</a>에 있습니다.',
            'The more games carry the same numbers (including one person buying the same numbers on several tickets), the more winning games there are and the smaller each share. Every combination has the same odds, but not the same number of games to share with. More on this in <a href="blog/why-jackpots-split.html">why jackpots get split</a>.'),
    ];

    // 연도별 (88회부터). 1년을 다 채운 해 중 처음과 마지막을 견줘 판매액과 2등 금액이 어떻게 움직였는지 적는다
    const years = {};
    now.forEach(p => { const y = byRound[p.round].date.slice(0, 4); (years[y] = years[y] || []).push(p); });
    const yearKeys = Object.keys(years).sort().reverse();
    const full = yearKeys.filter(y => years[y].length >= 50);
    const eok = n => `${fmt(Math.round(n / 1e8))}억 원`;
    const eokEn = n => `${(n / 1e9).toFixed(1)} bn KRW`;
    const yearly = [h2En('연도별 2등 · 3등 평균 당첨금', '2nd and 3rd prizes by year')];
    if (full.length >= 2) {
        const yA = full[full.length - 1];
        const yB = full[0];
        const A = years[yA];
        const B = years[yB];
        const sA = mean(A.map(p => p.sales));
        const sB = mean(B.map(p => p.sales));
        const steady = avg2(B) / avg2(A) > 0.85 && avg2(B) / avg2(A) < 1.15;
        yearly.push(pEn(`회차당 판매액은 ${yA}년 ${eok(sA)}에서 ${yB}년 ${eok(sB)}으로 ${f1(sB / sA)}배가 됐지만, 2등 1게임 금액은 ${wonAbout(avg2(A))}에서 ${wonAbout(avg2(B))}으로 ${steady ? '거의 변하지 않았습니다. 판매액이 늘면 2등 총액도 늘지만, 2등에 당첨되는 게임도 같은 비율로 늘기 때문입니다' : '바뀌었습니다'}(회차당 2등 게임 평균 ${f1(mean(A.map(p => p.w2)))} → ${f1(mean(B.map(p => p.w2)))}).`,
            `Sales per draw grew ${f1(sB / sA)}-fold, from ${eokEn(sA)} in ${yA} to ${eokEn(sB)} in ${yB}, yet 2nd prize per game ${steady ? 'barely moved' : 'went'} from ${wonAboutEn(avg2(A))} to ${wonAboutEn(avg2(B))}${steady ? '. Bigger sales mean a bigger 2nd-prize pot, but also proportionally more winning games' : ''} (2nd-prize games per draw: ${f1(mean(A.map(p => p.w2)))} → ${f1(mean(B.map(p => p.w2)))}).`));
    }
    yearly.push(table([['연도', 'Year'], ['2등 평균', '2nd prize (avg)'], ['3등 평균', '3rd prize (avg)'], ['회차당 판매액', 'Sales per draw']],
        yearKeys.map(y => {
            const g = years[y];
            const s = mean(g.map(p => p.sales));
            return [
                en(`${y}년${sub(`${g[0].round}~${g[g.length - 1].round}회`)}`, `${y}${sub(`draws ${g[0].round}–${g[g.length - 1].round}`)}`),
                about(avg2(g)),
                about(avg3(g)),
                en(eok(s), eokEn(s)),
            ];
        }), 'tier-stat tier-years'));

    const records = [
        h2En('당첨 게임 수 기록', 'Records for winning games'),
        table([['기록 (88회 이후)', 'Record (since draw 88)'], ['회차', 'Draw'], ['당첨 게임', 'Winning games'], ['1게임당 당첨금', 'Prize per game']], [
            ['2등 게임 최다', 'Most 2nd-prize games', T.best(s2, 'w2', 1), 'w2', 'a2'],
            ['2등 게임 최소', 'Fewest 2nd-prize games', T.best(s2, 'w2', -1), 'w2', 'a2'],
            ['3등 게임 최다', 'Most 3rd-prize games', T.best(s3, 'w3', 1), 'w3', 'a3'],
            ['3등 게임 최소', 'Fewest 3rd-prize games', T.best(s3, 'w3', -1), 'w3', 'a3'],
        ].map(([ko, english, p, w, a]) => [en(ko, english), roundCell(p.round), games(p[w]), en(wonExact(p[a]), wonExactEn(p[a]))]), 'tier-stat tier-records'),
        !noSecond.length ? '' : noSecond.every(r => r < FIRST_1000_WON)
            ? pEn(`2등이 한 게임도 나오지 않은 회차는 1게임 2,000원 시절의 ${noSecond.map(link).join(', ')}뿐입니다.`,
                `Only ${andJoin(noSecond.map(linkEn))}, back when a game cost 2,000 KRW, had no 2nd-prize winner at all.`, 'note')
            : pEn(`2등이 한 게임도 나오지 않은 회차: ${noSecond.map(link).join(', ')}.`,
                `Draws with no 2nd-prize winner at all: ${andJoin(noSecond.map(linkEn))}.`, 'note'),
    ];

    // 3등이 200만 원을 넘으면 지금 세법으로 전액 22% — 88회 이후로는 아직 없다. 늘 자료로 다시 따진다
    const over2m = s3.filter(p => p.a3 > 2e6);
    const taxBlock = [
        h2En('세금과 실수령액', 'Tax and take-home amount'),
        pEn(`2등은 ${T.min2.a2 > 2e6 ? '' : '대개 '}200만 원을 넘으므로 구입비 1,000원을 뺀 금액에 22%(소득세 20% + 지방소득세 2%)를 떼고 받습니다. 평균 ${wonAbout(T.mean2)}이면 세금이 약 ${wonAbout(tax2)}, 실수령액은 약 ${wonAbout(T.mean2 - tax2)}입니다.${T.max2.a2 <= 3e8 ? ` 88회 이후 가장 컸던 ${link(T.max2.round)}(${won(T.max2.a2)})도 3억 원이 안 돼, 3억 원 넘는 부분에 붙는 33%는 해당하지 않았습니다.` : ''}`,
            `2nd prize is ${T.min2.a2 > 2e6 ? 'always' : 'usually'} above 2m KRW, so 22% (20% income tax + 2% local tax) is taken from the prize minus the 1,000 KRW ticket. On the average of ${wonAboutEn(T.mean2)}, that is about ${wonAboutEn(tax2)} in tax and about ${wonAboutEn(T.mean2 - tax2)} to take home.${T.max2.a2 <= 3e8 ? ` Even the largest since draw 88, ${linkEn(T.max2.round)} (${wonAboutEn(T.max2.a2)}), stayed under 300m KRW, so the 33% rate never came into play.` : ''}`),
        over2m.length
            ? pEn(`3등은 대개 200만 원 이하라 세금이 없지만, 88회 이후 ${over2m.length}개 회차는 200만 원을 넘었습니다. 지금 세법이면 그런 회차는 전액에 22%가 붙습니다.`,
                `3rd prize is usually 2m KRW or less and tax-free, but in ${over2m.length} draw${over2m.length > 1 ? 's' : ''} since 88 it went over 2m KRW. Under today's rules the full amount would then be taxed at 22%.`)
            : pEn(`3등은 88회 이후 가장 컸던 ${link(T.max3.round)}도 ${wonExact(T.max3.a3)}이라 200만 원을 넘은 적이 없습니다. 2023년부터 200만 원 이하는 비과세라, 3등은 세금 없이 그대로 받습니다. 2022년까지는 5만 원만 넘어도 당첨금 전체에 22%를 매겨 3등도 세금을 냈습니다.`,
                `Since draw 88, even the largest 3rd prize, ${linkEn(T.max3.round)} at ${wonExactEn(T.max3.a3)}, stayed below 2m KRW. Prizes up to 2m KRW have been tax-free since 2023, so 3rd prize is paid in full. Until 2022 anything over 50,000 KRW was taxed at 22% on the whole amount, so 3rd prize was taxed too.`),
        pEn('금액을 넣어 직접 계산하려면 <a href="tax.html">실수령액 계산기</a>를 쓰세요.', 'To work out any amount yourself, use <a href="tax.html">the after-tax calculator</a>.'),
    ];

    const claim = [
        h2En('어디서 받을까', 'Where to claim'),
        pEn('2등과 3등은 NH농협은행 전국 지점(일부 출장소 제외)에서 받습니다. 당첨 복권과 신분증을 가져가면 되고, 지급 개시일부터 1년 안에 받아야 합니다. 기한이 지나면 당첨금은 복권기금으로 넘어갑니다. 1등은 농협은행 본점에서만, 4등과 5등은 복권 판매점에서도 받을 수 있습니다. 절차는 <a href="blog/how-to-claim-first-prize.html">1등에 당첨되면 실제로 어떻게 수령하나</a>에 정리했습니다.',
            '2nd and 3rd prizes are paid at any NH NongHyup Bank branch (except some small outlets). Bring the winning ticket and your ID, and claim within one year of the payout start date; after that the money goes to the Lottery Fund. 1st prize is paid only at the bank\'s head office, while 4th and 5th can also be collected at a lottery retailer. The steps are in <a href="blog/how-to-claim-first-prize.html">how a 1st prize is actually claimed</a>.'),
    ];

    // 평균 · 최고 · 최저는 88회(1게임 1,000원)부터라 제목 · 범위도 88회부터로 적는다(1~87회는 본문에 따로)
    const title = `로또 2등·3등 당첨금 통계 · 평균·최고·최저·실수령액 (88~${last}회)`;
    const desc = `로또 2등 당첨금은 1게임당 평균 ${wonAbout(T.mean2)}(세후 약 ${wonAbout(T.mean2 - tax2)}), 3등은 평균 ${wonAbout(T.mean3)}입니다(88~${last}회). 88회 이후 최고·최저 회차, 연도별 평균, 2등이 몰린 회차, 세금과 받는 곳까지 정리했습니다.`;
    return shell({
        file: TIER_FILE,
        crumbs: [['index.html#sec-stats', '로또 통계', null, 'Lotto statistics'], [null, '2등·3등 당첨금', null, '2nd & 3rd prizes']],
        title,
        h1: '로또 2등 · 3등 당첨금 통계', h1En: 'Lotto 2nd and 3rd Prize Statistics',
        desc,
        scope: en(`88~${last}회 기준(1~87회는 따로 적음) · 매주 추첨 후 자동 갱신 (마지막 갱신 ${UPDATED})`, `Draws 88–${last} (1–87 noted separately) · updated automatically after each draw (last update ${UPDATED})`),
        lead: en(`2등은 당첨번호 6개 중 5개와 보너스 번호를 맞힌 게임, 3등은 보너스 없이 5개를 맞힌 게임입니다. 1게임이 1,000원이 된 88회부터 ${last}회까지 1게임당 당첨금은 2등이 평균 <strong>${wonAbout(T.mean2)}</strong>, 3등이 평균 <strong>${wonAbout(T.mean3)}</strong>입니다.`,
            `Second prize goes to a game that matches five of the six winning numbers plus the bonus ball; third prize to one that matches five without the bonus. From draw 88, when a game started costing 1,000 KRW, to draw ${last}, 2nd prize paid <strong>${wonAboutEn(T.mean2)}</strong> per game on average and 3rd prize <strong>${wonAboutEn(T.mean3)}</strong>.`),
        ld: [{
            '@type': 'Dataset',
            name: title,
            description: desc,
            url: `${SITE}/${TIER_FILE}`,
            isAccessibleForFree: true,
            dateModified: UPDATED,
            temporalCoverage: `${byRound[all[0].round].date}/${byRound[last].date}`,
            creator: { '@type': 'Organization', name: 'lottodraw.kr', url: SITE + '/' },
            keywords: ['로또 2등 당첨금', '로또 3등 당첨금', '로또 2등 실수령액', '로또 3등 세금'],
        }],
        body: [].concat(glance, how, crowd, yearly, records, taxBlock, claim, [
            '<p><a class="btn" href="top-prize.html#top50-second" data-i18n-en="Top 50 second prizes">2등 당첨금 순위 TOP 50</a></p>',
            pEn('함께 보기: <a href="probability.html">로또 확률</a> · <a href="tax.html">실수령액 계산기</a> · <a href="statistics-prize.html">1등 당첨자 수</a> · <a href="draws.html">회차별 당첨번호</a>',
                'See also: <a href="probability.html">lotto odds</a> · <a href="tax.html">after-tax calculator</a> · <a href="statistics-prize.html">first-prize winners</a> · <a href="draws.html">all winning numbers</a>'),
            h2En('다른 로또 통계', 'Other statistics'),
            relatedLinks(TIER_FILE),
        ]),
    });
}

// 판매량 추정 그림 — 블로그 글 "로또 1등 판매점은 얼마 벌까"(content/blog/18-lotto-store-revenue.md)의 {{figure …}} 자리에 들어간다.
// 날짜를 박은 글이라 매주 다시 셈하지 않고 고정값(content/blog/data/store-sales.json)으로 그린다 — 만드는 법은 tools/store-sales.js 첫머리
const REVENUE_POST = fs.existsSync(path.join(ROOT, 'content', 'blog', '18-lotto-store-revenue.md')) ? 'lotto-store-revenue' : null;
function blogFigures() {
    const out = blogShots();
    let E;
    try { E = JSON.parse(read('content/blog/data/store-sales.json')); } catch (e) { return out; }
    return Object.assign(out, { 'store-sales-flow': salesFlow(E), 'store-sales-range': salesRangeChart(E), 'store-sales-bell': salesBellChart(E), 'store-sales-check': salesCheckChart(E) });
}
// 블로그 화면 사진(img/blog/*.jpg, 2026-11-09 — 글 19 "로땅 하는 법"). 사진은 tools/oneoff/shot-lottohex.mjs 로 찍었다(별명 · 칸은 예시). 2026-12-11 로땅 화면으로 다시 — 이 환경은 지도 타일이 막혀 일회용 Actions 워크플로(shot-lottohex.yml, 찍고 지움)로 찍었다.
// 파일이 없으면 그 그림은 빠진다(빌드가 경고하고 자리를 비운다)
const BLOG_SHOTS = {
    'lottohex-map': ['lottohex-map.jpg', '로땅 밤 지도 — 서울 종로 둘레 육각 블록을 참여자들이 나눠 가진 모습', 'LottoHex night map — hexagon blocks around Jongno, Seoul held by players',
        '로땅 화면(휴대폰). 블록마다 주인의 별명과 다녀온 판매점 수, 색 없는 블록은 회색지대입니다. 별명과 블록은 설명을 위한 예시입니다.', 'LottoHex on a phone. Each block shows its holder and the number of retailers visited; uncoloured blocks are the grey zone. Nicknames and blocks are examples.', 'is-phone'],
    'lottohex-card': ['lottohex-card.jpg', '판매점 카드 — 점령하기!를 누르고 위치로 확인된 모습(+10P)', 'Retailer card — a visit verified by location (+10 pts)',
        '판매점 50m 안에서 "점령하기!"를 누르면 위치로 확인하고 10P를 드립니다(화면 예시).', 'Tap "Capture!" within 50 m of the retailer: your location is checked and you earn 10 pts (example screen).', 'is-crop'],
    'lottohex-rank': ['lottohex-rank.jpg', 'Map 랭킹 — 차지한 블록 수와 다녀온 판매점 수', 'Map ranking — blocks held and retailers visited',
        'Map 랭킹은 차지한 블록 수 순서입니다. 분기가 끝나면 확정해 1~10위에 포인트를 드립니다(별명은 예시).', 'The Map ranking is ordered by blocks held. At the end of each quarter it is finalised and the top 10 earn points (nicknames are examples).', 'is-crop'],
};
function blogShots() {
    const out = {};
    for (const [name, [file, alt, , cap, capEn, cls]] of Object.entries(BLOG_SHOTS)) {   // 영문 alt 는 js/i18n-dict.js 의 blog.shot.<이름>
        const rel = 'img/blog/' + file, abs = path.join(ROOT, rel);
        if (!fs.existsSync(abs)) continue;
        const b = fs.readFileSync(abs);
        let w = 0, h = 0;   // JPEG 크기(SOF 표시)를 읽어 width · height 를 적는다 — 그림이 늦게 떠도 글이 밀리지 않게
        for (let i = 2; i < b.length - 8;) {
            if (b[i] !== 0xFF) { i++; continue; }
            const m = b[i + 1], len = b.readUInt16BE(i + 2);
            if (m >= 0xC0 && m <= 0xC3) { h = b.readUInt16BE(i + 5); w = b.readUInt16BE(i + 7); break; }
            i += 2 + len;
        }
        out[name] = `<figure class="blog-shot ${cls}"><img src="../${rel}?v=${fingerprint(rel)}"${w ? ` width="${w}" height="${h}"` : ''} loading="lazy" alt="${esc(alt)}" data-i18n-attr="alt:blog.shot.${name}">` +
            `<figcaption data-i18n-en="${esc(capEn)}">${esc(cap)}</figcaption></figure>`;
    }
    return out;
}

// 판매액(원) → 한국어 "264억" · "4.7억"(10억 아래는 소수 한 자리), 영어 "₩26 billion" · "₩0.47 billion"
const salesEok = v => { const x = v / 1e8; return x >= 10 ? fmt(Math.round(x)) : x.toFixed(1); };
const salesBil = v => { const x = v / 1e9; return x >= 10 ? fmt(Math.round(x)) : x >= 1 ? x.toFixed(1) : x.toFixed(2); };
const salesRange = (lo, hi) => en(`${salesEok(lo)}~${salesEok(hi)}억`, `₩${salesBil(lo)}–${salesBil(hi)} billion`);
const salesOne = v => en(`${salesEok(v)}억`, `₩${salesBil(v)} billion`);
const salesPct = v => (v * 100).toFixed(1) + '%';

// 판매량 추정 그림 세 개 — 휴대폰에서 글자가 줄지 않게 SVG 대신 HTML · CSS(css/site.css "판매량 추정 그림")로 그린다.
// 위치(left · width)는 여기서 % 로 계산해 style 에 넣는다. 값은 모두 바로 옆 표 · 문장에도 있다(그림은 돕기만 한다)
const ssPct = v => (Math.max(0, Math.min(1, v)) * 100).toFixed(2) + '%';
const ssEnd = (i, n) => (i === 0 ? ' is-first' : i === n - 1 ? ' is-last' : '');
const ssYears = E => (E.window.years % 1 ? f1(E.window.years) : String(E.window.years));

// ① 원리 흐름도 — 판매량 추정 1위 판매점을 예로 네 단계
function salesFlow(E) {
    const t = E.top[0];
    if (!t) return '';
    const naive = t.x * E.perHitYear;
    const per = (E.perHit / 1e8).toFixed(1);
    const step = (n, title, val, note, key) => `<li${key ? ' class="is-key"' : ''}><span class="ss-n">${n}</span><b>${title}</b><span class="ss-v">${val}</span><span class="ss-d">${note}</span></li>`;
    return [
        '<figure class="ss-figure">',
        '<ol class="ss-flow">',
        step(1, en('1 · 2등 세기', 'Count 1st + 2nd prizes'), en(`${t.x}번`, String(t.x)),
            en(`최근 ${ssYears(E)}년(${E.window.n}회), 같은 번호 여러 장은 줄여서`, `last ${ssYears(E)} years (${E.window.n} draws), repeat tickets trimmed`)),
        step(2, en('그대로 나누기', 'Divide straight through'), salesOne(naive),
            en(`${t.x}번 × ${per}억 ÷ ${ssYears(E)}년`, `${t.x} × ₩${(E.perHit / 1e9).toFixed(2)}B ÷ ${ssYears(E)} yrs`)),
        step(3, en('운의 몫 덜기', 'Take out the luck'), salesOne(t.mid),
            en('전국 판매점 분포에서 출발해 고친 중앙값', 'middle value, starting from the national distribution')),
        step(4, en('95% 범위', '95% range'), salesRange(t.lo, t.hi),
            en('실제 판매량이 여기 있을 가능성 95%', 'a 95% chance actual sales lie here'), true),
        '</ol>',
        `<figcaption class="dist-legend">${en(`예: 판매량 추정 1위 판매점 (최근 ${ssYears(E)}년 1 · 2등 ${t.x}번)`, `Example: the #1 retailer by estimated sales (${t.x} 1st and 2nd prizes in ${ssYears(E)} years)`)}</figcaption>`,
        '</figure>',
    ].join('\n');
}

// ② 범위 그림 — 1 · 2등 수별 95% 범위(막대) · 가운데 값(점) · 그대로 나눈 값(빈 점), 바탕은 전국 판매점 분포. 가로는 로그 눈금.
// 같은 내용을 분포 곡선으로 그린 종 모양 그림(salesBellChart)은 글에서 바로 아래 따로 놓인다 — 막대는 그 곡선의 가운데 95% 다.
// (2026-11-05 전에는 "막대로 보기 | 종 모양으로 보기" 단추로 바꿔 봤는데, 사람들이 단추를 잘 안 눌러 두 그림을 위아래로 나눴다)
function salesRows(E) {
    const t = E.top[0];
    const rows = E.rows.map(r => Object.assign({ label: en(`${r.x}번`, String(r.x)), short: en(`${r.x}번`, String(r.x)) }, r));
    if (t && t.x > E.rows[E.rows.length - 1].x) rows.push(Object.assign({}, t, { label: en(`${t.x}번 · 1위`, `${t.x} (#1)`), short: en(`${t.x}번`, String(t.x)) }));
    return rows;
}
function salesRangeChart(E) {
    const rows = salesRows(E);
    const { P, ticks, tickText } = logAxis([E.p10, ...rows.map(r => r.lo)], [E.p90, ...rows.map(r => r.hi)]);
    const row = r => {
        const tipKo = `${salesEok(r.lo)}~${salesEok(r.hi)}억 · 가운데 ${salesEok(r.mid)}억`;
        const tipEn = `₩${salesBil(r.lo)}–${salesBil(r.hi)}B · middle ₩${salesBil(r.mid)}B`;
        // 값 상자는 막대 반대쪽 끝에 붙인다 — 휴대폰에서도 그림 칸 밖으로 나가지 않는다
        const tipAt = (P(r.lo) + P(r.hi)) / 2 < 0.5 ? 'right:0' : 'left:0';
        return `<div class="ss-row" tabindex="0"><span class="ss-lab">${r.label}</span><span class="ss-track">`
            + `<i class="ss-bar" style="left:${ssPct(P(r.lo))};width:${ssPct(P(r.hi) - P(r.lo))}"></i>`
            + (r.x ? `<i class="ss-naive" style="left:${ssPct(P(r.x * E.perHitYear))}"></i>` : '')
            + `<i class="ss-mid" style="left:${ssPct(P(r.mid))}"></i>`
            + `<span class="ss-tip" style="${tipAt}">${en(tipKo, tipEn)}</span></span></div>`;
    };
    const head = (cls, pos, text, lab) => `<div class="ss-row ss-head"><span class="ss-lab">${lab || ''}</span><span class="ss-track"><span class="${cls}" style="left:${ssPct(pos)}">${text}</span></span></div>`;
    return [
        '<figure class="ss-figure ss-range">',
        '<div class="ss-plot">',
        head('ss-head-lab', (P(E.p10) + P(E.p90)) / 2, en(`전국 판매점 80% (${salesEok(E.p10)}~${salesEok(E.p90)}억)`, `80% of retailers (₩${salesBil(E.p10)}–${salesBil(E.p90)}B)`)),
        head('ss-head-lab ss-head-avg', P(E.avg), en(`전국 평균 ${salesEok(E.avg)}억`, `national average ₩${salesBil(E.avg)}B`), en(`3년 1 · 2등`, `3-yr prizes`)),
        '<div class="ss-rows">',
        '<div class="ss-bg" aria-hidden="true">'
            + ticks.map(v => `<i class="ss-grid${String(v)[0] !== '1' ? ' ss-minor' : ''}" style="left:${ssPct(P(v))}"></i>`).join('')
            + `<i class="ss-band" style="left:${ssPct(P(E.p10))};width:${ssPct(P(E.p90) - P(E.p10))}"></i>`
            + `<i class="ss-avg" style="left:${ssPct(P(E.avg))}"></i></div>`,
        rows.map(row).join('\n'),
        '</div>',
        `<div class="ss-row ss-axis"><span></span><span class="ss-track">`
            + ticks.map((v, i) => `<span class="ss-tick${String(v)[0] !== '1' ? ' ss-minor' : ''}${ssEnd(i, ticks.length)}" style="left:${ssPct(P(v))}">${tickText(v)}</span>`).join('') + '</span></div>',
        `<div class="ss-row ss-axis-title"><span></span><span>${en('추정 연 판매액 (로그 눈금 — 한 칸마다 몇 배씩)', 'Estimated annual sales (log scale — each step multiplies)')}</span></div>`,
        '</div>',
        '<figcaption>',
        '<div class="dist-legend">',
        `<span><i class="key-ss-bar"></i>${en('95% 범위', '95% range')}</span>`,
        `<span><i class="key-ss-mid"></i>${en('중앙값', 'median')}</span>`,
        `<span><i class="key-ss-naive"></i>${en('그대로 나눈 값', 'straight division')}</span>`,
        `<span><i class="key-ss-band"></i>${en('전국 판매점 80% (하위 · 상위 10% 뺌)', '80% of retailers (bottom and top 10% left out)')}</span>`,
        `<span><i class="key-ss-avg"></i>${en('전국 평균', 'national average')}</span>`,
        '</div>',
        `<p class="ss-note">${en(`1 · 2등이 적을수록 막대가 바탕 띠(판매점 대부분)를 거의 다 덮어 정보가 적고, 많을수록 짧아지며 오른쪽으로 갑니다. 줄을 짚으면 값이 나옵니다.`,
            `With few prizes the bar covers almost the whole shaded band (most retailers) and says little; with more it shortens and moves right. Hover or tap a row for its values.`)}</p>`,
        '</figcaption>',
        '</figure>',
    ].join('\n');
}

// ②-2 종 모양 그림 — ②와 같은 줄을 분포 곡선으로 겹쳐 그린다(salesDensity). 전국 분포(prior)가 없으면 그리지 않는다
function salesBellChart(E) {
    if (!(E.prior && E.prior.sd)) return '';
    const dens = salesDensity(E, salesRows(E));
    return [
        '<figure class="ss-figure ss-bell">',
        dens.radios,
        dens.html,
        '<figcaption>',
        ['<div class="dist-legend">',
            `<span><i class="key-ss-curve"></i>${en('1 · 2등 수별 판매액 분포', 'sales distribution by prize count')}</span>`,
            `<span><i class="key-ss-prior"></i>${en('전국 판매점 분포', 'all retailers')}</span>`,
            `<span><i class="key-ss-95"></i>${en('95% 범위 (곡선을 고르면)', '95% range (pick a curve)')}</span>`,
            `<span><i class="key-ss-line"></i>${en('중앙값 (곡선을 고르면)', 'median (pick a curve)')}</span>`,
            '</div>'].join(''),
        `<p class="ss-note">${en(`모든 곡선이 같은 바닥(0%)에서 시작해 양 끝이 0으로 내려옵니다. 곡선마다 넓이(모두 더한 확률)는 같아서, 1 · 2등이 많아 판매액을 좁게 알수록 꼭대기가 높아집니다.`,
            `Every curve starts from the same floor (0%) and falls back to 0 at both ends. Each curve has the same area (total probability), so the more prizes and the more narrowly sales are known, the higher the peak.`)}</p>`,
        '</figcaption>',
        '</figure>',
    ].join('\n');
}

// 로그 눈금 가로축: 값들을 덮는 1 · 2 · 5 눈금과 0~1 위치 함수
function logAxis(lows, highs) {
    const nice = [];
    for (let e = 5; e <= 13; e++) for (const m of [1, 2, 5]) nice.push(m * 10 ** e);
    const lo = nice.filter(v => v <= Math.min(...lows) / 1.1).pop(), hi = nice.find(v => v >= Math.max(...highs) * 1.1);
    const P = v => (Math.log(v) - Math.log(lo)) / (Math.log(hi) - Math.log(lo));
    const ticks = nice.filter(v => v >= lo && v <= hi);
    const tickText = v => en(`${+(v / 1e8).toPrecision(3)}억`, `₩${+(v / 1e9).toPrecision(3)}B`);
    return { lo, hi, P, ticks, tickText };
}

// 종 모양(분포) 그림 — 줄마다의 사후 분포를 한 판에 겹쳐 그린다. 모든 곡선이 같은 바닥(0)에서 시작해 양 끝이 0으로 내려온다.
//   가로 = 추정 연 판매액(로그 눈금, 꼬리가 0이 되는 데까지)
//   세로 = 판매액이 그 값 ±10% 안에 있을 확률(%) — 꼭대기 57%면 "그 값 ±10% 안일 확률 57%"로 그대로 읽는다
// 위 단추(전체 · 전국 판매점 · 0번 … 1위)로 곡선 하나를 고르면 그 곡선만 진하게, 95% 범위(진한 면)와 가운데 값(세로선)이 나온다.
// 고르기도 라디오 + CSS 라서, 곡선 번호마다의 규칙은 여기서 <style> 로 만든다(곡선 수가 자료에 따라 정해진다)
function salesDensity(E, rows) {
    const SS = require('./store-sales.js');
    const fine = x => SS.fineCurve(E.prior.mu, E.prior.sd, x);
    const lg = fine(null).lg.map(l => l + Math.log(E.perHitYear));   // 격자의 ln(연 판매액)
    const step = lg[1] - lg[0];
    const BAND = Math.log(1.1);
    // 격자 무게 → "그 값 ±10% 안" 확률. 격자 칸 하나가 [lg − step/2, lg + step/2] 의 무게를 가진다고 보고 누적을 잇는다
    const probOf = w => {
        const cum = [0];
        w.forEach(v => cum.push(cum[cum.length - 1] + v));
        const cdf = l => {
            const t = (l - lg[0]) / step + 0.5;
            if (t <= 0) return 0;
            if (t >= w.length) return 1;
            const k = Math.floor(t);
            return cum[k] + (t - k) * w[k];
        };
        return lg.map(l => cdf(l + BAND) - cdf(l - BAND));
    };
    const curves = [{ prior: true, label: en('전국 판매점', 'All retailers'), short: en('전국', 'All'), y: probOf(fine(null).w) }]
        .concat(rows.map(r => Object.assign({}, r, { y: probOf(fine(r.x).w) })));
    // 가로 범위: 어느 곡선이든 0.05% 넘는 곳을 모두 덮는다(꼬리가 0까지 내려오게)
    const on = lg.map((_, k) => curves.some(c => c.y[k] >= 5e-4));
    const k0 = on.indexOf(true), k1 = on.lastIndexOf(true);
    const ax = logAxis([Math.exp(lg[k0])], [Math.exp(lg[k1])]);
    const peak = Math.max(...curves.map(c => Math.max(...c.y)));
    const top = Math.ceil(peak * 10) / 10;                          // 세로 끝: 10% 단위로 올림
    const yStep = top > 0.4 ? 0.2 : 0.1;
    const X = l => (ax.P(Math.exp(l)) * 1000).toFixed(1), Y = y => Math.round(1000 - y / top * 1000);   // 0~1000 칸 — 가로는 가파른 비탈이 계단지지 않게 소수 한 자리
    const inAxis = k => lg[k] >= Math.log(ax.lo) && lg[k] <= Math.log(ax.hi);
    const yAt = (c, l) => {
        const t = (l - lg[0]) / step, k = Math.max(0, Math.min(lg.length - 2, Math.floor(t)));
        return c.y[k] + (t - k) * (c.y[k + 1] - c.y[k]);
    };
    const every = Math.max(1, Math.round(0.02 / step));
    const pathOf = (c, l0, l1) => {
        const ks = lg.map((_, k) => k).filter(k => inAxis(k) && lg[k] > l0 && lg[k] < l1 && k % every === 0);
        const pts = [[l0, yAt(c, l0)]].concat(ks.map(k => [lg[k], c.y[k]]), [[l1, yAt(c, l1)]]);
        const xy = pts.map(p => `${X(p[0])},${Y(p[1])}`).join('L');
        return { line: 'M' + xy, area: `M${X(l0)},1000L${xy}L${X(l1)},1000Z` };
    };
    // 곡선이 사는 곳: 확률 0.05% 넘는 데서 한 칸씩 더 — 양 끝이 0에 닿고, 그 밖은 바닥을 따라 그리지 않는다
    const span = c => {
        const ks = lg.map((_, k) => k).filter(k => inAxis(k) && c.y[k] >= 5e-4);
        return [lg[Math.max(0, ks[0] - every)], lg[Math.min(lg.length - 1, ks[ks.length - 1] + every)]];
    };
    const pct = v => (v * 100 < 1 ? (v * 100).toFixed(1) : Math.round(v * 100)) + '%';
    // 꼭대기 이름표: 가까운 이름표끼리는 휴대폰에서 하나만(가로 9% 안 · 세로 8% 안이면 겹친다고 본다)
    const peaks = curves.map(c => { const k = c.y.indexOf(Math.max(...c.y)); return { x: +X(lg[k]) / 1000, y: c.y[k] / top, v: Math.exp(lg[k]), p: c.y[k] }; });
    const keep = [];
    peaks.forEach((p, i) => { if (!keep.some(j => Math.abs(peaks[j].x - p.x) < 0.09 && Math.abs(peaks[j].y - p.y) < 0.08)) keep.push(i); });

    const svg = curves.map((c, i) => {
        const f = pathOf(c, ...span(c));
        let g = `<g class="ss-cv ss-cv-${i}${c.prior ? ' is-prior' : ''}"><path class="ss-cv-area" d="${f.area}"/>`;
        if (!c.prior) {
            g += `<path class="ss-cv-95" d="${pathOf(c, Math.log(c.lo), Math.log(c.hi)).area}"/>`;
            g += `<line class="ss-cv-mid" x1="${X(Math.log(c.mid))}" x2="${X(Math.log(c.mid))}" y1="1000" y2="${Y(yAt(c, Math.log(c.mid)))}"/>`;
        }
        return g + `<path class="ss-cv-line" d="${f.line}"/></g>`;
    }).join('');
    const labels = curves.map((c, i) => `<span class="ss-peak ss-peak-${i}${keep.includes(i) ? '' : ' ss-peak-pc'}" style="left:${ssPct(peaks[i].x)};bottom:${ssPct(peaks[i].y)}">${c.short}</span>`).join('');
    const info = (i, ko, enT) => `<p class="ss-info ss-info-${i}">${en(ko, enT)}</p>`;
    const infos = [info('all', `곡선 하나가 "최근 3년 1 · 2등이 그만큼 나온 판매점"의 연 판매액 분포입니다. 위에서 하나를 고르면 그 곡선의 95% 범위와 가운데 값이 보입니다.`,
        `Each curve is the annual-sales distribution of a retailer with that many 1st and 2nd prizes in three years. Pick one above to see its 95% range and middle value.`)]
        .concat(curves.map((c, i) => c.prior
            ? info(i, `전국 판매점 ${fmt(E.shops)}곳 전체의 분포 — 가운데 ${salesEok(E.median)}억, 80%가 ${salesEok(E.p10)}~${salesEok(E.p90)}억. 꼭대기: 연 ${salesEok(peaks[i].v)}억 ±10% 안일 확률 ${pct(peaks[i].p)}.`,
                `All ${fmt(E.shops)} retailers — middle ₩${salesBil(E.median)}B, 80% between ₩${salesBil(E.p10)}B and ₩${salesBil(E.p90)}B. Peak: ${pct(peaks[i].p)} chance of ₩${salesBil(peaks[i].v)}B ±10% a year.`)
            : info(i, `1 · 2등 ${c.x}번: 95% 범위 ${salesEok(c.lo)}~${salesEok(c.hi)}억 · 가운데 ${salesEok(c.mid)}억. 꼭대기: 연 ${salesEok(peaks[i].v)}억 ±10% 안일 확률 ${pct(peaks[i].p)}.`,
                `${c.x} prizes: 95% range ₩${salesBil(c.lo)}–${salesBil(c.hi)}B · middle ₩${salesBil(c.mid)}B. Peak: ${pct(peaks[i].p)} chance of ₩${salesBil(peaks[i].v)}B ±10% a year.`)));
    const ids = ['all'].concat(curves.map((_, i) => String(i)));
    const radios = ids.map(id => `<input type="radio" name="ss-curve" id="ss-c-${id}" class="ss-v"${id === 'all' ? ' checked' : ''}>`).join('');
    const sel = id => `#ss-c-${id}:checked ~ .ss-dens`;
    const style = ids.map(id => `${sel(id)} label[for="ss-c-${id}"]{background:var(--brand-bg,var(--brand));border-color:var(--brand-bg,var(--brand));color:#fff}`
        + `#ss-c-${id}:focus-visible ~ .ss-dens label[for="ss-c-${id}"]{outline:2px solid var(--brand);outline-offset:1px}`
        + `${sel(id)} .ss-info-${id}{display:block}`
        + (id === 'all' ? '' : `${sel(id)} .ss-cv:not(.ss-cv-${id}),${sel(id)} .ss-peak:not(.ss-peak-${id}){opacity:.15}`
            + `${sel(id)} .ss-cv-${id} .ss-cv-95,${sel(id)} .ss-cv-${id} .ss-cv-mid{display:inline}${sel(id)} .ss-peak-${id}{display:block;font-weight:bold}`)).join('\n');
    const yTicks = [];
    for (let v = 0; v <= top + 1e-9; v += yStep) yTicks.push(v);
    const html = [
        `<style>\n${style}\n</style>`,
        '<div class="ss-dens">',
        `<div class="ss-chips">` + [`<label for="ss-c-all">${en('전체', 'All curves')}</label>`].concat(curves.map((c, i) => `<label for="ss-c-${i}">${c.prior ? c.label : c.short}</label>`)).join('') + '</div>',
        `<div class="ss-dens-ytitle">${en('세로: 판매액이 그 값 ±10% 안에 있을 확률', 'Vertical: chance that sales lie within ±10% of that amount')}</div>`,
        '<div class="ss-dens-plot">',
        yTicks.map(v => `<i class="ss-ygrid" style="bottom:${ssPct(v / top)}"></i><span class="ss-ytick" style="bottom:${ssPct(v / top)}">${Math.round(v * 100)}%</span>`).join(''),
        ax.ticks.map(v => `<i class="ss-xgrid${String(v)[0] !== '1' ? ' ss-minor' : ''}" style="left:${ssPct(ax.P(v))}"></i>`).join(''),
        `<svg class="ss-dens-svg" viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden="true" focusable="false">${svg}</svg>`,
        labels,
        '</div>',
        '<div class="ss-dens-x">' + ax.ticks.map((v, i) => `<span class="ss-tick${String(v)[0] !== '1' ? ' ss-minor' : ''}${ssEnd(i, ax.ticks.length)}" style="left:${ssPct(ax.P(v))}">${ax.tickText(v)}</span>`).join('') + '</div>',
        `<div class="ss-dens-xtitle">${en('가로: 추정 연 판매액 (로그 눈금 — 한 칸마다 몇 배씩)', 'Horizontal: estimated annual sales (log scale — each step multiplies)')}</div>`,
        infos.join(''),
        '</div>',
    ].join('\n');
    return { html, radios };
}

// ③ 검증 그림 — 홀 · 짝 회차 나누기, 범위가 맞힌 비율, 평균 회귀(그대로 옮긴 예상 · 이 방식 · 실제)
function salesCheckChart(E) {
    const c = E.check, w = E.window;
    const cells = Array.from({ length: 24 }, (_, i) => `<i class="${(w.first + i) % 2 ? 'is-odd' : 'is-even'}"></i>`).join('');
    const meter = (lv, got) => `<div class="ss-row ss-meter"><span class="ss-lab">${en(`${Math.round(lv * 100)}% 범위`, `${Math.round(lv * 100)}% range`)}</span><span class="ss-track">`
        + `<i class="ss-fill" style="width:${ssPct(got)}"></i><i class="ss-target" style="left:${ssPct(lv)}"></i>`
        + `<span class="ss-target-lab" style="left:${ssPct(lv)}">${en(`목표 ${Math.round(lv * 100)}%`, `target ${Math.round(lv * 100)}%`)}</span>`
        + `<span class="ss-fill-lab">${en(`${salesPct(got)} 맞힘`, `${salesPct(got)} right`)}</span></span></div>`;
    const reg = c.reg;
    let regBlock = '';
    if (reg) {
        const max = Math.ceil(Math.max(reg.naive, reg.actual, reg.model) * 1.15 / 5) * 5;
        const P = v => v / max;
        const dot = (cls, label, v) => `<div class="ss-row ss-dotrow"><span class="ss-lab">${label}</span><span class="ss-track">`
            + `<i class="${cls}" style="left:${ssPct(P(v))}"></i><span class="ss-dot-lab" style="left:${ssPct(P(v))}">${en(`${f1(v)}번`, f1(v))}</span></span></div>`;
        regBlock = [
            `<div class="ss-sub ss-q">${en(`홀수 회차에 1 · 2등이 10번 이상 나온 ${reg.n}곳 — 짝수 회차에는 평균 몇 번?`, `The ${reg.n} retailers with 10+ in the odd draws — how many on average in the even draws?`)}</div>`,
            '<div class="ss-rows ss-dots">',
            `<div class="ss-bg" aria-hidden="true"><i class="ss-actual" style="left:${ssPct(P(reg.actual))}"></i></div>`,
            dot('ss-naive', en('그대로 옮기면', 'Carried over'), reg.naive),
            dot('ss-mid', en('이 방식', 'This method'), reg.model),
            dot('ss-act', en('실제', 'Actual'), reg.actual),
            '</div>',
            `<div class="ss-row ss-axis"><span></span><span class="ss-track">`
                + Array.from({ length: max / 5 + 1 }, (_, i) => `<span class="ss-tick${ssEnd(i, max / 5 + 1)}" style="left:${ssPct(i * 5 / max)}">${i * 5}</span>`).join('') + '</span></div>',
        ].join('\n');
    }
    return [
        '<figure class="ss-figure ss-check">',
        `<div class="ss-sub">${en(`① 같은 ${ssYears(E)}년(${w.first}~${w.last}회)을 회차 번호로 번갈아 나눕니다`, `① Split the same ${ssYears(E)} years (draws ${w.first}–${w.last}) by alternating draw number`)}</div>`,
        `<div class="ss-cells" aria-hidden="true">${cells}<span>…</span></div>`,
        `<div class="dist-legend"><span><i class="key-ss-odd"></i>${en('홀수 회차 — 범위를 만든다', 'odd draws — build the ranges')}</span><span><i class="key-ss-even"></i>${en('짝수 회차 — 맞혔는지 채점한다', 'even draws — score the ranges')}</span></div>`,
        `<div class="ss-sub">${en(`② 판매점 ${fmt(c.n)}곳 가운데 범위가 맞힌 비율`, `② Share of ${fmt(c.n)} retailers the ranges got right`)}</div>`,
        '<div class="ss-plot ss-meters">',
        meter(0.95, c.all[0.95]),
        meter(0.8, c.all[0.8]),
        '</div>',
        reg ? `<div class="ss-sub">${en('③ 운의 몫을 덜어야 하는 까닭', '③ Why the luck has to come out')}</div>` : '',
        reg ? `<div class="ss-plot ss-reg">${regBlock}</div>` : '',
        '</figure>',
    ].join('\n');
}

/* ───── 1등 판매점 통계 (stores-data.json — tools/update-stores.js 가 받는다) ─────
 * 핵심 메시지: 1등이 자주 나온 곳은 많이 팔린 곳일 가능성이 크다. 판매점별 판매량은 공개되지 않으므로,
 * 같은 판매점의 2등 횟수를 판매량의 대리 지표로 쓴다 — 2등(5개 + 보너스)은 한 게임에 6/8,145,060 으로 1등보다
 * 6배 잘 나오고, 판매 게임 수에 비례해 쌓인다. "명당 추천"처럼 읽히는 말은 쓰지 않는다(문구 규칙).
 * 통계 12가지(STATS)에는 넣지 않는다 — 2·3등 페이지처럼 홈 목록 끝 · 확률 · 1등 당첨자 수 · 블로그에서 잇는다.
 */
function storesPage() {
    const S = STORES;
    const { first, last } = S;
    const nR = S.rounds.length;
    const ratio = S.g2 / S.g1;
    const top1 = S.top[0];
    const where = x => (x.sido === '인터넷' ? en('인터넷', 'Online') : esc([x.sido, x.gu].filter(Boolean).join(' ')) || '—');
    // 판매점 이름은 그 판매점 쪽으로(2026-12-12 사장님 — "각 판매점 링크")
    const shopName = x => (x.id && SHOP_PAGES ? `<a href="${shopFile(x.id)}">${esc(x.name)}</a>` : esc(x.name)) + (x.closed ? ` <span class="muted" data-i18n-en="(closed)">(폐점)</span>` : '');
    const howText = x => [x.A ? `자동 ${x.A}` : '', x.M ? `수동 ${x.M}` : '', x.S ? `반자동 ${x.S}` : ''].filter(Boolean).join(' · ');
    const howEn = x => [x.A ? `auto ${x.A}` : '', x.M ? `manual ${x.M}` : '', x.S ? `semi-auto ${x.S}` : ''].filter(Boolean).join(' · ');
    const once = S.with1.filter(x => x.n1 === 1).length;
    const g = S.groups;
    const lowG = g[0], highG = g[g.length - 1];
    const rises = g.every((x, i) => i === 0 || x.avg2 >= g[i - 1].avg2);
    const big2no1 = S.no1.filter(x => x.n2 >= 10).length;

    const glance = [
        h2En('한눈에 보기', 'At a glance'),
        table([['항목', 'Measure'], ['값', 'Value']], [
            [en('집계 회차', 'Draws covered'), en(`${first}~${last}회 (${fmt(nR)}회)`, `${first}–${last} (${fmt(nR)} draws)`)],
            [en('1등 당첨 게임', '1st-prize games'), en(`${fmt(S.g1)}게임`, `${fmt(S.g1)}`)],
            [en('1등이 한 번이라도 나온 판매점', 'Retailers with at least one 1st prize'), en(`${fmt(S.with1.length)}곳`, `${fmt(S.with1.length)}`)],
            [en('그중 딱 한 번 나온 곳', '…of which exactly once'), en(`${fmt(once)}곳 (${pct(once, S.with1.length)})`, `${fmt(once)} (${pct(once, S.with1.length)})`)],
            [en('2등 당첨 게임', '2nd-prize games'), en(`${fmt(S.g2)}게임 (1등의 ${f1(ratio)}배)`, `${fmt(S.g2)} (${f1(ratio)}× the 1st-prize games)`)],
            [en('1등이 가장 많이 나온 곳', 'Most 1st prizes'), en(`${esc(top1.name)} · ${top1.n1}회`, `${esc(top1.name)} · ${top1.n1}`)],
        ], 'tier-stat'),
        pEn(`동행복권은 ${first}회(${draws.find(x => x.round === first).date.slice(0, 7).replace('-', '년 ')}월)부터 회차마다 1등 · 2등이 나온 판매점을 공개합니다. 그 앞 회차는 판매점 자료가 없어 셈에서 빠집니다. 1등은 게임 단위로 세므로, 한 판매점에서 같은 회차에 1등이 여러 게임 나오면 그 수만큼 셉니다.`,
            `Donghaeng Lottery has published the retailers behind every 1st and 2nd prize since draw ${first}; earlier draws have no retailer data and are left out. Each winning game counts once, so a retailer that sold several 1st-prize games in one draw is counted that many times.`, 'note'),
    ];

    const message = [
        h2En('1등이 자주 나온 곳은 많이 팔린 곳일 가능성이 큽니다', 'Retailers with many 1st prizes most likely just sell a lot'),
        pEn(`어느 판매점에서 사든 한 게임이 1등이 될 확률은 8,145,060분의 1입니다. 판매점 단말기는 번호를 기록할 뿐 추첨에 영향을 주지 못합니다. 그러니 한 판매점의 1등 횟수는 <strong>그곳에서 팔린 게임 수</strong>를 따라갑니다. 문제는 판매점별 판매량이 공개되지 않는다는 점입니다.`,
            `Wherever you buy, a game has a 1 in 8,145,060 chance of winning 1st prize. The retailer's terminal only records numbers; it has no part in the draw. So the number of 1st prizes a retailer produces tracks <strong>how many games it sold</strong>. The catch is that sales per retailer are not published.`),
        pEn(`그래서 공개된 다른 숫자, <strong>같은 판매점의 2등 횟수</strong>로 판매량을 가늠합니다. 2등(5개 + 보너스)은 한 게임에 6/8,145,060으로 1등보다 6배 잘 나오고, 역시 팔린 게임 수에 비례해 쌓입니다. 실제로 이 기간 2등은 1등의 ${f1(ratio)}배 나왔습니다. 1등이 많이 나온 곳이 정말 "운이 좋은 곳"이라면 2등은 다른 곳과 비슷해야 하고, 많이 팔린 곳이라면 2등도 1등만큼 많아야 합니다.`,
            `So we gauge sales with another published number: <strong>the same retailer's 2nd-prize count</strong>. A 2nd prize (five numbers plus the bonus) is six times as likely per game as a 1st prize (6 in 8,145,060) and also piles up in proportion to games sold. Over this period there were ${f1(ratio)} times as many 2nd prizes as 1st. If retailers with many 1st prizes were simply "lucky places", their 2nd-prize counts should look like everyone else's; if they just sell a lot, their 2nd prizes should be just as plentiful.`),
        table([['1등 횟수', '1st prizes'], ['판매점 수', 'Retailers'], ['판매점당 평균 1등', 'Avg 1st per retailer'], ['판매점당 평균 2등', 'Avg 2nd per retailer']],
            g.map(x => [en(x.ko, x.en), fmt(x.shops), f1(x.avg1), `<strong>${f1(x.avg2)}</strong>`]), 'tier-stat'),
        pEn(rises
            ? `1등이 많이 나온 판매점일수록 2등도 많이 나왔습니다. 1등이 한 번 나온 곳은 2등이 평균 ${f1(lowG.avg2)}번, ${highG.ko} 나온 곳은 평균 ${f1(highG.avg2)}번입니다. 1등과 2등은 서로 다른 게임에서 따로 나오는데도 같이 늘어난다는 것은, 둘 다 같은 원인 — <strong>많이 팔림</strong> — 을 따라간다는 뜻으로 읽는 것이 가장 자연스럽습니다.`
            : `1등 횟수 묶음별 2등 평균은 위와 같습니다. 1등과 2등은 서로 다른 게임에서 따로 나오므로, 두 숫자가 함께 움직이는 정도가 판매량의 차이를 보여 줍니다.`,
            rises
                ? `The more 1st prizes a retailer produced, the more 2nd prizes it produced too: ${f1(lowG.avg2)} on average where 1st prize came once, ${f1(highG.avg2)} where it came ${highG.en} times. 1st and 2nd prizes come from different games, so the fact that they rise together is most naturally read as both following one cause — <strong>high sales</strong>.`
                : `The table shows the average number of 2nd prizes by 1st-prize count. 1st and 2nd prizes come from different games, so how far the two move together reflects differences in sales.`),
        pEn(`반대로 2등이 10번 넘게 나왔는데 1등은 한 번도 없는 판매점도 ${fmt(big2no1)}곳 있습니다. 많이 팔아도 1등은 운에 따라 0번일 수 있습니다. "1등 ○회 배출" 현수막은 1등이 나온 곳만 보여 주고, 같은 만큼 팔고도 1등이 없는 곳은 보여 주지 않습니다(생존자 편향).`,
            `On the other hand, ${fmt(big2no1)} retailers have had more than ten 2nd prizes but never a 1st. Even with high sales, 1st prize can come zero times by chance. A "1st prize ○ times" banner shows only the places where it happened, not those that sold as much and got none (survivorship bias).`),
        S.net ? pEn(`1등이 가장 많이 나온 "판매점"은 동행복권 인터넷 판매입니다(${S.netFirst}회부터, 1등 ${S.net.n1}게임 · 2등 ${fmt(S.net.n2)}게임). 전국에서 한 창구로 가장 많이 팔리니 1등도 가장 많이 나옵니다. 판매량이 1등 횟수를 정한다는 것을 가장 뚜렷하게 보여 주는 예입니다.`,
            `The "retailer" with the most 1st prizes is Donghaeng Lottery's own online sales (from draw ${S.netFirst}: ${S.net.n1} 1st-prize and ${fmt(S.net.n2)} 2nd-prize games). It is the single outlet that sells the most nationwide, so it produces the most 1st prizes — the clearest example of sales deciding the count.`) : '',
        pEn(`판매량이 공개되지 않으므로 이 페이지는 "어디가 효율이 좋은가"를 가리지 않습니다. 2등 횟수도 운이 섞인 숫자라 판매량을 그대로 재지는 못합니다. 어느 판매점에서 사도 당첨 확률은 같습니다.`
            + (REVENUE_POST ? ` 1 · 2등 수로 판매점별 판매액과 수수료를 오차범위와 함께 거꾸로 셈해 본 글: <a href="blog/${REVENUE_POST}.html">로또 1등 판매점은 얼마 벌까?</a>` : ''),
            `Because sales are not published, this page does not rank retailers by "efficiency". 2nd-prize counts are themselves partly luck and only approximate sales. Your odds are the same wherever you buy.`
            + (REVENUE_POST ? ` For each retailer's sales and commission worked backwards from 1st and 2nd prizes, with margins of error, see <a href="blog/${REVENUE_POST}.html">how much does a lucky lotto store earn?</a>` : ''), 'note'),
    ];

    const TOPN = 30;
    const topTable = [
        h2En(`1등 많이 나온 판매점 ${TOPN}곳`, `Top ${TOPN} retailers by 1st prizes`),
        table([['순위', 'Rank'], ['판매점', 'Retailer'], ['1등', '1st'], ['2등', '2nd'], ['지역', 'Area'], ['1등 방식', '1st by method']],
            S.top.slice(0, TOPN).map((x, i) => [rank(i + 1), shopName(x), `<strong>${x.n1}</strong>`, fmt(x.n2), where(x),
                `<span data-i18n-en="${esc(howEn(x))}">${howText(x)}</span>`]), 'tier-stat store-top'),
        pEn(`1등 횟수가 같으면 2등이 많은 곳을 위에 두었습니다. 지역은 지금(폐점했으면 마지막) 주소의 시도 · 시군구입니다. 순위는 지난 기록일 뿐, 앞으로 1등이 나올 곳을 뜻하지 않습니다.`,
            `Ties are broken by 2nd prizes. The area is the province and city of the current (or, if closed, last) address. The ranking is a record of the past and says nothing about where the next 1st prize will come from.`, 'note'),
    ];

    const sidoRows = [...S.sido.entries()].sort((a, b) => b[1].w1 - a[1].w1);
    const region = [
        h2En('지역별 1등 · 2등', '1st and 2nd prizes by area'),
        pEn(`지역마다 1등 비율과 2등 비율을 나란히 놓았습니다. 두 비율이 비슷하면, 1등이 많은 지역은 그만큼 많이 팔린 지역이라는 뜻입니다.`,
            `Each area's share of 1st prizes sits next to its share of 2nd prizes. Where the two shares are close, an area with many 1st prizes is simply one that sells more.`),
        pEn(`지역 이름을 누르면 그 시도의 1등 판매점 순위 · 시군구별 기록 · 최근 1등 판매점을 볼 수 있습니다.`,
            `Click an area for its own retailer rankings, city and district counts and latest 1st-prize retailers.`, 'note'),
        table([['지역', 'Area'], ['1등', '1st'], ['1등 비율', '1st share'], ['2등', '2nd'], ['2등 비율', '2nd share']],
            sidoRows.map(([k, v]) => [k === '인터넷' ? en('인터넷', 'Online') : k === '기타' ? en('주소 없음', 'No address') : SIDO_BY[k] ? `<a href="${sidoFile(k)}">${esc(k)}</a>` : esc(k), fmt(v.w1), pct(v.w1, S.g1), fmt(v.w2), pct(v.w2, S.g2)]), 'tier-stat'),
    ];

    const m = S.method;
    const methods = [
        h2En('자동 · 수동 · 반자동', 'Auto, manual and semi-auto'),
        table([['방식', 'Method'], ['1등', '1st'], ['비율', 'Share']], [
            [en('자동', 'Auto'), fmt(m.A), pct(m.A, S.g1)], [en('수동', 'Manual'), fmt(m.M), pct(m.M, S.g1)], [en('반자동', 'Semi-auto'), fmt(m.S), pct(m.S, S.g1)],
        ].concat(m[''] ? [[en('표시 없음', 'Not shown'), fmt(m['']), pct(m[''], S.g1)]] : []), 'tier-stat'),
        pEn(`구매 방식별 판매 비율이 공개되지 않아, 이 비율로 어느 방식이 유리한지 말할 수는 없습니다. 자동이든 수동이든 한 게임의 1등 확률은 같습니다.`
            + (S.maxM.n >= 10 ? ` 수동은 같은 번호를 여러 사람이 고르면 한 회차에 몰려 나옵니다 — ${S.maxM.round}회에는 수동 1등이 ${S.maxM.n}게임이었습니다.` : ''),
            `Sales by purchase method are not published, so these shares cannot say which method "works better". A game's chance of 1st prize is the same either way.`
            + (S.maxM.n >= 10 ? ` Manual wins can bunch up when many people choose the same numbers — draw ${S.maxM.round} had ${S.maxM.n} manual 1st-prize games.` : '')),
    ];

    const rec = S.d.rounds[last];
    const latestBlock = [
        h2En(`${last}회 1등 판매점`, `1st-prize retailers, draw ${last}`),
        table([['판매점', 'Retailer'], ['지역', 'Area'], ['방식', 'Method']],
            rec.w1.map(([id, how]) => { const s = S.shop(id); const x = { id, name: s[0], sido: s[1], gu: s[2], closed: !!s[3] }; return [shopName(x), where(x), how === 'A' ? en('자동', 'Auto') : how === 'M' ? en('수동', 'Manual') : how === 'S' ? en('반자동', 'Semi-auto') : '—']; }), 'tier-stat'),
        pEn(`${last}회에는 2등이 ${fmt(rec.w2.length)}게임 나왔습니다. 그 회차의 당첨번호와 등수별 당첨금은 <a href="round/${last}.html">${last}회 당첨번호</a>에 있습니다.`,
            `${fmt(rec.w2.length)} games won 2nd prize in draw ${last}. The winning numbers and prizes by tier are on <a href="round/${last}.html">draw ${last}</a>.`),
    ];

    const title = `로또 1등 판매점 통계 · 1등 많이 나온 곳 순위와 지역 (${first}~${last}회)`;
    const desc = `로또 1등 판매점(배출점) ${first}~${last}회 통계. 1등이 나온 판매점 ${fmt(S.with1.length)}곳 중 ${pct(once, S.with1.length)}는 한 번뿐이고, 1등이 많이 나온 곳은 2등도 그만큼 많아 많이 팔린 곳일 가능성이 큽니다. 1등 많이 나온 판매점 순위, 지역별 · 자동/수동 비율, ${last}회 1등 판매점.`;
    return shell({
        file: STORES_FILE,
        crumbs: [['index.html#sec-stats', '로또 통계', null, 'Lotto statistics'], [null, '1등 판매점', null, '1st-prize retailers']],
        title,
        h1: '로또 1등 판매점 통계', h1En: 'Lotto 1st-Prize Retailer Statistics',
        desc,
        scope: en(`${first}~${last}회 기준 · 매주 추첨 후 자동 갱신 (마지막 갱신 ${UPDATED}) · 출처: 동행복권 당첨 판매점 조회`, `Draws ${first}–${last} · updated automatically after each draw (last update ${UPDATED}) · source: Donghaeng Lottery winning-retailer search`),
        lead: en(`동행복권이 공개하는 회차별 1등 · 2등 판매점 기록을 모았습니다. 결론부터 말하면, <strong>1등이 자주 나온 곳은 많이 팔린 곳일 가능성이 큽니다.</strong> 판매점별 판매량은 공개되지 않아, 같은 판매점의 2등 횟수로 그 판매량을 가늠했습니다.`,
            `This page collects the 1st- and 2nd-prize retailers Donghaeng Lottery publishes for each draw. In short: <strong>retailers with many 1st prizes most likely just sell a lot.</strong> Sales per retailer are not published, so we gauge them with each retailer's 2nd-prize count.`),
        ld: [{
            '@type': 'Dataset',
            name: title,
            description: desc,
            url: `${SITE}/${STORES_FILE}`,
            isAccessibleForFree: true,
            dateModified: UPDATED,
            temporalCoverage: `${draws.find(x => x.round === first).date}/${(draws.find(x => x.round === last) || LATEST).date}`,
            creator: { '@type': 'Organization', name: 'lottodraw.kr', url: SITE + '/' },
            keywords: ['로또 1등 판매점', '로또 1등 배출점', '로또 판매점 순위'],
        }],
        body: [].concat(STORE_MAP_READY() ? [`<p><a class="btn" href="${STORE_MAP_FILE}" data-i18n-en="See them on the map">판매점 지도에서 보기</a> <a class="btn btn-secondary" href="${LOTTOHEX_FILE}" data-i18n-en="LottoHex — retailer turf game">로땅 — 판매점 땅따먹기</a> <a class="btn btn-secondary" href="store-charts.html" data-i18n-en="Retailer charts">판매점 그래프</a></p>`] : [], glance, message, topTable, region, methods, latestBlock, [
            pEn('함께 읽기: <a href="blog/lucky-store-myth.html">로또 명당은 정말 있을까</a> · <a href="statistics-prize.html">1등 당첨자 수</a> · <a href="probability.html">로또 확률</a> · <a href="draws.html">회차별 당첨번호</a>',
                'Read next: <a href="blog/lucky-store-myth.html">are there really lucky lottery stores?</a> · <a href="statistics-prize.html">first-prize winners</a> · <a href="probability.html">lotto odds</a> · <a href="draws.html">all winning numbers</a>'),
            h2En('다른 로또 통계', 'Other statistics'),
            relatedLinks(STORES_FILE),
        ]),
    });
}

/* ───── 시도별 1등 판매점 (2026-11-12, 할 일 LX42 — 사장님 10/29 "만들자") ─────
 * stores/<slug>.html 17쪽. 예: "서울 로또 1등 판매점". stores-data.json 으로 매주 생성기가 다시 만든다.
 * 1등 · 2등 많이 나온 판매점, 시군구별, 최근 1등 판매점. 판매점은 지도 카드(store-map.html?shop=번호), 시군구는 지역 지도(?area=시도+시군구)로 잇는다.
 * 문구: 기록을 그대로 적는다. 예측처럼 읽히는 말은 쓰지 않는다(상호에 든 말은 자료라 그대로).
 */
const SIDO = [
    ['서울', '서울특별시', 'seoul', 'Seoul'], ['부산', '부산광역시', 'busan', 'Busan'], ['대구', '대구광역시', 'daegu', 'Daegu'],
    ['인천', '인천광역시', 'incheon', 'Incheon'], ['광주', '광주광역시', 'gwangju', 'Gwangju'], ['대전', '대전광역시', 'daejeon', 'Daejeon'],
    ['울산', '울산광역시', 'ulsan', 'Ulsan'], ['세종', '세종특별자치시', 'sejong', 'Sejong'], ['경기', '경기도', 'gyeonggi', 'Gyeonggi'],
    ['강원', '강원특별자치도', 'gangwon', 'Gangwon'], ['충북', '충청북도', 'chungbuk', 'North Chungcheong'], ['충남', '충청남도', 'chungnam', 'South Chungcheong'],
    ['전북', '전북특별자치도', 'jeonbuk', 'Jeonbuk'], ['전남', '전라남도', 'jeonnam', 'South Jeolla'], ['경북', '경상북도', 'gyeongbuk', 'North Gyeongsang'],
    ['경남', '경상남도', 'gyeongnam', 'South Gyeongsang'], ['제주', '제주특별자치도', 'jeju', 'Jeju'],
].map(([ko, full, slug, enName]) => ({ ko, full, slug, en: enName }));
const SIDO_BY = Object.fromEntries(SIDO.map(x => [x.ko, x]));
const sidoFile = ko => `stores/${SIDO_BY[ko].slug}.html`;
const SIDO_STATS = (() => {
    const cache = {};
    return ko => {
        if (!STORES) return null;
        if (ko in cache) return cache[ko];
        const S = STORES;
        const shops = S.all.filter(x => x.sido === ko);
        const v = S.sido.get(ko);
        if (!v || !shops.length) return (cache[ko] = null);
        const gu = new Map();
        for (const x of shops) {
            const k = x.gu || '';
            if (!gu.has(k)) gu.set(k, { gu: k, w1: 0, w2: 0, shops1: 0 });
            const g = gu.get(k); g.w1 += x.n1; g.w2 += x.n2; if (x.n1) g.shops1++;
        }
        const recent = [];
        for (let i = S.rounds.length - 1; i >= 0 && recent.length < 15; i--) {
            const r = S.rounds[i];
            S.d.rounds[r].w1.forEach(([id, how]) => {
                if (S.shop(id)[1] !== ko) return;
                const same = recent.find(o => o.r === r && o.id === id && o.how === how);
                if (same) same.n++; else if (recent.length < 15) recent.push({ r, id, how, n: 1 });
            });
        }
        const top1 = shops.filter(x => x.n1).sort((a, b) => (b.n1 - a.n1) || (b.n2 - a.n2) || (a.id < b.id ? -1 : 1));
        const top2 = shops.filter(x => x.n2).sort((a, b) => (b.n2 - a.n2) || (b.n1 - a.n1) || (a.id < b.id ? -1 : 1));
        return (cache[ko] = { v, shops, with1: top1.length, top1, top2, gu: [...gu.values()].sort((a, b) => (b.w1 - a.w1) || (b.w2 - a.w2) || (a.gu < b.gu ? -1 : 1)), recent });
    };
})();

function sidoStoresPage(x, st) {
    const S = STORES;
    const { first, last } = S;
    const ko = x.ko;
    const mapReady = STORE_MAP_READY();
    const onMap = sh => mapReady && typeof S.shop(sh.id)[4] === 'number';
    const shopName = sh => {
        const name = esc(sh.name) + (sh.closed ? ` <span class="muted" data-i18n-en="(closed)">(폐점)</span>` : '');
        return SHOP_PAGES ? `<a href="shop/${sh.id}.html">${name}</a>` : onMap(sh) ? `<a href="../${STORE_MAP_FILE}?shop=${sh.id}">${name}</a>` : name;   // 판매점 쪽(2026-12-12)
    };
    // 시군구가 빈 판매점: 세종은 시군구가 없는 시라 '세종', 다른 시도는 '표시 없음'
    const guName = g => g ? esc(g) : ko === '세종' ? esc(ko) : en('시군구 표시 없음', 'not given');
    // 지도의 openArea 는 문을 연 · 좌표 있는 판매점으로 범위를 잡는다 — 그런 곳이 없는 (옛) 시군구엔 링크를 달지 않는다
    const areaOk = g => mapReady && st.shops.some(sh => (sh.gu || '') === g && !sh.closed && typeof S.shop(sh.id)[4] === 'number');
    const areaLink = g => areaOk(g) ? ` <a class="muted" href="../${STORE_MAP_FILE}?area=${encodeURIComponent(g ? ko + ' ' + g : ko).replace(/%20/g, '+')}" data-i18n-en="map">지도</a>` : '';
    const how = h => h === 'A' ? en('자동', 'Auto') : h === 'M' ? en('수동', 'Manual') : h === 'S' ? en('반자동', 'Semi-auto') : '—';
    // 순위: 1등 · 2등 횟수가 모두 같으면 같은 순위(1 · 2 · 2 · 4). 표의 줄 순서는 1등 → 2등 → 번호
    const compRank = (list, key) => { const m = new Map(); list.forEach((sh, i) => m.set(sh.id, i && key(list[i - 1]) === key(sh) ? m.get(list[i - 1].id) : i + 1)); return m; };
    const natRank = compRank(S.top, sh => sh.n1 + '/' + sh.n2);   // 전국(1등 판매점 통계의 줄 순서와 같다)
    const rank1 = compRank(st.top1, sh => sh.n1 + '/' + sh.n2), rank2 = compRank(st.top2, sh => sh.n2 + '/' + sh.n1);
    const byId = new Map(st.shops.map(sh => [sh.id, sh]));
    const TOP1 = 20, TOP2 = 10;
    const best = st.top1[0];
    const bests = best ? st.top1.filter(sh => sh.n1 === best.n1) : [];   // 1등 횟수가 같은 곳이 여럿일 수 있다
    const bestKo = bests.length === 1 ? `${best.name}${best.gu ? ' · ' + best.gu : ''} ${best.n1}회`
        : `${bests.slice(0, 3).map(sh => sh.name).join(' · ')}${bests.length > 3 ? ` 외 ${bests.length - 3}곳` : ''}(각 ${best && best.n1}회)`;
    const share1 = pct(st.v.w1, S.g1), share2 = pct(st.v.w2, S.g2);
    const glance = [
        h2En('한눈에 보기', 'At a glance'),
        table([['항목', 'Measure'], ['값', 'Value']], [
            [en('집계 회차', 'Draws covered'), en(`${first}~${last}회`, `${first}–${last}`)],
            [en(`${ko} 1등 게임`, `1st-prize games in ${x.en}`), en(`${fmt(st.v.w1)}게임 (전국의 ${share1})`, `${fmt(st.v.w1)} (${share1} of the country)`)],
            [en(`${ko} 2등 게임`, `2nd-prize games in ${x.en}`), en(`${fmt(st.v.w2)}게임 (전국의 ${share2})`, `${fmt(st.v.w2)} (${share2} of the country)`)],
            [en('1등이 나온 판매점', 'Retailers with a 1st prize'), en(`${fmt(st.with1)}곳`, fmt(st.with1))],
            [en('1등 · 2등이 나온 판매점', 'Retailers with a 1st or 2nd prize'), en(`${fmt(st.shops.length)}곳`, fmt(st.shops.length))],
        ].concat(best ? [[en('1등이 가장 많이 나온 곳', 'Most 1st prizes'), bests.length === 1 ? `${shopName(best)} · ${en(`${best.n1}회`, `${best.n1}`)}`
            : bests.slice(0, 3).map(shopName).join(' · ') + (bests.length > 3 ? en(` 외 ${bests.length - 3}곳`, ` and ${bests.length - 3} more`) : '') + ` · ${en(`각 ${best.n1}회`, `${best.n1} each`)}`]] : []), 'tier-stat'),
    ];
    const t1 = st.top1.length ? [
        h2En(`${ko} 1등 많이 나온 판매점${st.top1.length > TOP1 ? ` ${TOP1}곳` : ''}`, `${x.en}: retailers with the most 1st prizes`),
        table([['순위', 'Rank'], ['판매점', 'Retailer'], ['시군구', 'City / district'], ['1등', '1st'], ['2등', '2nd'], ['전국 순위', 'National rank']],
            st.top1.slice(0, TOP1).map(sh => [rank(rank1.get(sh.id)), shopName(sh), guName(sh.gu), `<strong>${sh.n1}</strong>`, fmt(sh.n2),
                en(`${fmt(natRank.get(sh.id))}위`, `#${fmt(natRank.get(sh.id))}`)]), 'tier-stat store-top'),
        pEn(`1등 횟수가 같으면 2등이 많은 곳을 위에 두었고, 1 · 2등이 모두 같으면 같은 순위입니다. 전국 순위는 <a href="../${STORES_FILE}">1등 판매점 통계</a>와 같은 규칙입니다. 판매점 이름을 누르면 그 판매점의 1 · 2등 회차를 볼 수 있습니다.`,
            `Ties are broken by 2nd prizes; retailers level on both share a rank. The national rank uses the same rule as <a href="../${STORES_FILE}">1st-prize retailer statistics</a>. Click a retailer to see its 1st- and 2nd-prize draws.`, 'note'),
    ] : [];
    const t2 = st.top2.length ? [
        h2En(`${ko} 2등 많이 나온 판매점${st.top2.length > TOP2 ? ` ${TOP2}곳` : ''}`, `${x.en}: retailers with the most 2nd prizes`),
        table([['순위', 'Rank'], ['판매점', 'Retailer'], ['시군구', 'City / district'], ['2등', '2nd'], ['1등', '1st']],
            st.top2.slice(0, TOP2).map(sh => [rank(rank2.get(sh.id)), shopName(sh), guName(sh.gu), `<strong>${fmt(sh.n2)}</strong>`, fmt(sh.n1)]), 'tier-stat store-top'),
        pEn(`2등(5개 + 보너스)은 1등보다 6배쯤 자주 나와, 판매점마다 쌓인 수가 더 많습니다.`,
            `2nd prize (five numbers plus the bonus) comes about six times as often as 1st, so counts per retailer run higher.`, 'note'),
    ] : [];
    const guT = [
        h2En(`${ko} 시군구별 1등 · 2등`, `${x.en} by city and district`),
        table([['시군구', 'City / district'], ['1등', '1st'], ['1등 나온 판매점', 'Retailers with a 1st'], ['2등', '2nd']],
            st.gu.map(g => [(GU_BY.has(ko + '|' + g.gu) ? `<a href="${x.slug}/${encodeURIComponent(g.gu)}.html">${guName(g.gu)}</a>` : guName(g.gu)) + areaLink(g.gu), `<strong>${fmt(g.w1)}</strong>`, en(`${fmt(g.shops1)}곳`, fmt(g.shops1)), fmt(g.w2)]), 'tier-stat'),
        mapReady ? pEn(`'지도'를 누르면 그 시군구의 1 · 2등 판매점이 한 화면에 들어오게 판매점 지도가 열립니다.`,
            `"map" opens the retailer map fitted to that city or district's 1st- and 2nd-prize retailers.`, 'note') : '',
    ].filter(Boolean);
    const rec = st.recent.length ? [
        h2En(`${ko} 최근 1등 판매점`, `Latest 1st-prize retailers in ${x.en}`),
        table([['회차', 'Draw'], ['판매점', 'Retailer'], ['시군구', 'City / district'], ['방식', 'Method']],
            st.recent.map(o => { const sh = byId.get(o.id); return [`<a href="../round/${o.r}.html" data-i18n-en="Draw ${o.r}">${o.r}회</a> <span class="muted">${(byRound[o.r] || {}).date || ''}</span>`, shopName(sh) + (o.n > 1 ? ` ${en(`${o.n}게임`, `${o.n} games`)}` : ''), guName(sh.gu), how(o.how)]; }), 'tier-stat'),
    ] : [];
    const others = SIDO.filter(o => o.ko !== ko && SIDO_STATS(o.ko));
    const nav = [
        h2En('다른 시도의 1등 판매점', '1st-prize retailers in other areas'),
        '<p class="sido-links">' + others.map(o => `<a href="${o.slug}.html" data-i18n-en="${esc(o.en)}">${esc(o.ko)}</a>`).join(' · ') + '</p>',
        pEn(`함께 보기: <a href="../${STORES_FILE}">전국 1등 판매점 통계</a> · <a href="../${STORE_MAP_FILE}">로또 판매점 지도</a> · <a href="../draws.html">회차별 당첨번호</a>`,
            `See also: <a href="../${STORES_FILE}">nationwide 1st-prize retailer statistics</a> · <a href="../${STORE_MAP_FILE}">lotto retailer map</a> · <a href="../draws.html">all winning numbers</a>`),
    ];
    const title = `${ko} 로또 1등 판매점 · 1등 많이 나온 곳 순위 (${first}~${last}회)`;
    const desc = `${x.full} 로또 1등 판매점 ${first}~${last}회 기록. 1등 ${fmt(st.v.w1)}게임 · 2등 ${fmt(st.v.w2)}게임, 1등이 나온 판매점 ${fmt(st.with1)}곳.`
        + (best ? ` 가장 많이 나온 곳은 ${bestKo}.` : '') + ` 시군구별 기록과 최근 1등 판매점.`;
    return shell({
        file: sidoFile(ko),
        base: '../',
        ogImage: `${SITE}/img/share/sido-${x.slug}.jpg`,
        crumbs: [['index.html#sec-stats', '로또 통계', null, 'Lotto statistics'], [STORES_FILE, '1등 판매점', null, '1st-prize retailers'], [null, ko, null, x.en]],
        title,
        h1: `${ko} 로또 1등 판매점`, h1En: `Lotto 1st-Prize Retailers in ${x.en}`,
        desc,
        scope: en(`${first}~${last}회 기준 · 매주 추첨 후 자동 갱신 (마지막 갱신 ${UPDATED}) · 출처: 동행복권 당첨 판매점 조회`, `Draws ${first}–${last} · updated automatically after each draw (last update ${UPDATED}) · source: Donghaeng Lottery winning-retailer search`),
        lead: en(`${x.full}에서 1등 · 2등이 나온 판매점 기록입니다. ${first}회부터 ${ko}에서 1등은 <strong>${fmt(st.v.w1)}게임</strong>, 2등은 ${fmt(st.v.w2)}게임 나왔고, 1등이 나온 판매점은 ${fmt(st.with1)}곳입니다.`,
            `Retailers in ${x.en} that sold 1st- and 2nd-prize tickets. Since draw ${first}, ${x.en} has had <strong>${fmt(st.v.w1)}</strong> 1st-prize and ${fmt(st.v.w2)} 2nd-prize games, from ${fmt(st.with1)} retailers with a 1st prize.`),
        ld: [{
            '@type': 'Dataset',
            name: title,
            description: desc,
            url: `${SITE}/${sidoFile(ko)}`,
            isAccessibleForFree: true,
            dateModified: UPDATED,
            spatialCoverage: x.full,
            creator: { '@type': 'Organization', name: 'lottodraw.kr', url: SITE + '/' },
            keywords: [`${ko} 로또 1등 판매점`, `${x.full} 로또 판매점`, `${ko} 로또 판매점 순위`],
        }],
        body: [].concat(best && onMap(best) ? [`<p><a class="btn" href="../${STORE_MAP_FILE}?shop=${best.id}" data-i18n-en="See on the map">판매점 지도에서 보기</a></p>`] : [],
            glance, t1, t2, guT, rec, nav),
    });
}

/* ───── 시군구별 1등 판매점 (2026-12-12, 사장님 "시작해") ─────
 * stores/<시도 slug>/<시군구>.html. 예: "시흥시 로또 1등 판매점". 시군구 이름은 stores-data.json 그대로(수원시 · 청주시처럼 시 단위).
 * 만드는 조건: 1등이 한 번이라도 나왔고, 지금 문을 연 · 좌표 있는 판매점이 한 곳 이상(옛 시군구 마산시 · 청원군 등은 빠진다). 세종은 시도 쪽이 곧 시 쪽이라 뺀다.
 * 얇은 쪽을 늘리지 않도록 문장은 줄이고 그 시군구에만 있는 표(판매점 목록 · 방식 · 최근 1등 · 시도 안 순위)로 채운다(README 4-7).
 * 예측 · '명당 추천'처럼 읽히는 말은 쓰지 않는다.
 */
const GU_PAGES = (() => {
    if (!STORES) return [];
    const S = STORES;
    // 지금 파는 곳 수: shops-all.json 의 시군구는 '수원시 팔달구'처럼 구까지 — 첫 낱말로 시 단위에 맞춘다
    const nowCount = new Map();
    if (ALL_SHOPS && ALL_SHOPS.shops) for (const v of Object.values(ALL_SHOPS.shops)) {
        const k = v[1] + '|' + String(v[2] || '').split(' ')[0];
        nowCount.set(k, (nowCount.get(k) || 0) + 1);
    }
    const out = [];
    for (const x of SIDO) {
        if (x.ko === '세종') continue;
        const st = SIDO_STATS(x.ko);
        if (!st) continue;
        const guRank = new Map(st.gu.filter(g => g.gu && g.w1).map((g, i) => [g.gu, i + 1]));
        for (const g of st.gu) {
            if (!g.gu || !g.w1) continue;
            const shops = st.shops.filter(sh => (sh.gu || '') === g.gu);
            if (!shops.some(sh => !sh.closed && typeof S.shop(sh.id)[4] === 'number')) continue;
            out.push({ x, st, g, shops, guRank: guRank.get(g.gu), guCount: guRank.size, now: nowCount.get(x.ko + '|' + g.gu) || 0 });
        }
    }
    return out;
})();
const GU_BY = new Map(GU_PAGES.map(p => [p.x.ko + '|' + p.g.gu, p]));
const guFile = (ko, gu) => `stores/${SIDO_BY[ko].slug}/${gu}.html`;
const guUrl = (ko, gu) => `stores/${SIDO_BY[ko].slug}/${encodeURIComponent(gu)}.html`;

function guStoresPage(P) {
    const S = STORES;
    const { first, last } = S;
    const { x, st, g, shops } = P;
    const ko = x.ko, gu = g.gu, place = `${ko} ${gu}`;
    const B = '../../';
    const mapReady = STORE_MAP_READY();
    const onMap = sh => mapReady && typeof S.shop(sh.id)[4] === 'number';
    const shopName = sh => {
        const name = esc(sh.name) + (sh.closed ? ` <span class="muted" data-i18n-en="(closed)">(폐점)</span>` : '');
        return `<a href="../shop/${sh.id}.html">${name}</a>`;
    };
    const how = h => h === 'A' ? en('자동', 'Auto') : h === 'M' ? en('수동', 'Manual') : h === 'S' ? en('반자동', 'Semi-auto') : '—';
    const compRank = (list, key) => { const m = new Map(); list.forEach((sh, i) => m.set(sh.id, i && key(list[i - 1]) === key(sh) ? m.get(list[i - 1].id) : i + 1)); return m; };
    const sidoRank = compRank(st.top1, sh => sh.n1 + '/' + sh.n2);
    const top1 = shops.filter(sh => sh.n1).sort((a, b) => (b.n1 - a.n1) || (b.n2 - a.n2) || (a.id < b.id ? -1 : 1));
    const top2 = shops.filter(sh => sh.n2).sort((a, b) => (b.n2 - a.n2) || (b.n1 - a.n1) || (a.id < b.id ? -1 : 1));
    const rank1 = compRank(top1, sh => sh.n1 + '/' + sh.n2), rank2 = compRank(top2, sh => sh.n2 + '/' + sh.n1);
    const open1 = top1.filter(sh => !sh.closed).length;
    const A = top1.reduce((a, sh) => a + sh.A, 0), M = top1.reduce((a, sh) => a + sh.M, 0), Sm = top1.reduce((a, sh) => a + sh.S, 0);
    const lastWin = sh => Math.max(...sh.r1);
    const ids = new Set(shops.map(sh => sh.id));
    const byId = new Map(shops.map(sh => [sh.id, sh]));
    const recent = [];
    for (let i = S.rounds.length - 1; i >= 0 && recent.length < 10; i--) {
        const r = S.rounds[i];
        S.d.rounds[r].w1.forEach(([id, h]) => {
            if (!ids.has(id)) return;
            const same = recent.find(o => o.r === r && o.id === id && o.how === h);
            if (same) same.n++; else if (recent.length < 10) recent.push({ r, id, how: h, n: 1 });
        });
    }
    const TOP1 = 30, TOP2 = 10;
    const best = top1[0];
    const bests = top1.filter(sh => sh.n1 === best.n1);
    const glance = [
        h2En('한눈에 보기', 'At a glance'),
        table([['항목', 'Measure'], ['값', 'Value']], [
            [en('집계 회차', 'Draws covered'), en(`${first}~${last}회`, `${first}–${last}`)],
            [en(`${gu} 1등 게임`, `1st-prize games in ${gu}`), en(`${fmt(g.w1)}게임 (${ko}의 ${pct(g.w1, st.v.w1)} · ${ko} 시군구 ${P.guCount}곳 중 ${P.guRank}위)`, `${fmt(g.w1)} (${pct(g.w1, st.v.w1)} of ${x.en}; #${P.guRank} of ${P.guCount} areas)`)],
            [en(`${gu} 2등 게임`, `2nd-prize games in ${gu}`), en(`${fmt(g.w2)}게임 (${ko}의 ${pct(g.w2, st.v.w2)})`, `${fmt(g.w2)} (${pct(g.w2, st.v.w2)} of ${x.en})`)],
            [en('1등이 나온 판매점', 'Retailers with a 1st prize'), en(`${fmt(top1.length)}곳 (지금 문을 연 곳 ${fmt(open1)}곳)`, `${fmt(top1.length)} (${fmt(open1)} still open)`)],
        ].concat(P.now >= open1 && P.now ? [[en('지금 로또를 파는 곳', 'Retailers selling now'), en(`${fmt(P.now)}곳`, fmt(P.now))]] : [],
            [[en('1등 방식', '1st-prize method'), en(`자동 ${A} · 수동 ${M} · 반자동 ${Sm}`, `Auto ${A} · Manual ${M} · Semi-auto ${Sm}`)],
             [en('1등이 가장 많이 나온 곳', 'Most 1st prizes'), bests.slice(0, 3).map(shopName).join(' · ') + (bests.length > 3 ? en(` 외 ${bests.length - 3}곳`, ` and ${bests.length - 3} more`) : '') + ` · ${bests.length > 1 ? en(`각 ${best.n1}회`, `${best.n1} each`) : en(`${best.n1}회`, `${best.n1}`)}`]]), 'tier-stat'),
    ];
    const t1 = [
        h2En(`${gu} 1등 나온 판매점${top1.length > TOP1 ? ` ${TOP1}곳` : ''}`, `${gu}: retailers with a 1st prize`),
        table([['순위', 'Rank'], ['판매점', 'Retailer'], ['1등', '1st'], ['2등', '2nd'], ['마지막 1등', 'Latest 1st'], [`${ko} 순위`, `${x.en} rank`]],
            top1.slice(0, TOP1).map(sh => [rank(rank1.get(sh.id)), shopName(sh), `<strong>${sh.n1}</strong>`, fmt(sh.n2),
                `<a href="${B}round/${lastWin(sh)}.html" data-i18n-en="Draw ${lastWin(sh)}">${lastWin(sh)}회</a>`, en(`${fmt(sidoRank.get(sh.id))}위`, `#${fmt(sidoRank.get(sh.id))}`)]), 'tier-stat store-top'),
        pEn(`1등 횟수가 같으면 2등이 많은 곳을 위에 두었습니다. 판매점 이름을 누르면 그 판매점의 1 · 2등 회차를 볼 수 있습니다.`,
            `Ties are broken by 2nd prizes. Click a retailer to see its 1st- and 2nd-prize draws.`, 'note'),
    ];
    const t2 = top2.length ? [
        h2En(`${gu} 2등 많이 나온 판매점${top2.length > TOP2 ? ` ${TOP2}곳` : ''}`, `${gu}: retailers with the most 2nd prizes`),
        table([['순위', 'Rank'], ['판매점', 'Retailer'], ['2등', '2nd'], ['1등', '1st']],
            top2.slice(0, TOP2).map(sh => [rank(rank2.get(sh.id)), shopName(sh), `<strong>${fmt(sh.n2)}</strong>`, fmt(sh.n1)]), 'tier-stat store-top'),
    ] : [];
    const rec = [
        h2En(`${gu} 최근 1등`, `Latest 1st prizes in ${gu}`),
        table([['회차', 'Draw'], ['판매점', 'Retailer'], ['방식', 'Method']],
            recent.map(o => [`<a href="${B}round/${o.r}.html" data-i18n-en="Draw ${o.r}">${o.r}회</a> <span class="muted">${(byRound[o.r] || {}).date || ''}</span>`,
                shopName(byId.get(o.id)) + (o.n > 1 ? ` ${en(`${o.n}게임`, `${o.n} games`)}` : ''), how(o.how)]), 'tier-stat'),
    ];
    const near = GU_PAGES.filter(o => o.x.ko === ko && o.g.gu !== gu);
    const nav = [
        h2En(`${ko}의 다른 시군구`, `Other areas in ${x.en}`),
        near.length ? '<p class="sido-links">' + near.map(o => `<a href="${encodeURIComponent(o.g.gu)}.html">${esc(o.g.gu)}</a>`).join(' · ') + '</p>' : '',
        pEn(`함께 보기: <a href="../${x.slug}.html">${ko} 1등 판매점</a> · <a href="${B}${STORES_FILE}">전국 1등 판매점 통계</a> · <a href="${B}${STORE_MAP_FILE}">로또 판매점 지도</a>`,
            `See also: <a href="../${x.slug}.html">1st-prize retailers in ${x.en}</a> · <a href="${B}${STORES_FILE}">nationwide 1st-prize retailer statistics</a> · <a href="${B}${STORE_MAP_FILE}">lotto retailer map</a>`),
    ].filter(Boolean);
    const bestKo = bests.length === 1 ? `${best.name} ${best.n1}회` : `${bests.slice(0, 2).map(sh => sh.name).join(' · ')}${bests.length > 2 ? ` 외 ${bests.length - 2}곳` : ''}(각 ${best.n1}회)`;
    const title = `${gu} 로또 1등 판매점 · 1등 나온 곳 ${fmt(top1.length)}곳 (${ko}, ${first}~${last}회)`;
    const desc = `${place} 로또 1등 판매점 ${first}~${last}회 기록. 1등 ${fmt(g.w1)}게임 · 2등 ${fmt(g.w2)}게임, 1등이 나온 판매점 ${fmt(top1.length)}곳. 가장 많이 나온 곳은 ${bestKo}.`;
    const areaQ = encodeURIComponent(place).replace(/%20/g, '+');
    return shell({
        file: guUrl(ko, gu),
        base: B,
        ogImage: `${SITE}/img/share/sido-${x.slug}.jpg`,
        crumbs: [['index.html#sec-stats', '로또 통계', null, 'Lotto statistics'], [STORES_FILE, '1등 판매점', null, '1st-prize retailers'], [`stores/${x.slug}.html`, ko, null, x.en], [null, gu, null, gu]],
        title,
        h1: `${gu} 로또 1등 판매점`, h1En: `Lotto 1st-Prize Retailers in ${gu}, ${x.en}`,
        desc,
        scope: en(`${first}~${last}회 기준 · 매주 추첨 후 자동 갱신 (마지막 갱신 ${UPDATED}) · 출처: 동행복권 당첨 판매점 조회`, `Draws ${first}–${last} · updated automatically after each draw (last update ${UPDATED}) · source: Donghaeng Lottery winning-retailer search`),
        lead: en(`${place}에서 ${first}회부터 1등은 <strong>${fmt(g.w1)}게임</strong>, 2등은 ${fmt(g.w2)}게임 나왔습니다.`,
            `Since draw ${first}, ${gu} (${x.en}) has had <strong>${fmt(g.w1)}</strong> 1st-prize and ${fmt(g.w2)} 2nd-prize games.`),
        ld: [{
            '@type': 'Dataset',
            name: title,
            description: desc,
            url: `${SITE}/${guUrl(ko, gu)}`,
            isAccessibleForFree: true,
            dateModified: UPDATED,
            spatialCoverage: `${x.full} ${gu}`,
            creator: { '@type': 'Organization', name: 'lottodraw.kr', url: SITE + '/' },
            keywords: [`${gu} 로또 1등 판매점`, `${gu} 로또 판매점`, `${place} 로또 1등`],
        }],
        body: [].concat(mapReady ? [`<p><a class="btn" href="${B}${STORE_MAP_FILE}?area=${areaQ}" data-i18n-en="See ${esc(gu)} on the map">판매점 지도에서 ${esc(gu)} 보기</a></p>`] : [],
            glance, t1, t2, rec, nav),
    });
}

/* ───── 판매점 쪽 (2026-12-12, 사장님 — "판매점 쪽은 다 해야", 로땅 · 지도 카드에서 이 쪽으로 링크) ─────
 * stores/shop/<판매점 번호>.html — stores-data.json(1 · 2등 기록) ∪ shops-all.json(지금 파는 곳) 전부.
 * 1 · 2등 기록이 없는 곳은 noindex(이름 · 지역뿐인 얇은 쪽 — 검색에는 올리지 않고 카드 링크로만). 사이트맵에도 기록 있는 곳만.
 * 매주 바뀌는 값(마지막 회차 · 갱신일 · 순위 · 머리글 최신 당첨번호)은 넣지 않는다 — 그 판매점에 1 · 2등이 나올 때만 파일이 바뀐다.
 */
const SHOP_PAGES = (() => {
    if (!STORES) return null;
    const S = STORES;
    const rec = new Map();   // 판매점 → { w1: [[회차, 방식]], w2: [회차] }
    const get = id => { if (!rec.has(id)) rec.set(id, { w1: [], w2: [] }); return rec.get(id); };
    for (const r of S.rounds) {
        const d = S.d.rounds[r];
        d.w1.forEach(([id, how]) => get(id).w1.push([r, how]));
        d.w2.forEach(id => get(id).w2.push(r));
    }
    const now = (ALL_SHOPS && ALL_SHOPS.shops) || {};
    const ids = [...new Set(Object.keys(S.d.shops).concat(Object.keys(now)))].filter(id => /^\d+$/.test(id)).sort();
    const info = id => {
        const a = S.d.shops[id], b = now[id];
        // 이름 · 좌표는 지금 파는 곳 목록이 더 새롭다. 시군구는 기록 쪽(시 단위 — 시군구 쪽과 같은 이름)
        return {
            name: (b && b[0]) || (a && a[0]) || '', sido: (a && a[1]) || (b && b[1]) || '', gu: (a && a[2]) || (b && String(b[2] || '').split(' ')[0]) || '',
            closed: a ? !!a[3] : false, lat: b ? b[3] : a && a[4], lng: b ? b[4] : a && a[5],
        };
    };
    return { ids, rec, info, empty: { w1: [], w2: [] } };
})();
const shopFile = id => `stores/shop/${id}.html`;

// 판매점 쪽 보강(2026-12-12 사장님 — "판매점 정보가 빈약"): 동네(로땅 블록의 동 · 블록 번호) · 가까운 역 · 가까운 1 · 2등 판매점.
// 모두 매주 바뀌지 않는 값이다(역 · 블록은 고정, 가까운 판매점은 이름 · 거리만 — 그 판매점의 횟수는 싣지 않는다)
const SHOP_NEAR = (() => {
    if (!SHOP_PAGES) return null;
    const rad = Math.PI / 180;
    const dist = (a, b, c, d) => { const x = (d - b) * rad * Math.cos((a + c) / 2 * rad), y = (c - a) * rad; return Math.hypot(x, y) * 6371000; };
    let st = [], blocks = {};
    try { st = JSON.parse(read('store-map-stations.json')).s; } catch (e) { /* 없으면 역을 싣지 않는다 */ }
    try { blocks = JSON.parse(read('store-map-blocks.json')).b; } catch (e) { /* 없으면 블록을 싣지 않는다 */ }
    // 1 · 2등이 나왔고 문을 연 판매점 — 0.02도 칸으로 나눠 둔다
    const key = (lat, lng) => Math.floor(lat / 0.02) + ',' + Math.floor(lng / 0.02);
    const grid = new Map();
    for (const id of SHOP_PAGES.ids) {
        if (!SHOP_PAGES.rec.has(id)) continue;
        const x = SHOP_PAGES.info(id);
        if (x.closed || typeof x.lat !== 'number') continue;
        const k = key(x.lat, x.lng);
        if (!grid.has(k)) grid.set(k, []);
        grid.get(k).push({ id, name: x.name, lat: x.lat, lng: x.lng });
    }
    return id => {
        const x = SHOP_PAGES.info(id);
        if (typeof x.lat !== 'number') return {};
        let station = null;
        for (const s of st) { const d = dist(x.lat, x.lng, s[2], s[1]); if (d < 1500 && (!station || d < station.d)) station = { name: s[0], en: s[7] || s[0], d }; }
        const near = [];
        const a = Math.floor(x.lat / 0.02), b = Math.floor(x.lng / 0.02);
        for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const o of grid.get((a + i) + ',' + (b + j)) || []) {
            if (o.id === id) continue;
            const d = dist(x.lat, x.lng, o.lat, o.lng);
            if (d <= 1000) near.push(Object.assign({ d }, o));
        }
        near.sort((p, q) => p.d - q.d || (p.id < q.id ? -1 : 1));
        const blk = blocks[HEX.cellOf(x.lat, x.lng)];
        const cell = HEX.cellOf(x.lat, x.lng);
        return { station, near: near.slice(0, 6), block: blk ? { no: blk[0], dong: blk[2], cell } : null };
    };
})();
const meters = d => d < 1000 ? `${Math.max(10, Math.round(d / 10) * 10)}m` : `${(d / 1000).toFixed(1)}km`;

// 전국 자리(2026-12-12 사장님 — "블로그 자료 이용"): 1 · 2등 합계로 본 상위 몇 % — 블로그 '로또 명당은 정말 있을까'(1등은 판매량을 따라간다).
// 매주 조금씩 움직이는 값이라 굵은 칸(1 · 5 · 10 · 25 · 50%)으로만 싣는다 — 칸 경계에 걸린 판매점만 가끔 바뀐다
const SHOP_RANK = (() => {
    if (!SHOP_PAGES) return null;
    const score = id => { const r = SHOP_PAGES.rec.get(id); return r ? r.w1.length + r.w2.length : 0; };
    const all = SHOP_PAGES.ids.map(score).sort((a, b) => b - a);
    const above = new Map();   // 점수 → 그보다 많은 판매점 수
    all.forEach((v, i) => { if (!above.has(v)) above.set(v, i); });
    return id => {
        const v = score(id);
        if (!v) return null;
        const p = above.get(v) / all.length * 100;
        const cut = [1, 5, 10, 25, 50].find(c => p < c);
        return cut ? { cut, total: all.length } : null;
    };
})();
// 이색 판매점(블로그 '동서남북 끝의 판매점' · 판매점 지도 '이색 판매점' 탭) — 그 판매점이면 머리 칩으로. 지도 자료를 쓴 뒤 처음 부를 때 읽는다
let SHOP_FUN_M = null;
const shopFun = id => {
    if (!SHOP_FUN_M) {
        SHOP_FUN_M = new Map();
        try {
            const d = JSON.parse(read('store-map-data.json')), ids = JSON.parse(read('store-map-ids.json'));
            (d.fun || []).forEach(f => { const k = f.ref && (ids[f.ref[0]] || [])[f.ref[1]]; if (k && !SHOP_FUN_M.has(k)) SHOP_FUN_M.set(k, f); });
        } catch (e) { /* 없으면 싣지 않는다 */ }
    }
    return SHOP_FUN_M.get(id);
};
const icon = name => `<i class="ic ic-${name}"></i>`;   // 아이콘은 css(site.css '판매점 쪽' — img/ic/*.svg 를 글자색으로 칠한다)

function shopPage(id) {
    const { rec, info } = SHOP_PAGES;
    const S = STORES;
    const B = '../../';
    const x = info(id);
    const R = rec.get(id) || SHOP_PAGES.empty;
    const n1 = R.w1.length, n2 = R.w2.length, has = n1 + n2 > 0;
    const sd = SIDO_BY[x.sido];
    const place = [x.sido, x.gu].filter(Boolean).join(' ');
    const guP = GU_BY.get(x.sido + '|' + x.gu);
    const guHref = guP ? `../${sd.slug}/${encodeURIComponent(x.gu)}.html` : '';
    const how = h => h === 'A' ? en('자동', 'Auto') : h === 'M' ? en('수동', 'Manual') : h === 'S' ? en('반자동', 'Semi-auto') : '';
    const cnt = k => R.w1.filter(o => o[1] === k).length;
    const rhref = r => `${B}round/${r}.html`;
    const dateOf = r => (byRound[r] || {}).date || '';
    const N = SHOP_NEAR ? SHOP_NEAR(id) : {};
    const dong = N.block && N.block.dong;
    const wonEn = v => v >= 1e9 ? `₩${(v / 1e9).toFixed(v >= 1e11 ? 0 : v >= 1e10 ? 1 : 2)}B` : v >= 1e6 ? `₩${Math.round(v / 1e6)}M` : `₩${fmt(Math.round(v))}`;   // 16.8억 = ₩1.68B
    const won = v => v >= 1e8 ? en(`${(v / 1e8).toFixed(v >= 1e10 ? 0 : 1)}억 원`, wonEn(v)) : en(`${fmt(Math.round(v / 1e4))}만 원`, wonEn(v));
    const sum1 = R.w1.reduce((a, [r]) => a + ((byRound[r] || {}).firstPrizeAmount || 0), 0);
    const sum2 = R.w2.reduce((a, r) => a + ((prizeOf[r] || {}).a2 || 0), 0);
    const mapOk = STORE_MAP_READY() && typeof x.lat === 'number';
    const name = x.name || id;
    const I = icon;
    const sec = (ic, ko, eng, body, cls) => `<section class="shop-sec${cls ? ' ' + cls : ''}">\n<h2 class="shop-h">${I(ic)}<span data-i18n-en="${esc(eng)}">${ko}</span></h2>\n${body.filter(Boolean).join('\n')}\n</section>`;

    // ── 머리 카드: 지역 칩 · 이름 · 위치 줄(아이콘) · 단추 · 큰 숫자 세 칸 ──
    const fun = shopFun(id);
    const chips = [place ? `<a class="shop-chip" href="${guHref || (sd ? `../${sd.slug}.html` : `${B}${STORES_FILE}`)}">${esc(place)}</a>` : '']
        .concat(dong ? [`<span class="shop-chip">${esc(dong)}</span>`] : [])
        .concat(x.closed ? [`<span class="shop-chip is-closed" data-i18n-en="Closed">폐점</span>`] : [])
        .concat(fun ? [`<a class="shop-chip is-fun" href="${B}blog/lotto-store-extremes.html">${I('star')}<span data-i18n-en="${esc(fun.titleEn)}">${esc(fun.title)}</span></a>`] : [])
        .filter(Boolean);
    const meta = [
        N.station ? `<li>${I('train')}${en(`${esc(N.station.name)}역에서 ${meters(N.station.d)}`, `${meters(N.station.d)} from ${esc(N.station.en)} Station`)}</li>` : '',
        N.block && mapOk ? `<li>${I('hex')}<a href="${B}${LOTTOHEX_FILE}?shop=${id}">${en(`로땅 블록 ${esc(N.block.no)}`, `LottoHex block ${esc(N.block.no)}`)}</a></li>` : '',
    ].filter(Boolean);
    const acts = mapOk ? [
        `<a class="btn" href="${B}${LOTTOHEX_FILE}?shop=${id}">${I('hex')}<span data-i18n-en="See in LottoHex">로땅에서 보기</span></a>`,   // 2026-12-12 사장님 — "판매점 지도 말고 로땅 지도로"
    ].concat(x.closed ? [] : [   // 폐점한 곳은 길찾기를 싣지 않는다
        `<a class="btn btn-secondary" href="https://map.kakao.com/link/to/${encodeURIComponent(name)},${x.lat},${x.lng}" target="_blank" rel="noopener">${I('route')}<span data-i18n-en="Directions (Kakao Map)">카카오맵 길찾기</span></a>`,
        `<a class="btn btn-secondary" href="https://map.naver.com/p/search/${encodeURIComponent(name + ' ' + place)}" target="_blank" rel="noopener">${I('pin')}<span data-i18n-en="Naver Map">네이버 지도</span></a>`,
    ]) : [];
    const tile = (cls, ic, v, ko, eng) => `<div class="shop-tile ${cls}">${I(ic)}<b>${v}</b><span data-i18n-en="${esc(eng)}">${ko}</span></div>`;
    const tiles = has ? `<div class="shop-tiles">${[
        tile('is-1', 'trophy', en(`${n1}<small>게임</small>`, String(n1)), '1등', '1st prize'),
        tile('is-2', 'medal', en(`${n2}<small>게임</small>`, String(n2)), '2등', '2nd prize'),
        sum1 + sum2 ? tile('is-won', 'coin', won(sum1 + sum2), '당첨금 합계', 'Prize money') : '',
    ].filter(Boolean).join('')}</div>` : '';
    const hero = `        <section class="shop-hero">
${chips.length ? `<p class="shop-chips">${chips.join('')}</p>\n` : ''}<h1 data-i18n-en="${esc(name)}">${esc(name)}</h1>
${meta.length ? `<ul class="shop-meta">${meta.join('')}</ul>\n` : ''}${acts.length ? `<p class="shop-acts">${acts.join('')}</p>\n` : ''}${tiles}
</section>`;

    // ── 당첨 상세: 2 × 2 칸 + 1등 방식 막대 ──
    const yearOf = r => dateOf(r).slice(0, 4);
    const detail = has ? sec('trophy', '당첨 상세', 'Prize details', [
        `<div class="shop-grid">`,
        sum1 ? `<div class="shop-cell">${I('coin')}<span data-i18n-en="1st-prize total (pre-tax)">1등 당첨금 합계(세전)</span><b>${won(sum1)}</b></div>` : '',
        sum2 ? `<div class="shop-cell">${I('coin')}<span data-i18n-en="2nd-prize total (pre-tax)">2등 당첨금 합계(세전)</span><b>${won(sum2)}</b></div>` : '',
        n1 ? `<div class="shop-cell">${I('calendar')}<span data-i18n-en="First 1st prize">처음 1등</span><b><a href="${rhref(R.w1[0][0])}" data-i18n-en="Draw ${R.w1[0][0]}">${R.w1[0][0]}회</a></b><small>${dateOf(R.w1[0][0])}</small></div>` : '',
        n1 ? `<div class="shop-cell">${I('history')}<span data-i18n-en="Latest 1st prize">마지막 1등</span><b><a href="${rhref(R.w1[n1 - 1][0])}" data-i18n-en="Draw ${R.w1[n1 - 1][0]}">${R.w1[n1 - 1][0]}회</a></b><small>${dateOf(R.w1[n1 - 1][0])}</small></div>` : '',
        n2 && !n1 ? `<div class="shop-cell">${I('calendar')}<span data-i18n-en="First 2nd prize">처음 2등</span><b><a href="${rhref(R.w2[0])}" data-i18n-en="Draw ${R.w2[0]}">${R.w2[0]}회</a></b><small>${dateOf(R.w2[0])}</small></div>` : '',
        n2 && !n1 ? `<div class="shop-cell">${I('history')}<span data-i18n-en="Latest 2nd prize">마지막 2등</span><b><a href="${rhref(R.w2[n2 - 1])}" data-i18n-en="Draw ${R.w2[n2 - 1]}">${R.w2[n2 - 1]}회</a></b><small>${dateOf(R.w2[n2 - 1])}</small></div>` : '',
        `</div>`,
        n1 ? `<div class="shop-how"><p class="shop-how-t" data-i18n-en="How the 1st-prize tickets were bought">1등 구매 방식</p><div class="shop-how-bar">${[['A', 'is-a'], ['M', 'is-m'], ['S', 'is-s']].filter(([k]) => cnt(k)).map(([k, c]) => `<i class="${c}" style="flex:${cnt(k)}"></i>`).join('')}</div>` +
            `<ul class="shop-how-k">${[['A', 'is-a'], ['M', 'is-m'], ['S', 'is-s']].filter(([k]) => cnt(k)).map(([k, c]) => `<li class="${c}">${how(k)} <b>${cnt(k)}</b></li>`).join('')}</ul></div>` : '',
    ]) : '';

    // ── 판매량으로 보기(블로그 자료): 전국 자리 · 2등으로 어림한 1등 · 전국 판매점 점 그래프 ──
    const rank = SHOP_RANK && SHOP_RANK(id);
    const e1 = n2 / 6;
    const sales = has ? sec('scale', '판매량으로 보기', 'Seen through sales', [
        `<div class="shop-grid">`,
        rank ? `<div class="shop-cell">${I('bars')}<span data-i18n-en="Rank by 1st + 2nd prizes">1 · 2등 수로 본 자리</span><b>${en(`전국 상위 ${rank.cut}%`, `Top ${rank.cut}% nationwide`)}</b></div>` : '',
        n2 >= 3 ? `<div class="shop-cell">${I('scale')}<span data-i18n-en="1st prizes expected from 2nd prizes">2등으로 어림한 1등</span><b>${en(`약 ${e1 < 10 ? e1.toFixed(1) : Math.round(e1)}게임`, `about ${e1 < 10 ? e1.toFixed(1) : Math.round(e1)}`)}</b><small>${en(`실제 ${n1}게임`, `actual ${n1}`)}</small></div>` : '',
        `</div>`,
        `<p class="note" data-i18n-html="shop.salesNote">1등과 2등은 나올 확률이 1 : 6이라 2등이 많을수록 많이 팔린 곳이고, 1등은 드물어 운이 크게 섞입니다(<a href="${B}blog/lucky-store-myth.html">로또 명당은 정말 있을까</a>).</p>`,
        // 전국 판매점 점 그래프(2026-12-12 사장님 — "다른 판매점도 마우스 올리면 이름"): js/store-charts.js 가 지도 자료로 그린다(화면에 들어올 때 받는다).
        // 자료 주소에 지문(?v=)을 달지 않는다 — 달면 매주 1만 2천 쪽이 모두 바뀐다
        `<div class="sc-root shop-xy" data-lazy="1" data-base="${B}" data-shop="${id}" data-src="${B}${STORE_MAP_DATA}" data-ids="${B}${STORE_MAP_IDS}"><figure class="sc-fig" data-chart="xy"><canvas aria-label="전국 판매점 1등 · 2등 점 그래프" data-i18n-attr="aria-label:shop.xyAria"></canvas><div class="sc-pick" hidden></div></figure></div>`,
        `<p class="shop-xy-cap"><span data-i18n="shop.xyCap">점 하나가 판매점입니다(가로 2등 · 세로 1등). 빨간 고리가 이 판매점, 점선은 2등으로 어림한 1등입니다.</span> <a href="${B}store-charts.html?shop=${id}" data-i18n="shop.xyMore">판매점 그래프 더 보기</a></p>`,
    ]) : '';

    // ── 당첨 이력: 1 · 2등을 한 줄씩, 최근부터. 10줄이 넘으면 나머지는 접는다 ──
    const ev = R.w1.map(([r, h]) => ({ r, t: 1, h })).concat(R.w2.map(r => ({ r, t: 2 })));
    const grouped = ev.sort((a, b) => b.r - a.r || a.t - b.t).reduce((a, o) => { const l = a[a.length - 1]; if (l && l.r === o.r && l.t === o.t && l.h === o.h) l.n++; else a.push(Object.assign({ n: 1 }, o)); return a; }, []);
    // 줄마다 한/영 글을 싣지 않는다(판매점 쪽 1만 2천여 개 — 크기): '회' · '등' · 방식 이름은 css 가 html[lang] 에 맞춰 붙인다. 번호 공은 1등 줄에만
    const hw = { A: 'a', M: 'm', S: 's' };
    const row = o => {
        const d = byRound[o.r];
        const amt = o.t === 1 ? (d && d.firstPrizeAmount) : (prizeOf[o.r] || {}).a2;
        const b = n => `<b class="n${LottoStats.bandOf(n)}">${n}</b>`;
        return `<li><i class="shop-rank is-${o.t}">${o.t}</i><span class="shop-row-m"><a class="shop-r" href="${rhref(o.r)}">${o.r}</a>${o.n > 1 ? ` <em>×${o.n}</em>` : ''}<small>${dateOf(o.r)}${o.h && hw[o.h] ? ` <i class="hw-${hw[o.h]}"></i>` : ''}</small></span>` +
            (o.t === 1 && d ? `<span class="shop-row-b">${d.numbers.map(b).join('')}${b(d.bonus).replace('<b class="', '<b class="bo ')}</span>` : '<span></span>') +
            `<span class="shop-row-w">${amt ? won(amt) : ''}</span></li>`;
    };
    const hist = has ? sec('history', '당첨 이력', 'Prize history', [
        `<ol class="shop-hist">${grouped.slice(0, 10).map(row).join('')}</ol>`,
        grouped.length > 10 ? `<details class="shop-more"><summary>${en(`나머지 ${grouped.length - 10}줄`, `${grouped.length - 10} more`)}</summary><ol class="shop-hist">${grouped.slice(10).map(row).join('')}</ol></details>` : '',
        `<p class="note" data-i18n="shop.perGame">당첨금은 1게임 세전 금액입니다.</p>`,
    ]) : '';

    // ── 연도별 막대(2년 이상에 걸쳐 나왔을 때) ──
    const years = new Map();
    R.w1.forEach(([r]) => { const y = +yearOf(r); if (!years.has(y)) years.set(y, [0, 0]); years.get(y)[0]++; });
    R.w2.forEach(r => { const y = +yearOf(r); if (!years.has(y)) years.set(y, [0, 0]); years.get(y)[1]++; });
    let yearSec = '';
    if (years.size >= 2) {
        const ys = [...years.keys()], y0 = Math.min(...ys), y1 = Math.max(...ys);
        const list = []; for (let y = y0; y <= y1; y++) list.push([y].concat(years.get(y) || [0, 0]));
        const top = Math.max(...list.map(v => v[1] + v[2]));
        // 막대 위에 합계, 가로 눈금선, 해마다 누르는 칸(js/shop-page.js — 마우스를 올리면 그 해 1 · 2등, 누르면 당첨 이력을 그 해만. 2026-12-12 사장님 "아무 정보도 없고 클릭도 안 된다")
        const W = 640, H = 200, L = 28, Bm = 24, Tp = 20, bw = (W - L) / list.length;
        const yy = v => H - Bm - v / top * (H - Bm - Tp);
        const step = Math.ceil(list.length / 12);
        const tick = top <= 5 ? 1 : top <= 10 ? 2 : top <= 25 ? 5 : top <= 50 ? 10 : 20;
        let grid = '';
        for (let v = tick; v <= top; v += tick) grid += `<line class="g" x1="${L}" x2="${W}" y1="${yy(v).toFixed(1)}" y2="${yy(v).toFixed(1)}"/><text class="ax" x="${L - 6}" y="${(yy(v) + 4).toFixed(1)}">${v}</text>`;
        const bars = list.map(([y, a, b], i) => {
            const x0 = L + i * bw + bw * 0.15, w = bw * 0.7, cx = (x0 + w / 2).toFixed(1);
            return `<g class="yr" data-y="${y}" data-a="${a}" data-b="${b}"${a + b ? ' tabindex="0"' : ''}><rect class="hit" x="${(L + i * bw).toFixed(1)}" y="0" width="${bw.toFixed(1)}" height="${H - Bm}"/>` +
                (b ? `<rect class="b2" x="${x0.toFixed(1)}" y="${yy(a + b).toFixed(1)}" width="${w.toFixed(1)}" height="${(yy(a) - yy(a + b)).toFixed(1)}"/>` : '') +
                (a ? `<rect class="b1" x="${x0.toFixed(1)}" y="${yy(a).toFixed(1)}" width="${w.toFixed(1)}" height="${(yy(0) - yy(a)).toFixed(1)}"/>` : '') +
                (a + b ? `<text class="v" x="${cx}" y="${(yy(a + b) - 6).toFixed(1)}">${a + b}</text>` : '') +
                (i % step === 0 ? `<text x="${cx}" y="${H - 6}">${String(y).slice(2)}</text>` : '') + '</g>';
        }).join('');
        yearSec = sec('bars', '연도별', 'By year', [
            `<div class="shop-years-w"><svg class="shop-years" viewBox="0 0 ${W} ${H}" role="img" aria-label="연도별 1 · 2등" data-i18n-attr="aria-label:shop.yearsAria">${grid}<line x1="${L}" x2="${W}" y1="${H - Bm}" y2="${H - Bm}"/>${bars}</svg><div class="shop-years-tip" hidden></div></div>`,
            `<ul class="shop-how-k"><li class="is-1">${en('1등', '1st')}</li><li class="is-2">${en('2등', '2nd')}</li></ul>`,
        ]);
    }

    // ── 로땅 창(PC 는 본문보다 넓게 — 왼쪽 칸이 보이는 폭) ──
    // 로땅 정보(2026-12-12 사장님 — "블록 주인 별명 · 방문자 수"): js/shop-page.js 가 /api/territory · /api/chat/info 로 채운다(지도에 이미 공개된 값만).
    // 판매점마다 누가 언제 다녀왔는지는 싣지 않는다 — 위치(언제 어디 있었는지)가 드러난다(점령 소식에도 칸 · 지역을 넣지 않는 것과 같은 원칙)
    const hexInfo = N.block ? `<div class="shop-grid shop-hexinfo" data-cell="${esc(N.block.cell)}" hidden>` +
        `<div class="shop-cell">${I('hex')}<span data-i18n-en="Block holder">블록 주인</span><b data-k="owner">—</b><small data-k="ownerN"></small></div>` +
        `<div class="shop-cell">${I('pin')}<span data-i18n-en="Players who visited this block">이 블록에 다녀간 참여자</span><b data-k="k">—</b></div>` +
        `<div class="shop-cell">${I('star')}<span data-i18n-en="LottoHex players">로땅 참여자</span><b data-k="players">—</b></div>` +
        `<div class="shop-cell">${I('history')}<span data-i18n-en="Online now">지금 접속</span><b data-k="online">—</b></div></div>` : '';
    const hexBox = mapOk ? sec('hex', '로땅', 'LottoHex', [
        hexInfo,
        `<div class="shop-hex"><iframe src="${B}${LOTTOHEX_FILE}?shop=${id}&amp;embed=1" loading="lazy" title="${esc(name)} 로땅 지도" data-i18n-attr="title:sm.mapAria"></iframe></div>`,
    ]) : '';

    // ── 가까운 1 · 2등 판매점 ──
    const nearSec = N.near && N.near.length ? sec('pin', '가까운 1 · 2등 판매점', 'Nearby 1st/2nd-prize retailers', [
        `<ul class="shop-near">${N.near.map(o => `<li><a href="${o.id}.html">${I('store')}<span>${esc(o.name)}</span><small>${meters(o.d)}</small></a></li>`).join('')}</ul>`,
    ]) : '';

    const none = has ? '' : pEn(`${S.first}회부터 1등 · 2등 기록이 없습니다.`, `No 1st or 2nd prize since draw ${S.first}.`, 'shop-none');
    const more = sec('book', '함께 보기', 'See also', [`<p class="shop-links">${[
        guP ? `<a href="${guHref}">${en(`${esc(x.gu)} 1등 판매점`, `${esc(x.gu)} retailers`)}</a>` : '',
        sd ? `<a href="../${sd.slug}.html">${en(`${esc(x.sido)} 1등 판매점`, `${esc(sd.en)} retailers`)}</a>` : '',
        `<a href="${B}${STORES_FILE}" data-i18n-en="Nationwide 1st-prize retailers">전국 1등 판매점 통계</a>`,
        `<a href="${B}store-charts.html${has ? `?shop=${id}` : ''}" data-i18n-en="Retailer charts">판매점 그래프</a>`,
        mapOk ? `<a href="${B}${STORE_MAP_FILE}?shop=${id}" data-i18n-en="Retailer map">판매점 지도</a>` : '',
        `<a href="${B}blog/lotto-store-revenue.html" data-i18n-en="How much do retailers sell?">판매점은 얼마나 팔까</a>`,
    ].filter(Boolean).join('')}</p>`,
    `<p class="note"><span data-i18n="shop.src">출처: 동행복권 당첨 판매점 조회</span>${en(`(${S.first}회부터).`, ` (from draw ${S.first}).`)} <span data-i18n="shop.upd">이 판매점에 1 · 2등이 나오면 추첨 뒤 고쳐집니다.</span></p>`]);
    const title = `${name} 로또 판매점${place ? ` (${place})` : ''}` + (has ? ` · 1등 ${n1}회 · 2등 ${n2}회` : '');
    const desc = `${place ? place + ' ' : ''}${dong ? dong + ' ' : ''}${name} 로또 판매점.` + (has ? ` ${S.first}회부터 1등 ${n1}게임 · 2등 ${n2}게임` + (n1 ? `, 마지막 1등은 ${R.w1[n1 - 1][0]}회(${dateOf(R.w1[n1 - 1][0])}).` : '.') : ` ${S.first}회부터 1등 · 2등 기록이 없습니다.`) + (N.station ? ` ${N.station.name}역에서 ${meters(N.station.d)}.` : '') + (x.closed ? ' 지금은 폐점했습니다.' : '');
    const crumbs = [[STORES_FILE, '1등 판매점', null, '1st-prize retailers']]
        .concat(sd ? [[`stores/${sd.slug}.html`, x.sido, null, sd.en]] : [])
        .concat(guP ? [[guUrl(x.sido, x.gu), x.gu, null, x.gu]] : [])
        .concat([[null, name, null, name]]);
    const ld = {
        '@type': 'Store', name, url: `${SITE}/${shopFile(id)}`,
        address: { '@type': 'PostalAddress', addressCountry: 'KR', addressRegion: sd ? sd.full : x.sido, addressLocality: x.gu || undefined },
    };
    if (typeof x.lat === 'number') ld.geo = { '@type': 'GeoCoordinates', latitude: x.lat, longitude: x.lng };
    return shell({
        file: shopFile(id),
        base: B,
        callout: false,
        mainClass: 'shop-page',
        head: has ? '' : '    <meta name="robots" content="noindex">',
        ogImage: sd ? `${SITE}/img/share/sido-${sd.slug}.jpg` : undefined,
        crumbs,
        title,
        hero,
        desc,
        ld: [ld],
        body: [none, detail, sales, hist, hexBox, yearSec, nearSec, more],
        scripts: has ? ['js/store-charts.js', 'js/shop-page.js'] : (mapOk ? ['js/shop-page.js'] : []),
    });
}

/* ───── 판매점 그래프 (2026-12-12 사장님 — "모든 판매점이 그래프 위에 있고, 판매점 지도에서는 그 위치를 하이라이트") ─────
 * store-charts.html — 그리는 일은 js/store-charts.js(자료는 판매점 지도와 같은 파일). 여기서는 그림 밑 한두 문장의 숫자만 센다 */
const STORE_CHARTS_FILE = 'store-charts.html';
function storeChartsPage() {
    const S = STORES;
    const list = [];
    for (const id of SHOP_PAGES.ids) {
        const r = SHOP_PAGES.rec.get(id); if (!r) continue;
        const x = SHOP_PAGES.info(id); if (typeof x.lat !== 'number') continue;
        list.push({ id, lat: x.lat, lng: x.lng, w1: r.w1.length, w2: r.w2.length, a: r.w1.filter(o => o[1] === 'A').length });
    }
    // 1km 안 다른 1 · 2등 판매점 수(js/store-charts.js 와 같은 셈)
    const g = new Map(), k = (a, b) => a + ',' + b, rad = Math.PI / 180;
    list.forEach(s => { const key = k(Math.floor(s.lat / 0.01), Math.floor(s.lng / 0.01)); if (!g.has(key)) g.set(key, []); g.get(key).push(s); });
    list.forEach(s => {
        const a = Math.floor(s.lat / 0.01), b = Math.floor(s.lng / 0.01); let n = 0;
        for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const o of g.get(k(a + i, b + j)) || []) {
            if (o !== s && Math.hypot((o.lng - s.lng) * rad * Math.cos(s.lat * rad), (o.lat - s.lat) * rad) * 6371 <= 1) n++;
        }
        s.near = n;
    });
    const avg = arr => arr.length ? arr.reduce((p, s) => p + s.w2, 0) / arr.length : 0;
    const lone = list.filter(s => s.near === 0), busy = list.filter(s => s.near >= 10);
    const w1 = list.reduce((p, s) => p + s.w1, 0), auto = list.reduce((p, s) => p + s.a, 0);
    const with1 = list.filter(s => s.w1 > 0).length;
    const fig = (key, ko, eng, icn, pKo, pEng) => `<section class="shop-sec">
<h2 class="shop-h">${icon(icn)}<span data-i18n-en="${esc(eng)}">${ko}</span></h2>
<figure class="sc-fig" data-chart="${key}"><p class="sc-tools"><button type="button" class="btn-mini sc-tog" aria-pressed="false" data-i18n-en="Select a range">범위 고르기</button></p><canvas></canvas><div class="sc-pick" hidden></div></figure>
${pEn(pKo, pEng, 'note')}
</section>`;
    const f1 = v => v.toFixed(1);
    return shell({
        file: STORE_CHARTS_FILE,
        crumbs: [[STORES_FILE, '1등 판매점', null, '1st-prize retailers'], [null, '판매점 그래프', null, 'Retailer charts']],
        title: '로또 판매점 그래프 — 1등 · 2등 · 자동 비율 · 동네 판매점 수',
        h1: '판매점 그래프', h1En: 'Retailer charts',
        desc: `1 · 2등이 나온 로또 판매점 ${fmt(list.length)}곳을 점 그래프 세 개에 찍었습니다. 1등과 2등, 1등의 자동 비율, 1km 안 다른 1 · 2등 판매점 수.`,
        scope: en(`출처: 동행복권 당첨 판매점 조회 (${S.first}회부터 ${S.last}회까지)`, `Source: Donghaeng Lottery winning-retailer search (draws ${S.first}–${S.last})`),
        lead: en(`1 · 2등이 나온 판매점 ${fmt(list.length)}곳을 점 하나씩 찍었습니다.`, `Every retailer with a 1st or 2nd prize (${fmt(list.length)}) is one dot.`),
        mainClass: 'shop-page sc-page',
        body: [
            `<div id="sc" class="sc-root" data-src="${STORE_MAP_DATA}?v=${fingerprint(STORE_MAP_DATA)}" data-ids="${STORE_MAP_IDS}?v=${fingerprint(STORE_MAP_IDS)}">`,
            fig('xy', '1등과 2등', '1st vs 2nd prizes', 'dots',
                `2등이 많은 곳일수록 1등도 많습니다. 점선은 2등 수로 어림한 1등(2등 ÷ 6)으로, 2등이 적은 곳은 1등이 드물어 점선에서 크게 벗어나기 쉽습니다(<a href="blog/lucky-store-myth.html">로또 명당은 정말 있을까</a>).`,
                `Retailers with more 2nd prizes also have more 1st prizes. The dotted line is the 1st-prize count expected from 2nd prizes (2nd ÷ 6); where there are few 2nd prizes, the rare 1st prize strays far from it (<a href="blog/lucky-store-myth.html">is there such a thing as a lucky store?</a>).`),
            fig('auto', '1등의 자동 비율', 'Share of 1st prizes on auto', 'scale',
                `전국 1등 ${fmt(w1)}게임 가운데 자동은 ${pct(auto, w1)}입니다. 1등이 많은 곳일수록 이 비율 둘레로 모이고, 1등이 한두 번인 ${fmt(with1)}곳 가운데 다수는 0% 아니면 100%에 놓입니다.`,
                `Of ${fmt(w1)} 1st-prize games nationwide, ${pct(auto, w1)} were auto picks. Retailers with many 1st prizes gather around that share; those with one or two sit at 0% or 100%.`),
            fig('crowd', '동네 판매점 수와 2등', 'Nearby retailers and 2nd prizes', 'pin',
                `1km 안에 다른 1 · 2등 판매점이 없는 ${fmt(lone.length)}곳의 2등은 평균 ${f1(avg(lone))}게임, 10곳 이상인 ${fmt(busy.length)}곳은 ${f1(avg(busy))}게임입니다. 노란 선은 가로 칸마다의 2등 평균입니다.`,
                `The ${fmt(lone.length)} retailers with no other winning retailer within 1 km average ${f1(avg(lone))} 2nd prizes; the ${fmt(busy.length)} with 10 or more nearby average ${f1(avg(busy))}. The yellow line is the average for each column.`),
            '</div>',
            pEn(`판매점마다의 기록은 <a href="${STORES_FILE}">1등 판매점 통계</a>의 시도 · 시군구 쪽에서, 위치는 <a href="${STORE_MAP_FILE}">판매점 지도</a>에서 봅니다.`,
                `Each retailer's record is under the province and district pages of <a href="${STORES_FILE}">1st-prize retailer statistics</a>; locations are on the <a href="${STORE_MAP_FILE}">retailer map</a>.`, 'note'),
        ],
        scripts: ['js/store-charts.js'],
    });
}

/* ───── 당첨번호 중복 ───── */

// 숫자는 위의 REPEAT 에서 온다. 6개가 같은 쌍이 생겨도 문장이 맞도록 n6 에 조건을 건다
function repeatPage() {
    const R = REPEAT;
    const n6 = R.byK[6], n5 = R.byK[5];
    const exp = k => R.pairs * R.pK(k);
    const expText = v => (v < 1 ? v.toFixed(2) : v < 100 ? f1(v) : fmt(Math.round(v)));
    const chance = (R.chance * 100).toFixed(1) + '%';
    const later = R.half > N;   // 50%를 넘는 회차가 아직 오지 않았다
    // 문단 안 링크(문단째 영문으로 바뀐다)와 표 칸 링크(링크 혼자 바뀐다)
    const ko = d => `<a href="round/${d.round}.html">${d.round}회</a>`;
    const enL = d => `<a href="round/${d.round}.html">draw ${d.round}</a>`;
    const cell = d => `<a href="round/${d.round}.html" data-i18n-en="Draw ${d.round}">${d.round}회</a>`;
    const exact = R.close.filter(c => c.k === 6);

    const lead = n6
        ? en(`${RANGE} 당첨번호를 회차끼리 모두 견줘 보면 <strong>6개가 모두 같은 회차가 ${n6}쌍</strong> 있습니다(${exact.map(c => `${ko(c.a)} · ${ko(c.b)}`).join(', ')}). 6개 중 5개가 같은 회차는 ${n5}쌍입니다.`,
            `Comparing every pair of draws from 1 to ${N}, <strong>${n6} pair${n6 > 1 ? 's' : ''} of draws had exactly the same six numbers</strong> (${exact.map(c => `${enL(c.a)} and ${enL(c.b)}`).join(', ')}). ${n5} pairs share five of the six.`)
        : en(`${RANGE} 당첨번호를 회차끼리 모두 견줘 보면 <strong>6개가 모두 같은 회차는 아직 한 번도 없습니다.</strong>${R.seven ? '' : ' 보너스 번호까지 7개로 봐도 없습니다.'} 가장 가까웠던 것은 6개 중 5개가 같은 회차로, ${n5}쌍입니다.`,
            `Comparing every pair of draws from 1 to ${N}, <strong>no two draws have ever had the same six numbers.</strong>${R.seven ? '' : ' Even counting the bonus ball as a seventh number, there are none.'} The closest calls share five of the six numbers: ${n5} pairs of draws.`);

    const glance = [
        h2En('한눈에 보기', 'At a glance'),
        table([['항목', 'Measure'], ['값', 'Value']], [
            [en('견준 회차 쌍', 'Pairs of draws compared'), en(`${fmt(R.pairs)}쌍`, fmt(R.pairs))],
            [en('6개가 모두 같은 쌍', 'Pairs with all six the same'),
                en(`<strong>${n6}쌍</strong><span class="sub">기대 ${expText(exp(6))}쌍</span>`, `<strong>${n6}</strong><span class="sub">expected ${expText(exp(6))}</span>`)],
            [en('보너스까지 7개가 같은 쌍', 'Pairs with all seven the same, bonus included'), en(`${R.seven}쌍`, String(R.seven))],
            [en('6개 중 5개가 같은 쌍', 'Pairs sharing five numbers'),
                en(`${n5}쌍<span class="sub">기대 ${expText(exp(5))}쌍</span>`, `${n5}<span class="sub">expected ${expText(exp(5))}</span>`)],
            [en('지금까지 한 번이라도 6개가 같았을 확률', 'Chance of at least one exact repeat by now'), chance],
            later ? [en('그 확률이 50%를 넘는 때', 'When that chance passes 50%'),
                en(`약 ${fmt(R.half)}회 (${R.halfYear}년 무렵)`, `around draw ${fmt(R.half)} (about ${R.halfYear})`)] : null,
        ].filter(Boolean), 'tier-stat tier-glance'),
        pEn(`${fmt(N)}회에서 두 회차를 고르는 방법은 ${fmt(N)} × ${fmt(N - 1)} ÷ 2 = ${fmt(R.pairs)}가지입니다. 기대 쌍 수는 번호를 무작위로 뽑을 때 평균적으로 나오는 쌍 수입니다.`,
            `${fmt(N)} draws can be paired up in ${fmt(N)} × ${fmt(N - 1)} ÷ 2 = ${fmt(R.pairs)} ways. The expected count is how many such pairs random draws would produce on average.`, 'note'),
    ];

    const why = [
        h2En(n6 ? '같은 번호가 또 나온 것은 이상한 일일까' : '왜 아직 한 번도 없을까', n6 ? 'Is an exact repeat strange?' : 'Why it has not happened yet'),
        pEn(`두 회차의 당첨번호 6개가 모두 같을 확률은 ${fmt(TOTAL)}분의 1입니다. 회차 쌍이 ${fmt(R.pairs)}개이니 6개가 같은 쌍은 평균 ${fmt(R.pairs)} ÷ ${fmt(TOTAL)} ≈ <strong>${expText(exp(6))}쌍</strong> 나올 것으로 기대됩니다. 한 쌍이라도 나왔을 확률로 바꾸면 약 <strong>${chance}</strong>입니다.`
            + (n6 ? ' 드물지만 무작위 추첨에서도 일어날 수 있는 일입니다.' : ' 아직 한 번도 없는 쪽이 자연스럽습니다.'),
            `The chance that two draws share all six numbers is 1 in ${fmt(TOTAL)}. With ${fmt(R.pairs)} pairs of draws, the expected number of exact repeats is ${fmt(R.pairs)} ÷ ${fmt(TOTAL)} ≈ <strong>${expText(exp(6))}</strong>, which works out to about a <strong>${chance}</strong> chance of at least one.`
            + (n6 ? ' Rare, but well within what random draws can produce.' : ' Not having seen one yet is the more natural outcome.')),
        pEn(`이 계산은 <strong>생일 문제</strong>와 같습니다. 생일은 365가지뿐인데 23명만 모여도 생일이 같은 두 사람이 있을 확률이 50%를 넘습니다. 사람이 늘면 견줄 쌍이 사람 수의 제곱에 가깝게 늘기 때문입니다. 로또의 "생일"은 ${fmt(TOTAL)}가지라 `
            + (later ? `같은 계산으로 약 <strong>${fmt(R.half)}회</strong>가 쌓여야 50%를 넘습니다. 매주 한 번 추첨이 이어진다면 ${R.halfYear}년 무렵입니다.` : `약 ${fmt(R.half)}회에서 50%를 넘는데, 추첨은 이미 그 회차를 지났습니다.`)
            + ' 생일 문제와 "많이 견주면 우연의 일치가 흔해진다"는 원리는 <a href="blog/pair-numbers-multiple-comparisons.html">궁합수는 진짜 있을까</a>에서 더 자세히 다룹니다.',
            `This is the <strong>birthday problem</strong>. There are only 365 birthdays, yet with just 23 people the chance that two share one passes 50%, because the number of pairs grows roughly with the square of the group size. Lotto has ${fmt(TOTAL)} possible "birthdays", so `
            + (later ? `by the same arithmetic it takes about <strong>${fmt(R.half)} draws</strong> to pass 50% — around ${R.halfYear} at one draw a week.` : `the chance passes 50% at about draw ${fmt(R.half)}, which the lottery has already reached.`)
            + ' The birthday problem, and why comparing many things makes coincidences common, are covered in <a href="blog/pair-numbers-multiple-comparisons.html">are pair numbers real?</a>'),
        pEn(`다음 회차 당첨번호가 지난 ${fmt(N)}회${R.distinct < N ? `(서로 다른 조합 ${fmt(R.distinct)}가지)` : ''} 중 어느 한 회차와 똑같이 나올 확률은 ${fmt(R.distinct)} ÷ ${fmt(TOTAL)}, 약 ${fmt(Math.round(TOTAL / R.distinct))}분의 1입니다. 이미 나온 번호라고 덜 나오거나 더 나오지 않습니다. 지난 당첨번호 한 줄을 그대로 사도 1등 확률은 다른 조합과 똑같이 ${fmt(TOTAL)}분의 1입니다.`,
            `The chance that the next draw exactly matches one of the past ${fmt(N)}${R.distinct < N ? ` (${fmt(R.distinct)} distinct combinations)` : ''} is ${fmt(R.distinct)} ÷ ${fmt(TOTAL)}, about 1 in ${fmt(Math.round(TOTAL / R.distinct))}. Numbers that have already won are neither less nor more likely to come up. Playing a past winning line gives the same 1 in ${fmt(TOTAL)} chance as any other combination.`),
    ];

    const tierKo = ['낙첨', '낙첨', '낙첨', '5등', '4등', '2등 또는 3등', '1등'];
    const tierEn = ['nothing', 'nothing', 'nothing', '5th', '4th', '2nd or 3rd', '1st'];
    // 문장용 어림 기준 — 회차 쌍끼리는 회차를 나눠 써서 독립이 아니므로 검정으로 쓰지 않는다
    const fits = [0, 1, 2, 3, 4, 5, 6].every(k => Math.abs(R.byK[k] - exp(k)) <= 3 * Math.sqrt(exp(k)));
    const dist = [
        h2En('같은 번호 개수별 회차 쌍', 'Pairs of draws by numbers shared'),
        pEn(`${fmt(R.pairs)}쌍을 하나하나 견줘 같은 번호가 몇 개인지 셌습니다. 기대 쌍 수는 회차 쌍 수에 두 회차가 k개 겹칠 확률 C(6,k) × C(39,6−k) ÷ ${fmt(TOTAL)}을 곱한 값입니다.`,
            `Each of the ${fmt(R.pairs)} pairs was compared and the shared numbers counted. The expected count is the number of pairs times the chance that two draws share k numbers, C(6,k) × C(39,6−k) ÷ ${fmt(TOTAL)}.`),
        table([['같은 번호', 'Numbers shared'], ['실제 쌍', 'Actual pairs'], ['기대 쌍', 'Expected'], ['등수로 치면', 'Would have won']],
            [6, 5, 4, 3, 2, 1, 0].map(k => [en(`${k}개`, String(k)), `<strong>${fmt(R.byK[k])}</strong>`, expText(exp(k)), en(tierKo[k], tierEn[k])]), 'tier-stat'),
        pEn((fits ? '어느 줄이든 실제 쌍 수가 무작위로 뽑을 때의 기대와 가깝습니다. ' : '')
            + '"등수로 치면"은 앞 회차 당첨번호를 뒤 회차에 그대로 샀을 때의 등수입니다. 5개가 같으면 남은 번호가 뒤 회차 보너스 번호일 때 2등, 아니면 3등입니다.',
            (fits ? 'In every row the actual count is close to what random draws would give. ' : '')
            + '"Would have won" is the prize the earlier draw\'s numbers would have won in the later draw. With five in common it is 2nd prize if the remaining number is the later draw\'s bonus ball, otherwise 3rd.', 'note'),
    ];

    const gaps = R.close.map(c => c.b.round - c.a.round);
    const newest = R.close[0];
    const closeBlock = R.close.length ? [
        h2En(n6 ? `6개 또는 5개가 같은 회차 ${R.close.length}쌍` : `6개 중 5개가 같은 회차 ${n5}쌍`,
            n6 ? `${R.close.length} pairs sharing six or five numbers` : `${n5} pairs sharing five numbers`),
        pEn('앞 회차 당첨번호를 뒤 회차에 그대로 다시 샀다면 3등(5개 일치) 이상이었을 회차 쌍입니다. 최근 것부터 적었고, 다른 번호는 앞 회차 → 뒤 회차 순입니다.',
            'Pairs where replaying the earlier draw\'s numbers in the later draw would have won at least 3rd prize (five matched). Most recent first; the different numbers read earlier → later.'),
        // 휴대폰(360px)에서 표가 옆으로 밀리지 않게 칸을 셋으로: 회차 쌍(아래 줄에 간격) · 같은 번호 · 다른 번호
        table([['회차', 'Draws'], ['같은 번호', 'Shared numbers'], ['다른 번호', 'Different']],
            R.close.map(c => [`${cell(c.a)} → ${cell(c.b)}`
                + `<span class="sub" data-i18n-en="${fmt(c.b.round - c.a.round)} draws apart">${fmt(c.b.round - c.a.round)}회 차이</span>`,
                `<span class="row-balls">${c.same.map(ball).join('')}</span>`,
                c.k === 6 ? en('없음', 'none') : `<span class="row-balls">${c.onlyA[0]} → ${c.onlyB[0]}</span>`]), 'tier-stat'),
        ...R.second.map(s => {
            const x = s.to.bonus;
            return pEn(`${ko(s.from)} 당첨번호 6개 가운데 5개는 ${ko(s.to)} 당첨번호와 같고, 남은 하나(${x})는 ${ko(s.to)} 보너스 번호입니다. ${ko(s.from)} 번호를 ${ko(s.to)}에 그대로 샀다면 <strong>2등</strong>이었습니다.`,
                `Five of ${enL(s.from)}'s six numbers match ${enL(s.to)}, and the sixth (${x}) is ${enL(s.to)}'s bonus ball, so replaying ${enL(s.from)}'s numbers in ${enL(s.to)} would have won <strong>2nd prize</strong>.`);
        }),
        pEn(`가장 최근은 ${ko(newest.b)}(${newest.b.date})로, ${ko(newest.a)}와 겹친 번호는 ${newest.same.join(', ')}입니다.`
            + (gaps.length > 1 ? ` 두 회차 사이는 짧게는 ${fmt(Math.min(...gaps))}회, 길게는 ${fmt(Math.max(...gaps))}회 떨어져 있습니다.` : ''),
            `The most recent is ${enL(newest.b)} (${newest.b.date}), which shared ${newest.same.join(', ')} with ${enL(newest.a)}.`
            + (gaps.length > 1 ? ` The two draws in a pair are as few as ${fmt(Math.min(...gaps))} and as many as ${fmt(Math.max(...gaps))} draws apart.` : '')),
    ] : [];

    const title = `로또 당첨번호 중복 · 같은 번호 나온 적 있을까 (${RANGE})`;
    const desc = `로또 ${RANGE} 당첨번호를 회차끼리 모두 견줬습니다. `
        + (n6 ? `6개가 모두 같은 회차 ${n6}쌍, 5개가 같은 회차 ${n5}쌍. ` : `6개가 모두 같은 회차는 아직 없고, 5개가 같은 회차는 ${n5}쌍입니다. `)
        + '같은 번호가 다시 나올 확률과 생일 문제, 5개 일치 회차 목록.';
    return shell({
        file: REPEAT_FILE,
        crumbs: [['index.html#sec-stats', '로또 통계', null, 'Lotto statistics'], [null, '당첨번호 중복', null, 'Repeated numbers']],
        title,
        h1: '로또 당첨번호 중복 (같은 번호가 또 나온 적)', h1En: 'Repeated Winning Numbers',
        desc,
        scope: en(`${RANGE} · ${PERIOD} · 매주 추첨 후 자동 갱신 (마지막 갱신 ${UPDATED})`,
            `Draws 1–${N} · ${PERIOD} · updated automatically after each draw (last update ${UPDATED})`),
        lead,
        ld: [{
            '@type': 'Dataset',
            name: title,
            description: desc,
            url: `${SITE}/${REPEAT_FILE}`,
            isAccessibleForFree: true,
            dateModified: UPDATED,
            temporalCoverage: `${stats.oldestDate}/${stats.latestDate}`,
            creator: { '@type': 'Organization', name: 'lottodraw.kr', url: SITE + '/' },
            keywords: ['로또 당첨번호 중복', '로또 같은 번호', '로또 중복 당첨번호', '로또 생일 문제'],
        }],
        body: [].concat(glance, why, dist, closeBlock, [
            pEn('함께 보기: <a href="statistics-pair.html">궁합수 순위</a> · <a href="probability.html">로또 확률</a> · <a href="blog/pair-numbers-multiple-comparisons.html">궁합수는 진짜 있을까</a> · <a href="draws.html">회차별 당첨번호</a>',
                'See also: <a href="statistics-pair.html">number pairs</a> · <a href="probability.html">lotto odds</a> · <a href="blog/pair-numbers-multiple-comparisons.html">are pair numbers real?</a> · <a href="draws.html">all winning numbers</a>'),
            h2En('다른 로또 통계', 'Other statistics'),
            relatedLinks(REPEAT_FILE),
        ]),
    });
}

/* ───── 사람들이 많이 사는 번호 (statistics-popular.html + popularity.json · popularity.csv · combo-space.json, 2026-11-13) ─────
 * 숫자는 모두 "그 번호가 당첨번호에 들었을 때 5등 당첨 게임이 평균보다 몇 % 많았나"다. 문구 규칙대로 확률 이야기는 하지 않는다 —
 * 바뀌는 것은 1등이 됐을 때 나눠 가질 사람 수뿐이다. 조합 목록(덜 팔리는 6개 등)은 "추천 번호"로 읽힐 수 있어 싣지 않는다
 */
const signPct = (v, d = 1) => (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(d) + '%';
// 1등이 됐을 때 받는 몫의 기댓값: 다른 당첨자 X ~ 포아송(λ) 일 때 E[1/(1+X)] = (1 − e^−λ)/λ
const shareOf = lambda => (1 - Math.exp(-lambda)) / lambda;

function popularPage() {
    const P = POP;
    const span = `${P.first}~${P.last}회`;
    const num = n => P.numbers[n - 1];
    const top3 = P.order.slice(0, 3), low3 = P.order.slice(-3).reverse();
    const avg = list => list.reduce((s, n) => s + num(n).pct, 0) / list.length;
    const birth = avg(Array.from({ length: 31 }, (_, i) => i + 1)), high = avg(Array.from({ length: 14 }, (_, i) => i + 32));
    const fp = P.firstPrize;
    const q = fp.quintiles;
    const payout = k => shareOf(fp.lambda * k) / shareOf(fp.lambda);
    const nList = list => list.map(n => `${n}번`).join(' · ');
    const nListEn = list => list.join(' · ');

    const lead = en(`동행복권은 사람들이 어떤 번호를 샀는지 공개하지 않습니다. 대신 회차마다 등수별 당첨 게임 수와 판매액을 공개합니다. 사람들이 번호를 고르게 산다면 5등(3개 일치) 게임 수는 판매 게임 수로 정해지는 기대치와 같아야 합니다. 당첨번호에 사람들이 즐겨 사는 번호가 들면 기대보다 많고, 덜 사는 번호가 들면 적습니다. ${span} ${fmt(P.rounds)}회차를 모두 맞춰 번호 45개 각각의 몫을 거꾸로 셈했습니다. <strong>가장 많이 사는 번호는 ${nList(top3)}, 가장 덜 사는 번호는 ${nList(low3)}</strong>입니다.`,
        `Donghaeng Lottery does not publish which numbers people buy, but it does publish, for every draw, how many games won each prize and how much was sold. If people bought numbers evenly, the number of 5th-prize wins (three numbers matched) would equal what the sales imply. When the winning numbers include numbers people like, there are more; when they include numbers people avoid, there are fewer. Fitting all ${fmt(P.rounds)} draws from ${P.first} to ${P.last} works out each of the 45 numbers' share. <strong>The numbers bought most are ${nListEn(top3)}, and the least ${nListEn(low3)}.</strong>`);

    const glance = [
        h2En('한눈에 보기', 'At a glance'),
        table([['항목', 'Measure'], ['값', 'Value']], [
            [en('쓴 회차', 'Draws used'), en(`${span} (${fmt(P.rounds)}회차)`, `${P.first}–${P.last} (${fmt(P.rounds)} draws)`)],
            [en('가장 많이 사는 번호', 'Bought most'), `<span class="row-balls">${top3.map(ball).join('')}</span><span class="sub">${top3.map(n => signPct(num(n).pct)).join(' · ')}</span>`],
            [en('가장 덜 사는 번호', 'Bought least'), `<span class="row-balls">${low3.map(ball).join('')}</span><span class="sub">${low3.map(n => signPct(num(n).pct)).join(' · ')}</span>`],
            [en('1~31 평균 · 32~45 평균', 'Average of 1–31 · of 32–45'), `${signPct(birth, 2)} · ${signPct(high, 2)}`],
            [en('지난주 당첨번호 하나당', 'Per number from last week\'s draw'), `${signPct(P.prev.pct, 2)} <span class="sub">± ${(1.96 * P.prev.se).toFixed(2)}%p</span>`],
            [en('그때까지 가장 많이 나온 번호 10개 중 하나당', 'Per number among the ten drawn most so far'), `${signPct(P.hotEffect.pct, 2)} <span class="sub">± ${(1.96 * P.hotEffect.se).toFixed(2)}%p</span>`],
        ], 'tier-stat tier-glance'),
        pEn('퍼센트는 그 번호가 당첨번호에 들었을 때 5등 당첨 게임이 평균보다 몇 % 많았는지입니다. ± 는 95% 범위입니다. 같은 셈이 1등(6개 모두)에서는 약 두 배로 커집니다(아래 "믿을 만한가").',
            'The percentage is how many more (or fewer) 5th-prize wins there were, on average, when that number was among the winning numbers. ± is the 95% range. The same effect roughly doubles at 1st prize, where all six must match (see "Can it be trusted?" below).', 'note'),
    ];

    const rows = P.order.map((n, i) => {
        const x = num(n);
        return [rank(i + 1), ball(n), `<strong>${signPct(x.pct, 2)}</strong>`, `± ${(1.96 * x.se).toFixed(2)}%p`];
    });
    const ranking = [
        h2En('번호별 순위 (많이 사는 순)', 'All 45 numbers, bought most first'),
        table([['순위', 'Rank'], ['번호', 'Number'], ['5등 게임 차이', '5th-prize wins vs. average'], ['95% 범위', '95% range']], rows, 'tier-stat'),
        pEn(`이웃한 순위는 ± 범위가 겹치는 경우가 많아 순서가 바뀔 수 있습니다. 위아래 끝의 차이는 범위를 크게 넘습니다. 31 이하 번호(생일로 쓸 수 있는 번호)는 평균 ${signPct(birth, 2)}, 32 이상은 ${signPct(high, 2)}입니다.`,
            `Neighbouring ranks often have overlapping ranges and could swap places; the gap between the top and the bottom is far wider than the ranges. Numbers up to 31 (usable as birthdays) average ${signPct(birth, 2)}, and 32 and above ${signPct(high, 2)}.`, 'note'),
    ];

    const latestKo = P.latestNumbers.join(' · ');
    const habits = [
        h2En('지난주 번호는 피하고, 많이 나온 번호는 따라 산다', 'Last week\'s numbers are avoided; frequently drawn numbers are followed'),
        pEn(`당첨번호에 지난주 당첨번호가 하나 들 때마다 5등 게임은 평균 <strong>${signPct(P.prev.pct, 2)}</strong>였습니다. 지난주 번호를 그대로 따라 사는 사람보다 "방금 나온 번호는 또 안 나온다"며 피하는 사람이 더 많다는 뜻입니다. 반대로 그때까지 가장 많이 나온 번호 10개 중 하나가 들 때마다 <strong>${signPct(P.hotEffect.pct, 2)}</strong>였습니다. 통계 사이트에서 "많이 나온 번호"를 보고 고르는 사람이 실제로 있습니다. 어느 쪽이든 그 번호가 다음 회차에 나올 확률은 다른 번호와 같습니다(<a href="blog/cold-numbers-gamblers-fallacy.html">도박사의 오류</a>).`,
            `Each of last week's winning numbers among the winning numbers meant <strong>${signPct(P.prev.pct, 2)}</strong> 5th-prize wins on average: more people avoid a number that "just came up" than copy last week's line. Each of the ten most frequently drawn numbers so far meant <strong>${signPct(P.hotEffect.pct, 2)}</strong>: some people really do pick the "most drawn" numbers that statistics sites show. Either way, those numbers are exactly as likely as any other to come up next (<a href="blog/cold-numbers-gamblers-fallacy.html">the gambler's fallacy</a>).`),
        pEn(`그래서 다음 회차(${P.forRound}회)에는 지난주 번호(${latestKo})가 조금 덜, 지금까지 가장 많이 나온 10개(${P.hot.join(' · ')})가 조금 더 팔린다고 봅니다. 당첨번호가 아니라 사는 사람들 이야기이고, 홈 생성기는 이 두 가지를 더해 셉니다.`,
            `So for the next draw (${P.forRound}) we expect last week's numbers (${latestKo}) to sell a little less and the ten most drawn so far (${P.hot.join(' · ')}) a little more. This is about buyers, not about the draw, and the home page generator includes both.`, 'note'),
    ];

    const trust = [
        h2En('믿을 만한가', 'Can it be trusted?'),
        pEn('같은 계산을 자료를 바꿔 여러 번 해 봤습니다. 우연히 나온 숫자라면 자료를 바꿀 때마다 순위가 뒤섞입니다.',
            'We ran the same calculation on different slices of the data. If the numbers were noise, the ranking would reshuffle every time.'),
        table([['견준 것', 'Comparison'], ['번호 45개 몫의 상관', 'Correlation of the 45 numbers']], [
            [en('5등으로 셈한 것 ↔ 4등(4개 일치)으로 따로 셈한 것', '5th prize ↔ 4th prize (four matched), fitted separately'), `<strong>${P.check.tier4.toFixed(3)}</strong>`],
            [en('홀수 회차만 ↔ 짝수 회차만', 'Odd draws only ↔ even draws only'), `<strong>${P.check.halves.toFixed(3)}</strong>`],
            [en(`${Math.floor(P.check.mid)}회 전 ↔ 뒤`, `Before ↔ after draw ${Math.floor(P.check.mid)}`), `<strong>${P.check.eras.toFixed(3)}</strong>`],
        ], 'tier-stat'),
        pEn('1에 가까울수록 같은 순위가 다시 나온다는 뜻입니다. 사람들의 번호 취향은 십수 년째 거의 그대로입니다.',
            'The closer to 1, the more the same ranking reappears. People\'s taste in numbers has barely changed in well over a decade.', 'note'),
        pEn('1등에도 통하는지 보려고, 홀수 회차로 배운 번호 몫으로 짝수 회차를(거꾸로도) 점수 매기고 실제 1등 · 2등 당첨자 수와 견줬습니다. 점수가 높은 회차, 곧 사람들이 즐겨 사는 번호가 많이 든 회차일수록 1등이 기대보다 많이 나왔습니다.',
            'To check that it carries over to 1st prize, the shares learned from odd draws scored the even draws (and the other way round), and the scores were set against the actual 1st- and 2nd-prize winners. The higher the score, meaning the more popular numbers a draw had, the more 1st-prize winners it had than expected.'),
        table([['당첨번호 인기 점수', 'Popularity of the winning numbers'], ['회차', 'Draws'], ['1등 실제 ÷ 기대', '1st prize: actual ÷ expected'], ['2등 실제 ÷ 기대(중앙값)', '2nd prize: actual ÷ expected (median)']],
            q.map((x, i) => [en(['가장 덜 사는 20%', '그다음 20%', '가운데 20%', '그다음 20%', '가장 많이 사는 20%'][i], ['Least bought 20%', 'Next 20%', 'Middle 20%', 'Next 20%', 'Most bought 20%'][i]),
                fmt(x.rounds), `<strong>${x.first.toFixed(2)}</strong>`, x.second.toFixed(2)]), 'tier-stat'),
        pEn(`포아송 회귀로 맞추면, 당첨번호의 인기 때문에 5등 게임이 1% 많을 때 1등 당첨자는 약 ${f1(fp.c)}%(95% 범위 ${f1(fp.c - 1.96 * fp.seC)}~${f1(fp.c + 1.96 * fp.seC)}%) 많습니다. 5등에서 작아 보이던 번호 몫이 6개를 모두 맞혀야 하는 1등에서는 약 두 배로 커진다는 뜻입니다.`,
            `A Poisson fit says that when a draw's popular numbers mean 1% more 5th-prize wins, there are about ${f1(fp.c)}% (95% range ${f1(fp.c - 1.96 * fp.seC)}–${f1(fp.c + 1.96 * fp.seC)}%) more 1st-prize winners: the small share seen at 5th prize roughly doubles at 1st prize, where all six must match.`, 'note'),
    ];

    const use = [
        h2En('이 숫자로 할 수 있는 것', 'What you can do with this'),
        pEn('당첨 확률은 바꿀 수 없습니다. 어떤 6개를 고르든 1등 확률은 1/8,145,060입니다. 바꿀 수 있는 것은 <strong>1등이 됐을 때 나눠 가질 사람 수</strong>뿐입니다(<a href="blog/why-jackpots-split.html">당첨금이 쪼개지는 이유</a>).',
            'You cannot change the odds: any six numbers have a 1 in 8,145,060 chance of 1st prize. What you can change is <strong>how many people you would share 1st prize with</strong> (<a href="blog/why-jackpots-split.html">why jackpots get split</a>).'),
        table([['조합', 'Combinations'], ['1등 공동 당첨자 수 (평균 조합 = 1)', 'Co-winners at 1st prize (average = 1)'], ['1등이 되면 받는 몫', 'Your share if you win']], [
            [en('덜 팔리는 50%', 'Least bought 50%'), `${P.bands[1].toFixed(2)}${en('배', '×')}`, `${payout(P.bands[1]).toFixed(2)}${en('배', '×')}`],
            [en('덜 팔리는 20%', 'Least bought 20%'), `${P.bands[2].toFixed(2)}${en('배', '×')}`, `${payout(P.bands[2]).toFixed(2)}${en('배', '×')}`],
            [en('덜 팔리는 5%', 'Least bought 5%'), `<strong>${P.bands[3].toFixed(2)}${en('배', '×')}</strong>`, `<strong>${payout(P.bands[3]).toFixed(2)}${en('배', '×')}</strong>`],
        ], 'tier-stat'),
        pEn(`${fmt(TOTAL)}개 조합 모두에 다음 회차(${P.forRound}회) 기준 인기 점수를 매겨 덜 팔리는 쪽부터 잘랐습니다. 받는 몫은 최근 52회 평균 판매량(1등 기대 ${f1(fp.lambda)}명)으로 셈한 어림값입니다.`,
            `Every one of the ${fmt(TOTAL)} combinations was scored for the next draw (${P.forRound}) and cut from the least bought end. The share is an estimate based on average sales over the last 52 draws (${f1(fp.lambda)} expected 1st-prize winners).`, 'note'),
        pEn(`이용권이 있으면 <a href="index.html#gen-share">홈 번호 생성기의 생성 이력</a>에서 번호마다 <strong>1등 예상 당첨금(세전)</strong>을 볼 수 있습니다. 예상 당첨금은 최근 52회 평균 1등 총액(약 ${Math.round(P.firstPrize.pool / 1e8)}억 원)을 함께 당첨될 사람 수의 어림값으로 나눈 값입니다. <a href="mypage.html">마이페이지 내 번호</a>에도 회차별로 나옵니다.`,
            `With a pass, the <a href="index.html#gen-share">history on the home page generator</a> shows an <strong>estimated 1st prize (pre-tax)</strong> for every line. The estimate divides the average 1st-prize total of the last 52 draws (about ${(P.firstPrize.pool / 1e9).toFixed(1)}bn KRW) by the estimated number of people you would share it with. It also appears for each draw in <a href="mypage.html">My numbers</a>.`),
    ];

    const method = [
        h2En('계산 방법과 한계', 'Method and limits'),
        pEn(`회차마다 <code>ln(5등 게임 수 ÷ 기대 게임 수)</code>를 당첨번호 6개의 번호 몫 합 + 시기(3차식) + 지난주 번호 수 + 많이 나온 번호 수로 최소제곱 맞춤했습니다. 기대 게임 수는 판매 게임 수(판매액 ÷ 1,000원) × 182,780 ÷ ${fmt(TOTAL)}입니다(아무 조합이나 정확히 3개가 맞을 경우의 수 C(6,3) × C(39,3) = 182,780). 1게임이 1,000원이 된 88회부터 썼고, 번호 몫은 45개 평균이 0이 되게 맞췄습니다.`,
            `For each draw, <code>ln(5th-prize wins ÷ expected wins)</code> was fitted by least squares to the sum of the six winning numbers' shares plus a time trend (cubic), the count of last week's numbers and the count of most drawn numbers. Expected wins are games sold (sales ÷ 1,000 KRW) × 182,780 ÷ ${fmt(TOTAL)}, where 182,780 = C(6,3) × C(39,3) is the number of combinations matching exactly three. Draws from 88 on are used (when a game started costing 1,000 KRW), and the 45 shares are set to average zero.`),
        pEn('한계: 번호 하나하나의 몫만 셉니다. 같은 조합을 한꺼번에 많이 산 회차(<a href="round/1057.html">1057회</a> 2등 664게임)나 용지에 모양을 그린 조합처럼 조합 통째로 몰리는 일은 이 셈에 다 담기지 않습니다. 영국 로또를 분석한 Baker · McHale(2011, 영국 왕립통계학회지)도 사람들은 번호 하나보다 "비슷한 조합 묶음"을 고른다고 보고했습니다. 자동 · 수동 비율은 회차마다 공개되지 않아 둘을 섞은 전체 판매로 셉니다.',
            'Limits: only each number\'s own share is counted. When a whole combination is bought in bulk (<a href="round/1057.html">draw 1057</a>, 664 2nd-prize wins) or drawn as a shape on the slip, the pile-up is not fully captured. Baker and McHale (2011, Journal of the Royal Statistical Society), studying the UK Lotto, also found that people choose "clusters of similar combinations" rather than single numbers. The share of automatic and manual tickets is not published per draw, so the calculation uses total sales, both mixed.'),
    ];

    const data = [
        h2En('자료 내려받기', 'Download the data'),
        pEn(`<a href="popularity.json">popularity.json</a> · <a href="popularity.csv">popularity.csv</a> — 번호별 몫(%)과 95% 범위, 지난주 · 많이 나온 번호 효과, 검증 수치. 매주 추첨 뒤 이 페이지와 함께 갱신됩니다. 가져다 쓸 때는 출처(lottodraw.kr)를 밝혀 주세요.`,
            `<a href="popularity.json">popularity.json</a> · <a href="popularity.csv">popularity.csv</a> — each number's share (%) with its 95% range, the last-week and most-drawn effects, and the checks. Updated with this page after every draw. Please credit lottodraw.kr if you use it.`),
    ];

    const title = `로또 사람들이 많이 사는 번호 · 번호별 구매 인기 순위 (${span})`;
    const desc = `로또 2~5등 당첨 게임 수로 거꾸로 셈한 번호별 구매 인기 순위(${span}). 가장 많이 사는 번호 ${nList(top3)}, 가장 덜 사는 번호 ${nList(low3)}. 지난주 번호는 덜 사고 많이 나온 번호는 더 삽니다.`;
    return shell({
        file: POPULAR_FILE,
        crumbs: [['index.html#sec-stats', '로또 통계', null, 'Lotto statistics'], [null, '많이 사는 번호', null, 'Numbers people buy']],
        title,
        h1: '사람들이 많이 사는 로또 번호', h1En: 'The Lotto Numbers People Buy Most',
        desc,
        scope: en(`${span} · ${PERIOD} · 매주 추첨 후 자동 갱신 (마지막 갱신 ${UPDATED})`,
            `Draws ${P.first}–${P.last} · ${PERIOD} · updated automatically after each draw (last update ${UPDATED})`),
        lead,
        ld: [{
            '@type': 'Dataset',
            name: title,
            description: desc,
            url: `${SITE}/${POPULAR_FILE}`,
            isAccessibleForFree: true,
            dateModified: UPDATED,
            temporalCoverage: `${(draws.find(d => d.round === P.first) || LATEST).date}/${stats.latestDate}`,
            creator: { '@type': 'Organization', name: 'lottodraw.kr', url: SITE + '/' },
            keywords: ['로또 많이 사는 번호', '로또 인기 번호', '로또 번호 선호도', '로또 공동 당첨', '로또 당첨금 나눔'],
            distribution: [
                { '@type': 'DataDownload', encodingFormat: 'application/json', contentUrl: `${SITE}/popularity.json` },
                { '@type': 'DataDownload', encodingFormat: 'text/csv', contentUrl: `${SITE}/popularity.csv` },
            ],
        }],
        body: [].concat(glance, ranking, habits, trust, use, method, data, [
            pEn('함께 보기: <a href="statistics-frequency.html">많이 나온 번호 순위</a> · <a href="statistics-prize.html">1등 당첨자 수 통계</a> · <a href="statistics-prize-2-3.html">2등 · 3등 당첨금</a> · <a href="blog/why-jackpots-split.html">당첨금이 쪼개지는 이유</a>',
                'See also: <a href="statistics-frequency.html">most drawn numbers</a> · <a href="statistics-prize.html">1st-prize winners</a> · <a href="statistics-prize-2-3.html">2nd and 3rd prizes</a> · <a href="blog/why-jackpots-split.html">why jackpots get split</a>'),
            h2En('다른 로또 통계', 'Other statistics'),
            relatedLinks(POPULAR_FILE),
        ]),
    });
}

// 공개 자료 — 페이지와 같은 숫자. 소수는 줄여 매주 바뀐 만큼만 바뀌게 한다
const r5 = v => Math.round(v * 1e5) / 1e5;
function popularityJson() {
    const P = POP;
    return JSON.stringify({
        name: '로또 6/45 번호별 구매 인기도 (lottodraw.kr)',
        description: '동행복권 공개 자료(회차별 등수별 당첨 게임 수 · 판매액)로 셈한 번호별 구매 인기. pct = 그 번호가 당첨번호에 들었을 때 5등 당첨 게임이 평균보다 몇 % 많았나. 당첨 확률과는 관계없다.',
        url: `${SITE}/${POPULAR_FILE}`,
        updated: UPDATED,
        draws: { first: P.first, last: P.last, count: P.rounds },
        numbers: P.numbers.map(x => ({ number: x.n, rank: x.rank, pct: r5(x.pct), se: r5(x.se) })),
        effects: {
            lastDraw: { pct: r5(P.prev.pct), se: r5(P.prev.se), note: '지난 회차 당첨번호 하나당' },
            mostDrawn10: { pct: r5(P.hotEffect.pct), se: r5(P.hotEffect.se), note: '그때까지 가장 많이 나온 번호 10개 중 하나당' },
        },
        checks: { tier4: r5(P.check.tier4), oddEven: r5(P.check.halves), eras: r5(P.check.eras) },
        firstPrize: { a: r5(P.firstPrize.a), c: r5(P.firstPrize.c), seC: r5(P.firstPrize.seC), lambda: r5(P.firstPrize.lambda), pool: Math.round(P.firstPrize.pool),
            quintiles: P.firstPrize.quintiles.map(x => ({ draws: x.rounds, first: r5(x.first), second: r5(x.second) })) },
        // 홈 생성기 · 마이페이지가 쓰는 다음 회차 기준 값: 번호별 무게(β + 지난주 · 많이 나온 번호 효과), 덜 팔리는 50 · 20 · 5% 경계, 점수 백분위(0~100%)
        generator: {
            forRound: P.forRound, lastDraw: P.latestNumbers, mostDrawn10: P.hot,
            beta: P.b.map(r5), weights: P.w.slice(1).map(r5), cuts: P.cuts.map(r5), percentiles: P.pctl.map(r5),
            meanFactor: r5(P.meanFactor), bands: { 50: r5(P.bands[1]), 20: r5(P.bands[2]), 5: r5(P.bands[3]) },
        },
    }) + '\n';
}
function popularityCsv() {
    return 'number,rank,pct,se\n' + POP.numbers.map(x => [x.n, x.rank, x.pct.toFixed(3), x.se.toFixed(3)].join(',')).join('\n') + '\n';
}

/* ───── 판매점 지도 (store-map.html + store-map-data.json, 2026-10-26) ─────
 * 생성기 · 통계와 따로 둔 페이지. 지도는 브라우저에서 MapLibre(js/vendor/, BSD) + OpenFreeMap(키 없음, OpenStreetMap 자료)로 그린다.
 * 점: 1등 · 2등이 나온 판매점(stores-data.json 의 좌표). 크기는 2등 횟수 + 1등 횟수 × 6 — 1등은 2등보다 6배 드물어
 * 같은 무게로 셈한 "팔린 양의 대리 지표"다. 문구는 판매점 통계 페이지와 같다: 많이 팔린 곳일 가능성이 크다, 어디서 사든 확률은 같다.
 * HTML 에는 시도별 표를 박아 둔다(검색 로봇 · 지도가 안 뜨는 브라우저용). 지도 스크립트 · 모양은 내용 지문(?v=)을 붙여 싣는다.
 */
const STORE_MAP_FILE = 'store-map.html';
const STORE_MAP_TOP_FILE = 'store-map-top50.html';
// LottoHex 전용 주소(2026-11-09 사장님 — 검색에 생성기 · 지도와 따로 나오게). 같은 지도 앱을 LottoHex 화면으로 연다. canonical 은 자기 자신.
// 정적 본문(무엇 · 하는 법 · 규칙 · 포인트 · 이번 주 순위 · 소식)은 lottohex-snapshot.json(tools/fetch-lottohex.js 가 매주 적는 공개 모습)으로 만든다
const LOTTOHEX_FILE = 'lottohex.html';
const LOTTOHEX_SNAP = 'lottohex-snapshot.json';   // 같은 지도를 TOP 50 별로 여는 공유용 주소(2026-10-27) — 공유 이미지만 다르고 canonical 은 store-map.html
const STORE_MAP_DATA = 'store-map-data.json';
// 일반 판매점 층(2단계): shops-all.json(tools/update-all-shops.js, 매주 — 2026-11-23 매달에서) 중 1등 · 2등 기록이 없는 곳. 칩을 켤 때 받는다
const STORE_MAP_ALL = 'store-map-all.json';
const STORE_MAP_ROUNDS = 'store-map-rounds.json';
// 판매점 번호(동행복권 8자리) — 로그인 회원의 "다녀온 곳"을 지도 점과 잇는다. 로그인했을 때만 받는다. w: store-map-data 의 rows 차례, a: store-map-all 의 rows 차례
const STORE_MAP_IDS = 'store-map-ids.json';
// LottoHex(육각 칸 — 2026-11-07 시험판, 처음 이름 "영역"): { 칸 "q,r": [판매점 번호…] } — 폐점은 빼고 1 · 2등 판매점 + 일반 판매점. 칸 나누기는 js/hexgrid.js.
// 서버(worker)가 회원의 "다녀온 곳"을 칸에 넣을 때 이 파일만 읽는다(칸을 직접 계산하지 않는다)
const STORE_MAP_CELLS = 'store-map-cells.json';
const HEX = require(path.join(ROOT, 'js', 'hexgrid.js'));
function storeMapCells(md) {
    const cells = {};
    const put = (lat, lng, id) => { const k = HEX.cellOf(lat, lng); (cells[k] = cells[k] || []).push(id); };
    md.rows.forEach((r, i) => { if (!r[7]) put(r[0], r[1], md.ids[i]); });
    if (md.all) md.all.rows.forEach((r, i) => { if (md.all.ids[i]) put(r[0], r[1], md.all.ids[i]); });
    const keys = Object.keys(cells).sort();
    return { r: HEX.R, note: '로땅 칸(js/hexgrid.js) → 그 칸의 판매점 번호. 폐점 제외', cells: Object.fromEntries(keys.map(k => [k, cells[k].sort()])) };
}
// 블록 번호(2026-11-23 사장님 — "블록 번호를 만들어 두면 여러모로 쓸모 있다", 시·도형): 판매점이 있는 블록마다 "경기-0421"처럼 시·도 + 네 자리.
// 인스타그램 소식 · 해시태그(#경기0421) · 검색창 · 공유 주소(?block=경기-0421)에 쓴다.
// **한 번 붙인 번호는 바꾸지 않는다**: 지난 store-map-blocks.json 을 읽어 번호를 그대로 두고, 새 블록만 그 시·도의 다음 번호를 받는다.
// 판매점이 모두 닫은 블록도 번호는 남긴다(넷째 칸 1 = 지금 판매점 없음). 칸 크기(js/hexgrid.js R)를 바꾸면 블록이 모두 달라지므로 그때는 따로 정한다.
// 처음 붙일 때 차례: 시·도 안에서 시·군·구 가나다 → 북쪽 줄부터 → 같은 줄은 서쪽부터 — 같은 동네 블록끼리 번호가 이어진다.
// 블록의 시·도 · 시·군·구 = 그 블록 판매점이 가장 많은 곳(같으면 가나다 앞), 동 = 블록 가운데에서 가장 가까운 행정동 중심(store-map-places.json, 같은 시·군·구 안에서).
// 시·군·구 · 동 이름은 행정구역이 바뀌면 따라 바뀌어도 된다(번호만 고정).
const STORE_MAP_BLOCKS = 'store-map-blocks.json';
function storeMapBlocks(md, cellsJson) {
    let old = {};
    try { old = JSON.parse(read(STORE_MAP_BLOCKS)).b || {}; } catch (e) { /* 처음 만들 때 */ }
    const info = new Map();   // 판매점 번호 → [시·도, 시·군·구]
    md.rows.forEach((r, i) => { if (md.ids[i]) info.set(md.ids[i], [md.sidoNames[r[5]], r[6] || '']); });
    if (md.all) md.all.rows.forEach((r, i) => { if (md.all.ids[i]) info.set(md.all.ids[i], [md.all.sido[r[3]], r[4] || '']); });
    let P = null;
    try { P = JSON.parse(read(STORE_MAP_PLACES)); } catch (e) { /* 동 이름 없이 */ }
    const dongs = new Map();   // '시·도 시·군·구' → [[동, 경도, 위도]]
    if (P) P.d.forEach(([gi, name, lng, lat]) => {
        const g = P.g[gi], sd = g && P.s[g[0]];
        if (!sd) return;
        const key = sd[0] + ' ' + [g[1], g[2]].filter(Boolean).join(' ');
        if (!dongs.has(key)) dongs.set(key, []);
        dongs.get(key).push([name, lng, lat]);
    });
    const near = (list, lng, lat) => {
        let best = '', bd = Infinity;
        const kx = Math.cos(lat * Math.PI / 180);
        for (const [name, x, y] of list || []) { const d = ((x - lng) * kx) ** 2 + (y - lat) ** 2; if (d < bd) { bd = d; best = name; } }
        return best;
    };
    const top = m => [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'ko'))[0][0];
    const cur = cellsJson.cells, out = {}, maxNo = {}, fresh = [];
    for (const [k, list] of Object.entries(cur)) {
        const sc = new Map(), gc = new Map();
        for (const id of list) { const x = info.get(id); if (!x) continue; sc.set(x[0], (sc.get(x[0]) || 0) + 1); gc.set(x[0] + '\t' + x[1], (gc.get(x[0] + '\t' + x[1]) || 0) + 1); }
        if (!sc.size) continue;
        const sido = top(sc);
        // 1 · 2등 판매점 자료는 시·군·구를 "수원시"까지만, 전국 판매점 자료는 "수원시 영통구"까지 적는다 — "수원시"는 그 아래 구의 몫으로 함께 센다
        const gus = [...gc].filter(([key]) => key.startsWith(sido + '\t')).map(([key, n]) => [key.split('\t')[1], n]);
        const score = new Map(gus.map(([g]) => [g, gus.reduce((t, [g2, n]) => t + (g2 === g || g.startsWith(g2 + ' ') ? n : 0), 0)]));
        let gu = [...score.entries()].sort((a, b) => b[1] - a[1] || b[0].split(' ').length - a[0].split(' ').length || a[0].localeCompare(b[0], 'ko'))[0][0];
        const [lng, lat] = HEX.centerOf(k);
        // 동: 그 시·군·구(구가 빠졌으면 그 시의 모든 구) 안에서 가장 가까운 행정동. 구가 빠졌으면 그 동의 구로 채운다
        let cand = [];
        for (const [key, list] of dongs) if (key === sido + ' ' + gu || key.startsWith(sido + ' ' + (gu ? gu + ' ' : ''))) list.forEach(d => cand.push([d[0], d[1], d[2], key]));
        const dk = near(cand.map(d => [d[0] + '\t' + d[3], d[1], d[2]]), lng, lat);
        const dong = dk ? dk.split('\t')[0] : '';
        if (dk) gu = dk.split('\t')[1].slice(sido.length + 1);
        if (old[k]) out[k] = [old[k][0], gu, dong];
        else fresh.push({ k, sido, gu, dong, lat: Math.round(lat * 1e4), lng });
    }
    for (const [k, v] of Object.entries(old)) {
        const [sd, no] = v[0].split('-');
        maxNo[sd] = Math.max(maxNo[sd] || 0, Number(no));
        if (!out[k]) out[k] = [v[0], v[1], v[2], 1];   // 판매점이 다 닫은 블록 — 번호는 남긴다
    }
    fresh.sort((a, b) => a.sido.localeCompare(b.sido, 'ko') || a.gu.localeCompare(b.gu, 'ko') || b.lat - a.lat || a.lng - b.lng);
    for (const x of fresh) {
        const no = (maxNo[x.sido] || 0) + 1;
        maxNo[x.sido] = no;
        out[x.k] = [x.sido + '-' + String(no).padStart(4, '0'), x.gu, x.dong];
    }
    const keys = Object.keys(out).sort((a, b) => out[a][0].localeCompare(out[b][0], 'ko'));
    return {
        note: '블록 번호: { 칸("q,r", js/hexgrid.js): [번호, 시·군·구, 동, 1이면 지금 판매점 없음] }. 한 번 붙인 번호는 바꾸지 않는다(tools/build-static-stats.js storeMapBlocks). 동은 블록 가운데에서 가장 가까운 행정동',
        en: Object.fromEntries(SIDO.map(x => [x.ko, x.slug[0].toUpperCase() + x.slug.slice(1)])),
        b: Object.fromEntries(keys.map(k => [k, out[k]])),
    };
}
// 위치 인증(2026-11-09): 서버가 "판매점 50m 안"을 판정할 때 쓰는 판매점 좌표 — 공개된 사업장 위치(동행복권), 폐점 제외, 칸 목록과 같은 판매점.
// { 판매점 번호: [위도, 경도, 지역 번호, 표시?] } 소수 다섯째 자리(약 1m).
// 칭호(2026-11-09, worker/src/titles.js)도 이 파일로 센다: regions[지역 번호] = [시·도, 시·군·구, 칭호에 쓰는 이름]. 시·군·구는 주소의 첫 낱말
// ("수원시 장안구" → "수원시"), 세종은 시·도 이름. 여러 시·도에 같은 이름이 있으면(중구 · 동구 …) 이름에 시·도를 붙인다("대구 중구").
// 표시(비트 — 둘 이상이면 더한 값): 1 섬(울릉 · 옹진 · 신안 · 완도군), 2 고속도로 휴게소(상호에 "휴게소"), 4 이색 판매점(지도 🏆 목록 md.fun — 2026-12-11 인디아나존스) — 숨은 칭호
const STORE_MAP_GEO = 'store-map-geo.json';
// 이번 회차(가장 최근 추첨) 1등 · 2등 판매점 번호 — Worker 가 LottoHex 추가 보상(POINTS.weekWin1 · weekWin2)에 쓴다(2026-12-03 사장님). 다음 추첨 뒤 정기 갱신이 바꾼다
const STORE_MAP_WEEK = 'store-map-week.json';
// 검색창 지역 찾기(2026-11-10): tools/make-places.mjs 가 행정동 경계(SGIS · vuski/admdongkor, CC BY 4.0)에서 이름 · 위치만 뽑아 한 번 만든 파일. 매주 다시 만들지 않는다
const STORE_MAP_PLACES = 'store-map-places.json';
// 역(2026-11-10): tools/make-stations.mjs 가 OpenStreetMap(ODbL)에서 뽑아 한 번 만든 파일 — 검색창 역 찾기 · 지도 역 표시
const STORE_MAP_STATIONS = 'store-map-stations.json';
const STORE_MAP_LINES = 'store-map-lines.json';   // 전철 노선 선(같은 스크립트, 실제 선로 모양 · 노선 색)
// 학교(2026-12-11): tools/make-schools.mjs 가 OpenStreetMap(ODbL)에서 뽑아 한 번 만든 파일 — 검색창 학교 찾기
const STORE_MAP_SCHOOLS = 'store-map-schools.json';
const ISLAND_GU = /^(울릉군|옹진군|신안군|완도군)$/;
function storeMapGeo(md) {
    const out = {}, r5 = v => Math.round(v * 1e5) / 1e5;
    const pts = [];
    md.rows.forEach((r, i) => { if (!r[7] && md.ids[i]) pts.push([md.ids[i], r[0], r[1], md.sidoNames[r[5]], r[6], r[4]]); });
    if (md.all) md.all.rows.forEach((r, i) => { if (md.all.ids[i]) pts.push([md.all.ids[i], r[0], r[1], md.all.sido[r[3]], r[4], r[2]]); });
    const guOf = (si, gu) => String(gu || '').trim().split(/\s+/)[0] || si;
    const sidoOfGu = new Map();
    pts.forEach(([, , , si, gu]) => { const g = guOf(si, gu); if (!sidoOfGu.has(g)) sidoOfGu.set(g, new Set()); sidoOfGu.get(g).add(si); });
    const regions = [], rIdx = new Map();
    pts.map(([, , , si, gu]) => [si, guOf(si, gu)]).sort((a, b) => (a[0] + ' ' + a[1]).localeCompare(b[0] + ' ' + b[1], 'ko')).forEach(([si, g]) => {
        const k = si + ' ' + g;
        if (rIdx.has(k)) return;
        rIdx.set(k, regions.length);
        regions.push([si, g, sidoOfGu.get(g).size > 1 || g === si ? (g === si ? si : si + ' ' + g) : g]);
    });
    const funIds = new Set();   // 이색 판매점(두 곳 짝은 둘 다)
    for (const f of md.fun || []) for (const ref of [f.ref, f.ref2]) if (ref) { const id = ref[0] === 'w' ? md.ids[ref[1]] : md.all && md.all.ids[ref[1]]; if (id) funIds.add(id); }
    for (const [id, lat, lng, si, gu, name] of pts) {
        const g = guOf(si, gu), flag = (ISLAND_GU.test(g) ? 1 : 0) | (/휴게소/.test(name || '') ? 2 : 0) | (funIds.has(id) ? 4 : 0);
        out[id] = [r5(lat), r5(lng), rIdx.get(si + ' ' + g)].concat(flag ? [flag] : []);
    }
    const keys = Object.keys(out).sort();
    return { note: '판매점 번호 → [위도, 경도, 지역 번호, 표시(비트: 1 섬 · 2 휴게소 · 4 이색 판매점)] (공개된 사업장 위치, 폐점 제외). 위치 인증 50m 판정 · 칭호용', regions, stores: Object.fromEntries(keys.map(k => [k, out[k]])) };
}
// 좌표가 있는 판매점이 1,000곳을 넘을 때만 지도 페이지 · 링크를 만든다(좌표를 받기 전 자료에서는 만들지 않는다)
const STORE_MAP_READY = () => !!(STORES && Object.values(STORES.d.shops).filter(sh => typeof sh[4] === 'number').length > 1000);
const fingerprint = f => require('crypto').createHash('sha1').update(fs.readFileSync(path.join(ROOT, f))).digest('hex').slice(0, 8);

// 지도 자료: [위도, 경도, 1등, 2등, 상호, 시도 번호, 시군구, 폐점, 자동, 수동, 반자동] — 1등 많은 곳이 뒤(위에 그려지게)
function storeMapData() {
    const S = STORES;
    const sidoNames = [...new Set(S.all.map(x => x.sido).filter(s => s && s !== '인터넷'))].sort();
    const rows = [];
    let noCoord = 0;
    for (const x of S.all) {
        if (x.sido === '인터넷') continue;
        const sh = S.shop(x.id);
        if (typeof sh[4] !== 'number' || typeof sh[5] !== 'number') { noCoord++; continue; }
        // 좌표는 소수 4자리(약 10m)로, 끝의 0(폐점 아님 · 방식 0)은 빼서 파일을 줄인다 — 화면은 빈 칸을 0으로 읽는다
        const row = [Math.round(sh[4] * 1e4) / 1e4, Math.round(sh[5] * 1e4) / 1e4, x.n1, x.n2, x.name, sidoNames.indexOf(x.sido), x.gu || '', x.closed ? 1 : 0, x.A, x.M, x.S];
        while (row.length > 7 && !row[row.length - 1]) row.pop();
        rows.push({ id: x.id, row });
    }
    rows.sort((a, b) => (a.row[2] - b.row[2]) || (a.row[3] - b.row[3]));
    // 판매점별 당첨 회차(카드를 처음 열 때 받는 store-map-rounds.json) — 지도 자료와 같은 차례.
    // 1등은 회차 × 4 + 방식(0 모름 · 1 자동 · 2 수동 · 3 반자동), 2등은 회차. 둘 다 최근 회차부터
    const won = new Map();
    const at = id => { if (!won.has(id)) won.set(id, [[], []]); return won.get(id); };
    for (const r of S.rounds) {
        const rec = S.d.rounds[r];
        for (const [id, how] of rec.w1) at(id)[0].push(r * 4 + ({ A: 1, M: 2, S: 3 }[how] || 0));
        for (const id of rec.w2) at(id)[1].push(r);
    }
    const rounds = rows.map(({ id }) => (won.get(id) || [[], []]).map(a => a.slice().reverse()));
    const netWon = won.get('51100000');   // 0등(동행복권 인터넷)도 카드에 회차를 보인다
    const md = { rows: rows.map(x => x.row), ids: rows.map(x => x.id), rounds, netRounds: netWon ? netWon.map(a => a.slice().reverse()) : null, noCoord, sidoNames, all: storeMapAll(sidoNames) };
    md.fun = storeMapFun(md);
    return md;
}
// 이색 판매점(2026-10-26 사장님): 끝과 끝 · 외딴 곳 · 1등끼리 가장 가까운 곳 등. 지도의 "🏆 이색 판매점" 목록 · 별 표시 · 블로그 글이 쓴다.
// 문을 연 판매점(폐점 제외)만. ref: 지도에서 열 카드 — ['w', 지도 자료 행] 또는 ['a', 일반 판매점 행]
function storeMapFun(md) {
    const S = STORES;
    const pts = [];
    md.rows.forEach((r, i) => { if (!r[7]) pts.push({ lat: r[0], lng: r[1], w1: r[2], w2: r[3], name: r[4], sido: md.sidoNames[r[5]], gu: r[6], ref: ['w', i] }); });
    if (md.all) md.all.rows.forEach((r, i) => pts.push({ lat: r[0], lng: r[1], w1: 0, w2: 0, name: r[2], sido: md.all.sido[r[3]], gu: r[4], ref: ['a', i] }));
    if (pts.length < 1000) return [];
    const rad = Math.PI / 180;
    const dist = (a, b) => 6371e3 * Math.hypot((b.lng - a.lng) * rad * Math.cos((a.lat + b.lat) / 2 * rad), (b.lat - a.lat) * rad);
    const place = x => [x.sido, x.gu].filter(Boolean).join(' ');
    const won = x => (x.w1 ? `1등 ${x.w1}번` : '') + (x.w1 && x.w2 ? ' · ' : '') + (x.w2 ? `2등 ${x.w2}번` : '') || '1등 · 2등 기록 없음';
    const wonEn = x => (x.w1 ? `${x.w1} × 1st` : '') + (x.w1 && x.w2 ? ' · ' : '') + (x.w2 ? `${x.w2} × 2nd` : '') || 'no 1st or 2nd prize yet';
    const by = (k, sign) => pts.reduce((m, x) => (!m || sign * (x[k] - m[k]) < 0 ? x : m), null);
    const item = (key, icon, title, titleEn, x, text, textEn, zoom) => ({ key, icon, title, titleEn, name: x.name, place: place(x), lat: x.lat, lng: x.lng, ref: x.ref, text, textEn, zoom: zoom || 14 });
    const out = [];
    const s = by('lat', 1), n = by('lat', -1), w = by('lng', 1), e = by('lng', -1);
    out.push(item('south', '⬇️', '가장 남쪽 판매점', 'Southernmost', s, `북위 ${s.lat.toFixed(2)}° · ${won(s)}`, `${s.lat.toFixed(2)}°N · ${wonEn(s)}`));
    out.push(item('north', '⬆️', '가장 북쪽 판매점', 'Northernmost', n, `북위 ${n.lat.toFixed(2)}° · ${won(n)}`, `${n.lat.toFixed(2)}°N · ${wonEn(n)}`));
    out.push(item('west', '⬅️', '가장 서쪽 판매점', 'Westernmost', w, `동경 ${w.lng.toFixed(2)}° · ${won(w)}`, `${w.lng.toFixed(2)}°E · ${wonEn(w)}`));
    out.push(item('east', '➡️', '가장 동쪽 판매점', 'Easternmost', e, `동경 ${e.lng.toFixed(2)}° · ${won(e)}`, `${e.lng.toFixed(2)}°E · ${wonEn(e)}`));
    // 가장 외딴 곳: 가장 가까운 다른 판매점까지가 가장 먼 곳(위도 0.5° 띠로 거른다)
    const byLat = pts.slice().sort((a, b) => a.lat - b.lat);
    let far = null;
    byLat.forEach((a, i) => {
        let m = Infinity;
        for (let j = i - 1; j >= 0 && a.lat - byLat[j].lat < 2; j--) m = Math.min(m, dist(a, byLat[j]));
        for (let j = i + 1; j < byLat.length && byLat[j].lat - a.lat < 2; j++) m = Math.min(m, dist(a, byLat[j]));
        if (!far || m > far.m) far = { x: a, m };
    });
    out.push(item('remote', '🏝️', '가장 외딴 판매점', 'Most remote', far.x, `가장 가까운 판매점까지 ${Math.round(far.m / 1000)}km · ${won(far.x)}`, `${Math.round(far.m / 1000)} km to the next retailer · ${wonEn(far.x)}`, 12));
    // 1등이 나온 판매점끼리 가장 가까운 두 곳(같은 자리 · 1m 안은 빼고)
    const w1 = byLat.filter(x => x.w1 > 0);
    let pair = null;
    w1.forEach((a, i) => { for (let j = i + 1; j < w1.length && (w1[j].lat - a.lat) * 111320 < 300; j++) { const d = dist(a, w1[j]); if (d > 1 && (!pair || d < pair.d)) pair = { a, b: w1[j], d }; } });
    if (pair) out.push(Object.assign(item('pair', '👯', '1등 판매점끼리 가장 가까운 곳', 'Closest 1st-prize pair', pair.a,
        `${pair.a.name} ↔ ${pair.b.name}, ${Math.round(pair.d)}m 거리 · 두 곳 다 1등이 나왔습니다`, `${pair.a.name} ↔ ${pair.b.name}, ${Math.round(pair.d)} m apart · both sold a 1st prize`, 17),
        { name: `${pair.a.name} · ${pair.b.name}`, ref2: pair.b.ref }));   // ref2: 짝의 다른 한 곳(칭호 표시 — storeMapGeo)
    // 판매점이 가장 몰린 곳(1등이 나온 곳 둘레 500m)
    let dense = null;
    w1.forEach(a => { let c = 0; for (const b of byLat) if (Math.abs(b.lat - a.lat) < 0.005 && dist(a, b) < 500) c++; if (!dense || c > dense.c) dense = { a, c }; });
    out.push(item('dense', '🏙️', '판매점이 가장 몰린 곳', 'Densest spot', dense.a, `이 판매점 둘레 500m 안에 판매점 ${dense.c}곳`, `${dense.c} retailers within 500 m`, 15));
    // 고속도로 휴게소 중 1등이 가장 많이 나온 곳
    const rest = pts.filter(x => /휴게소/.test(x.name) && x.w1 > 0).sort((a, b) => b.w1 - a.w1)[0];
    if (rest) out.push(item('rest', '🛣️', '1등이 가장 많이 나온 휴게소', 'Top highway rest stop', rest, `${won(rest)} · 휴게소 판매점 ${pts.filter(x => /휴게소/.test(x.name)).length}곳 중`, `${wonEn(rest)} · among ${pts.filter(x => /휴게소/.test(x.name)).length} rest-stop retailers`));
    // 섬(울릉 · 옹진 · 신안 · 완도)에서 1등이 나온 판매점
    const isle = pts.filter(x => /^(울릉군|옹진군|신안군|완도군)$/.test(x.gu) && x.w1 > 0).sort((a, b) => b.w1 - a.w1)[0];
    if (isle) out.push(item('island', '⛴️', '섬에서 1등이 나온 판매점', '1st prize on an island', isle, `${place(isle)} · ${won(isle)}`, `${wonEn(isle)}`, 13));
    return out.map(x => Object.assign(x, { lat: Math.round(x.lat * 1e4) / 1e4, lng: Math.round(x.lng * 1e4) / 1e4 }));
}

// 일반 판매점: [위도, 경도, 상호, 시도 번호, 시군구] — 1등 · 2등 판매점(폐점 포함)은 위 자료에 있으니 뺀다
function storeMapAll(sidoNames) {
    if (!ALL_SHOPS) return null;
    const sido = sidoNames.slice();
    const rows = [], ids = [];
    for (const [id, sh] of Object.entries(ALL_SHOPS.shops)) {
        if (STORES.d.shops[id]) continue;
        const [name, si, gu, lat, lng] = sh;
        // 시도 없는 인터넷 창구(예: '인쇄복권-인터넷' — 동행복권 본사 자리)는 찾아갈 수 있는 가게가 아니고 지도의 '0등'과 겹친다(2026-10-28 사장님)
        if (!si && /인터넷/.test(name)) continue;
        if (!sido.includes(si)) sido.push(si);
        rows.push([Math.round(lat * 1e4) / 1e4, Math.round(lng * 1e4) / 1e4, name, sido.indexOf(si), gu || '']);
        ids.push(id);
    }
    return { updated: ALL_SHOPS.updated, total: Object.keys(ALL_SHOPS.shops).length, sido, rows, ids };
}

// 화면 전체가 지도인 페이지(2026-10-26 사장님 결정): 머리글 · 메뉴 · 바닥글 없이 지도와 "생성기로 돌아가기" 하나.
// 설명 · 시도별 표는 왼쪽 아래 "시도별 · 안내" 창 안에 HTML 로 둔다(검색 로봇이 읽고, 지도가 안 뜨는 브라우저도 본다)
// 지도 TOP 50(2026-10-29 사장님 — 검색 로봇이 지도 그림 속 이름을 못 읽으니 글로도): js/store-map.js 의 computeProps · renderTop 과 같은 규칙.
// 1등 횟수(자동 · 수동 · 반자동 모두) 많은 순, 같으면 2등 많은 순, 폐점 제외. 맨 위 "0등" 동행복권 인터넷 판매(화면과 같다).
// 화면이 자료를 받아 같은 모양으로 다시 그리므로 두 번 나오거나 깜빡이지 않는다
const NET_ID = '51100000';
function storeMapTop(md) {
    const rows = md.rows;
    const top = rows.map((r, i) => i).filter(i => rows[i][2] > 0 && !rows[i][7])
        .sort((a, b) => (rows[b][2] - rows[a][2]) || (rows[b][3] - rows[a][3])).slice(0, 50)
        .map((i, k) => { const r = rows[i]; return { rank: k + 1, i, id: md.ids[i], name: r[4], place: [md.sidoNames[r[5]], r[6]].filter(Boolean).join(' '), w1: r[2], w2: r[3] }; });
    return { net: STORES.net ? { n1: STORES.net.n1, n2: STORES.net.n2 } : null, top };
}
function storeMapTopHtml(t) {
    return (t.net ? `<li class="is-zero"><button type="button" data-net="1"><span class="sm-rank">0</span><span class="sm-tname">동행복권 인터넷 판매<small>인터넷 · 동행복권 본사(서초구)</small></span><span class="sm-tcnt"><b>${t.net.n1}</b>번<small>2등 ${fmt(t.net.n2)}</small></span></button></li>` : '') +
        t.top.map(x => `<li><button type="button" data-i="${x.i}"><span class="sm-rank">${x.rank}</span><span class="sm-tname">${esc(x.name)}<small>${esc(x.place)}</small></span><span class="sm-tcnt"><b>${x.w1}</b>번<small>2등 ${x.w2}</small></span></button></li>`).join('');
}
// 같은 목록을 구조화 데이터로(ItemList). 0등이 1번, TOP 1위가 2번 … (화면 차례 그대로). 주소는 그 판매점 카드가 열리는 지도 주소
function storeMapTopLd(t) {
    const items = (t.net ? [{ name: '동행복권 인터넷 판매 (0등 · 인터넷 · 1등 ' + t.net.n1 + '번)', id: NET_ID }] : [])
        .concat(t.top.map(x => ({ name: `${x.name} (${x.place} · 1등 ${x.w1}번)`, id: x.id })));
    return { '@type': 'ItemList', name: '로또 1등 판매점 TOP 50', description: '1등이 가장 많이 나온 로또 판매점 50곳(맨 위는 동행복권 인터넷 판매). 많이 팔린 곳일 가능성이 클 뿐, 어디서 사든 1등 확률은 1/8,145,060으로 같습니다.',
        itemListOrder: 'https://schema.org/ItemListOrderDescending', numberOfItems: items.length,
        itemListElement: items.map((x, k) => ({ '@type': 'ListItem', position: k + 1, name: x.name, url: SHOP_PAGES && /^\d+$/.test(x.id) ? `${SITE}/${shopFile(x.id)}` : `${SITE}/${STORE_MAP_FILE}?shop=${x.id}` })) };
}


// ───── LottoHex 전용 페이지(lottohex.html) ─────
function lottohexSnap() {
    try { return JSON.parse(read(LOTTOHEX_SNAP)); } catch (e) { return null; }
}
const LH_POINTS = { visit: 10, daily: 50, rank: [1000, 500, 300, 100], win1: 30, win2: 10, hold: 0.5 };   // worker/src/community.js POINTS 와 같게(visit · visitDaily · terrRank · weekWin1 · weekWin2 · holdVisit)
function lhSeason(id) {
    const m = /^(\d{4})Q([1-4])$/.exec(id || '');
    if (!m) return { ko: id || '', en: id || '', endKo: '', endEn: '' };
    const q = +m[2], endM = q * 3, endD = [31, 30, 30, 31][q - 1];
    return { ko: `${m[1]}년 ${q}분기`, en: `Q${q} ${m[1]}`, endKo: `${endM}월 ${endD}일 24시`, endEn: `midnight, ${endD} ${['March', 'June', 'September', 'December'][q - 1]} (KST)` };
}
// 칸(차지된 것) → 시도: 그 칸 판매점들의 시도 중 가장 많은 것
function lhSidoCounts(md, keys) {
    let cells;
    try { cells = JSON.parse(read(STORE_MAP_CELLS)).cells; } catch (e) { return []; }
    const sidoOf = new Map();
    md.ids.forEach((id, i) => sidoOf.set(id, md.sidoNames[md.rows[i][5]]));
    if (md.all) md.all.ids.forEach((id, i) => sidoOf.set(id, md.all.sido[md.all.rows[i][3]]));
    const n = new Map();
    for (const k of keys) {
        const c = new Map();
        for (const id of cells[k] || []) { const sd = sidoOf.get(id); if (sd) c.set(sd, (c.get(sd) || 0) + 1); }
        const best = [...c.entries()].sort((a, b) => b[1] - a[1])[0];
        if (best) n.set(best[0], (n.get(best[0]) || 0) + 1);
    }
    return [...n.entries()].sort((a, b) => b[1] - a[1]);
}
function lhRankList(rank) {
    return '<ol class="sm-terr-rank sm-hexabout-rank">' + rank.map((r, i) => `<li><span class="sm-rk-n">${i + 1}</span><span class="sm-rk-nick">${esc(r.nick || '(탈퇴한 회원)')}</span>` +
        `<span class="sm-rk-v" data-i18n-en="${fmt(r.cells)} block${r.cells === 1 ? '' : 's'} · ${fmt(r.stores)} retailer${r.stores === 1 ? '' : 's'}">블록 ${fmt(r.cells)} · ${fmt(r.stores)}곳</span></li>`).join('') + '</ol>';
}
function lottohexAboutHtml(md, snap) {
    let total = 0;
    try { total = Object.keys(JSON.parse(read(STORE_MAP_CELLS)).cells).length; } catch (e) { /* 칸 목록 없음 */ }
    const [p1, p2, p3, p4] = LH_POINTS.rank;
    const li = (ko, english) => `<li data-i18n-en="${esc(english)}">${ko}</li>`;
    let week = '';
    if (snap) {
        const s = lhSeason(snap.season && snap.season.id), held = (snap.cells || []).length;
        const sido = lhSidoCounts(md, snap.cells || []).slice(0, 5);
        week = `<h2 data-i18n-en="${esc(`LottoHex this week (as of ${snap.at})`)}">이번 주 로땅 (${esc(snap.at)} 기준)</h2>` +
            pEn(`참여 ${fmt(snap.players)}명 · 차지된 블록 ${fmt(held)}개` + (total ? ` / 전체 ${fmt(total)}블록 · 회색지대 ${fmt(Math.max(0, total - held))}블록` : '') + '.',
                `${fmt(snap.players)} players · ${fmt(held)} blocks held` + (total ? ` of ${fmt(total)} · ${fmt(Math.max(0, total - held))} in the grey zone` : '') + '.') +
            (sido.length ? pEn('블록이 많이 차지된 지역: ' + sido.map(([k, v]) => `${esc(k)} ${fmt(v)}블록`).join(' · ') + '.',
                'Regions with the most blocks held: ' + sido.map(([k, v]) => `${esc(k)} ${fmt(v)}`).join(' · ') + '.') : '') +
            `<h3 data-i18n-en="${esc(`Map ranking · ${s.en} · final at ${s.endEn}`)}">Map 랭킹 · ${s.ko} · ${s.endKo}에 확정</h3>` +
            (snap.rank && snap.rank.length ? lhRankList(snap.rank)
                : pEn('아직 블록을 차지한 사람이 없습니다. 판매점 한 곳만 다녀와도 회색지대의 블록을 차지합니다.', 'No one holds a block yet. A single verified visit takes a grey-zone block.')) +
            (snap.last && snap.last.rank && snap.last.rank.length ? `<h3 data-i18n-en="${esc(lhSeason(snap.last.id).en + ' final ranking')}">${lhSeason(snap.last.id).ko} 확정 순위</h3>` + lhRankList(snap.last.rank) : '');
    }
    return `<details class="sm-hexabout" id="sm-hexabout" open>
            <summary data-i18n-en="About LottoHex · this week">로땅 안내 · 이번 주</summary>
            <div class="sm-hexabout-body">
            <h2 data-i18n-en="What is LottoHex?">로땅이란?</h2>
            ${pEn('로땅(로또 땅따먹기, 옛 이름 로또헥스)은 로또 판매점 지도 위 육각형 블록(가운데서 꼭짓점까지 0.6km, 끝에서 끝까지 걸어서 15분쯤)을 차지하는 무료 땅따먹기 게임입니다. 판매점 50m 안에서 판매점 카드의 "점령하기!"를 누르면 위치로 인증됩니다. 블록 안에서 다녀온 판매점이 가장 많은 사람이 그 블록의 주인이 됩니다. 복권을 살 필요는 없습니다.',
                'LottoHex is a free turf game on the lotto retailer map: the map is split into hexagon blocks (0.6 km centre to corner, about a 15-minute walk across). Tap "Capture!" on a retailer\'s card within 50 m of it and your visit is verified by location; whoever has visited the most retailers in a block holds it. No purchase needed.')}
            <h2 data-i18n-en="How to play">하는 법</h2>
            <ol>
                ${li('구글로 로그인하고 별명을 정합니다.', 'Sign in with Google and choose a nickname.')}
                ${li('로땅 참여에 동의합니다(만 19세 이상). 위치정보 서비스 이용에도 따로 동의합니다.', 'Agree to join LottoHex (19 or older). Agree separately to the location-based service.')}
                ${li(`판매점 50m 안에서 카드의 "점령하기!"를 누릅니다. 위치로 확인되면 다녀온 곳으로 기록되고 ${LH_POINTS.visit}P를 받습니다.`, `Within 50 m of a retailer, tap "Capture!" on its card. Once your location is verified it is recorded and you earn ${LH_POINTS.visit} pts.`)}
                ${li('블록을 빼앗기면 그 블록 판매점에서 "오늘 또 다녀왔어요"로 되찾습니다(같은 판매점은 하루 한 번).', 'Lost a block? Win it back with "Visited again today" at a retailer in it (once a day per retailer).')}
            </ol>
            <h2 data-i18n-en="Rules">규칙</h2>
            <ul>
                ${li('같은 수면 그 블록에 더 최근에 다녀온 사람이 차지합니다. 주인 없는 블록은 회색지대로, 지도에 옅은 회색으로 보입니다.', 'On a tie, whoever visited the block most recently holds it. Blocks no one holds are the grey zone, shown in light grey.')}
                ${li('남의 블록을 빼앗으면 7일 동안 3D 지도에서 그 블록 위에 ⚔️ 가 섭니다.', 'Take a block from another player and ⚔️ stands over it on the 3D map for 7 days.')}
                ${li('블록은 비우지 않습니다. 분기(1 · 4 · 7 · 10월 1일 0시)마다 그때의 Map 랭킹을 확정해 남깁니다.', 'Blocks are never cleared. At the start of each quarter the Map ranking is finalised and kept.')}
                ${li('모두에게 보이는 것: 블록 주인 별명 · 블록 모양(빛 벽 포함) · 블록별 다녀온 판매점 수 · Map 랭킹 · 점령 소식(별명과 몇 번째 블록인지만) · 빼앗긴 블록(7일 동안 빼앗은 사람과 빼앗긴 사람 별명, 3D 의 ⚔️ 를 누르면) · 칭호 소식(별명과 칭호 이름 — 지역 · 숨은 칭호는 이름 없이). 어느 판매점을 언제 다녀왔는지는 보이지 않습니다.', 'What everyone can see: block holders\' nicknames, block skins (including light walls), visit counts per block, the Map ranking, capture news (only the nickname and how many blocks they now hold), taken blocks (for 7 days, who took it from whom — tap ⚔️ on the 3D map) and title news (nickname and title name; area and hidden titles without their names). Which retailers you visited, and when, is never shown.')}
                ${li('폐점한 판매점은 세지 않습니다. 어디서 사든 1등 확률은 1/8,145,060으로 같습니다.', 'Closed retailers do not count. Your chance of 1st prize is 1 in 8,145,060 wherever you buy.')}
            </ul>
            <h2 data-i18n-en="Points">포인트</h2>
            <ul>
                ${li(`위치로 인증한 다녀온 곳: 한 번에 ${LH_POINTS.visit}P(같은 판매점은 하루 한 번, 하루 ${LH_POINTS.daily}P까지)`, `Visits verified by location: ${LH_POINTS.visit} pts each (once a day per retailer, up to ${LH_POINTS.daily} pts a day)`)}
                ${li(`추가 보상: 이번 주(가장 최근 추첨) 1등 판매점 +${LH_POINTS.win1}P · 2등 판매점 +${LH_POINTS.win2}P(같은 회차에 판매점마다 한 번), 내가 점령 중인 블록의 판매점 +${LH_POINTS.hold}P — 위 방문 포인트를 받은 인증에만 붙습니다`, `Bonus: this week\'s (latest draw) 1st-prize retailer +${LH_POINTS.win1} pts · 2nd-prize retailer +${LH_POINTS.win2} pts (once per retailer per draw), a retailer in a block you hold +${LH_POINTS.hold} pts — only on visits that earn the visit points above`)}
                ${li('점령 포인트: 지금 차지한 블록 하나에 하루 0.1P(매일 0시 무렵 그때 차지한 블록으로 셉니다, 운영자 제외)', 'Block points: 0.1 pts a day for each block you hold (counted just after midnight each day from the blocks held then; operators excluded)')}
                ${li(`분기 확정 순위: 1위 ${fmt(p1)}P · 2위 ${p2}P · 3위 ${p3}P · 4~10위 ${p4}P(운영자 제외)`, `Quarterly final ranking: 1st ${fmt(p1)} · 2nd ${p2} · 3rd ${p3} · 4th–10th ${p4} pts (operators excluded)`)}
                ${li('마일스톤: 다녀온 판매점 · 다녀온 블록 · 다녀온 시·도 · 차지한 블록(최대)이 단계에 이를 때마다 10~500P(단계마다 한 번)', 'Milestones: 10–500 pts each time retailers visited, blocks visited, provinces visited or most blocks held reaches a new step (once per step)')}
                ${li('포인트로 블록 모양을 바꾸거나(30P), 영역 빛 벽을 사거나(300P — 3D에서 내 영역 테두리가 빛나고 모두에게 보입니다), 최근 5개월 통계 이용권을 열 수 있습니다(1일 30P · 이번 회차 70P · 30일 300P). 현금으로 바꿀 수 없습니다.', 'Spend points on a new block skin (30 pts), the territory light wall (300 pts — your territory edge glows in 3D for everyone) or a pass for the last five months of statistics (1 day 30 · single draw 70 · 30 days 300 pts). Points cannot be exchanged for cash.')}
            </ul>
            <h2 data-i18n-en="Titles">칭호</h2>
            <ul>
                ${li('인증한 방문으로 칭호를 얻어 칭호 도감에 모읍니다: 방문(초보탐험가 · 동네 탐험가 …), 영역(첫 깃발 · 세력확장자 · 영주 …), 블록 모양(삼각지 · 일자 진격 · 왕지렁이 · 벌집 · 도넛 …), 지역(마포구 단골 · 전문가 · 터줏대감, 시·도 완주, 팔도유람), 지주(한 시·도 블록의 3 · 10 · 25 · 50%를 동시에 차지 — 지주_대전시 · 대지주 · 맹주 · 지배자), 숨은 칭호', 'Verified visits earn titles for your collection: visits (Rookie Explorer …), territory (First Flag, Expansionist, Lord …), block shapes (Triangle, Straight Ahead, Giant Worm, Honeycomb, Donut …), regions (district Regular · Expert · Local Legend, province Complete, Grand Tour), landowner (hold 3 · 10 · 25 · 50% of a province\'s blocks at once — Daejeon Landowner, Great Landowner, Overlord, Ruler) and hidden titles')}
                ${li('얻은 칭호 하나를 골라 별명 앞에 달면 Map 랭킹 · 블록 · 회원 랭킹 페이지에 보입니다.', 'Pick one of your titles to show before your nickname on the Map ranking, blocks and the member ranking page.')}
            </ul>
            ${week}
            ${pEn(`함께 보기: <a href="${STORE_MAP_FILE}">로또 판매점 지도</a> · <a href="${STORES_FILE}">1등 판매점 통계</a> · <a href="terms.html#location">이용약관 위치기반서비스</a> · <a href="privacy.html#location">개인정보 처리방침 개인위치정보</a>`,
                `See also: <a href="${STORE_MAP_FILE}">lotto retailer map</a> · <a href="${STORES_FILE}">1st-prize retailer statistics</a> · <a href="terms.html#location">terms: location-based service</a> · <a href="privacy.html#location">privacy: location information</a>`, 'sm-small')}
            </div>
        </details>`;
}

function storeMapPage(md, variant) {
    const top = variant === true || variant === 'top', hex = variant === 'hex';   // TOP 50 공유 주소 · 로땅 전용 주소
    const S = STORES;
    const { first, last } = S;
    const sidoRows = [...S.sido.entries()].filter(([k]) => k !== '기타').sort((a, b) => b[1].w1 - a[1].w1);
    const net = S.net;
    const snap = hex ? lottohexSnap() : null;
    const title = hex ? '로땅(로또 땅따먹기) · 로또 판매점 땅따먹기 — 육각 블록 차지 · Map 랭킹 | lottodraw.kr'
        : top ? `로또 판매점 TOP 50 지도 · 1등이 가장 많이 나온 50곳 (${first}~${last}회) | lottodraw.kr`
        : `로또 판매점 지도 · 1등 · 2등 나온 곳 전국 지도 (${first}~${last}회) | lottodraw.kr`;
    const desc = hex ? '로땅(로또 땅따먹기, 옛 이름 로또헥스)은 로또 판매점에 직접 다녀와 위치로 인증하고, 지도 위 육각형 블록을 차지하는 무료 땅따먹기 게임입니다. 블록 안에서 다녀온 판매점이 가장 많은 사람이 주인이 되고, 분기마다 Map 랭킹을 확정해 1~10위에 포인트를 드립니다. 복권을 살 필요는 없습니다.'
        : top ? `로또 1등이 가장 많이 나온 판매점 50곳을 지도 위 별로 봅니다(${first}~${last}회, 매주 갱신). 많이 팔린 곳일 가능성이 클 뿐, 어디서 사든 당첨 확률은 같습니다.`
        : `로또 1등 · 2등이 나온 판매점 ${fmt(md.rows.length)}곳을 전국 지도(3D · 2D)에서 봅니다(${first}~${last}회, 매주 갱신). 점이 클수록 1등 · 2등이 많이 나온 곳 — 많이 팔린 곳일 가능성이 큽니다. 어디서 사든 당첨 확률은 같습니다.`;
    const v = f => `${f}?v=${fingerprint(f)}`;
    // 지도 페이지 전용 공유 이미지(실제 지도 화면 + 제목, 2026-10-26) — 없으면 사이트 기본
    // TOP 50 주소는 별 · 밤 지도 공유 이미지(img/og-store-map-top50.jpg)
    const ogFile = hex ? 'img/og-lottang.jpg' : top ? 'img/og-store-map-top50.jpg' : 'img/og-store-map.jpg';
    const mapOg = fs.existsSync(path.join(ROOT, ogFile)) ? `${SITE}/${ogFile}?v=${fingerprint(ogFile)}` : OG_IMAGE;
    const top50 = storeMapTop(md);
    const pageFile = hex ? LOTTOHEX_FILE : STORE_MAP_FILE;   // canonical: 로땅 는 자기 자신, TOP 50 공유 주소는 판매점 지도
    const ld = hex ? { '@context': 'https://schema.org', '@graph': [
        // 게임 성격을 알리는 용도(2026-11-09). 평점 · 리뷰는 실제 자료가 없어 넣지 않는다
        { '@type': 'WebApplication', name: '로땅', alternateName: ['LottoHex', '로또헥스', '로또 땅따먹기', '로또 판매점 땅따먹기']   /* 로또헥스: 옛 한글 이름(2026-12-05 까지) — 그 이름으로 찾는 사람 */, url: `${SITE}/${LOTTOHEX_FILE}`, description: desc,
            applicationCategory: 'GameApplication', operatingSystem: 'Web', inLanguage: ['ko', 'en'], isAccessibleForFree: true,
            offers: { '@type': 'Offer', price: 0, priceCurrency: 'KRW' }, dateModified: (snap && snap.at) || UPDATED,
            publisher: { '@type': 'Organization', name: 'lottodraw.kr', url: SITE + '/' } },
        { '@type': 'BreadcrumbList', itemListElement: [
            { '@type': 'ListItem', position: 1, name: '홈', item: `${SITE}/` },
            { '@type': 'ListItem', position: 2, name: '판매점 지도', item: `${SITE}/${STORE_MAP_FILE}` },
            { '@type': 'ListItem', position: 3, name: 'LottoHex', item: `${SITE}/${LOTTOHEX_FILE}` }] },
    ] } : { '@context': 'https://schema.org', '@graph': [
        { '@type': 'Dataset', name: title, description: desc, url: `${SITE}/${STORE_MAP_FILE}`, isAccessibleForFree: true, dateModified: UPDATED,
            creator: { '@type': 'Organization', name: 'lottodraw.kr', url: SITE + '/' }, keywords: ['로또 판매점 지도', '로또 1등 판매점 지도', '로또 1등 배출점 지도', '로또 2등 판매점'] },
        { '@type': 'BreadcrumbList', itemListElement: [
            { '@type': 'ListItem', position: 1, name: '홈', item: `${SITE}/` },
            { '@type': 'ListItem', position: 2, name: '1등 판매점', item: `${SITE}/${STORES_FILE}` },
            { '@type': 'ListItem', position: 3, name: '판매점 지도', item: `${SITE}/${STORE_MAP_FILE}` }] },
        storeMapTopLd(top50),
    ] };
    return `<!DOCTYPE html>
<!-- 이 파일은 tools/build-static-stats.js 가 매주 다시 만든다. 직접 고치면 덮어쓰인다. 지도는 js/store-map.js -->
<html lang="ko">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
    <title>${esc(title)}</title>
    <meta name="description" content="${esc(desc)}">
    <link rel="canonical" href="${SITE}/${pageFile}">
    <meta property="og:title" content="${esc(title)}">
    <meta property="og:description" content="${esc(desc)}">
    <meta property="og:type" content="website">
    <meta property="og:url" content="${SITE}/${hex ? LOTTOHEX_FILE : top ? STORE_MAP_TOP_FILE : STORE_MAP_FILE}">
    <meta property="og:site_name" content="lottodraw.kr">
    <meta property="og:image" content="${mapOg}">
    <meta property="og:image:width" content="1200">
    <meta property="og:image:height" content="630">
    <meta name="twitter:card" content="summary_large_image">
    <meta name="twitter:image" content="${mapOg}">
    <meta name="google-adsense-account" content="ca-pub-9372871176021283">
    <link rel="icon" href="/favicon.ico" sizes="32x32">
    <link rel="icon" href="/favicon.svg" type="image/svg+xml">
    ${hex ? `<!-- 홈 화면에 앱처럼 깔기(2026-12-23 사장님 — "로땅을 핸드폰에서 앱처럼 바로가기"). 이름 · 아이콘 · 주소창 없이 열기는 lottang.webmanifest -->
    <link rel="manifest" href="/lottang.webmanifest">
    <link rel="apple-touch-icon" href="/img/lottang-touch-icon.png">
    <meta name="apple-mobile-web-app-capable" content="yes">
    <meta name="mobile-web-app-capable" content="yes">
    <meta name="apple-mobile-web-app-title" content="로땅">
    <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
    <meta name="theme-color" content="#1b1f3a">` : `<link rel="apple-touch-icon" href="/apple-touch-icon.png">`}
    <link rel="stylesheet" href="css/site.css">
    <link rel="stylesheet" href="${v('js/vendor/maplibre-gl.css')}">
    <link rel="stylesheet" href="${v('css/store-map.css')}">
    <script src="js/i18n-dict.js"></script>
    <script src="js/i18n.js"></script>
    <script type="application/ld+json">${JSON.stringify(ld)}</script>
    <script>/* 다른 페이지에서 들어오면 첫 화면부터 전환 화면(2026-11-09, js/store-map.js enterFx) */(function(){try{var r=document.referrer,d=document.documentElement;if(/[?&]embed=1(&|$)/.test(location.search)){d.classList.add('sm-embed');return;}if(r&&r.indexOf(location.origin+'/')===0&&!/\\/(store-map[^\\/]*|lottohex)\\.html/.test(r)&&!(window.matchMedia&&matchMedia('(prefers-reduced-motion: reduce)').matches))d.classList.add('${hex ? 'sm-enter-hex' : 'sm-enter-store'}');}catch(e){}})();</script>
    ${CF_BEACON_MAP}
</head>
<body class="sm-full">
<main class="sm-wrap${hex ? ' is-hex' : ''}" id="sm"${top ? ' data-top="1"' : ''}${hex ? ' data-hex="1"' : ''} data-src="${STORE_MAP_DATA}?v=${fingerprint(STORE_MAP_DATA)}"${md.all ? ` data-all="${STORE_MAP_ALL}?v=${fingerprint(STORE_MAP_ALL)}"` : ''} data-rounds="${STORE_MAP_ROUNDS}?v=${fingerprint(STORE_MAP_ROUNDS)}" data-ids="${STORE_MAP_IDS}?v=${fingerprint(STORE_MAP_IDS)}"${fs.existsSync(path.join(ROOT, STORE_MAP_WEEK)) ? ` data-week="${STORE_MAP_WEEK}?v=${fingerprint(STORE_MAP_WEEK)}"` : ''}${fs.existsSync(path.join(ROOT, STORE_MAP_BLOCKS)) ? ` data-blocks="${STORE_MAP_BLOCKS}?v=${fingerprint(STORE_MAP_BLOCKS)}"` : ''}${fs.existsSync(path.join(ROOT, STORE_MAP_PLACES)) ? ` data-places="${STORE_MAP_PLACES}?v=${fingerprint(STORE_MAP_PLACES)}"` : ''}${fs.existsSync(path.join(ROOT, STORE_MAP_STATIONS)) ? ` data-stations="${STORE_MAP_STATIONS}?v=${fingerprint(STORE_MAP_STATIONS)}"` : ''}${fs.existsSync(path.join(ROOT, STORE_MAP_LINES)) ? ` data-lines="${STORE_MAP_LINES}?v=${fingerprint(STORE_MAP_LINES)}"` : ''}${fs.existsSync(path.join(ROOT, STORE_MAP_SCHOOLS)) ? ` data-schools="${STORE_MAP_SCHOOLS}?v=${fingerprint(STORE_MAP_SCHOOLS)}"` : ''}>
    <div class="sm-map" id="sm-map" role="region" aria-label="판매점 지도" data-i18n-attr="aria-label:sm.mapAria"><p class="sm-loading" data-i18n-en="Loading the map…">지도를 불러오는 중…</p></div>
    <!-- 지도 위 가운데: 지금 화면(○○구) 근처 판매점 목록 열기 -->
    <button type="button" class="sm-near-btn" id="sm-near-btn">⟳ <span data-i18n-en="Retailers around here">이 근처 판매점</span></button>
    <!-- 로땅으로 바뀔 때 전환 화면(2026-11-08 사장님 — 페이드인으로 글자가 나오고 로땅 화면으로). 글자는 한 · 영 모두 영문 대문자 "LOTTANG"(2026-12-05 사장님 — 한글 두 글자는 비어 보인다) -->
    <div class="sm-hexfx" id="sm-hexfx" hidden aria-hidden="true"><div class="sm-hexfx-in"><span class="sm-hexfx-ico"></span><b>LOTTANG</b></div></div>
    <div class="sm-hexfx sm-storefx" id="sm-storefx" hidden aria-hidden="true"><div class="sm-hexfx-in"><span class="sm-storefx-ico"><i></i><i></i><i></i></span><b data-i18n-en="Retailer map">판매점 지도</b></div></div>
    <!-- PC: 왼쪽 고정 칸(당근 동네업체처럼 — 2026-10-26 사장님). 도구 · 탭(TOP 50 · 판매점 · 이색 판매점 · 시도별) · 탭 내용. 휴대폰은 칸 없이 지도 위에 떠 있다 -->
    <div class="sm-side" id="sm-side" data-tab="${hex ? 'terr' : 'top'}">
    <div class="sm-top">
        <div class="sm-row">
            <a class="sm-back" href="index.html" data-i18n-en="← Generator">← 생성기</a>
            ${hex ? '<h1 class="sm-title" data-i18n-en="LottoHex&lt;span class=&quot;sr-only&quot;&gt; · retailer turf game&lt;/span&gt;">로땅<span class="sr-only"> · 판매점 땅따먹기</span></h1>' : '<h1 class="sm-title" data-i18n-en="Lotto retailer map">로또 판매점 지도</h1>'}
            <!-- 휴대폰: 지도 모드(2026-11-08 사장님 — "로땅 랑 지도 기능이 한곳에 모여 불편"). 제목 자리에 놓아 줄이 늘지 않게. PC 는 감춘다.
                 로땅 아래 작은 "땅따먹기 게임"(2026-11-11 사용자 의견 — 무엇인지 몰라 안 누를 것 같다) -->
            <div class="sm-mode-sw" id="sm-mode-sw" role="group" aria-label="지도 모드" data-i18n-attr="aria-label:sm.modeSw" hidden>
                <a href="${STORE_MAP_FILE}" role="button" data-mode-to="store" aria-pressed="${!hex}" data-i18n-en="Retailers">판매점</a><a href="${LOTTOHEX_FILE}" role="button" data-mode-to="hex" aria-pressed="${hex}"><span class="sm-turf-ico" aria-hidden="true"></span><span class="sm-mode-name"><span data-i18n-en="LottoHex">로땅</span><small class="sm-mode-sub" data-i18n-en="turf game">땅따먹기 게임</small></span></a>
            </div>
            <div class="lang-switch sm-lang" role="group" aria-label="Language"><button type="button" data-lang-btn="ko">KO</button><button type="button" data-lang-btn="en">EN</button></div>
            <button type="button" class="sm-night" id="sm-night" aria-pressed="false" title="밤 지도" aria-label="밤 지도" data-i18n-attr="title:sm.night aria-label:sm.night">🌙</button>
            <button type="button" class="sm-3d" id="sm-3d" aria-pressed="false">3D</button>
        </div>
        <!-- 휴대폰 로땅 모드의 한 줄: 내 칸 · 순위 · 소식(누르면 아래 판) + 판매점 감추기 -->
        <div class="sm-hexbar" id="sm-hexbar">
            <button type="button" class="sm-hexbar-stat" id="sm-hexbar-stat"><span class="sm-turf-ico" aria-hidden="true"></span><span class="sm-hexbar-txt" data-i18n-en="LottoHex">로땅</span></button>
            <button type="button" class="sm-hexbar-only" data-terr-only aria-pressed="false"><span class="sm-check" aria-hidden="true"></span><span data-i18n-en="Hide retailers">판매점 감추기</span></button>
        </div>
        <!-- 로땅 소식 띠(2026-11-10 사장님): 점령 소식 · 공지가 오른쪽에서 왼쪽으로 흐른다(로땅 화면에서만, 누르고 있으면 멈춤) -->
        <div class="sm-ticker" id="sm-ticker" hidden><div class="sm-ticker-in" id="sm-ticker-in"></div></div>
        <div class="sm-row sm-searchbox">
            <input type="search" class="sm-search" id="sm-search" placeholder="판매점 이름 · 지역(예: 청주 사창동)" data-i18n-attr="placeholder:sm.search" aria-label="판매점 이름 · 지역 찾기" autocomplete="off" enterkeyhint="search">
            <ul class="sm-found" id="sm-found" hidden></ul>
        </div>
        <!-- PC(2026-11-08 사장님 — "둥근 단추가 막 나열돼 정리가 안 돼 보인다, 게임인 영역은 비중 있게"): 맨 위 로땅 카드(이름은 2026-11-08 "영역" → 로땅, 부제 없음) → "지도에 보기" 3칸 격자 → 내 기록(한 줄).
             휴대폰은 지금처럼 한 줄로 흐르는 칩(로땅 카드도 칩 하나 + 켜면 "로땅만 보기") -->
        <div class="sm-chips" role="group" aria-label="지도에 보기" data-i18n-attr="aria-label:sm.layers">
            <div class="sm-turf" id="sm-turf" hidden>
                <button type="button" class="sm-turf-main" id="sm-terr-chip" aria-pressed="false" title="육각 블록 땅따먹기 · Map 랭킹" data-i18n-attr="title:sm.terrTitle">
                    <span class="sm-turf-ico" aria-hidden="true"></span>
                    <span class="sm-turf-txt"><b><span data-i18n-en="LottoHex">로땅</span></b><small class="sm-turf-sub" id="sm-turf-stat" data-i18n-en="Retailer turf game">판매점 땅따먹기 게임</small></span>
                    <span class="sm-turf-sw" aria-hidden="true"></span>
                </button>
                <button type="button" class="sm-turf-only" id="sm-terr-only" data-terr-only aria-pressed="false" title="판매점 점은 감추고 로땅 블록만 보기" data-i18n-attr="title:sm.terrOnlyTitle"><span class="sm-check" aria-hidden="true"></span><span data-i18n-en="LottoHex only">로땅만 보기</span></button>
            </div>
            <span class="sm-chips-h" data-i18n-en="On the map">지도에 보기</span>
            <button type="button" class="sm-chip sm-chip-top" data-layer="top" aria-pressed="false" title="TOP 50 판매점만 별로 보기" data-i18n-attr="title:sm.topTitle"><span class="sm-star-ico" aria-hidden="true">✦</span>TOP 50</button>
            <button type="button" class="sm-chip" data-layer="w1" aria-pressed="true"><span class="sm-dot sm-dot-1"></span><span data-i18n-en="1st prize">1등 판매점</span></button>
            <button type="button" class="sm-chip" data-layer="w2" aria-pressed="true"><span class="sm-dot sm-dot-2"></span><span data-i18n-en="2nd prize">2등 판매점</span></button>
            ${md.all ? `<button type="button" class="sm-chip" data-layer="all" aria-pressed="false"><span class="sm-dot sm-dot-a"></span><span data-i18n-en="All others">일반 판매점</span></button>` : ''}
            <button type="button" class="sm-chip" data-layer="closed" aria-pressed="false"><span class="sm-dot sm-dot-c"></span><span data-i18n-en="Closed">폐점</span></button>
            ${md.fun && md.fun.length ? `<button type="button" class="sm-chip sm-chip-fun sm-fun-toggle" aria-pressed="false" aria-controls="sm-fun"><span aria-hidden="true">🏆</span><span data-i18n-en="Unusual">이색 판매점</span></button>` : ''}
            <button type="button" class="sm-chip sm-chip-mine" id="sm-mine-chip" aria-pressed="false" hidden title="내가 다녀온 곳 · 내 댓글 (로그인 회원)" data-i18n-attr="title:sm.mineTitle">📍 <span data-i18n-en="My places">내 기록</span><small class="sm-mine-sub" data-i18n-en="places I've been · my comments">다녀온 곳 · 내 댓글</small></button>
        </div>
        <p class="sm-pcnote" data-i18n-en="On a PC you can see the Top 50 as a list.">PC에서는 TOP 50을 목록으로 볼 수 있습니다.</p>
    </div>
    <nav class="sm-tabs" role="tablist" aria-label="판매점 지도 탭">
        <button type="button" class="sm-tab" data-tab="top" role="tab" aria-selected="true">TOP 50</button>
        <button type="button" class="sm-tab" data-tab="card" role="tab" aria-selected="false" data-i18n-en="Retailer">판매점</button>
        <button type="button" class="sm-tab" data-tab="near" role="tab" aria-selected="false" data-i18n-en="Nearby">내 근처</button>
        ${md.fun && md.fun.length ? `<button type="button" class="sm-tab" data-tab="fun" role="tab" aria-selected="false" data-i18n-en="Unusual">이색 판매점</button>` : ''}
        <button type="button" class="sm-tab" data-tab="info" role="tab" aria-selected="false" data-i18n-en="Regions">시도별</button>
        <button type="button" class="sm-tab" data-tab="mine" role="tab" aria-selected="false" hidden data-i18n-en="Mine">내 기록</button>
        <button type="button" class="sm-tab" data-tab="terr" role="tab" aria-selected="false" hidden data-i18n-en="LottoHex">로땅</button>
        <button type="button" class="sm-tab" data-tab="rank" role="tab" aria-selected="false" hidden data-i18n-en="Ranking">랭킹</button>
    </nav>
    <!-- TOP 50 목록 · 판매점 카드(PC 는 탭 내용, 휴대폰은 목록을 감추고 카드만 아래쪽에) -->
    <div class="sm-right">
        <aside class="sm-top50" id="sm-top50" aria-labelledby="sm-top50-h">
            <h2 id="sm-top50-h">TOP 50 <small data-i18n-en="by 1st prizes">1등 횟수</small></h2>
            <ol class="sm-top50-list" id="sm-top50-list">${storeMapTopHtml(top50)}</ol>
        </aside>
        <aside class="sm-card" id="sm-card" hidden aria-live="polite"></aside>
        <aside class="sm-near" id="sm-near" hidden aria-live="polite"></aside>
        <aside class="sm-near sm-mine" id="sm-mine" hidden aria-live="polite"></aside>
        ${hex ? `<aside class="sm-near sm-terr" id="sm-terr" aria-live="polite">${lottohexAboutHtml(md, snap)}</aside>` : '<aside class="sm-near sm-terr" id="sm-terr" hidden aria-live="polite"></aside>'}
        <p class="sm-card-empty" data-i18n-en="Tap a dot on the map to see the retailer here.">지도에서 점을 누르면 판매점 정보가 여기에 나옵니다.</p>
    </div>
    <!-- 왼쪽 아래: 1등 방식(로그인 회원) · 끌기 막대(낮은 횟수부터 흐리게) — "시도별 · 안내" 위 -->
    <div class="sm-bl">
        ${md.fun && md.fun.length ? `<button type="button" class="sm-fun-btn sm-fun-toggle" id="sm-fun-btn" aria-pressed="false" aria-controls="sm-fun" data-i18n-en="🏆 Unusual retailers">🏆 이색 판매점</button>
        <div class="sm-fun" id="sm-fun" hidden>
            <h2 data-i18n-en="Unusual retailers">이색 판매점</h2>
            <ol>${md.fun.map((f, k) => `<li><button type="button" class="sm-fun-item" data-k="${k}"><span class="sm-fun-ico" aria-hidden="true">${f.icon}</span><span><b data-i18n-en="${esc(f.titleEn)}">${esc(f.title)}</b><span class="sm-fun-name">${esc(f.name)} <small>${esc(f.place)}</small></span><small data-i18n-en="${esc(f.textEn)}">${esc(f.text)}</small></span></button></li>`).join('')}</ol>
            <p class="sm-small" data-i18n-en="Open retailers only, from Donghaeng Lottery data. More in the blog post.">문을 연 판매점 기준(동행복권 자료). <a href="blog/lotto-store-extremes.html">블로그 글로 보기</a></p>
        </div>` : ''}
        <div class="sm-chips sm-modes" role="group" aria-label="1등 방식 (로그인 회원)" data-i18n-attr="aria-label:sm.modes">
                <span class="sm-modes-label" data-i18n-en="1st-prize type">1등 방식</span>
                <button type="button" class="sm-chip sm-mode" data-mode="A" aria-pressed="true"><span class="sm-check" aria-hidden="true"></span><span data-i18n-en="Auto">자동</span></button>
                <button type="button" class="sm-chip sm-mode" data-mode="M" aria-pressed="true"><span class="sm-check" aria-hidden="true"></span><span data-i18n-en="Manual">수동</span></button>
                <button type="button" class="sm-chip sm-mode" data-mode="S" aria-pressed="true"><span class="sm-check" aria-hidden="true"></span><span data-i18n-en="Semi-auto">반자동</span></button>
                <!-- 휴대폰: "시도별 · 안내"를 반자동 오른쪽에(2026-11-11 사장님). 누르면 아래 #sm-info 를 연다. PC 는 탭 "시도별"이라 감춘다 -->
                <button type="button" class="sm-chip sm-info-btn" aria-controls="sm-info" aria-expanded="false" data-i18n-en="By province · about">시도별 · 안내</button>
        </div>
        <label class="sm-fade"><span data-i18n-en="Fade low counts">적게 나온 곳 흐리게</span><span class="sm-fade-s" data-i18n-en="Fade">흐리게</span>
            <input type="range" id="sm-fade" min="0" max="100" value="0" aria-describedby="sm-fade-v">
            <output id="sm-fade-v" data-i18n-en="All">모두</output></label>
    </div>
    <details class="sm-info" id="sm-info">
        <summary data-i18n-en="By province · about">시도별 · 안내</summary>
        <div class="sm-info-body">
            <p class="sm-small" data-i18n-en="${esc(`1st- and 2nd-prize retailers, draws ${first}–${last}, updated after each draw (last update ${UPDATED}). Source: Donghaeng Lottery winning-retailer search.`)}">${first}~${last}회 1등 · 2등 판매점 · 매주 추첨 후 자동 갱신 (마지막 갱신 ${UPDATED}) · 출처: 동행복권 당첨 판매점 조회</p>
            <p data-i18n-en="Tap an area name to move the map there. Where the 1st- and 2nd-prize shares are close, an area with many 1st prizes is simply one that sells more.">지역 이름을 누르면 지도가 그 지역으로 갑니다. 1등 비율과 2등 비율이 비슷하면, 1등이 많은 지역은 그만큼 많이 팔린 지역이라는 뜻입니다.</p>
            ${table([['지역', 'Area'], ['1등', '1st'], ['1등 비율', '1st share'], ['2등', '2nd'], ['2등 비율', '2nd share']],
                sidoRows.map(([k, x]) => [k === '인터넷' ? en('인터넷(지도에 0등)', 'Online (#0 on the map)') : `<button type="button" class="sm-goto" data-sido="${esc(k)}">${esc(k)}</button>`,
                    fmt(x.w1), pct(x.w1, S.g1), fmt(x.w2), pct(x.w2, S.g2)]), 'tier-stat sm-sido')}
            ${pEn(`점 크기는 2등 횟수 + 1등 횟수 × 6입니다(1등은 2등보다 6배 드뭅니다). 판매점별 판매량은 공개되지 않아 팔린 양을 짐작하는 값이며, 앞으로 1등이 나올 곳을 뜻하지 않습니다. 동행복권 인터넷 판매(1등 ${net ? net.n1 : 0}게임)는 한 곳에 있는 판매점이 아니어서 동행복권 본사 자리에 붉은 "0등"으로 따로 찍었습니다(그곳에서 복권을 팔지는 않습니다).`
                + (md.noCoord ? ` 위치가 공개되지 않은 ${fmt(md.noCoord)}곳도 빠졌습니다.` : ''),
                `Dot size is 2nd prizes + 1st prizes × 6 (a 1st prize is six times rarer). Sales per retailer are not published, so this only gauges how much was sold; it says nothing about where the next 1st prize will come from. Donghaeng Lottery's online sales (${net ? net.n1 : 0} 1st-prize games) are not one location, so they are pinned in red as "#0" at the company office (tickets are not sold there).`
                + (md.noCoord ? ` ${fmt(md.noCoord)} ${md.noCoord === 1 ? 'retailer' : 'retailers'} without a published location ${md.noCoord === 1 ? 'is' : 'are'} also left out.` : ''), 'sm-small')}
            ${md.all ? pEn(`"일반 판매점"을 켜면 지금 로또를 파는 전국 판매점 ${fmt(md.all.total)}곳 중 1등 · 2등 기록이 없는 ${fmt(md.all.rows.length)}곳이 회색 점으로 보입니다(출처: 동행복권 판매점 찾기, ${md.all.updated} 기준 · 매주 갱신).`,
                `"All others" shows the ${fmt(md.all.rows.length)} of ${fmt(md.all.total)} current lotto retailers with no 1st or 2nd prize on record, as grey dots (source: Donghaeng Lottery retailer search, as of ${md.all.updated}, updated weekly).`, 'sm-small') : ''}
            ${fs.existsSync(path.join(ROOT, STORE_MAP_STATIONS)) ? pEn(`역 이름 · 위치 · 전철 노선과 선로(검색창 역 찾기 · 지도의 역 표시 · 노선 선): © <a href="https://www.openstreetmap.org/copyright" rel="noopener">OpenStreetMap</a> 기여자, ODbL. 노선 색은 각 운영사 노선도의 색입니다.`,
                `Station names and positions, metro lines and tracks (station search, station markers and line overlay): © <a href="https://www.openstreetmap.org/copyright" rel="noopener">OpenStreetMap</a> contributors, ODbL. Line colours follow each operator's route map.`, 'sm-small') : ''}
            ${fs.existsSync(path.join(ROOT, STORE_MAP_SCHOOLS)) ? pEn(`학교 이름 · 위치(검색창 학교 찾기): © <a href="https://www.openstreetmap.org/copyright" rel="noopener">OpenStreetMap</a> 기여자, ODbL.`,
                `School names and positions (school search): © <a href="https://www.openstreetmap.org/copyright" rel="noopener">OpenStreetMap</a> contributors, ODbL.`, 'sm-small') : ''}
            ${pEn(`검색창의 지역 찾기(시·도 · 시·군·구 · 읍·면·동)와 지도에 보이는 시·도 · 시·군·구 · 읍·면·동 이름은 통계청 통계지리정보서비스(SGIS)가 공공누리 제1유형으로 개방한 행정동 경계를 가공한 자료(<a href="https://github.com/vuski/admdongkor" rel="noopener">vuski/admdongkor</a>, CC BY 4.0)에서 이름과 위치만 뽑아 씁니다.`,
                `Area search (province, city/district, neighbourhood) and the area names shown on the map use names and positions taken from administrative-dong boundaries released by Statistics Korea SGIS under KOGL Type 1, as modified by <a href="https://github.com/vuski/admdongkor" rel="noopener">vuski/admdongkor</a> (CC BY 4.0).`, 'sm-small')}
            ${pEn(`<a href="${LOTTOHEX_FILE}"><b>로땅</b></a> — 판매점에 다녀와 위치로 인증하고 육각 블록을 차지하는 땅따먹기 게임(Map 랭킹 · 분기 보상).`,
                `<a href="${LOTTOHEX_FILE}"><b>LottoHex</b></a> — a turf game: visit retailers, verify by location and take hexagon blocks (Map ranking, quarterly rewards).`)}
            ${pEn(`순위와 "많이 팔린 곳"인지 견주는 방법은 <a href="${STORES_FILE}">1등 판매점 통계</a>에 있습니다. 함께 읽기: <a href="blog/lucky-store-myth.html">로또 명당은 정말 있을까</a>`,
                `Rankings and how we check whether a place simply sells a lot are in <a href="${STORES_FILE}">1st-prize retailer statistics</a>. Read next: <a href="blog/lucky-store-myth.html">are there really lucky lottery stores?</a>`)}
            <p class="sm-small">지도: <a href="https://maplibre.org/" rel="noopener">MapLibre</a> · <a href="https://openfreemap.org/" rel="noopener">OpenFreeMap</a> · © <a href="https://www.openstreetmap.org/copyright" rel="noopener">OpenStreetMap</a> 기여자 · <a href="privacy.html" data-i18n="footer.privacy">개인정보 처리방침</a></p>
        </div>
    </details>
    </div>
</main>
<script src="${v('js/premium-config.js')}"></script>
<script src="${v('js/license.js')}"></script>
<script src="${v('js/vendor/maplibre-gl.js')}"></script>
<script src="${v('js/hexgrid.js')}"></script>
<script src="${v('js/lottang-art.js')}"></script>
<script src="${v('js/lottang-battle.js')}"></script>
<script src="${v('js/store-map.js')}"></script>
</body>
</html>
`;
}

/* ───── 통계 페이지 렌더 ───── */

function relatedLinks(current) {
    return '<ul class="stat-links">' + STATS.filter(p => p.file !== current).map(p =>
        `<li><a href="${p.file}"${p.shortEn ? ` data-i18n-en="${esc(p.shortEn)}"` : ''}>${esc(p.short)}</a>` +
        `<span${p.factEn ? ` data-i18n-en="${esc(p.factEn)}"` : ''}>${esc(p.fact)}</span></li>`
    ).join('') + '</ul>';
}

function statPage(p) {
    return shell({
        file: p.file,
        crumbs: [['index.html#sec-stats', '로또 통계', null, 'Lotto statistics'], [null, p.short, null, p.shortEn]],
        title: p.title,
        h1: p.h1,
        h1En: p.h1En,
        desc: p.desc,
        scope: en(`${RANGE} · ${PERIOD} · 매주 추첨 후 자동 갱신 (마지막 갱신 ${UPDATED})`,
            `Draws 1–${N} · ${PERIOD} · updated automatically after each draw (last update ${UPDATED})`),
        lead: p.leadEn ? en(p.lead, p.leadEn) : p.lead,
        ld: [{
            '@type': 'Dataset',
            name: p.title,
            description: p.desc,
            url: `${SITE}/${p.file}`,
            isAccessibleForFree: true,
            dateModified: UPDATED,
            temporalCoverage: `${stats.oldestDate}/${stats.latestDate}`,
            creator: { '@type': 'Organization', name: 'lottodraw.kr', url: SITE + '/' },
            keywords: ['로또 통계', '로또 분석', p.short],
        }],
        body: p.body.concat([
            `<p><a class="btn" href="index.html#${p.anchor}" data-i18n-en="See the chart on the home page">홈에서 그래프로 보기</a></p>`,
            h2En('다른 로또 통계', 'Other statistics'),
            relatedLinks(p.file),
            `<p>${en('함께 보기:', 'See also:')} <a href="draws.html" data-i18n-en="All winning numbers by draw">회차별 당첨번호 전체 조회</a> · <a href="probability.html" data-i18n-en="Lotto probability">로또 확률</a></p>`,
        ]),
        script: p.script,
        // 번호 공을 쌓은 분포 그림이 있으면 짚을 때 밝게 띄우는 스크립트
        scripts: p.body.some(s => String(s).includes('class="dist-ball"') || String(s).includes(' data-tip="')) ? ['js/dist-balls.js'] : undefined,
    });
}

/* ───── 표식 사이 교체 ───── */

function replaceBetween(file, src, name, content) {
    const start = `<!-- seo:${name}:start -->`;
    const end = `<!-- seo:${name}:end -->`;
    const a = src.indexOf(start);
    const b = src.indexOf(end);
    if (a === -1 || b === -1 || b < a) throw new Error(`${file} 에 ${start} … ${end} 표식이 없다`);
    return src.slice(0, a + start.length) + content + src.slice(b);
}

const headBlock = (title, desc) =>
    `\n    <title>${esc(title)}</title>\n    <meta name="description" content="${esc(desc)}">` +
    `\n    <meta property="og:title" content="${esc(title)}">\n    <meta property="og:description" content="${esc(desc)}">` +
    `\n    <meta property="og:image" content="${OG_IMAGE}">\n    <meta name="twitter:card" content="summary_large_image">` +
    `\n    <meta name="twitter:title" content="${esc(title)}">\n    <meta name="twitter:description" content="${esc(desc)}">` +
    `\n    <meta name="twitter:image" content="${OG_IMAGE}">\n    `;

// posts: 블로그 글 수 (build-blog.js 가 센다)
function updateHome(posts) {
    // 제목은 "로또 통계" 검색어를 맡으므로 그대로 둔다(README 4-4). 사이트가 무엇인지는 설명 · 안내 문단 · 구조화 데이터가 말한다
    const title = `로또 통계 분석 · 번호 생성기 (${RANGE}) | lottodraw.kr`;
    const e = extremesOf(stats.frequency);
    const desc = `lottodraw.kr은 ${SITE_KIND}입니다. 로또 6/45 ${RANGE} 전 회차 당첨번호와 통계 12종(많이 나온 번호 1위 ${numsText(e.top)} ${e.max}회·미출수·궁합수), 역대 당첨금 TOP 50·그래프, 실수령액 계산기, 특수 패턴을 거르는 번호 생성기. 매주 자동 갱신.`;
    const top = draws.filter(d => d.firstPrizeAmount).sort((a, b) => b.firstPrizeAmount - a.firstPrizeAmount)[0];
    const dataset = {
        '@type': 'Dataset',
        name: '로또 6/45 전 회차 당첨번호 통계',
        description: `동행복권 로또 6/45 ${RANGE} 회차별 당첨번호, 보너스 번호, 1등 당첨자 수로 계산한 통계 12종`,
        url: SITE + '/',
        isAccessibleForFree: true,
        dateModified: UPDATED,
        temporalCoverage: `${stats.oldestDate}/${stats.latestDate}`,
        keywords: '로또 통계, 로또 분석, 로또 많이 나온 번호, 로또 미출수, 로또 궁합수',
        // description 은 구글 데이터세트 필수 항목이다 — 빠지면 Search Console 이 오류로 잡는다
        hasPart: STATS.map(p => ({ '@type': 'Dataset', name: p.title, description: p.desc, url: `${SITE}/${p.file}` })),
    };
    // 사이트 이름의 다른 표기(2026-11-14 — 네이버 검색어에 띄어 쓴 '로또 드로우'가 7위): 붙여 쓴 한글 · 띄어 쓴 한글 · 영문
    const BRAND_ALT = ['로또드로우', '로또 드로우', 'lottodraw'];
    const ld = JSON.stringify({
        '@context': 'https://schema.org',
        '@graph': [
            {
                '@type': 'WebSite', '@id': SITE + '/#website', name: 'lottodraw.kr', alternateName: BRAND_ALT, url: SITE + '/', inLanguage: 'ko-KR',
                // 검색엔진 · AI 요약이 사이트를 한 문장으로 소개할 때 읽는 자리. 기능을 하나씩 다 적는다
                description: `lottodraw.kr은 ${SITE_KIND}입니다. 동행복권 로또 6/45 ${RANGE} 당첨 기록으로 회차별 당첨번호와 등수별 당첨금, `
                    + '전 회차 통계 12종, 역대 당첨금 TOP 50과 회차별 그래프(물가 반영 · 서울 아파트값 · 최저임금 비교), 실수령액 계산기, '
                    + '2·3등 당첨금 통계, 2~5등 당첨 게임 수로 셈한 번호별 구매 인기(사람들이 많이 사는 번호), 등수별 당첨 확률, 특수 패턴을 거르는 번호 생성기, 해설 블로그를 제공합니다. 다음 회차를 예측하지 않습니다.',
            },
            { '@type': 'Organization', '@id': SITE + '/#org', name: 'lottodraw.kr', alternateName: BRAND_ALT, url: SITE + '/', email: 'contact@lottodraw.kr' },
            dataset,
        ],
    });
    const latestNums = LATEST.numbers.slice().sort(asc);
    const links = '\n' + [
        // 구글이 홈 검색 결과의 설명으로 이 문단을 가져다 쓴다 — 첫 문장이 사이트가 무엇인지 말한다
        `            ${pEn(`lottodraw.kr은 ${SITE_KIND}입니다. 로또 6/45 ${RANGE} 전 회차 당첨번호로 통계 12종을 계산하며, 가장 많이 나온 번호는 ${numsText(e.top)}(${e.max}회), 가장 적게 나온 번호는 ${numsText(e.bottom)}(${e.min}회)입니다. 통계와 회차별 당첨번호·등수별 당첨금, 역대 당첨금 TOP 50은 매주 추첨 후 갱신되고, 실수령액 계산기와 확률·블로그 해설도 아래에서 이어집니다.`,
            `lottodraw.kr is a ${SITE_KIND_EN}. Twelve sets of statistics are computed from every Lotto 6/45 draw so far (1–${N}): the number drawn most often is ${e.top.map(r => r.number).join('·')} (${e.max} times) and the least often ${e.bottom.map(r => r.number).join('·')} (${e.min} times). The statistics, past results with every prize tier and the Top 50 prizes are refreshed after every draw, and the after-tax calculator, odds and blog articles are listed below.`, 'stat-lead')}`,
        '            <nav class="stat-index" aria-label="통계와 기능 자세히 보기" data-i18n-attr="aria-label:stats.indexAria">',
        '                <h3 data-i18n-en="Statistics and tools in detail">통계와 기능 자세히 보기</h3>',
        '                <ul class="stat-links">',
        STATS.map(p => `                    <li><a href="${p.file}"${p.shortEn ? ` data-i18n-en="${esc(p.shortEn)}"` : ''}>${esc(p.short)}</a>` +
            `<span${p.factEn ? ` data-i18n-en="${esc(p.factEn)}"` : ''}>${esc(p.fact)}</span></li>`).join('\n'),
        `                    <li><a href="draws.html" data-i18n-en="All winning numbers">회차별 당첨번호</a>` +
            `<span data-i18n-en="latest: draw ${LATEST.round}, ${latestNums.join(' ')} + ${LATEST.bonus}">최신 ${LATEST.round}회 ${latestNums.join(' ')} + ${LATEST.bonus}</span></li>`,
        `                    <li><a href="${REPEAT_FILE}" data-i18n-en="Repeated numbers">당첨번호 중복</a>`
            + (REPEAT.byK[6]
                ? `<span data-i18n-en="${esc(`${REPEAT.byK[6]} exact repeats · ${REPEAT.byK[5]} pairs share 5`)}">6개 같은 회차 ${REPEAT.byK[6]}쌍 · 5개 ${REPEAT.byK[5]}쌍</span></li>`
                : `<span data-i18n-en="${esc(`no exact repeat yet · ${REPEAT.byK[5]} pairs share 5`)}">6개 같은 회차 없음 · 5개 ${REPEAT.byK[5]}쌍</span></li>`),
        ...(POP ? [`                    <li><a href="${POPULAR_FILE}" data-i18n-en="Numbers people buy">많이 사는 번호</a>`
            + `<span data-i18n-en="${esc(`bought most: ${POP.order[0]} · least: ${POP.order[44]}`)}">가장 많이 ${POP.order[0]}번 · 가장 적게 ${POP.order[44]}번</span></li>`] : []),
        '                    <li><a href="probability.html" data-i18n-en="Lotto odds">로또 확률</a><span data-i18n-en="1st 1/8,145,060 · 5th 1/45">1등 1/8,145,060 · 5등 1/45</span></li>',
        ...(TIER ? [`                    <li><a href="${TIER_FILE}" data-i18n-en="${esc('2nd & 3rd prizes')}">2등·3등 당첨금</a>`
            + `<span data-i18n-en="${esc(`average: 2nd ${wonAboutEn(TIER.mean2)} · 3rd ${wonAboutEn(TIER.mean3)}`)}">평균 2등 ${wonAbout(TIER.mean2)} · 3등 ${wonAbout(TIER.mean3)}</span></li>`] : []),
        ...(STORES ? [`                    <li><a href="${STORES_FILE}" data-i18n-en="1st-prize retailers">1등 판매점</a>`
            + `<span data-i18n-en="${esc(`${fmt(STORES.with1.length)} retailers since draw ${STORES.first}`)}">${STORES.first}회 이후 ${fmt(STORES.with1.length)}곳</span></li>`] : []),
        `                    <li><a href="top-prize.html" data-i18n-en="Top 50 prizes">역대 당첨금 TOP 50</a>` +
            // 금액은 TOP 50 표처럼 억 원 단위 — 만 원까지 적으면 칸이 두 줄로 넘친다
            `<span data-i18n-en="${esc(`highest per winner ${wonEn(top.firstPrizeAmount)} (draw ${top.round})`)}">1인당 최고 ${(top.firstPrizeAmount / 1e8).toFixed(0)}억 원 (${top.round}회)</span></li>`,
        '                    <li><a href="tax.html" data-i18n-en="After-tax calculator">실수령액 계산기</a><span data-i18n-en="22% up to 300m KRW · 33% above">3억 원까지 22% · 초과분 33%</span></li>',
        // 내 번호 성적표는 이 목록이 아니라 아래 상세 분석(이용권) 카드에 둔다(2026-10-21)
        ...(posts ? [`                    <li><a href="blog/index.html" data-i18n-en="Blog">블로그</a><span data-i18n-en="${posts} articles on claiming, tax and statistics">수령·세금·통계 해설 ${posts}편</span></li>`] : []),
        '                </ul>',
        '            </nav>',
        '            ',
    ].join('\n');

    let html = read('index.html');
    html = replaceBetween('index.html', html, 'head', headBlock(title, desc));
    html = replaceBetween('index.html', html, 'ld', `\n    <script type="application/ld+json">${ld}</script>\n    `);
    html = replaceBetween('index.html', html, 'links', links);
    write('index.html', html);
}

// 1등 평균 당첨금은 두 가지로 센다. 하나만 적으면 다른 곳의 숫자와 달라 틀린 줄 안다 — 늘 둘을 같이 적는다
//   perWinner (당첨자 1인 평균): 1등 총당첨금 ÷ 1등 당첨자 수. 동행복권 홈페이지 · 언론 보도가 쓰는 값
//   perDraw   (회차 평균): 회차마다의 1인당 금액을 더해 회차 수로 나눈 값. 당첨자가 적어 금액이 컸던 회차
//             (19회 1명 407억 원 등)도 한 회차로 똑같이 세어 perWinner 보다 크다
// 이월(당첨자 0명) 회차는 둘 다 뺀다
function firstPrizeAvg(list) {
    const paid = list.filter(d => d.firstPrizeWinners > 0 && d.firstPrizeAmount > 0);
    const winners = paid.reduce((a, d) => a + d.firstPrizeWinners, 0);
    return {
        draws: paid.length,
        winners,
        perWinner: Math.round(paid.reduce((a, d) => a + d.firstPrizeAmount * d.firstPrizeWinners, 0) / Math.max(1, winners)),
        perDraw: Math.round(mean(paid.map(d => d.firstPrizeAmount))),
    };
}

function updateTaxAndTop() {
    const known = draws.filter(d => d.firstPrizeAmount);
    const top = known.slice().sort((a, b) => b.firstPrizeAmount - a.firstPrizeAmount)[0];
    const A = firstPrizeAvg(draws);
    const afterTax = n => won(n - lottoTax(n));

    let tax = read('tax.html');
    const T = TIER;
    tax = replaceBetween('tax.html', tax, 'head', headBlock(
        '로또 실수령액 계산기 · 당첨금 세금 계산 (22%·33%) | lottodraw.kr',
        `로또 당첨금에서 세금을 뗀 실수령액 계산기. 200만 원 이하 비과세, 3억 원까지 22%, 3억 원 초과분만 33%. 역대 1등 평균은 당첨자 1인 기준 ${won(A.perWinner)}(세후 약 ${afterTax(A.perWinner)}), 회차 평균 ${won(A.perDraw)}(세후 약 ${afterTax(A.perDraw)}).`
        + (T ? ` 2등 평균 ${wonAbout(T.mean2)}은 세후 약 ${wonAbout(T.mean2 - lottoTax(T.mean2))}, 3등 평균 ${wonAbout(T.mean3)}${lottoTax(T.mean3) ? `은 세후 약 ${wonAbout(T.mean3 - lottoTax(T.mean3))}` : '은 비과세'}.` : '')));
    // 2등 · 3등의 실제 금액(평균 · 최고 · 최저)으로 계산한 표. 평균은 만 원 단위로 반올림한 금액으로 센다
    // 휴대폰에서 옆으로 밀리지 않게 4칸: 구분(아래에 세율) · 당첨금 · 세금 · 실수령액. 금액은 만 원 단위로 반올림하고
    // (2·3등 통계 페이지와 같은 값), "원" 앞은 붙여 써서 단위만 다음 줄로 떨어지지 않게 한다
    const rateOf = a => (a <= 2e6 ? ['0%', '0%'] : a <= 3e8 ? ['22%', '22%'] : ['22% + 초과분 33%', '22% + 33% above 300m']);
    const man = n => (n ? wonAbout(n).replace(/ 원$/, '&nbsp;원') : '0원');
    const manEn = n => (n ? wonAboutEn(n).replace(/ KRW$/, '') : '0');   // 영문은 단위(KRW)를 머리글에 둔다
    const taxRow = (ko, english, amount) => {
        const t = lottoTax(amount);
        const [rate, rateEn] = rateOf(amount);
        return [
            en(`${ko}<span class="sub">세율 ${rate}</span>`, `${english}<span class="sub">rate ${rateEn}</span>`),
            en(man(amount), manEn(amount)),
            en(man(t), manEn(t)),
            `<strong>${en(man(amount - t), manEn(amount - t))}</strong>`,
        ];
    };
    const tierBlock = T ? '\n' + [
        pEn(`2등과 3등은 1게임당 금액이 회차마다 다릅니다. 1게임이 1,000원이 된 88회부터 ${T.last}회까지의 실제 금액에 지금 세법을 적용하면 다음과 같습니다.`,
            `2nd and 3rd prizes change from draw to draw. Here is the tax under today's rules on real amounts from draw 88 (when a game started costing 1,000 KRW) to draw ${T.last}.`),
        table([['구분', 'Prize'], ['당첨금 (1게임)', 'Per game (KRW)'], ['세금', 'Tax (KRW)'], ['실수령액', 'Take-home (KRW)']], [
            taxRow('2등 평균', '2nd, average', T.mean2),
            taxRow(`2등 최고 (${T.max2.round}회)`, `2nd, highest (draw ${T.max2.round})`, T.max2.a2),
            taxRow(`2등 최저 (${T.min2.round}회)`, `2nd, lowest (draw ${T.min2.round})`, T.min2.a2),
            taxRow('3등 평균', '3rd, average', T.mean3),
            taxRow(`3등 최고 (${T.max3.round}회)`, `3rd, highest (draw ${T.max3.round})`, T.max3.a3),
        ], 'tier-stat tier-tax'),
        pEn(`금액은 만 원 단위로 반올림했습니다. ${T.max3.a3 <= 2e6 ? '3등은 88회 이후 가장 컸던 회차도 200만 원을 넘지 않아 지금 세법으로는 세금이 없습니다(2022년까지는 5만 원만 넘어도 당첨금 전체에 22%를 매겼습니다). ' : ''}평균과 최고·최저 기록, 연도별 평균은 <a href="${TIER_FILE}">2등·3등 당첨금 통계</a>에 있습니다.`,
            `Amounts are rounded. ${T.max3.a3 <= 2e6 ? 'Even the largest 3rd prize since draw 88 was 2m KRW or less, so under today\'s rules it is tax-free (until 2022, anything over 50,000 KRW was taxed at 22% in full). ' : ''}Averages, records and year-by-year averages are in <a href="${TIER_FILE}">2nd and 3rd prize statistics</a>.`, 'note'),
    ].join('\n') + '\n        '
        : pEn('2등·3등 자료를 준비하고 있습니다.', '2nd and 3rd prize data is being prepared.');
    tax = replaceBetween('tax.html', tax, 'tax-tiers', tierBlock);
    write('tax.html', tax);

    let tp = read('top-prize.html');
    tp = replaceBetween('top-prize.html', tp, 'head', headBlock(
        '역대 로또 1등 당첨금 순위 TOP 50 (1인당) | lottodraw.kr',
        `로또 6/45 역대 1등 당첨금 1인당 금액 순위 TOP 50. 역대 최고는 ${top.round}회 ${won(top.firstPrizeAmount)}, ${RANGE} 1등 평균 당첨금은 당첨자 1인 기준 ${won(A.perWinner)}(회차 평균 ${won(A.perDraw)}). 2등 당첨금 순위 TOP 50과 최근 50회 1·2등 당첨금도 함께.`));
    // 표와 부제는 페이지의 스크립트가 그리는 것과 글자 하나까지 같게 미리 박아 둔다.
    // 화면은 그대로이고(스크립트가 같은 내용으로 다시 그린다), JS 를 돌리지 않는 검색 로봇도 표를 읽는다.
    // 페이지 스크립트의 행 모양을 바꾸면 여기도 같이 바꾼다
    tp = replaceBetween('top-prize.html', tp, 'subtitle',
        `(1인당 당첨금 · 세전 기준 / 최신 <strong>${data.draws.length}</strong>회차까지 자동 갱신)`);
    const rows = data.draws.slice().sort((a, b) => b.firstPrizeAmount - a.firstPrizeAmount).slice(0, 50).map((d, i) => {
        const winners = d.firstPrizeWinners || 1;
        return [
            '                    <tr>',
            `                        <td><strong>${i + 1}</strong></td>`,
            `                        <td>${d.round}회</td>`,
            `                        <td>${(d.firstPrizeAmount / 100000000).toFixed(0)}억 원</td>`,
            `                        <td>${winners}명</td>`,
            `                        <td style="font-weight:bold;">${fmt(d.firstPrizeAmount * winners)} 원</td>`,
            '                    </tr>',
        ].join('\n');
    });
    tp = replaceBetween('top-prize.html', tp, 'rows', '\n' + rows.join('\n') + '\n                ');

    // 2등 TOP 50 (1게임당 금액 순, 같으면 앞 회차). 1~87회는 1게임 2,000원이라 위쪽을 거의 다 차지한다 — 안내 문장에 88회 이후 최고를 함께 적는다
    const seconds = Object.values(prizeOf).filter(p => p.w2 > 0 && p.a2 > 0);
    const second = seconds.slice().sort((a, b) => b.a2 - a.a2 || a.round - b.round);
    const best88 = second.find(p => p.round >= FIRST_1000_WON);
    const early = second.slice(0, 50).filter(p => p.round < FIRST_1000_WON).length;
    tp = replaceBetween('top-prize.html', tp, 'second-note', second.length
        ? en(`2등은 6개 중 5개와 보너스 번호를 맞힌 게임입니다. 1게임당 당첨금 순이며, 1~87회는 1게임이 2,000원이던 때라 금액이 커서 TOP 50 중 ${early}개가 그 시절입니다. 1게임 1,000원이 된 88회 이후 최고는 <a href="round/${best88.round}.html">${best88.round}회</a> ${won(best88.a2)}(${fmt(best88.w2)}게임)입니다.`
            + (TIER ? ` 평균과 연도별 흐름, 3등 기록은 <a href="${TIER_FILE}">2등·3등 당첨금 통계</a>에 있습니다.` : ''),
            `Second prize means 5 numbers plus the bonus. Ranked by prize per game; draws 1–87 cost 2,000 KRW a game, so ${early} of the Top 50 come from that era. Since draw 88 (1,000 KRW a game) the highest was <a href="round/${best88.round}.html">draw ${best88.round}</a> at ${wonEn(best88.a2)} (${fmt(best88.w2)} winning games).`
            + (TIER ? ` Averages, the year-by-year picture and 3rd-prize records are in <a href="${TIER_FILE}">2nd and 3rd prize statistics</a>.` : ''))
        : en('2등 당첨금 자료를 준비하고 있습니다.', 'Second-prize data is being prepared.'));
    const rows2 = second.slice(0, 50).map((p, i) => [
        '                    <tr>',
        `                        <td><strong>${i + 1}</strong></td>`,
        `                        <td><a href="round/${p.round}.html" data-i18n-en="#${p.round}">${p.round}회</a></td>`,
        `                        <td>${en(won(p.a2), wonEn(p.a2))}</td>`,
        `                        <td>${en(`${fmt(p.w2)}게임`, fmt(p.w2))}</td>`,
        `                        <td style="font-weight:bold;">${en(wonExact(p.a2 * p.w2), wonExactEn(p.a2 * p.w2))}</td>`,
        '                    </tr>',
    ].join('\n'));
    tp = replaceBetween('top-prize.html', tp, 'rows2', rows2.length ? '\n' + rows2.join('\n') + '\n                ' : '');

    // 최근 50회 (1등 · 2등 표 위 [당첨금 순위 | 최근 50회] 단추로 바꿔 본다 — 처음엔 숨김). 최신 회차부터.
    // 순위 표와 달리 1인당 금액을 만 원 단위까지 적는다(최근 회차는 거의 10~30억 원이라 "억 원"으로는 다 같아 보인다)
    const recent = draws.slice(0, 50);
    const span = `${recent[recent.length - 1].round}~${recent[0].round}회`;
    const spanEn = `${recent[recent.length - 1].round}–${recent[0].round}`;
    const roundA = r => `<a href="round/${r}.html">${r}회</a>`;
    const roundAEn = r => `<a href="round/${r}.html">draw ${r}</a>`;
    const plural = (n, word) => `${fmt(n)} ${word}${n === 1 ? '' : 's'}`;
    const extremes = (list, val) => list.reduce((m, x) => {
        if (!m.hi || val(x) > val(m.hi)) m.hi = x;
        if (!m.lo || val(x) < val(m.lo)) m.lo = x;
        return m;
    }, { hi: null, lo: null });
    const row = cells => ['                    <tr>', ...cells.map(c => `                        ${c}`), '                    </tr>'].join('\n');

    const latestRows = recent.map(d => {
        const w = typeof d.firstPrizeWinners === 'number' ? d.firstPrizeWinners : null;
        const amt = w ? d.firstPrizeAmount : 0;
        return row([
            `<td><a href="round/${d.round}.html" data-i18n-en="#${d.round}">${d.round}회</a></td>`,
            `<td>${d.date}</td>`,
            `<td>${w === 0 ? en('이월', 'rollover') : amt ? en(won(amt), wonEn(amt)) : en('확인 중', 'pending')}</td>`,
            `<td>${w === null ? '-' : en(`${w}명`, String(w))}</td>`,
            `<td style="font-weight:bold;">${amt ? en(`${fmt(amt * w)} 원`, `${fmt(amt * w)} KRW`) : '-'}</td>`,
        ]);
    });
    tp = replaceBetween('top-prize.html', tp, 'latest-rows', '\n' + latestRows.join('\n') + '\n                ');
    const paid = recent.filter(d => d.firstPrizeWinners > 0 && d.firstPrizeAmount > 0);
    const rolled = recent.filter(d => d.firstPrizeWinners === 0).length;
    const e1 = extremes(paid, d => d.firstPrizeAmount);
    const R = firstPrizeAvg(recent);
    tp = replaceBetween('top-prize.html', tp, 'latest-note', paid.length
        ? en(`* 최근 50회(${span}) 1등 평균 당첨금은 당첨자 1인 기준 ${wonAbout(R.perWinner)}, 회차 평균 ${wonAbout(R.perDraw)}입니다. 가장 많았던 회차는 ${roundA(e1.hi.round)} ${won(e1.hi.firstPrizeAmount)}(${e1.hi.firstPrizeWinners}명), 가장 적었던 회차는 ${roundA(e1.lo.round)} ${won(e1.lo.firstPrizeAmount)}(${e1.lo.firstPrizeWinners}명)입니다.<br>`
            + '* 1인당 당첨금은 만 원 아래를 버렸고, 총 1등 당첨금은 1원 단위까지 정확한 금액입니다.'
            + (rolled ? '<br>* 이월은 1등 당첨자가 없어 당첨금이 다음 회차로 넘어간 회차입니다.' : ''),
            `* In the latest 50 draws (${spanEn}) first prize averaged ${wonAboutEn(R.perWinner)} per winner and ${wonAboutEn(R.perDraw)} per draw. The highest was ${roundAEn(e1.hi.round)} at ${wonEn(e1.hi.firstPrizeAmount)} (${plural(e1.hi.firstPrizeWinners, 'winner')}) and the lowest ${roundAEn(e1.lo.round)} at ${wonEn(e1.lo.firstPrizeAmount)} (${plural(e1.lo.firstPrizeWinners, 'winner')}).<br>`
            + '* Amounts per winner are approximate; total first-prize figures are exact to the won.'
            + (rolled ? '<br>* A rollover means nobody won first prize, so the money moved on to the next draw.' : ''))
        : en('1등 당첨금 자료를 준비하고 있습니다.', 'First-prize data is being prepared.'));

    // 1등 평균 두 가지와 차이 설명. [당첨금 순위 | 최근 50회] 어느 쪽을 봐도 1등 표 아래에 보인다
    tp = replaceBetween('top-prize.html', tp, 'avg-note', A.draws
        ? en(`* <strong>1등 평균 당첨금은 세는 방법이 두 가지입니다.</strong> 당첨자 1인 기준은 ${RANGE} 1등 총당첨금을 당첨자 ${fmt(A.winners)}명으로 나눈 <strong>${won(A.perWinner)}</strong>으로, 동행복권 홈페이지나 뉴스에서 말하는 평균이 이 방식입니다. 회차 평균은 1등이 나온 ${fmt(A.draws)}개 회차의 1인당 당첨금을 그대로 평균한 <strong>${won(A.perDraw)}</strong>입니다. 당첨자가 적어 금액이 컸던 회차(${top.round}회 ${top.firstPrizeWinners}명 ${fmt(Math.floor(top.firstPrizeAmount / 1e8))}억 원 등)도 다른 회차와 똑같이 한 번으로 세기 때문에 더 크게 나옵니다.`,
            `* <strong>First prize can be averaged in two ways.</strong> Per winner: total first-prize money for draws 1–${N} divided by ${fmt(A.winners)} winners gives <strong>${wonEn(A.perWinner)}</strong>; this is the average quoted on the official lottery site and in the news. Per draw: averaging the per-winner amount of the ${fmt(A.draws)} draws that had a winner gives <strong>${wonEn(A.perDraw)}</strong>. It comes out higher because a draw with few winners and a huge share (draw ${top.round}: ${plural(top.firstPrizeWinners, 'winner')}, ${wonEn(top.firstPrizeAmount)}) counts the same as any other draw.`)
        : '');

    // 2등 최근 50회. 2~5등이 아직 집계 전(추첨 직후)인 회차는 "집계 중"으로 두고 평균에서 뺀다
    const latestRows2 = seconds.length ? recent.map(d => {
        const p = prizeOf[d.round];
        return row([
            `<td><a href="round/${d.round}.html" data-i18n-en="#${d.round}">${d.round}회</a></td>`,
            `<td>${d.date}</td>`,
            `<td>${!p ? en('집계 중', 'pending') : p.w2 > 0 ? en(won(p.a2), wonEn(p.a2)) : en('당첨 없음', 'none')}</td>`,
            `<td>${p ? en(`${fmt(p.w2)}게임`, fmt(p.w2)) : '-'}</td>`,
            `<td style="font-weight:bold;">${p && p.w2 > 0 ? en(wonExact(p.a2 * p.w2), wonExactEn(p.a2 * p.w2)) : '-'}</td>`,
        ]);
    }) : [];
    tp = replaceBetween('top-prize.html', tp, 'latest-rows2', latestRows2.length ? '\n' + latestRows2.join('\n') + '\n                ' : '');
    const paid2 = recent.map(d => prizeOf[d.round]).filter(p => p && p.w2 > 0 && p.a2 > 0);
    const pending2 = recent.filter(d => !prizeOf[d.round]).length;
    const e2 = extremes(paid2, p => p.a2);
    const avgRecent2 = mean(paid2.map(p => p.a2));
    tp = replaceBetween('top-prize.html', tp, 'latest-note2', paid2.length
        ? en(`최근 50회(${span}) 2등 1게임당 당첨금입니다. 평균은 ${wonAbout(avgRecent2)}이고, 가장 많았던 회차는 ${roundA(e2.hi.round)} ${won(e2.hi.a2)}(${fmt(e2.hi.w2)}게임), 가장 적었던 회차는 ${roundA(e2.lo.round)} ${won(e2.lo.a2)}(${fmt(e2.lo.w2)}게임)입니다.`
            + (pending2 ? ` 집계 중인 회차(${pending2}개)는 평균에서 뺐습니다.` : '')
            + (TIER ? ` 88회 이후 평균(${wonAbout(TIER.mean2)})과 연도별 흐름은 <a href="${TIER_FILE}">2등·3등 당첨금 통계</a>에 있습니다.` : ''),
            `Second prize per winning game in the latest 50 draws (${spanEn}). It averaged ${wonAboutEn(avgRecent2)}; the highest was ${roundAEn(e2.hi.round)} at ${wonEn(e2.hi.a2)} (${plural(e2.hi.w2, 'winning game')}) and the lowest ${roundAEn(e2.lo.round)} at ${wonEn(e2.lo.a2)} (${plural(e2.lo.w2, 'winning game')}).`
            + (pending2 ? ` ${plural(pending2, 'draw')} still being counted ${pending2 === 1 ? 'is' : 'are'} left out of the average.` : '')
            + (TIER ? ` The average since draw 88 (${wonAboutEn(TIER.mean2)}) and the year-by-year picture are in <a href="${TIER_FILE}">2nd and 3rd prize statistics</a>.` : ''))
        : en('2등 당첨금 자료를 준비하고 있습니다.', 'Second-prize data is being prepared.'));
    write('top-prize.html', tp);
}

/* ───── 사이트맵 ───── */

// About 의 거리 삼각형 (2026-10-18): 가장 최근 회차 당첨번호로 AC값 페이지 계산기와 같은 그림을 빌드 때 그려 넣는다(스크립트 없이 보인다).
// 줄 이름 · 설명은 영어 화면에서 바뀌게 data-i18n-en 을 단다. 자세한 겹침 설명은 AC값 페이지가 한다
function aboutTriangle() {
    const last = draws[0];
    const nums = last.numbers.slice().sort((a, b) => a - b);
    const t = acTri(nums);
    const svgHtml = acTriSvg(nums, k => [`${k}칸`, ` data-i18n-en="${k} apart"`],
        `${last.round}회 당첨번호 ${nums.join(', ')}의 거리 삼각형: 서로 다른 거리 ${t.distinct}개, AC값 ${t.ac}`);
    const reps = t.reps.join(', ');
    return [
        '<figure class="ac-tri">',
        svgHtml,
        `<figcaption class="ac-tri-cap" data-i18n-en="${esc(`Top: the winning numbers of draw ${last.round}. Each row down: the gap between numbers that many places apart. Same colour = same gap.`)}">맨 위: ${last.round}회 당첨번호 · 한 줄 내려갈수록 더 멀리 떨어진 두 번호의 거리 · 같은 색 = 같은 거리</figcaption>`,
        '</figure>',
        pEn(`번호 6개 사이의 거리는 모두 15개입니다. ${last.round}회는 그중 서로 다른 거리가 <strong>${t.distinct}개</strong>라 AC값이 ${t.distinct} − 5 = <strong>${t.ac}</strong>입니다${reps ? `(겹친 거리: ${reps})` : ''}. 같은 거리가 많이 겹칠수록 AC값이 낮고, 하나도 겹치지 않으면 10입니다.`,
            `Six numbers have 15 gaps between them. In draw ${last.round}, <strong>${t.distinct}</strong> of them are distinct, so the AC value is ${t.distinct} − 5 = <strong>${t.ac}</strong>${reps ? ` (repeated gaps: ${reps})` : ''}. The more gaps repeat, the lower the AC value; with no repeats at all it is 10.`),
    ].join('\n');
}

// About: "자료 둘러보기" — 통계 페이지 세 곳(많이 나온 번호 · 번호 합계 · AC값)의 그림을 맛보기로 옮겨 싣고
// 둘러볼 곳을 잇는다. 그림 읽는 법(정규분포 등)은 여기서 설명하지 않는다 — 각 통계 페이지가 한다. 그림은 매주 다시 만든다
function updateAbout() {
    const more = (href, ko, english) => `<p class="about-more"><a href="${href}" data-i18n-en="${esc(english)}">${ko}</a></p>`;
    const link = (href, ko, english) => `<a href="${href}" data-i18n-en="${esc(english)}">${ko}</a>`;
    const block = [
        '',
        h2En('자료 둘러보기', 'Explore the data and enjoy the game'),
        pEn(`지난 ${fmt(N)}회의 당첨번호로 만든 그림과 통계가 사이트 곳곳에 있습니다. 그중 세 가지를 맛보기로 모았습니다.`,
            `All over the site you will find charts and statistics built from ${fmt(N)} past draws. Enjoy the lottery in more depth with lottodraw.kr.`),
        `<h3 data-i18n-en="How often has each number come up?">번호마다 몇 번씩 나왔을까요?</h3>`,
        ABOUT.freq.figure,
        more('statistics-frequency.html', '많이 나온 번호 순위 보기 →', 'See the most frequent numbers →'),
        `<h3 data-i18n-en="What do the six numbers add up to?">당첨번호 6개를 더하면 얼마일까요?</h3>`,
        ABOUT.sum.figure,
        more('statistics-sum.html', '번호 합계 분포 보기 →', 'See the sums of the numbers →'),
        `<h3 data-i18n-en="How many different gaps lie between the numbers?">번호 사이의 거리는 몇 가지일까요?</h3>`,
        aboutTriangle(),
        more('statistics-ac.html', 'AC값 계산기에서 내 번호로 그려 보기 →', 'Draw your own numbers in the AC value calculator →'),
        `<p class="about-explore"><span data-i18n-en="More to explore:">더 둘러보기:</span> `
            + [
                link('index.html#sec-stats', '통계 12가지', '12 sets of statistics'),
                link('draws.html', '회차별 당첨번호', 'All winning numbers'),
                link('top-prize.html#prize-chart', 'TOP 50 당첨금 그래프', 'TOP 50 prize chart'),
                link('blog/index.html', '블로그', 'Blog'),
            ].join(' · ') + '</p>',
        '        ',
    ].join('\n');
    const src = read('about.html');
    return write('about.html', replaceBetween('about.html', src, 'about-dist', block));
}

// blog: build-blog.js 가 돌려준 [{ path, lastmod }]. 글의 날짜를 그대로 lastmod 로 쓴다
// RSS(2026-11-01): 네이버는 사이트맵보다 RSS 로 새 글을 빨리 모은다(서치어드바이저 → 요청 → RSS 제출). 블로그 글 전부 + 최근 30회 회차 페이지.
// 날짜는 글 · 회차 날짜만 써서 내용이 같으면 파일도 같다(매주 갱신 때만 바뀐다)
function rssFeed(posts) {
    const x = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const rfc = d => new Date(d + 'T12:00:00+09:00').toUTCString();
    const items = posts.filter(p => p.date).map(p => ({ title: p.title, link: SITE + p.path, date: p.date, desc: p.description }))
        .concat((() => { const sn = lottohexSnap(); return sn && sn.at ? [{ title: `로땅 이번 주 Map 랭킹 (${sn.at})`, link: `${SITE}/${LOTTOHEX_FILE}`, guid: `${SITE}/${LOTTOHEX_FILE}#${sn.at}`, date: sn.at,
            desc: `참여 ${sn.players}명 · 차지된 블록 ${(sn.cells || []).length}개. 다녀온 판매점으로 육각 블록을 차지하는 로또 땅따먹기 로땅의 이번 주 순위.` }] : []; })())
        // draws 는 최신 회차가 앞(66줄 내림차순)이라 앞에서 30개가 최근 30회다(전에는 slice(-30) 이라 1~30회가 들어갔다, 2026-11-13)
        .concat(draws.slice(0, 30).map(d => ({ title: `로또 ${d.round}회 당첨번호 (${d.date})`, link: `${SITE}/round/${d.round}.html`, date: d.date,
            desc: `당첨번호 ${d.numbers.join(' · ')} + 보너스 ${d.bonus}. 등수별 당첨금 · 당첨 게임 수${STORES && STORES.d.rounds[d.round] ? ' · 1등 판매점' : ''}.` })))
        .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
    const newest = items.length ? items[0].date : UPDATED;
    return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
<channel>
    <title>lottodraw.kr — 로또 당첨번호 · 통계 · 블로그</title>
    <link>${SITE}/</link>
    <description>${SITE_KIND} lottodraw.kr — 매주 당첨번호와 회차별 당첨금, 통계와 확률 이야기. 어디서 사든 1등 확률은 1/8,145,060으로 같습니다.</description>
    <language>ko</language>
    <lastBuildDate>${rfc(newest)}</lastBuildDate>
    <atom:link href="${SITE}/rss.xml" rel="self" type="application/rss+xml"/>
${items.map(i => `    <item>
        <title>${x(i.title)}</title>
        <link>${x(i.link)}</link>
        <guid isPermaLink="${i.guid ? 'false' : 'true'}">${x(i.guid || i.link)}</guid>
        <pubDate>${rfc(i.date)}</pubDate>
        <description>${x(i.desc)}</description>
    </item>`).join('\n')}
</channel>
</rss>
`;
}
// AI 검색이 사이트를 읽는 안내 파일(llmstxt.org 형식). 블로그 글과 최신 회차가 바뀌면 매주 같이 바뀐다(2026-11-11)
function llmsTxt(posts) {
    const line = (path, name, note) => `- [${name}](${SITE}${path}): ${note}`;
    return [
        '# lottodraw.kr (로또드로우)',
        '',
        `> 로또 6/45 전 회차(${RANGE}, ${UPDATED} 추첨까지) 당첨번호와 통계, 번호 생성기, 1등 · 2등 판매점 지도를 한곳에 모은 ${SITE_KIND}입니다. 동행복권 공개 자료로 매주 토요일 추첨 뒤 갱신합니다.`,
        '',
        '- 동행복권과 제휴 관계가 없고, 복권 판매점으로 연결되는 링크도 두지 않습니다.',
        '- 통계는 지난 추첨의 기록이며 당첨 확률을 높여 주지 않습니다. 어떤 조합이든, 어디서 사든 1등 확률은 1/8,145,060으로 같습니다.',
        '- 한국어가 기본이고, 주소 뒤에 ?lang=en 을 붙이면 같은 페이지의 영어 화면이 열립니다.',
        '',
        '## 주요 페이지',
        '',
        line('/', '번호 생성기 · 전체 통계', '조건을 골라 번호를 만들고, 전 회차 통계 12종(많이 나온 번호 · 미출수 · 궁합수 등)을 봅니다.'),
        line('/draws.html', '회차별 당첨번호', '1회부터 최신 회차까지 당첨번호 · 보너스 · 등수별 당첨금. 회차마다 /round/회차.html 페이지가 있습니다.'),
        line('/statistics-frequency.html', '많이 나온 번호 순위', '번호별 출현 횟수와 표준편차.'),
        line('/statistics-gap.html', '미출수', '몇 회차째 안 나왔는지 순위.'),
        line('/statistics-pair.html', '궁합수', '함께 나온 번호 쌍 순위.'),
        line('/statistics-prize.html', '1등 당첨자 수 통계', '회차별 1등 당첨자 수와 1인당 당첨금 분포.'),
        line('/statistics-prize-2-3.html', '2등 · 3등 당첨금 통계', '평균 · 최고 · 최저 기록과 연도별 평균.'),
        line('/statistics-stores.html', '1등 판매점 통계', '판매점별 1등 · 2등 배출 기록.'),
        ...(POP ? [line('/' + POPULAR_FILE, '사람들이 많이 사는 번호', '2~5등 당첨 게임 수로 거꾸로 셈한 번호별 구매 인기 순위. 자료: /popularity.json · /popularity.csv')] : []),
        line('/store-map.html', '로또 판매점 지도', '1등 · 2등이 나온 판매점을 전국 지도에서 봅니다.'),
        line(`/${LOTTOHEX_FILE}`, 'LottoHex', '판매점에 다녀와 위치로 인증하고 육각 블록을 차지하는 무료 땅따먹기 게임.'),
        line('/tax.html', '실수령액 계산기', '당첨금 세금(200만 원 이하 비과세, 3억 원까지 22%, 초과분 33%)과 실수령액.'),
        line('/probability.html', '로또 확률', '1등부터 5등까지 등수별 확률과 계산 공식.'),
        line('/top-prize.html', '역대 1등 당첨금 순위', '1인당 1등 당첨금 TOP 50과 2등 TOP 50.'),
        '',
        '## 블로그',
        '',
        ...posts.map(p => line(p.path, p.title, p.description)),
        '',
        '## Optional',
        '',
        line('/sitemap.xml', '사이트맵', '검색엔진용 전체 주소 목록.'),
        line('/rss.xml', 'RSS', '새 회차 당첨번호와 블로그 새 글.'),
        line('/about.html', '소개', '사이트가 하는 일과 데이터 출처.'),
        line('/privacy.html', '개인정보 처리방침', '회원 · 위치 정보를 다루는 방법.'),
        '',
    ].join('\n');
}


function updateSitemap(blog) {
    const old = read('sitemap.xml');
    const keep = {};
    const re = /<loc>([^<]+)<\/loc>\s*<lastmod>([^<]+)<\/lastmod>/g;
    let m;
    while ((m = re.exec(old))) keep[m[1]] = m[2];

    const entry = (p, lastmod, freq, pri) => ({ loc: SITE + p, lastmod, changefreq: freq, priority: pri });
    const kept = p => keep[SITE + p] || UPDATED;
    // 한 번 크게 바뀐 페이지: 예전 lastmod 가 그 날보다 앞이면 그 날로 (2·3등 링크를 넣은 날)
    const atLeast = (p, d) => (kept(p) > d ? kept(p) : d);
    const entries = [
        entry('/', UPDATED, 'weekly', '1.0'),
        entry('/draws.html', UPDATED, 'weekly', '0.9'),
    ].concat(
        STATS.map(p => entry('/' + p.file, UPDATED, 'weekly', '0.8')),
        TIER ? [entry('/' + TIER_FILE, UPDATED, 'weekly', '0.8')] : [],
        STORES ? [entry('/' + STORES_FILE, UPDATED, 'weekly', '0.8')] : [],
        STORES ? SIDO.filter(x => SIDO_STATS(x.ko)).map(x => entry('/' + sidoFile(x.ko), UPDATED, 'weekly', '0.7')) : [],
        GU_PAGES.map(p => entry('/' + guUrl(p.x.ko, p.g.gu), UPDATED, 'weekly', '0.6')),
        // 판매점 쪽: 1 · 2등 기록이 있는 곳만. lastmod 는 그 판매점의 마지막 1 · 2등 회차 날짜(파일이 바뀌는 때)
        SHOP_PAGES ? SHOP_PAGES.ids.filter(id => SHOP_PAGES.rec.has(id)).map(id => {
            const R = SHOP_PAGES.rec.get(id), r = Math.max(R.w1.length ? R.w1[R.w1.length - 1][0] : 0, R.w2.length ? R.w2[R.w2.length - 1] : 0);
            return entry('/' + shopFile(id), (byRound[r] || {}).date || UPDATED, 'monthly', '0.4');
        }) : [],
        STORE_MAP_READY() ? [entry('/' + STORE_MAP_FILE, UPDATED, 'weekly', '0.8'), entry('/' + LOTTOHEX_FILE, (lottohexSnap() || {}).at || UPDATED, 'weekly', '0.7'), entry('/' + STORE_CHARTS_FILE, UPDATED, 'weekly', '0.6')] : [],
        [entry('/' + REPEAT_FILE, [UPDATED, REPEAT_SINCE].sort().pop(), 'weekly', '0.8')],
        POP ? [entry('/' + POPULAR_FILE, [UPDATED, POPULAR_SINCE].sort().pop(), 'weekly', '0.8')] : [],
        [
            // 마지막으로 크게 바뀐 날: 중복 문단 · 링크(REPEAT_SINCE). 그 앞은 판매점(STORES_SINCE) · 2·3등(TIER_SINCE) 링크
            entry('/probability.html', atLeast('/probability.html', REPEAT_SINCE), 'yearly', '0.7'),
            entry('/statistics.html', UPDATED, 'weekly', '0.7'),
            entry('/top-prize.html', UPDATED, 'weekly', '0.7'),
            entry('/tax.html', TIER ? UPDATED : kept('/tax.html'), TIER ? 'weekly' : 'yearly', '0.7'),   // 2·3등 표가 매주 바뀐다
            entry('/report.html', UPDATED, 'weekly', '0.7'),   // 내 번호 성적표(2026-10-21) — 회차가 늘 때마다 계산 범위가 바뀐다
            entry('/about.html', atLeast('/about.html', ABOUT_SINCE), 'monthly', '0.5'),
            entry('/' + NOTICE_FILE, (NOTICES[0] && NOTICES[0].date) || UPDATED, 'weekly', '0.4'),
            entry('/privacy.html', kept('/privacy.html'), 'yearly', '0.3'),
            entry('/terms.html', kept('/terms.html'), 'yearly', '0.3'),
            entry('/contact.html', kept('/contact.html'), 'yearly', '0.3'),
        ],
        (blog || []).map(b => entry(b.path, b.lastmod || kept(b.path), 'monthly', '0.6')),
        // 회차 페이지는 추첨 뒤 바뀌지 않는다. 직전 회차만 "다음 회차" 링크가 한 번 붙는다.
        draws.map((d, i) => entry(`/round/${d.round}.html`, i <= 1 ? [UPDATED, ROUND_FACTS_SINCE, ROUND_STORES_SINCE].sort().pop() : [d.date, prizeOf[d.round] ? PRIZE_TABLE_SINCE : '', ROUND_FACTS_SINCE, STORES && STORES.d.rounds[d.round] ? ROUND_STORES_SINCE : ''].sort().pop(), i === 0 ? 'weekly' : 'yearly', i < 10 ? '0.8' : '0.5')),
    );

    const xml = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
        entries.map(e => [
            '    <url>',
            `        <loc>${e.loc}</loc>`,
            `        <lastmod>${e.lastmod}</lastmod>`,
            '    </url>',
        ].join('\n')).join('\n'),
        '</urlset>',
        '',
    ].join('\n');
    write('sitemap.xml', xml);
    return entries.length;
}

/* ───── 실행 ───── */

let changed = 0;
STATS.forEach(p => { if (write(p.file, statPage(p))) changed++; });
draws.forEach(d => { if (write(`round/${d.round}.html`, roundPage(d))) changed++; });
if (write('draws.html', drawsPage())) changed++;
if (write('probability.html', probabilityPage())) changed++;
if (TIER && write(TIER_FILE, prizeTierPage())) changed++;
if (STORES && write(STORES_FILE, storesPage())) changed++;
if (STORES) SIDO.forEach(x => { const st = SIDO_STATS(x.ko); if (st && write(sidoFile(x.ko), sidoStoresPage(x, st))) changed++; });
GU_PAGES.forEach(p => { if (write(guFile(p.x.ko, p.g.gu), guStoresPage(p))) changed++; });
// 판매점 지도: 좌표가 있는 판매점이 충분할 때만(좌표를 받기 전의 자료면 만들지 않는다). 자료 파일을 먼저 써야 페이지의 지문(?v=)이 맞다
const STORE_MAP = STORES ? storeMapData() : null;
if (STORE_MAP_READY()) {
    if (write(STORE_MAP_DATA, JSON.stringify({ first: STORES.first, last: STORES.last, updated: UPDATED, sido: STORE_MAP.sidoNames,
        cols: ['lat', 'lng', 'w1', 'w2', 'name', 'sido', 'gu', 'closed', 'auto', 'manual', 'semi'], rows: STORE_MAP.rows, fun: STORE_MAP.fun,
        // 동행복권 인터넷 판매(판매점 번호 51100000) — 1등이 가장 많은 "판매점". 지도에는 "0등"으로 동행복권 본사 자리에 붉은 별(2026-10-27 사장님).
        // 본사 주소: 서울 서초구 남부순환로 2423(한원빌딩) — 좌표는 어림값(남부순환로 북쪽, 예술의전당과 남부터미널 사이)
        net: STORES.net ? { n1: STORES.net.n1, n2: STORES.net.n2, auto: STORES.net.A || 0, manual: STORES.net.M || 0, semi: STORES.net.S || 0, first: STORES.netFirst, lat: 37.4818, lng: 127.0148 } : null }) + '\n')) changed++;
    // 카드에 회차 날짜 · 당첨번호도 보여 준다(2026-10-26) — 판매점 자료가 있는 회차만: { 회차: [날짜, 번호 6개, 보너스] }
    const drawInfo = {};
    for (const d of draws) if (d.round >= STORES.first) drawInfo[d.round] = [d.date, d.numbers, d.bonus];
    if (write(STORE_MAP_ROUNDS, JSON.stringify({ last: STORES.last, note: '1등: 회차 × 4 + 방식(0 모름 · 1 자동 · 2 수동 · 3 반자동), 2등: 회차 — store-map-data.json 의 rows 와 같은 차례. draws: { 회차: [날짜, 번호, 보너스] }',
        rows: STORE_MAP.rounds, net: STORE_MAP.netRounds, draws: drawInfo }) + '\n')) changed++;
    if (write(STORE_MAP_IDS, JSON.stringify({ w: STORE_MAP.ids, a: STORE_MAP.all ? STORE_MAP.all.ids : [] }) + '\n')) changed++;
    if (STORE_MAP.all && write(STORE_MAP_ALL, JSON.stringify({ updated: STORE_MAP.all.updated, sido: STORE_MAP.all.sido,
        cols: ['lat', 'lng', 'name', 'sido', 'gu'], rows: STORE_MAP.all.rows }) + '\n')) changed++;
    const cellsJson = storeMapCells(STORE_MAP);
    if (write(STORE_MAP_CELLS, JSON.stringify(cellsJson) + '\n')) changed++;
    if (write(STORE_MAP_BLOCKS, JSON.stringify(storeMapBlocks(STORE_MAP, cellsJson)) + '\n')) changed++;
    if (write(STORE_MAP_GEO, JSON.stringify(storeMapGeo(STORE_MAP)) + '\n')) changed++;
    { const wk = STORES.d.rounds[STORES.last]; const d = draws.find(x => x.round === STORES.last);
      if (wk && write(STORE_MAP_WEEK, JSON.stringify({ round: STORES.last, date: d ? d.date : null, w1: [...new Set(wk.w1.map(([id]) => id))], n1: STORES.with1.filter(x => x.r1.size === 1 && x.r1.has(STORES.last)).map(x => x.id), w2: [...new Set(wk.w2)] }) + '\n')) changed++; }
    if (write(STORE_MAP_FILE, storeMapPage(STORE_MAP))) changed++;
    if (write(STORE_MAP_TOP_FILE, storeMapPage(STORE_MAP, true))) changed++;
    if (write(LOTTOHEX_FILE, storeMapPage(STORE_MAP, 'hex'))) changed++;
}
// 판매점 쪽은 지도 자료(이색 판매점 · 번호 목록) 뒤에 — 이번 주에 쓴 파일을 읽는다
if (SHOP_PAGES) {
    SHOP_PAGES.ids.forEach(id => { if (write(shopFile(id), shopPage(id))) changed++; });
    if (STORE_MAP_READY() && write(STORE_CHARTS_FILE, storeChartsPage())) changed++;
}
if (write(REPEAT_FILE, repeatPage())) changed++;
if (NOTICES.length && write(NOTICE_FILE, noticePage())) changed++;
if (POP) {
    if (write('popularity.json', popularityJson())) changed++;
    if (write('popularity.csv', popularityCsv())) changed++;
    // 홈 생성기 "남은 조합": 고정수 · 제외수가 없을 때의 표를 미리 세 둔다(휴대폰이 815만 개를 훑지 않게). 고정수 · 제외수를 고르면 그때 워커가 센다.
    // pv = 패턴 번호 판(2026-11-13 개편 = 2). 인기 구간은 생성기에서 쓰지 않아 세지 않는다
    const space = ComboSpace.scan({});
    if (write('combo-space.json', JSON.stringify({ pv: 2, total: space.total, zero: space.zero, masked: space.masked }) + '\n')) changed++;
    if (write(POPULAR_FILE, popularPage())) changed++;
}
// 블로그는 원고(content/blog/)로 만든다. 같은 틀을 쓰고 사이트맵에 같이 넣으려고 여기서 부른다
const blog = require(path.join(__dirname, 'build-blog.js'))({ shell, write, SITE, OG_IMAGE, figures: blogFigures() });
changed += blog.changed;
updateHome(blog.posts);
updateTaxAndTop();
if (updateAbout()) changed++;
const urls = updateSitemap(blog.sitemap);
if (write('rss.xml', rssFeed(blog.feed || []))) changed++;
if (write('llms.txt', llmsTxt(blog.feed || []))) changed++;
console.log(`통계 ${STATS.length}쪽${TIER ? ' · 2·3등' : ''}${STORES ? ' · 1등 판매점' : ''}${POP ? ' · 많이 사는 번호' : ''} · 중복 · 회차 ${draws.length}쪽 · 전체 조회 · 확률 · 블로그 ${blog.posts}편 · 사이트맵 ${urls}개 (${RANGE}, 갱신일 ${UPDATED})`);
console.log(`바뀐 생성 페이지: ${changed}쪽`);
// 손 관리 페이지의 css · js 주소에 내용 지문을 붙인다(배포 직후 옛 파일과 섞이지 않게) — 위에서 index · tax · top · about 을 고친 뒤에
const versioned = require(path.join(__dirname, 'asset-version.js'))();
if (versioned) console.log(`css · js 지문을 바꾼 손 관리 페이지: ${versioned}쪽`);
// 쪽마다 <title> 은 하나(2026-11-01 — 네이버 사이트 진단 '<title> 요소가 2개 이상' 경고: SVG 공 · 막대에 넣던 <title> 때문이었다).
// 모든 html(검색 사이트 인증 파일은 빼고)을 훑어 하나가 아니면 알리고 실패로 끝낸다 — 매주 워크플로가 빨갛게 되어 바로 보인다
(function checkTitles() {
    const bad = [];
    const walk = dir => {
        for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
            if (e.name.startsWith('.') || ['node_modules', 'worker', 'tools', 'content', 'preview'].includes(e.name)) continue;
            const p = path.join(dir, e.name);
            if (e.isDirectory()) walk(p);
            else if (e.name.endsWith('.html') && !/^(naver|google)[0-9a-f]+\.html$/.test(e.name)) {
                const n = (fs.readFileSync(p, 'utf8').match(/<title[\s>]/g) || []).length;
                if (n !== 1) bad.push(path.relative(ROOT, p) + ' (' + n + '개)');
            }
        }
    };
    walk(ROOT);
    if (bad.length) { console.error('<title> 이 하나가 아닌 쪽: ' + bad.join(', ')); process.exitCode = 1; }
    else console.log('<title> 검사: 모든 쪽 1개');
})();
