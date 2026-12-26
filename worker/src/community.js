// 회원(구글 로그인) · 로그인 세션 · 좋아요(하트 ♥ / 달러 $) 저장소. Durable Object 하나에 모은다.
//
// 결제 저장소(KV)와 나눈 이유: KV 무료 한도는 하루 쓰기 1,000회다. 좋아요를 누가 도배해 그 한도를
// 다 쓰면 그날 주문·입금 확인이 멈춘다. Durable Object 는 한도가 따로(하루 10만 행)이고,
// 한 곳에서 차례로 처리해 좋아요 수가 어긋나지 않는다.
//
// 저장하는 것 (개인정보 처리방침과 맞출 것)
//   u:<구글 계정 번호>   { sub, ref, email, nick, createdAt, lastAt, trial, rx, sess, att, buy, spent, staff }
//                        spent: 쓴 포인트(별명 바꾸기 등) — 랭킹은 모은 점수(total)로, 쓸 수 있는 포인트는 total - spent
//                        staff: 운영자 계정 — 랭킹에서 빠지고, 채팅에 "운영자" 표시, 운영자다운 별명 허용, 별명 바꾸기 무료
//                        nickDue: 이때까지 별명을 정하지 않으면 자동 별명을 붙인다(가입 3일 뒤). nickAuto: 자동으로 붙은 별명 — 한 번은 포인트 없이 바꾼다
//                        att: { days, last } — 출석한 날 수와 마지막 출석일(한국 날짜)
//                        chat: { n, day, today, h } — (공지하지 않는 규칙) 점수를 받은 채팅 수(전체), 오늘(한국 날짜)의 수, 마지막 메시지 해시(같은 말 반복 거르기)
//                        buy: 로그인한 채 산 이용권 금액 합계(원) — 랭킹 점수용
//                        trial: { orderId, keyId, key, expiresAt } — 가입 때 한 번 주는 무료 체험 키
//                        ppass: { orderId, keyId, key, expiresAt, at } — 포인트로 연 1일 이용권(가장 최근 것), ppassN: 포인트로 연 횟수
//                        gen:   { inc, exc, pat, pv, recent, ac, acExact, run, pop, at } — 저장한 번호 생성기 설정(고정수 · 제외수 · 켠 패턴 번호 · 직전 당첨 조합 제외 칸 · AC값 조건과 "이 값만" · 연속번호 · 나눠 가질 사람 줄이기). 본인에게만 보인다
//                        visits: { 판매점 번호: '#rrggbb' } — 판매점 지도에서 회원이 직접 표시한 "다녀온 곳"과 색(1,000곳까지). 본인에게만 보인다
//                        vt:    { 판매점 번호: 시각 } — 다녀온 곳을 표시한(또는 "또 다녀왔어요"를 누른) 마지막 때(2026-11-07부터. 그 전 것은 없다). 표시를 지우면 같이 지운다
//                        vday:  { day, n } — 오늘(한국 날짜) 다녀온 때를 새로 적은 횟수(territory.js VISIT_DAILY 까지)
//                        vp:    { n, day, ids } — 위치로 인증해 받은 포인트 횟수 · 그날 받은 판매점(같은 곳 하루 한 번, POINTS.visitDaily 까지, 2026-11-09)
//                        trw:   { pts, s: { 분기: 점수 } } — LottoHex 분기 확정 순위 보상(POINTS.terrRank)
//                        thp:   { pts, day, n } — LottoHex 점령 점수(2026-11-12, POINTS.terrHold): 받은 합 · 마지막으로 받은 한국 날짜 · 그날 센 칸 수
//                        ach:   { v, c, s, t } — 마일스톤마다 이른 단계 수(titles.js MILESTONES, 2026-11-09). 포인트는 이 값으로 셈한다. 위치 동의를 철회해도 남긴다
//                        ttl:   { e: { 칭호 번호: 얻은 시각 }, sel: 단 칭호 } — 칭호(titles.js). 단 칭호는 별명 앞에 모두에게 보인다. 위치 동의를 철회하면 지운다
//                        terr:  { at, v } — 영역(육각 칸) 참여 동의: 동의한 때와 동의 문구 판(territory.js TERR_CONSENT). 그만두면 지운다
//                        tskin: '주색,보조색,무늬' — 내 영역 칸 모양(2026-11-07, territory.js SKIN_RE). 없으면 계정마다 무작위. 모두에게 보인다. 바꾸면 POINTS.terrSkin
//                        ad:    { s, m, c, at, h, v } — 가입 경로(2026-11-11): utm 링크로 들어온 뒤 30일 안에 같은 브라우저에서 가입했을 때 그 매체 · 종류 · 캠페인 이름과 가입 시각.
//                               h: LottoHex 에 처음 참여한 때, v: 위치로 처음 인증한 때(광고 집계에 한 번씩만 세려고). 탈퇴하면 계정과 함께 지운다
//                        hxm:   false — LottoHex 칸 알림 메일을 끔(2026-11-12. 없으면 켬 — 처음부터 켜 둔다)
//                        tbeam: { at, on } — 영역 빛 벽(2026-11-10 사장님 — 포인트로, 남에게도 보이게). 산 때 · 켜 둠. 사는 데 POINTS.terrBeam, 켜고 끄기는 무료
//                        rx:    { 항목: 'h' | 'd' | 'hd' } — 내가 누른 좋아요
//                        sess:  로그인 세션 해시 (최근 5개)
//                        cm:    내가 쓴 블로그 댓글 키, cmAt: 마지막으로 쓴 시각, cmDay: { day, n } 오늘 쓴 수
//                        cmPt:  { n, day, today, h } — (공지하지 않는 규칙) 점수를 받은 댓글 수, 오늘 받은 수, 마지막으로 받은 댓글 해시
//   s:<세션 해시>        { sub, exp }  — 30일
//   t:<계정 번호 해시>   { at }        — 무료 체험을 받은 계정. 탈퇴해도 1년 남겨 다시 가입해 또 받는 것을 막는다.
//                        가입 체험을 끈 동안(SIGNUP_TRIAL_DAYS 없음 — 2026-10-11부터 기본)은 쓸모가 없어 로그인 때 지운다
//   r:<항목>             { h, d }      — 좋아요 수 (누구나 본다. 관리자 페이지에는 카드별 합계 표)
//   n:<별명 소문자>      계정 번호      — 별명이 겹치지 않게
//   q:<구글 계정 번호>   { due }        — 별명이 없는 회원(자동 별명 대기열). due 가 지나면 한 시간 예약이 자동 별명을 붙인다(autoNicks).
//                        별명을 정하거나 탈퇴하면 지운다. 예약은 이 줄만 읽어 회원 수와 상관없이 가볍다
//   nickq                자동 별명 대기열 판(1) — 없으면 처음 한 번 u: 를 훑어, 이 기능 전에 가입해 별명이 없는 회원을 그때부터 3일로 넣는다
//   m:<회원 참조값>      계정 번호      — 주문에 남기는 되돌릴 수 없는 참조값(sha256) → 계정. 탈퇴하면 지운다
//   c:<글>:<시각 16자리>-<무작위>  { id, at, sub, nick, text, staff } — 블로그 댓글. 계정은 cm(이 키들의 목록)으로 찾아 탈퇴 때 지운다
//   b:<구글 계정 번호>   { nick, total, days, created, tt } — 랭킹 색인(tt: 단 칭호 [한, 영]). 별명이 있고 운영자가 아닌 회원만. u: 를 저장할 때 같이 맞춘다(saveUser)
//   board                랭킹 색인 판(BOARD_VERSION) — 없으면 처음 랭킹을 볼 때 u: 를 한 번 훑어 b: 를 채운다
//   k:<구글 계정 번호>   { g: [{ id, r, n, s, at }] } — 내 번호(산 번호). r 회차, n 번호 6개, s 'm' 직접 입력 · 'g' 생성기에서 저장.
//                        본인에게만 보인다. 등수는 저장하지 않는다 — 보는 쪽(마이페이지)이 lotto-data.json 으로 그때그때 맞춘다
//   ms:<구글 계정 번호>  { ref, at } — 추첨 결과 메일 구독 (2026-10-17 의 이번 주 생성 번호 메일 구독이 그대로 이어진다. 그때 쓰던 last 칸은 쓰지 않는다)
//   mr:<회차>            { cursor, sent, tries, done, at } — 그 회차 결과 메일을 어디까지 보냈나. 2주 지나면 지운다
//                        (mw:<회차> 는 예전 생성 번호 메일의 같은 기록 — 남은 것은 같은 회차 결과 메일을 보낼 때 치운다)
//   mday                 { day, n } — 오늘(UTC 날짜, Resend 하루 한도 기준) 보낸 결과 메일 수
//   mailkey              수신 거부 링크 서명용 비밀값(처음 쓸 때 만든다)
//   e:<한국 날짜>        { gen-share, gen-print, post-share, post-sns } — 공유 · 출력 단추 하루 횟수(TAP_KINDS). 누가 눌렀는지는 없다
//   ad:<한국 날짜>       { '매체|종류|캠페인': { l, g, h, v } } — 광고 유입 집계(2026-11-11, 관리자 페이지). l: utm 링크로 들어온 방문(같은 브라우저 · 캠페인은 하루 한 번),
//                        g: 그 캠페인으로 가입, h: 그 가입자가 LottoHex 참여, v: 그 가입자가 위치로 첫 인증 — 그 일이 일어난 날에 센다. 누가 했는지는 없다. 하루 AD_KEYS_MAX 캠페인까지
//   v:<글>               조회수(숫자) — 블로그 글마다 한 줄(누구나 본다). 같은 브라우저의 같은 글은 하루 한 번만 온다(js/views.js). 누가 읽었는지는 없다
//   vbase                { n: { 글: 수 }, until, at } — 조회수 시작값: 직접 세기 전(until 까지)의 Cloudflare Web Analytics 페이지뷰(tools/seed-views.js).
//                        보이는 조회수 = v:<글> + 이 값. 관리자가 통째로 갈아 끼운다
//   tp:<구글 계정 번호>  { nick, skin, tt, bm, at, v: { 판매점 번호: [표시한 시각, 칸] } } — 영역 참여자 색인(2026-11-07, territory.js). tt: 단 칭호 [한, 영], bm: 빛 벽 켬(1)
//                        영역에 참여한 회원만. 칸 주인 · Map 랭킹은 이 줄들로 센다. 그만두거나 탈퇴하면 지운다
//   ts:<분기>            { id, from, to, at, rank: [{ sub, nick, cells, stores }], paid } — 분기마다 확정한 Map 랭킹(50명, 한 시간 예약 terrFinalize). paid: 10위까지 보상을 다 줬으면 true.
//                        밖으로는 별명 · 칸 수 · 다녀온 곳 수만. 탈퇴하면 그 회원 줄의 계정 번호 · 별명을 지운다
//   hs:<구글 계정 번호>  { cells: [칸], at } — LottoHex 칸 알림 메일(2026-11-12): 지난번 하루 묶음 때 이 참여자가 가졌던 칸. 다음 묶음 때 지금 칸과 견줘 잃은 칸을 센다.
//                        그만두거나 탈퇴하면 지운다. 백업에서는 뺀다(옛 기록을 되살리면 잃지 않은 칸을 잃었다고 보낸다)
//   hxd                  { day, at, sent } — 칸 알림 메일을 보낸 마지막 날(한국 날짜). 하루 한 번만
//   thd                  { day, at, paid, pts } — 점령 점수를 준 마지막 날(한국 날짜, terrHoldPay). 하루 한 번만
//   meta                 { users, trials, subs }
//
// 이름·사진은 받지 않는다. 이메일은 "로그인한 계정" 표시, 문의 응대, 회원이 켠 "추첨 결과 메일"에만 쓴다.

import { seasonOf, prevSeason, computeTerritory, publicTerritory, seasonRecord, cellMap, storeGeoFull, blockSido, FIRST_SEASON, VISIT_DAILY, kstDay as kstDate, GEO_TRIES, GEO_LOG_DAYS } from './territory.js';
import { milestonePoints, evaluate, myTitles, selTitle, titleName, feedTitles } from './titles.js';

export const SESSION_DAYS = 30;
const TRIAL_MEMORY_DAYS = 365;
const MAX_SESSIONS = 5;
const DAY = 86400 * 1000;

// 내 번호: 한 회차에 20게임(용지 4장), 모두 600게임, 최근 104회차(2년)까지. 넘치면 오래된 회차부터 지운다
export const MYNUM = { perRound: 20, total: 600, rounds: 104 };
// 생성 이력 계정 보관(2026-11-23 사장님 — 로그인 기능 확대): 한국 날짜별로 days 일, 하루 perDay 게임까지(최근 것), 한 번에 perCall 게임까지 받는다
export const GENLOG = { days: 30, perDay: 100, perCall: 100 };
const gameKey = n => n.join(',');

export const REACT_TYPES = ['h', 'd', 'w'];   // ♥ 좋아요, $ 대박 기원, ₩ 원화

// 랭킹 점수. 바꾸려면 여기만 고친다(이용약관 7조 문구도 같이).
export const POINTS = { attend: 10, react: 2, buyPer100: 10, nickChange: 500, dayPass: 30, roundPass: 70, monthPass: 300, join: 50, visitColor: 30, terrSkin: 30, terrBeam: 300, visit: 10, visitDaily: 50, terrRank: [1000, 500, 300, 100, 100, 100, 100, 100, 100, 100], terrHold: 0.1, weekWin1: 30, weekWin2: 10, holdVisit: 0.5 };   // weekWin1 · weekWin2: 이번 회차 1등 · 2등 판매점을 위치로 인증하면 더 주는 점수, holdVisit: 내가 점령 중인 블록 안 판매점을 인증하면 더 주는 점수(2026-12-03 사장님 — 방문 포인트(visit)를 받은 때만, visitBonus)   // buyPer100: 이용권 100원마다 몇 점(현금 판매는 2026-11-24에 마침 — 그 전에 산 몫), nickChange: 별명 바꾸기에 쓰는 포인트, dayPass · roundPass · monthPass: 1일 · 이번 회차 · 30일 이용권을 여는 포인트(2026-11-24 사장님 — 300 → 30, 회차 · 30일 새로), join: 새로 가입하면 한 번(2026-11-24, user.jb), visitColor: 다녀온 곳 색 하나를 여는 포인트, terrSkin: 영역 칸 모양 바꾸기 한 번, terrBeam: 영역 빛 벽 사기(한 번 사면 계속 — 켜고 끄기는 무료), terrHold: LottoHex 점령 점수 — 지금 차지한 칸 하나에 하루 몇 점(terrHoldPay)
// 채팅 점수 — 공지하지 않는 규칙이라 POINTS(회원에게 내려 보내는 값)와 따로 둔다.
// per: 메시지 하나에 몇 점, daily: 하루에 점수를 받는 메시지 수 상한(50개 = 5점)
export const CHAT_POINTS = { per: 0.1, daily: 50 };
export const HEX_FEED_MAX = 20, HEX_FEED_MS = 24 * 3600 * 1000;   // LottoHex 소식: 최근 20개 · 24시간
// 빼앗긴 블록 ⚔️ 표시(2026-12-03 사장님 — "다른 사람의 땅을 뺏어 점령하면 며칠간 그 블록 위에 아이콘"): hxw = { 칸: 빼앗은 시각 }, HEX_WAR_MS 동안 지도에 보인다.
// 기간은 7일(사장님 — "이용자가 많아지면 3일로"). 처음 한 번(hxwb)은 참여자 기록으로 지난 7일의 빼앗음을 되짚어 채운다(warFill)
export const HEX_WAR_MS = 7 * 24 * 3600 * 1000;
const warAt = w => (typeof w === 'number' ? w : (w && w.at) || 0);   // 처음 판은 시각만 적었다
// 채팅에 남기는 점령 소식 — 빈 칸: "🚩 ○○님이 N번째 블록을 점령했습니다", 빼앗음: "⚔️ ○○님이 △△님의 블록을 빼앗았습니다 (N번째 블록)"
export const capText = e => (e.st
    ? '⚔️ ' + (e.nick ? e.nick + '님이 ' : '누군가 ') + (e.from ? e.from + '님의' : '다른 사람의') + ' 블록을 빼앗았습니다 (' + e.n + '번째 블록)'
    : '🚩 ' + (e.nick ? e.nick + '님이 ' : '누군가 ') + e.n + '번째 블록을 점령했습니다');
// 블로그 댓글 점수 — 역시 공지하지 않는다. 댓글 하나에 1점, 하루 5개(5점)까지, 공백·기호 빼고 10자 이상, 바로 앞 댓글과 같은 말은 빼고.
// 댓글이 지워지면(본인·관리자) 그 점수도 뺀다.
export const COMMENT_POINTS = { per: 1, daily: 5, minLen: 10 };
// 자동 별명 (2026-10-21): 가입하고 AUTO_NICK_DAYS 일 안에 별명을 정하지 않으면 "형용사 + 동물 + 숫자 4자리"(예: 행운의수달4821)를 붙인다.
// 낱말은 4자 이하라 가장 길어도 12자(별명 규칙 2~12자 안). 숫자로 자동 별명인 것이 드러나고, 한 번은 포인트 없이 바꾼다.
// 모두 좋은 뜻의 낱말만 — 고치면 index.js 의 NICK_RE · NICK_RESERVED 에 걸리지 않는지 시험(community.test.mjs)이 본다
export const AUTO_NICK_DAYS = 3;
export const NICK_WORDS = {
    adj: ['행운의', '반짝이는', '설레는', '든든한', '씩씩한', '느긋한', '신나는', '용감한', '다정한', '똑똑한', '부지런한', '명랑한', '기분좋은', '두근두근', '복많은', '꿈꾸는'],
    noun: ['곰', '토끼', '고양이', '강아지', '다람쥐', '펭귄', '수달', '여우', '부엉이', '거북이', '고래', '판다', '햄스터', '돌고래', '너구리', '코알라', '사슴', '참새', '오리', '호랑이'],
};
const rand = n => crypto.getRandomValues(new Uint32Array(1))[0] % n;
export const autoNickName = () => NICK_WORDS.adj[rand(NICK_WORDS.adj.length)] + NICK_WORDS.noun[rand(NICK_WORDS.noun.length)] + (1000 + rand(9000));
const tenth = x => Math.round(x * 10) / 10;   // 채팅 점수(0.1)가 섞여 소수 첫째 자리까지 쓴다
// 쓴 포인트 기록(2026-11-18 사장님 — 관리자 페이지에서 회원별 포인트 사용량). spent 는 합계 그대로(랭킹 · 쓸 수 있는 포인트 계산),
// sb 는 종류별 합계, sl 은 최근 20건 [시각, 종류, 포인트] — 돌려준 포인트는 음수로 남는다. 이 기록 전에 쓴 포인트는 spent - (sb 합계) = 관리자 화면의 "이전"
export const SPEND_KINDS = ['pass', 'nick', 'color', 'skin', 'beam'];   // 1일 이용권 · 별명 바꾸기 · 다녀온 곳 색 · 칸 모양 · 빛 벽
function spend(user, kind, cost, now) {
    if (!cost) return;
    user.spent = Math.max(0, tenth((user.spent || 0) + cost));
    user.sb = Object.assign({}, user.sb, { [kind]: tenth(((user.sb && user.sb[kind]) || 0) + cost) });
    user.sl = [[now || Date.now(), kind, cost]].concat(user.sl || []).slice(0, 20);
}
const kstDay = ms => new Date(ms + 9 * 3600 * 1000).toISOString().slice(0, 10);

export function score(user) {
    const days = (user.att && user.att.days) || 0;
    const reacts = Object.values(user.rx || {}).reduce((n, m) => n + m.length, 0);
    const buy = Math.floor((user.buy || 0) * POINTS.buyPer100 / 100);
    const chats = (user.chat && user.chat.n) || 0;
    const comments = (user.cmPt && user.cmPt.n) || 0;
    const verified = (user.vp && user.vp.n) || 0;          // 위치로 인증한 다녀온 곳(2026-11-09) — 한 번에 POINTS.visit
    const hex = (user.trw && user.trw.pts) || 0;            // LottoHex 분기 확정 순위 보상(POINTS.terrRank) 합계
    const ms = milestonePoints(user.ach);                     // 마일스톤 단계 보상(titles.js, 2026-11-09)
    const hold = (user.thp && user.thp.pts) || 0;             // LottoHex 점령 점수(2026-11-12) — 차지한 칸 하나에 하루 POINTS.terrHold(terrHoldPay)
    const vbonus = (user.vbp && user.vbp.pts) || 0;           // LottoHex 추가 보상(2026-12-03) — 이번 회차 당첨 판매점 · 내 점령 블록 방문(visitBonus)
    const join = user.jb || 0;                                // 가입 축하(2026-11-24 사장님 — "맛보기로 하루 써 볼 수 있게") — 그날부터 새로 가입한 회원만, 받은 값 그대로
    const total = tenth(days * POINTS.attend + reacts * POINTS.react + buy + chats * CHAT_POINTS.per + comments * COMMENT_POINTS.per + verified * POINTS.visit + hex + ms + hold + join + vbonus);
    const spent = user.spent || 0;
    return { total, days, reacts, buy, chats, comments, verified, hex, ms, hold, vbonus, join, spent, avail: tenth(total - spent) };
}

// 다녀온 곳 인증 포인트(2026-11-09 사장님): 위치로 인증한 방문 한 번에 POINTS.visit, 같은 판매점은 하루 한 번, 하루 POINTS.visitDaily 까지.
// user.vp = { n: 지금까지 받은 횟수, day: 한국 날짜, ids: [그날 받은 판매점 번호] } — 지웠다 다시 표시해도 같은 날 같은 곳은 한 번. 받은 포인트를 돌려준다
function visitPoint(user, id, day) {
    const p = user.vp && user.vp.day === day ? user.vp : { n: (user.vp && user.vp.n) || 0, day, ids: [] };
    user.vp = p;
    if (p.ids.includes(id) || (p.ids.length + 1) * POINTS.visit > POINTS.visitDaily) return 0;
    p.ids.push(id);
    p.n += 1;
    return POINTS.visit;
}

// LottoHex 추가 보상(2026-12-03 사장님): 방문 포인트(POINTS.visit)를 받은 인증에만 붙는다 — 같은 곳 하루 한 번 · 하루 visitDaily 한도를 그대로 따른다.
//   이번 회차 1등 판매점 +POINTS.weekWin1 · 2등 판매점 +POINTS.weekWin2(둘 중 하나), 인증한 뒤 그 판매점의 블록 주인이 나면 +POINTS.holdVisit.
// user.vbp = { pts: 받은 합, n: 횟수, c1 · c2: 당첨 몫(1등 · 2등)을 받은 횟수, w: { round, ids: 이번 회차에 당첨 몫을 받은 판매점, n1: 그중 1등 } }. 받은 항목 [{ k: 'win1' | 'win2' | 'hold', p, round? }] 을 돌려준다(화면이 "점령으로 인해 0.5P 상승!")
function visitBonus(user, { id, week, hold }) {
    const out = [];
    const b = user.vbp || { pts: 0, n: 0 };
    // 당첨 판매점 몫은 같은 회차에 판매점마다 한 번(날마다 다시 가서 되풀이해 받지 않게). b.w = { round, ids }
    if (week && week.rank && id) {
        const w = b.w && b.w.round === week.round ? b.w : { round: week.round, ids: [] };
        if (!w.ids.includes(id)) {
            out.push(week.rank === 1 ? { k: 'win1', p: POINTS.weekWin1, round: week.round } : { k: 'win2', p: POINTS.weekWin2, round: week.round });
            w.ids.push(id);
            if (week.rank === 1) { w.n1 = (w.n1 || 0) + 1; b.c1 = (b.c1 || 0) + 1; } else b.c2 = (b.c2 || 0) + 1;   // 숨은 칭호(titles.js luck1 · luck5 · silver5 · sweep3)가 센다
            b.w = w;
        }
    }
    if (hold) out.push({ k: 'hold', p: POINTS.holdVisit });
    if (!out.length) return out;
    b.pts = tenth(b.pts + out.reduce((n, x) => n + x.p, 0));
    b.n += 1;
    user.vbp = b;
    return out;
}

// 점령 점수 한 칸 몫(terrHoldPay). 지금은 모든 칸이 같다(POINTS.terrHold).
// 나중에(참여가 늘면 — 사장님 2026-11-12 "경쟁이 심한 땅일수록 차등") c.k(그 칸에 다녀온 참여자 수) · c.next(2등과의 차이)로 칸마다 다르게 주려면 여기만 고친다
export const holdPts = c => POINTS.terrHold;

// 회원에게 보이는 점수: 채팅·댓글 점수는 공지하지 않는 규칙이라 항목(chats·comments)을 빼고 합계에만 넣는다. 관리자 명부는 score() 그대로.
const pubScore = user => hideSecret(score(user));
function hideSecret(sc) { const s = Object.assign({}, sc); delete s.chats; delete s.comments; return s; }

// 오늘(한국 날짜) 처음이면 출석을 하나 올린다. 올렸으면 true.
function attend(user, now) {
    const today = kstDay(now);
    user.att = user.att || { days: 0, last: '' };
    if (user.att.last === today) return false;
    user.att.days += 1;
    user.att.last = today;
    return true;
}
export const ITEM_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;

// 공유 · 출력 집계 종류. 복사는 세지 않는다
//   gen-share: 홈 생성기 "공유"로 공유 창에서 보낼 곳을 고른 것(닫으면 세지 않는다), gen-print: 생성기 "출력"으로 인쇄 창을 연 것
//   post-share: 블로그 글 "공유하기"로 보낼 곳을 고른 것, post-sns: 블로그 글의 X · 페이스북 · 네이버 · 밴드 공유 창을 연 것
//   pay-view: 결제 페이지를 연 것(같은 브라우저 하루 한 번), pay-pick: 이용권을 골라 주문서를 연 것(js/premium.js)
//   — 주문 · 입금(발급) · 포인트로 열기(pay-order · pay-paid · pay-point)는 서버가 직접 센다(index.js payTap). 화면에서는 보낼 수 없다
//   shop-share: 판매점 카드 "해당 판매점 공유하기"로 보낼 곳을 고르거나 주소 · 그림을 복사한 것(2026-10-28)
//   — 공유 주소(/s/번호)를 사람이 열어 지도로 넘어간 것(shop-open)은 서버가 직접 센다(index.js shopShare)
export const TAP_KINDS = ['gen-share', 'gen-print', 'post-share', 'post-sns', 'pay-view', 'pay-pick', 'shop-share'];

// 광고 유입(utm) 집계(2026-11-11 사장님 — 구글 광고 시험). 매체 · 종류 · 캠페인 이름은 소문자 · 숫자 · _ . - 만, 40자까지(index.js cleanAd 가 다듬는다)
export const AD_RE = /^[a-z0-9][a-z0-9_.-]{0,39}$/;
const AD_KEYS_MAX = 100;   // 하루 캠페인 줄 수 한도(아무 이름이나 보내 저장소를 부풀리지 못하게)
const AD_LAND = ['l', 'w', 'x', 'u', 'o'];   // 브라우저가 /api/arrive 로 보내는 것(가입 · 참여 · 인증은 서버가 센다 — 브라우저가 못 보낸다)
const AD_FIELDS = ['l', 'w', 'x', 'u', 'o', 'g', 'h', 'v'];   // 들어옴 · 앱 안 브라우저 · 앱에서 브라우저로 옮겨 옴 · 지도 써 봄 · 로그인 창 · 가입 · LottoHex 참여 · 첫 위치 인증(2026-11-18 w · x · u · o)

// 블로그 댓글
export const COMMENT = { max: 500, gapMs: 15000, daily: 30, list: 200, freshMs: 7 * 86400000 };   // 글자 수, 다음 댓글까지, 하루 최대, 한 글에 보여 주는 수, 지도 'N!' 표시 기간(7일)
const pubComment = (c, sub) => Object.assign({ id: c.id, at: c.at, nick: c.nick, text: c.text }, c.to ? { to: c.to } : {}, c.staff ? { staff: true } : {}, sub && c.sub === sub ? { mine: true } : {});
// 대댓글 알림(2026-10-27 사장님): 내 댓글에 답글이 달리면 nt:<계정> 에 최근 NOTE_MAX 개, 안 읽은 수는 user.ntN(내 정보로 바로 보인다)
export const NOTE_MAX = 50;
export const MY_COMMENTS = 100;   // 마이페이지 · 지도 "내 댓글"에 보여 주는 수(최근 것부터)

// 댓글 점수(공지하지 않는 규칙, COMMENT_POINTS). 받았으면 true
async function commentPoint(user, text, day) {
    const plain = text.toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, '');
    if (plain.length < COMMENT_POINTS.minLen) return false;
    const d = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('cm:' + plain)));
    const h = btoa(String.fromCharCode(...d.slice(0, 12)));
    const p = user.cmPt || { n: 0, day: '', today: 0, h: '' };
    if (p.day !== day) { p.day = day; p.today = 0; }
    if (p.today >= COMMENT_POINTS.daily || p.h === h) return false;
    p.n += 1;
    p.today += 1;
    p.h = h;
    user.cmPt = p;
    return true;
}

// 판매점 새 댓글 색인(지도 'N!', 2026-12-10 사장님): cn:<판매점 번호> = 그 판매점의 가장 최근 댓글 시각.
// 쓸 때 넣고, 지울 때(본인 · 관리자 · 탈퇴)는 남은 댓글로 다시 센다. 7일이 지난 줄은 읽을 때 걷는다(commentFresh)
const shopOf = post => { const m = /^shop-(\d{8})$/.exec(post); return m ? m[1] : null; };
async function shopFreshRecount(storage, post) {
    const shop = shopOf(post);
    if (!shop) return;
    const last = [...(await storage.list({ prefix: 'c:' + post + ':', reverse: true, limit: 1 })).values()][0];
    if (last) await storage.put('cn:' + shop, last.at); else await storage.delete('cn:' + shop);
}

// 내가 쓴 댓글의 별명을 한꺼번에 바꾼다(별명을 바꾸거나 관리자가 지웠을 때)
async function renameComments(storage, user) {
    for (const k of user.cm || []) {
        const c = await storage.get(k);
        if (c) { c.nick = user.nick || null; await storage.put(k, c); }
    }
}

// 랭킹 색인. 예전에는 랭킹을 볼 때마다 회원 기록(u:)을 다 읽었다 — 회원 n명이면 한 번에 n행이라 하루 읽기 한도를
// 금방 쓰고, 5,000명이 넘으면 나머지는 순위에서 빠졌다. 이제 회원 기록을 저장할 때 b: 한 줄을 같이 맞추고,
// 메모리에 점수 순으로 줄 세운 목록을 들고 있다가(처음 한 번 b: 를 읽어 만든다) 바뀐 회원만 빼고 다시 끼운다.
const BOARD_VERSION = 1;
const PAGE = 1000;

// 회원 자료 백업(관리자 페이지): 이 저장소의 줄을 PAGE 개씩 그대로 내보내고, 같은 모양으로 되살린다.
// 로그인 세션(s:)은 뺀다 — 30일이면 사라지고, 되살린 뒤에는 다시 로그인하면 된다. 채팅은 다른 저장소(chat.js)라 처음부터 들어 있지 않다.
// 메일 발송 기록(mr: · mw: · mday)도 뺀다 — 회원 자료가 아니고, 옛 기록을 되살리면 이미 보낸 결과 메일을 또 보낸다.
// 되살릴 때 파일에 이런 줄이 있으면 건너뛴다.
export const BACKUP_SKIP = /^(s:|mr:|mw:|mday$|hs:|hxd$)/;
const BACKUP_KEY_MAX = 512;

function boardEntry(user) {
    if (!user.nick || user.staff) return null;
    const s = score(user);
    return { nick: user.nick, total: s.total, days: s.days, created: user.createdAt || 0, tt: selTitle(user) };
}
const sameTt = (a, b) => JSON.stringify(a || null) === JSON.stringify(b || null);
const beamOn = user => (user.tbeam && user.tbeam.on ? 1 : 0);   // 영역 빛 벽을 켜 두었나(tp 행 bm)
const sameEntry = (a, b) => (!a && !b) || !!(a && b && a.nick === b.nick && a.total === b.total && a.days === b.days && a.created === b.created && sameTt(a.tt, b.tt));
// 점수 높은 순, 같으면 먼저 가입한 순. 계정 번호는 자리를 하나로 정하려고만 쓴다
const order = (a, b) => (b.total - a.total) || (a.created - b.created) || (a.sub < b.sub ? -1 : a.sub > b.sub ? 1 : 0);
function seat(list, x) {   // 줄에서 x 의 자리(이진 탐색)
    let lo = 0, hi = list.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (order(list[mid], x) < 0) lo = mid + 1; else hi = mid; }
    return lo;
}

export class Community {
    constructor(state) {
        this.storage = state.storage;
        this.board = null;          // { bySub, list } — 랭킹 줄(메모리). 처음 랭킹을 볼 때 만든다
        this.boardLoading = null;
        this.viewBase = null;       // vbase(조회수 시작값) — 조회수를 읽을 때마다 꺼내지 않게 들고 있는다
        this.tp = null;             // 영역 참여자(tp:) — 계정 → 줄. 처음 영역을 볼 때 읽는다
        this.terrCache = null;      // 영역 계산 결과. 참여자 줄이 바뀌면 버린다
        this.terrLast = null;       // { id, rec } — 가장 최근에 확정한 분기 기록(ts:)
    }

    // ───── 영역(육각 칸, territory.js) ─────
    async terrPlayers() {
        if (!this.tp) {
            const tp = new Map();
            await this.each('tp:', (row, k) => { tp.set(k.slice(3), row); });
            this.tp = tp;
        }
        return this.tp;
    }
    async terrSet(sub, row) {
        if (row) await this.storage.put('tp:' + sub, row); else await this.storage.delete('tp:' + sub);
        if (this.tp) { if (row) this.tp.set(sub, row); else this.tp.delete(sub); }
        this.terrCache = null;
    }
    async terrLastRec(season) {
        const id = prevSeason(season).id;
        if (!this.terrLast || this.terrLast.id !== id) this.terrLast = { id, rec: (await this.storage.get('ts:' + id)) || null };
        return this.terrLast.rec;
    }
    async terrList() {
        return [...(await this.terrPlayers()).entries()].map(([s, row]) => Object.assign({ sub: s }, row));
    }
    async terrRow(sub) {
        return this.tp ? this.tp.get(sub) || null : (await this.storage.get('tp:' + sub)) || null;
    }
    // 지금 칸 주인 셈(칸 목록이 바뀌었거나 참여자 줄이 바뀌었으면 다시)
    async terrNow(site) {
        const map = site ? await cellMap(site).catch(() => null) : null;
        if (!this.terrCache || this.terrCacheMap !== map) { this.terrCache = computeTerritory(await this.terrList(), 0, map); this.terrCacheMap = map; }
        return this.terrCache;
    }
    // 마일스톤 · 칭호 셈(titles.js). 위치 인증이 켜져 있고 위치 이용에 동의한 회원만. user 를 고치고(저장은 부른 쪽) 새로 얻은 것을 돌려준다.
    // 사이트 자료(칸 목록 · 판매점 지역)를 못 받으면 이번엔 건너뛴다(다음 인증 · 다음에 LottoHex 를 열 때 다시 셈한다)
    async titleCheck(user, { site, now, pioneer }) {
        if (!site || !user || !user.geo) return null;
        let cm, g;
        try { [cm, g] = await Promise.all([cellMap(site), storeGeoFull(site)]); } catch (e) { return null; }
        let held = null;
        if (user.terr && (await this.terrRow(user.sub))) {
            const t = await this.terrNow(site);
            held = Object.keys(t.cells).filter(c => t.cells[c].sub === user.sub);
        }
        const blocks = held && held.length ? await blockSido(site).catch(() => null) : null;   // 지주 — 못 받으면 이번엔 건너뛴다
        const r = evaluate(user, { cellOf: cm, geo: g.map, regions: g.regions, held, blocks, pioneer: !!pioneer, now });
        // 칭호 소식(2026-11-14 사장님 — "칭호 얻었을 때도 이벤트 띠에"): LottoHex 참여자만, 점령 소식과 같은 hxf 에 { tt: 1, tn, th, ta }.
        // 지역 · 숨은 칭호는 이름 없이 개수만(feedTitles). 방금 같은 인증으로 점령 소식이 들어갔으면 그 뒤(띠에서 점령 → 칭호 차례로 읽히게)
        const ft = held && r.titles.length ? feedTitles(r.titles) : null;
        if (ft) {
            const at = now || Date.now(), nick = user.nick || null;
            const feed = ((await this.storage.get('hxf')) || []).filter(e => e.at > at - HEX_FEED_MS);
            const i = feed[0] && feed[0].at === at && feed[0].nick === nick && !feed[0].tt ? 1 : 0;
            feed.splice(i, 0, Object.assign({ at, nick, tt: 1 }, ft));
            await this.storage.put('hxf', feed.slice(0, HEX_FEED_MAX));
        }
        return r.titles.length || r.pts ? r : null;
    }

    // 위치 인증을 켠 날 한 번(2026-11-09 사장님 — "손으로 방문 표시한 기록은 모두 삭제, GPS 기반으로 시작"):
    // 모든 회원의 다녀온 곳 · 표시 시각 · 하루 횟수와 LottoHex 참여(동의 1판) · 칸 집계를 지운다 → 모든 칸이 회색지대, 랭킹 새로.
    // 남기는 것: 내 색 · 연 색 · 칸 모양 · 포인트 · 실방문자 설정 · 위치 동의. 끝나면 gpsStart(시각)를 적어 다시 돌지 않는다
    async gpsStartOnce(now) {
        if (this.gpsStarted) return;
        if (await this.storage.get('gpsStart')) { this.gpsStarted = true; return; }
        await this.each('u:', async (u, k) => {
            if (!u || !(u.visits || u.vt || u.vday || u.terr)) return;
            delete u.visits; delete u.vt; delete u.vday; delete u.terr;
            await this.storage.put(k, u);
        });
        const tp = [];
        await this.each('tp:', async (row, k) => { tp.push(k); });
        for (let i = 0; i < tp.length; i += 128) await this.storage.delete(tp.slice(i, i + 128));
        this.tp = null; this.terrCache = null;
        await this.storage.put('gpsStart', now || Date.now());
        this.gpsStarted = true;
    }

    async baseViews() {
        if (!this.viewBase) this.viewBase = (await this.storage.get('vbase')) || { n: {} };
        return this.viewBase.n;
    }

    // 자동 별명 대기열(q:). 회원 기록(user)은 부른 쪽이 저장한다
    async queueNick(user, now) {
        user.nickDue = now + AUTO_NICK_DAYS * DAY;
        await this.storage.put('q:' + user.sub, { due: user.nickDue });
    }
    async unqueueNick(user) {
        delete user.nickDue;
        await this.storage.delete('q:' + user.sub);
    }
    // 자동 별명 하나를 골라 회원 기록에 붙인다(겹치지 않는 것, 30번 안에). 저장은 부른 쪽이 한다
    async giveAutoNick(user, now) {
        let nick = null;
        for (let i = 0; i < 30 && !nick; i++) {
            const c = autoNickName();
            if (!(await this.storage.get('n:' + c.toLowerCase()))) nick = c;
        }
        if (!nick) return null;
        await this.storage.put('n:' + nick.toLowerCase(), user.sub);
        user.nick = nick;
        user.nickAt = now;
        user.nickAuto = true;
        await this.unqueueNick(user);
        return nick;
    }

    // 답글 알림 한 줄 더하기(안 읽은 수 user.ntN 도 함께)
    async note(sub, n) {
        const u = await this.storage.get('u:' + sub);
        if (!u) return;
        const list = (await this.storage.get('nt:' + sub)) || [];
        list.unshift(n);
        await this.storage.put('nt:' + sub, list.slice(0, NOTE_MAX));
        u.ntN = Math.min(NOTE_MAX, (u.ntN || 0) + 1);
        await this.saveUser(u);
    }

    // 회원 기록은 늘 이걸로 저장한다 — 랭킹 색인이 함께 맞춰진다
    async saveUser(user) {
        await this.storage.put('u:' + user.sub, user);
        await this.syncBoard(user.sub, boardEntry(user));
        if (user.terr) {   // 영역 참여자: 별명 · 칸 모양 · 단 칭호가 바뀌었으면 칸 · 랭킹에도
            const row = await this.terrRow(user.sub);
            const tt = selTitle(user);
            const bm = beamOn(user);
            if (row && (row.nick !== (user.nick || null) || (row.skin || null) !== (user.tskin || null) || !sameTt(row.tt, tt) || (row.bm || 0) !== bm)) await this.terrSet(user.sub, Object.assign({}, row, { nick: user.nick || null, skin: user.tskin || null, tt, bm }));
        }
    }

    async syncBoard(sub, entry) {
        const old = this.board ? this.board.bySub.get(sub) : await this.storage.get('b:' + sub);
        if (sameEntry(old, entry)) return;
        if (entry) await this.storage.put('b:' + sub, entry); else await this.storage.delete('b:' + sub);
        if (this.boardLoading) await this.boardLoading.catch(() => {});   // 줄을 만드는 중이었으면 다 만든 뒤에 고친다
        if (!this.board) return;
        const { bySub, list } = this.board;
        const prev = bySub.get(sub);
        if (prev) list.splice(seat(list, prev), 1);
        if (entry) { const x = Object.assign({ sub }, entry); list.splice(seat(list, x), 0, x); bySub.set(sub, x); }
        else bySub.delete(sub);
    }

    async boardList() {
        if (!this.board) {
            if (!this.boardLoading) this.boardLoading = this.loadBoard().finally(() => { this.boardLoading = null; });
            await this.boardLoading;
        }
        return this.board.list;
    }

    async loadBoard() {
        if ((await this.storage.get('board')) !== BOARD_VERSION) {
            // 색인이 생기기 전에 가입한 회원: u: 를 한 번만 훑어 b: 를 채운다
            await this.each('u:', async u => { const e = boardEntry(u); if (e) await this.storage.put('b:' + u.sub, e); });
            await this.storage.put('board', BOARD_VERSION);
        }
        const bySub = new Map();
        await this.each('b:', (e, k) => { bySub.set(k.slice(2), Object.assign({ sub: k.slice(2) }, e)); });
        this.board = { bySub, list: [...bySub.values()].sort(order) };
    }

    // prefix 로 시작하는 줄을 PAGE 개씩 끊어 읽는다(한 번에 다 올리지 않게)
    // 여러 줄 읽기(Durable Object 는 한 번에 128 키까지)
    async getMany(keys) {
        const out = new Map();
        for (let i = 0; i < keys.length; i += 128) (await this.storage.get(keys.slice(i, i + 128))).forEach((v, k) => out.set(k, v));
        return out;
    }
    async each(prefix, fn) {
        let after = null;
        for (;;) {
            const page = await this.storage.list(Object.assign({ prefix, limit: PAGE }, after ? { startAfter: after } : {}));
            for (const [k, v] of page) { await fn(v, k); after = k; }
            if (page.size < PAGE) return;
        }
    }

    async fetch(request) {
        let body;
        try { body = await request.json(); } catch (e) { return reply({ error: 'bad_json' }, 400); }
        const op = OPS[body && body.op];
        if (!op) return reply({ error: 'bad_op' }, 400);
        try {
            return reply(await op.call(this, body));
        } catch (err) {
            console.error('community', body.op, err);
            return reply({ error: 'server' }, 500);
        }
    }

    async meta() { return (await this.storage.get('meta')) || { users: 0, trials: 0 }; }

    // 메일 비밀값(HMAC). 처음 쓸 때 만들어 저장한다
    async mailKey() {
        if (this.mailHmac) return this.mailHmac;
        let raw = await this.storage.get('mailkey');
        if (!raw) {
            raw = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))));
            await this.storage.put('mailkey', raw);
        }
        const bytes = Uint8Array.from(atob(raw), c => c.charCodeAt(0));
        this.mailHmac = await crypto.subtle.importKey('raw', bytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
        return this.mailHmac;
    }
    async mac(text) {
        return new Uint8Array(await crypto.subtle.sign('HMAC', await this.mailKey(), new TextEncoder().encode(text)));
    }
    async unsubToken(ref) {
        return b64url((await this.mac('unsub:' + ref)).slice(0, 16));
    }
    async bump(field, by) {
        const m = await this.meta();
        m[field] = Math.max(0, (m[field] || 0) + by);
        await this.storage.put('meta', m);
    }
    // 광고 유입 집계 한 칸 올리기(ad:<한국 날짜>). ad: { s, m, c }, f: AD_FIELDS 중 하나
    async adBump(ad, f, now) {
        if (!ad || !ad.s || AD_FIELDS.indexOf(f) === -1) return;
        const k = 'ad:' + kstDay(now), key = [ad.s, ad.m || '-', ad.c || '-'].join('|');
        const day = (await this.storage.get(k)) || {};
        if (!day[key]) { if (Object.keys(day).length >= AD_KEYS_MAX) return; day[key] = {}; }
        day[key][f] = (day[key][f] || 0) + 1;
        await this.storage.put(k, day);
    }
}

const OPS = {
    // 구글 로그인 뒤. 처음이면 계정을 만들고, 무료 체험을 줄 수 있는지 알려 준다(trial: 가입 체험이 켜져 있을 때만).
    // ad: 가입 경로(index.js cleanAd — utm 링크로 들어온 뒤 30일 안). 새 계정일 때만 남기고 그 캠페인의 가입(g)을 센다
    async login({ sub, email, subHash, ref, now, trial, ad }) {
        let user = await this.storage.get('u:' + sub);
        const isNew = !user;
        if (!user) {
            user = { sub, email, createdAt: now, lastAt: now, trial: null, rx: {}, sess: [], jb: POINTS.join };   // jb: 가입 축하 포인트(2026-11-24)
            await this.queueNick(user, now);
            if (trial) {
                const used = await this.storage.get('t:' + subHash);
                if (!used || now - used.at > TRIAL_MEMORY_DAYS * DAY) {
                    user.trial = { pending: true, at: now };
                    await this.storage.put('t:' + subHash, { at: now });
                }
            }
            await this.bump('users', 1);
            if (ad) { user.ad = { s: ad.s, m: ad.m, c: ad.c, at: now }; await this.adBump(ad, 'g', now); }
        }
        if (!trial) {
            // 체험을 끈 동안: 발급 도중 멈춘 체험은 버리고(받은 키는 그대로), "체험을 받은 계정" 기록은 쓸모가 없어 지운다
            if (user.trial && user.trial.pending) user.trial = null;
            const marks = await this.storage.list({ prefix: 't:', limit: 128 });
            for (const k of marks.keys()) await this.storage.delete(k);
        }
        user.email = email;
        user.lastAt = now;
        if (ref && user.ref !== ref) { user.ref = ref; await this.storage.put('m:' + ref, sub); }
        const attended = attend(user, now);
        await this.saveUser(user);
        // 발급은 처음 로그인한 요청이 한다. 단추를 두 번 눌러 겹친 요청은 건너뛰고(키가 두 개 생기지 않게),
        // 발급 도중 실패해 pending 이 1분 넘게 남았으면 다음 로그인 때 다시 발급한다.
        const pending = !!(user.trial && user.trial.pending);
        const needTrial = pending && (isNew || now - (user.trial.at || 0) > 60 * 1000);
        if (needTrial && !isNew) { user.trial.at = now; await this.saveUser(user); }
        return { isNew, needTrial, attended, user: view(user) };
    },

    // 번호 생성기 설정 저장(gen 은 index.js 가 다듬어 넘긴다). null 이면 지운다
    async setGen({ sub, gen }) {
        const user = await this.storage.get('u:' + sub);
        if (!user) return { error: 'no_user' };
        if (gen) user.gen = gen; else delete user.gen;
        await this.saveUser(user);
        return { ok: true, user: view(user) };
    },

    // 판매점 지도 "다녀온 곳": { 판매점 번호: 색 }. color 가 null 이면 지운다. 새로 더할 때만 max 를 본다.
    // 새로 표시한 때는 vt 에 적는다(색만 바꾸면 그대로). again: 이미 표시한 곳을 "또 다녀왔어요" — 때만 새로(같은 곳은 하루 한 번).
    // 때를 새로 적는 것(새로 표시 · 또 다녀왔어요)은 하루 VISIT_DAILY 번까지 — 영역에서 같은 수면 최근에 다녀온 사람이 이기므로 누르기 되풀이를 막는다.
    // 영역 참여자면 참여자 색인(tp:)도 같이: cell 은 Worker 가 store-map-cells.json 에서 찾아 넘긴다(폐점 · 모르는 곳은 null — 칸에 안 센다)
    async setVisit({ sub, id, color, max, now, cell, again, gps, site, week }) {
        if (gps) await this.gpsStartOnce(now);   // 켠 날 첫 인증보다 먼저 손 표시를 지운다(같은 객체 안이라 차례가 지켜진다)
        const user = await this.storage.get('u:' + sub);
        if (!user) return { error: 'no_user' };
        const v = user.visits || {}, vt = user.vt || {};
        now = now || Date.now();
        const today = kstDate(now);
        let stamped = false;
        const stamp = () => {
            const d = user.vday && user.vday.day === today ? user.vday : { day: today, n: 0 };
            if (d.n >= VISIT_DAILY) return false;
            d.n += 1;
            user.vday = d;
            vt[id] = now;
            stamped = true;
            return true;
        };
        if (again) {
            if (!(id in v)) return { error: 'not_visited' };
            if (vt[id] && kstDate(vt[id]) === today) return { error: 'again_today' };
            if (!stamp()) return { error: 'daily_limit', max: VISIT_DAILY };
        } else if (color) {
            if (!(id in v) && Object.keys(v).length >= max) return { error: 'too_many' };
            if (!(id in v) && !stamp()) return { error: 'daily_limit', max: VISIT_DAILY };
            v[id] = color;
            if (!user.vc) user.vc = color;   // 내 색을 아직 안 정했으면 처음 쓴 색
        } else { delete v[id]; delete vt[id]; }
        if (Object.keys(v).length) user.visits = v; else delete user.visits;
        if (Object.keys(vt).length) user.vt = vt; else delete user.vt;
        const earned = gps && stamped ? visitPoint(user, id, today) : 0;   // 위치로 인증한 방문만 포인트(켜져 있을 때 index.js 가 이미 판정했다)
        if (gps && stamped && user.ad && !user.ad.v) { user.ad.v = now; await this.adBump(user.ad, 'v', now); }   // 광고로 가입한 회원의 첫 위치 인증
        await this.saveUser(user);
        let pioneer = false, cap = null, holdNow = false;
        if (user.terr) {
            const row = (await this.terrRow(sub)) || { nick: user.nick || null, at: user.terr.at, v: {} };
            const nv = Object.assign({}, row.v);
            if (id in v && cell) nv[id] = [vt[id] || 0, cell]; else delete nv[id];
            // 점령 소식(2026-11-10 사장님): 위치로 새로 인증해서 이 칸 주인이 내가 되었으면 — 셈 앞뒤로 칸 주인을 견준다
            const watch = !!(gps && stamped && cell && site);
            let before = null, beforeNick = null;
            if (watch) { const tb = await this.terrNow(site), bc = tb.cells[cell]; if (bc) { before = bc.sub; beforeNick = (tb.stat.get(bc.sub) || {}).nick || null; } }
            await this.terrSet(sub, Object.assign({}, row, { v: nv }));
            if (watch) {
                const t = await this.terrNow(site), c = t.cells[cell], me = t.stat.get(sub);
                if (!again) pioneer = !!(c && c.k === 1 && me && me.counts[cell] === 1);   // 개척자: 이 칸에 다녀온 참여자가 나 하나, 그것도 이번이 처음
                holdNow = !!(c && c.sub === sub);   // 인증한 뒤 이 블록 주인이 나(방금 점령했어도) — 추가 보상
                if (c && c.sub === sub && before !== sub) cap = await OPS.hexCaptured.call(this, user, me ? me.cells : 1, now, before ? { from: beforeNick } : null);
                if (cap && before) {   // 남의 칸을 빼앗음 → ⚔️ 표시(HEX_WAR_MS 지난 것은 지우며 적는다)
                    const war = Object.fromEntries(Object.entries((await this.storage.get('hxw')) || {}).filter(([, w]) => warAt(w) > now - HEX_WAR_MS));
                    war[cell] = { at: now, from: beforeNick || null };   // ⚔️ 를 누르면 "○○님이 ○○님의 블록을 점령했습니다"
                    await this.storage.put('hxw', war);
                }   // OPS 안의 함수라 this 로 부른다. 남의 칸이었으면 빼앗음
            }
        }
        // 마일스톤 · 칭호(2026-11-09): 위치로 새로 인증했을 때 셈한다
        const bonus = earned ? visitBonus(user, { id, week, hold: holdNow }) : [];   // 방문 포인트를 받은 인증에만 — 칭호 셈보다 먼저(당첨 판매점 숨은 칭호)
        const fresh = gps && stamped ? await this.titleCheck(user, { site, now, pioneer }) : null;
        if (fresh || bonus.length) await this.saveUser(user);
        return { ok: true, visits: user.visits || {}, visitAt: user.vt || {}, visitColor: user.vc || null, earned, bonus, score: pubScore(user), fresh: freshOut(fresh), cap };
    },

    // ───── LottoHex 소식(2026-11-10 사장님 — 점령하면 채팅 · LottoHex 화면 흐르는 띠에 "○○○님이 N번째 블록을 점령했습니다", 띠에는 공지도) ─────
    // 위치 걱정: 어느 칸 · 지역인지는 넣지 않는다(언제 어디 있었는지 드러나지 않게) — 별명과 지금 가진 칸 수(N번째)만.
    // hxf: [{ at, nick, n, st?, from? } | { at, nick, tt: 1, tn, th, ta }] 최근 것부터(st: 남의 칸을 빼앗음, from: 빼앗긴 사람 별명, tt: 칭호 소식 — titleCheck) HEX_FEED_MAX 개 · HEX_FEED_MS 안의 것, hxn: { text, at, until } 관리자 공지(띠 순서는 js/store-map.js drawTicker)
    // steal: 남의 칸을 빼앗았으면 { from: 빼앗긴 사람 별명(없으면 null) } — 소식에 st: 1, from(2026-11-10 사장님 "블록 빼앗는 것도 알리자")
    async hexCaptured(user, n, now, steal) {
        const ev = Object.assign({ at: now, nick: user.nick || null, n }, steal ? { st: 1, from: steal.from || null } : {});
        const feed = ((await this.storage.get('hxf')) || []).filter(e => e.at > now - HEX_FEED_MS);
        feed.unshift(ev);
        await this.storage.put('hxf', feed.slice(0, HEX_FEED_MAX));
        return ev;
    },
    async hexFeed({ now }) {
        now = now || Date.now();
        const feed = ((await this.storage.get('hxf')) || []).filter(e => e.at > now - HEX_FEED_MS);
        const n = await this.storage.get('hxn');
        return { feed, notice: n && n.until > now ? { text: n.text, at: n.at, until: n.until } : null };
    },
    async hexNotice({ text, hours, now }) {
        if (!text) { await this.storage.delete('hxn'); return { ok: true, notice: null }; }
        const rec = { text, at: now, until: now + hours * 3600000 };
        await this.storage.put('hxn', rec);
        return { ok: true, notice: rec };
    },

    // ───── 위치 인증(2026-11-09) ─────
    // 위치 이용 동의: 동의 시각과 안내문 판
    async geoConsent({ sub, now, v }) {
        const user = await this.storage.get('u:' + sub);
        if (!user) return { error: 'no_user' };
        user.geo = { at: now, v };
        await this.saveUser(user);
        return { ok: true, user: view(user) };
    },
    // 철회: 동의 기록을 지우고, 위치로 인증한 다녀온 곳 · 표시 시각과 LottoHex 칸 집계를 지운다(참여는 남는다)
    async geoWithdraw({ sub }) {
        const user = await this.storage.get('u:' + sub);
        if (!user) return { error: 'no_user' };
        delete user.geo; delete user.visits; delete user.vt;
        delete user.ttl;   // 칭호도 위치로 인증한 기록에서 나온 것이라 지운다. 마일스톤 단계(ach)는 받은 포인트 장부라 남긴다
        await this.saveUser(user);
        const row = await this.terrRow(sub);
        if (row) await this.terrSet(sub, Object.assign({}, row, { v: {} }));
        return { ok: true, user: view(user) };
    },
    // 하루 위치 판정 시도 횟수(좌표 없이 횟수만). 넘으면 판정하지 않는다
    async geoTry({ sub, now }) {
        const user = await this.storage.get('u:' + sub);
        if (!user) return { error: 'no_user' };
        const today = kstDate(now);
        const g = user.gtry && user.gtry.day === today ? user.gtry : { day: today, n: 0 };
        if (g.n >= GEO_TRIES) return { error: 'too_many_tries', max: GEO_TRIES };
        g.n += 1;
        user.gtry = g;
        await this.storage.put('u:' + sub, user);
        return { ok: true };
    },
    // 위치정보 이용 · 제공사실 확인자료: 누가(계정 해시 u) · 언제(t) · 어느 판매점(id) · 결과(ok, why). 좌표는 없다. 키는 날짜순(gl:YYYY-MM-DD:…)
    async geoLog({ u, t, id, ok, why }) {
        await this.storage.put('gl:' + kstDate(t) + ':' + t.toString(36) + ':' + Math.random().toString(36).slice(2, 8), { u, t, id, ok: !!ok, why: why || null });
        return { ok: true };
    },
    // 한 시간 예약: 켜져 있으면 켠 날 한 번 손 표시 지우기, 확인자료는 GEO_LOG_DAYS(약 6개월) 지난 날짜 것부터 지운다(한 번에 500개)
    async geoHousekeep({ now, gps }) {
        if (gps) await this.gpsStartOnce(now);
        const cut = 'gl:' + kstDate(now - GEO_LOG_DAYS * 86400000) + ':';
        const old = [];
        const page = await this.storage.list({ prefix: 'gl:', limit: 500 });
        // 위치 인증 기록(gl:YYYY-MM-DD:…)만 — 옛 생성 이력 gl:<숫자 sub> 는 건드리지 않는다(genLogRow 가 옮긴다)
        for (const k of page.keys()) { if (!/^gl:\d{4}-\d\d-\d\d:/.test(k)) continue; if (k >= cut) break; old.push(k); }
        for (let i = 0; i < old.length; i += 128) await this.storage.delete(old.slice(i, i + 128));
        return { ok: true, pruned: old.length };
    },

    // "✓ 실방문자" 표시 켜기 · 끄기(2026-11-09 사장님 — 기본은 꺼짐, 회원이 켠 경우에만 판매점 댓글에 표시)
    async setVisitBadge({ sub, on }) {
        const user = await this.storage.get('u:' + sub);
        if (!user) return { error: 'no_user' };
        if (on) user.vpub = true; else delete user.vpub;
        await this.saveUser(user);
        return { ok: true, user: view(user) };
    },

    // 내 색 바꾸기(2026-11-08 사장님 — "방문한 곳 색은 고른 하나만"): user.vc 를 바꾸고 이미 표시한 곳도 모두 그 색으로. 다녀온 때(vt)는 그대로
    async setVisitColorAll({ sub, color }) {
        const user = await this.storage.get('u:' + sub);
        if (!user) return { error: 'no_user' };
        user.vc = color;
        if (user.visits) for (const id of Object.keys(user.visits)) user.visits[id] = color;
        await this.saveUser(user);
        return { ok: true, visits: user.visits || {}, visitAt: user.vt || {}, visitColor: color };
    },

    // 영역 참여(동의). 별명이 있어야 한다(칸 · 랭킹에 별명으로 나온다). cells: { 판매점 번호: 칸 } — 지금 다녀온 곳의 칸(Worker 가 찾는다)
    // autoNick: 별명이 없으면 자동 별명을 바로 붙이고 참여한다(2026-11-28 사장님 — "로땅 시작 단계가 너무 많다", 한 번은 포인트 없이 바꾼다)
    async terrJoin({ sub, now, v, cells, autoNick }) {
        const user = await this.storage.get('u:' + sub);
        if (!user) return { error: 'no_user' };
        if (!user.nick && !(autoNick && !user.staff && await this.giveAutoNick(user, now))) return { error: 'need_nick' };
        const first = !user.terr;
        user.terr = { at: first ? now : user.terr.at, v };
        if (user.ad && !user.ad.h) { user.ad.h = now; await this.adBump(user.ad, 'h', now); }   // 광고로 가입한 회원의 첫 LottoHex 참여(그만뒀다 다시 들어와도 한 번)
        await this.saveUser(user);
        const nv = {};
        for (const id of Object.keys(user.visits || {})) if (cells && cells[id]) nv[id] = [(user.vt || {})[id] || 0, cells[id]];
        await this.terrSet(sub, { nick: user.nick, skin: user.tskin || null, tt: selTitle(user), bm: beamOn(user), at: user.terr.at, v: nv });
        return { ok: true, user: view(user) };
    },

    // 내 영역 칸 모양(스킨). 바꾸면 POINTS.terrSkin 포인트(운영자 무료), skin 이 null 이면 무작위로 돌린다(무료). 같은 모양이면 포인트를 쓰지 않는다
    async setTerrSkin({ sub, skin }) {
        const user = await this.storage.get('u:' + sub);
        if (!user) return { error: 'no_user' };
        let cost = 0;
        if (!skin) delete user.tskin;
        else if (user.tskin !== skin) {
            cost = user.staff ? 0 : POINTS.terrSkin;
            const avail = score(user).avail;
            if (cost && avail < cost) return { error: 'need_points', cost, avail };
            spend(user, 'skin', cost);
            user.tskin = skin;
        }
        delete user.tcolor;   // 하루 쓰다 만 "내 화면에만 색"(2026-11-07)
        await this.saveUser(user);
        return { ok: true, user: view(user), cost };
    },

    // 영역 빛 벽(2026-11-10 사장님 — "빛 벽은 포인트로 팔자, 남에게도 보이게"): 안 샀으면 켤 때 POINTS.terrBeam 포인트로 산다(운영자 무료).
    // 산 뒤에는 켜고 끄기 무료. 켜 두면 내 칸의 바깥 테두리에 빛 벽이 모두에게(3D) 보인다. 영역에 참여한 사람만 산다
    async setTerrBeam({ sub, on }) {
        const user = await this.storage.get('u:' + sub);
        if (!user) return { error: 'no_user' };
        if (!user.terr) return { error: 'not_joined' };
        let cost = 0;
        if (!user.tbeam) {
            if (!on) return { ok: true, user: view(user), cost };
            cost = user.staff ? 0 : POINTS.terrBeam;
            const avail = score(user).avail;
            if (cost && avail < cost) return { error: 'need_points', cost, avail };
            spend(user, 'beam', cost);
            user.tbeam = { at: Date.now(), on: true };
        } else user.tbeam.on = !!on;
        await this.saveUser(user);
        return { ok: true, user: view(user), cost };
    },

    // 영역 그만두기: 동의 기록과 참여자 색인을 지운다. 차지한 칸은 바로 다음 사람에게 간다. 다녀온 곳은 그대로
    async terrLeave({ sub }) {
        const user = await this.storage.get('u:' + sub);
        if (!user) return { error: 'no_user' };
        delete user.terr;
        await this.saveUser(user);
        await this.terrSet(sub, null);
        await this.storage.delete('hs:' + sub);   // 칸 알림 메일의 지난번 칸
        return { ok: true, user: view(user) };
    },

    // 칸 주인 · Map 랭킹(누구나). sub 가 있으면 내 칸 · 순위도. 지난 분기 확정 순위도 함께
    // site: 칸 목록(store-map-cells.json)을 읽을 사이트 주소 — 지금 칸 목록으로 센다(computeTerritory). 칸 목록이 바뀌면(한 시간마다 다시 읽음) 다시 센다
    // 지난 HEX_WAR_MS 동안의 빼앗음 되짚기(한 번만, hxwb). 참여자 기록의 다녀온 때(판매점마다 가장 최근 때)로
    // 그 순간 바로 전과 바로 뒤의 칸 주인을 셈해(computeTerritory 의 upTo), 남이 주인이던 칸이 그 사람 것이 된 때를 찾는다.
    // "또 다녀왔어요"로 같은 판매점을 다시 인증한 앞의 때는 남지 않아 빠질 수 있다(어림). 이미 적힌 것(hxw)보다 늦은 것만 더한다
    async warFill(now) {
        const players = await this.terrList(), from = now - HEX_WAR_MS, ev = [];
        for (const p of players) for (const [, [t, cell]] of Object.entries(p.v || {})) if (t > from && t <= now && cell) ev.push({ t, cell, sub: p.sub });
        ev.sort((a, b) => a.t - b.t);
        const war = (await this.storage.get('hxw')) || {};
        for (const e of ev) {
            const before = computeTerritory(players, e.t).cells[e.cell], after = computeTerritory(players, e.t + 1).cells[e.cell];
            if (before && before.sub !== e.sub && after && after.sub === e.sub && (warAt(war[e.cell]) < e.t || !(war[e.cell] && war[e.cell].from))) {   // 더 늦은 기록이 있으면 그대로, 별명 없는 처음 판 기록은 채운다
                const was = players.find(p => p.sub === before.sub);
                war[e.cell] = { at: e.t, from: (was && was.nick) || null };
            }
        }
        await this.storage.put('hxw', Object.fromEntries(Object.entries(war).filter(([, w]) => warAt(w) > from)));
        await this.storage.put('hxwb2', now);
    },

    async territory({ sub, now, site, gps }) {
        if (gps) await this.gpsStartOnce(now);
        const season = seasonOf(now || Date.now());
        // 로그인한 회원이 열면 마일스톤 · 칭호를 셈한다(다른 사람이 그만둬 칸을 얻었을 때 · 이 기능 전에 인증한 곳도)
        let fresh = null;
        if (sub && gps) {
            const user = await this.storage.get('u:' + sub);
            fresh = user ? await this.titleCheck(user, { site, now }) : null;
            if (fresh) await this.saveUser(user);
        }
        const t = await this.terrNow(site);
        const joined = sub ? !!(await this.terrRow(sub)) : false;
        const out = publicTerritory(t, season, sub, joined, await this.terrLastRec(season));
        if (!(await this.storage.get('hxwb2'))) await OPS.warFill.call(this, now || Date.now());   // 2판: 빼앗긴 사람 별명까지(2026-12-03)
        // 최근 HEX_WAR_MS 안에 빼앗긴 칸(지금 주인이 있는 칸만) — 지도에 ⚔️
        const at0 = (now || Date.now()) - HEX_WAR_MS, war = {};
        for (const [c, w] of Object.entries((await this.storage.get('hxw')) || {})) if (warAt(w) > at0 && t.cells[c]) war[c] = [warAt(w), (w && w.from) || null];   // [빼앗은 시각, 빼앗긴 사람 별명]
        out.war = war;
        // 지켜낸 블록 🛡️(2026-12-05 사장님 — "여러 명이 경쟁하는 땅에서 빼앗지 못하고 경쟁만 이루어진 땅"): 최근 HEX_WAR_MS 안에 주인 아닌 참여자가
        // 그 블록 판매점을 인증했는데 주인이 그대로인 블록 → { 칸: 도전한 사람 수 }. 빼앗긴 블록(war)은 빼고, 누가 도전했는지는 내보내지 않는다
        const ch = new Map();
        for (const p of await this.terrList()) for (const [, [vt, c]] of Object.entries(p.v || {})) {
            if (!c || vt <= at0 || !t.cells[c] || t.cells[c].sub === p.sub || war[c]) continue;
            if (!ch.has(c)) ch.set(c, new Set());
            ch.get(c).add(p.sub);
        }
        out.shield = Object.fromEntries([...ch].map(([c, set]) => [c, set.size]));
        if (out.me && fresh) out.me.fresh = freshOut(fresh);
        return out;
    },

    // 칭호 달기 · 떼기(id 가 null). 얻은 칭호만
    async setTitle({ sub, id }) {
        const user = await this.storage.get('u:' + sub);
        if (!user) return { error: 'no_user' };
        if (id === null) { if (user.ttl) delete user.ttl.sel; }
        else {
            if (!(user.ttl && user.ttl.e && user.ttl.e[id])) return { error: 'not_earned' };
            user.ttl.sel = id;
        }
        await this.saveUser(user);
        return { ok: true, user: view(user) };
    },

    // 한 시간 예약: 지난 분기를 아직 확정하지 않았으면 그 분기 끝 때(t < to)의 랭킹을 ts:<분기> 로 남긴다. 칸은 그대로 둔다
    async terrFinalize({ now, site }) {
        const prev = prevSeason(seasonOf(now));
        if (prev.id < FIRST_SEASON) return { skipped: prev.id };
        let rec = await this.storage.get('ts:' + prev.id);
        if (rec && rec.paid) return { done: false, id: prev.id };
        if (!rec) {
            const map = site ? await cellMap(site).catch(() => null) : null;
            rec = seasonRecord(computeTerritory(await this.terrList(), prev.to, map), prev, now);
            await this.storage.put('ts:' + prev.id, rec);
            this.terrLast = null;
        }
        // 확정 순위 보상(2026-11-09 사장님): 1위 1,000 · 2위 500 · 3위 300 · 4~10위 100(POINTS.terrRank). 운영자 · 탈퇴한 회원은 건너뛴다.
        // 회원마다 user.trw.s[분기] 를 남겨 두 번 주지 않고, 다 주면 rec.paid — 중간에 끊겨도 다음 예약이 이어서 준다
        let paid = 0;
        for (let i = 0; i < Math.min(rec.rank.length, POINTS.terrRank.length); i++) {
            const r = rec.rank[i];
            const user = r.sub && await this.storage.get('u:' + r.sub);
            if (!user || user.staff) continue;
            const trw = user.trw || { pts: 0, s: {} };
            if (trw.s[prev.id] != null) continue;
            trw.s[prev.id] = POINTS.terrRank[i];
            trw.pts += POINTS.terrRank[i];
            user.trw = trw;
            await this.saveUser(user);
            paid++;
        }
        rec.paid = true;
        await this.storage.put('ts:' + prev.id, rec);
        return { done: true, id: prev.id, ranked: rec.rank.length, paid };
    },

    // 점령 점수(2026-11-12 사장님 — "육각형 한 칸에 하루 0.1점"): 한 시간 예약이 한국 날짜가 바뀐 뒤 처음 돌 때(0시 17분쯤) 한 번,
    // 그때 차지하고 있는 칸 하나에 holdPts 점을 칸 주인에게 준다. 운영자 · 탈퇴한 회원은 건너뛴다.
    // user.thp = { pts: 지금까지 받은 합, day: 마지막으로 받은 한국 날짜, n: 그날 센 칸 수 } — day 로 같은 날 두 번 주지 않는다(중간에 끊겨 다시 돌아도).
    // 다 주면 thd = { day, at, paid: 받은 회원 수, pts: 준 점수 합 }
    async terrHoldPay({ now, site }) {
        const day = kstDay(now);
        const mark = await this.storage.get('thd');
        if (mark && mark.day === day) return { done: false, day };
        const t = await this.terrNow(site);
        const by = new Map();   // 계정 → [칸 수, 점수]
        for (const c of Object.values(t.cells)) {
            const x = by.get(c.sub) || [0, 0];
            x[0] += 1; x[1] += holdPts(c);
            by.set(c.sub, x);
        }
        let paid = 0, pts = 0;
        for (const [sub, [n, p]] of by) {
            const user = await this.storage.get('u:' + sub);
            if (!user || user.staff || (user.thp && user.thp.day === day)) continue;
            const add = tenth(p);
            user.thp = { pts: tenth(((user.thp && user.thp.pts) || 0) + add), day, n };
            await this.saveUser(user);
            paid++; pts += add;
        }
        await this.storage.put('thd', { day, at: now, paid, pts: tenth(pts) });
        return { done: true, day, paid, pts: tenth(pts) };
    },

    // 다녀온 곳 색 하나를 포인트로 연다(2026-10-26). 한 번 연 색은 계속 쓴다(user.vcolors). 이미 열었으면 포인트를 쓰지 않는다
    async openVisitColor({ sub, color }) {
        const user = await this.storage.get('u:' + sub);
        if (!user) return { error: 'no_user' };
        const open = user.vcolors || [];
        if (open.includes(color)) return { ok: true, user: view(user), cost: 0 };
        const cost = POINTS.visitColor, avail = score(user).avail;
        if (avail < cost) return { error: 'need_points', cost, avail };
        spend(user, 'color', cost);
        user.vcolors = open.concat(color);
        await this.saveUser(user);
        return { ok: true, user: view(user), cost };
    },

    async setTrial({ sub, trial }) {
        const user = await this.storage.get('u:' + sub);
        if (!user) return { ok: false };
        const first = !(user.trial && user.trial.key);
        user.trial = trial;
        await this.saveUser(user);
        if (first) await this.bump('trials', 1);
        return { ok: true, user: view(user) };
    },

    // 별명 정하기·바꾸기. 다른 사람이 쓰는 별명이면 거절한다(대소문자 무시).
    // 처음 정할 때(관리자가 지운 뒤 다시 정할 때 포함)는 무료, 바꿀 때는 포인트를 쓴다(운영자는 무료).
    async setNick({ sub, nick, key, now }) {
        const user = await this.storage.get('u:' + sub);
        if (!user) return { error: 'no_user' };
        if (user.nick === nick) return { ok: true, user: view(user), cost: 0 };
        const owner = await this.storage.get('n:' + key);
        if (owner && owner !== sub) return { error: 'taken' };
        const cost = user.nick && !user.staff && !user.nickAuto ? POINTS.nickChange : 0;   // 자동 별명은 한 번 무료
        const avail = score(user).avail;
        if (cost && avail < cost) return { error: 'need_points', cost, avail };
        if (user.nick && user.nick.toLowerCase() !== key) await this.storage.delete('n:' + user.nick.toLowerCase());
        await this.storage.put('n:' + key, sub);
        user.nick = nick;
        user.nickAt = now;
        spend(user, 'nick', cost, now);
        delete user.nickAuto;
        await this.unqueueNick(user);
        await this.saveUser(user);
        await renameComments(this.storage, user);
        return { ok: true, user: view(user), cost };
    },

    // 관리자가 운영자 계정을 지정하거나 푼다
    async setStaff({ sub, on }) {
        const user = await this.storage.get('u:' + sub);
        if (!user) return { error: 'no_user' };
        user.staff = !!on;
        if (!on && !user.nick && !user.nickDue) await this.queueNick(user, Date.now());
        await this.saveUser(user);
        return { ok: true };
    },

    async sessionCreate({ sub, hash, exp }) {
        const user = await this.storage.get('u:' + sub);
        if (!user) return { ok: false };
        user.sess = (user.sess || []).concat(hash);
        while (user.sess.length > MAX_SESSIONS) await this.storage.delete('s:' + user.sess.shift());
        await this.storage.put('s:' + hash, { sub, exp });
        await this.saveUser(user);
        return { ok: true };
    },

    // markAttend: 내 정보 조회(/api/me)일 때만 오늘 출석을 올린다
    async sessionGet({ hash, now, markAttend }) {
        const s = await this.storage.get('s:' + hash);
        if (!s) return { user: null };
        const user = await this.storage.get('u:' + s.sub);
        if (!user || s.exp < now) {
            await this.storage.delete('s:' + hash);
            return { user: null };
        }
        let attended = false;
        if (markAttend) {
            attended = attend(user, now);
            if (attended) { user.lastAt = now; await this.saveUser(user); }
        }
        return { sub: s.sub, user: view(user), rx: user.rx || {}, attended };
    },

    // 채팅 한 마디에 점수. 운영자 제외, 하루 상한, 바로 앞과 같은 말(h: 정규화한 글의 해시)은 세지 않는다.
    async chatPoint({ sub, now, h }) {
        const user = await this.storage.get('u:' + sub);
        if (!user || user.staff) return { counted: false };
        const today = kstDay(now);
        const c = user.chat || { n: 0, day: '', today: 0, h: '' };
        if (c.day !== today) { c.day = today; c.today = 0; }
        if (c.today >= CHAT_POINTS.daily || (h && c.h === h)) return { counted: false };
        c.n += 1;
        c.today += 1;
        c.h = h || '';
        user.chat = c;
        await this.saveUser(user);
        return { counted: true, today: c.today };
    },

    // 로그인한 채 산 이용권: 결제되면 +금액, 환불되면 -금액 (랭킹 점수용)
    // 포인트로 이용권(2026-10-21 1일, 2026-11-24 이번 회차 · 30일 — 현금 판매를 마치며). 쓸 수 있는 포인트(total - spent)에서 쓴다 — 랭킹 점수는 그대로.
    // 포인트로 연 이용권이 새로 열 것보다 1시간 넘게 짧지 않으면 쓰지 않는다(두 번 눌러 포인트만 나가는 것을 막는다). 더 길게 여는 것(1일 → 30일)은 된다.
    // until: 새로 열 이용권이 끝나는 때(ms, index.js 가 셈). 키는 index.js 가 발급해 setPointPass 로 붙이고, 발급이 실패하면 refundPointPass 로 돌려준다
    async spendForPass({ sub, now, plan, until }) {
        const user = await this.storage.get('u:' + sub);
        if (!user) return { error: 'no_user' };
        const p = user.ppass;
        if (p && p.expiresAt > now && p.expiresAt + 3600 * 1000 >= (until || 0)) return { error: 'active', expiresAt: p.expiresAt };   // 1시간 넘게 더 길어질 때만 새로
        if (p && p.pending && now - p.at < 60 * 1000) return { error: 'busy' };
        const cost = plan === 'round' ? POINTS.roundPass : plan === 'month' ? POINTS.monthPass : POINTS.dayPass;
        const avail = score(user).avail;
        if (avail < cost) return { error: 'need_points', cost, avail };
        spend(user, 'pass', cost, now);
        user.ppass = { pending: true, at: now };
        await this.saveUser(user);
        return { ok: true, cost };
    },
    async setPointPass({ sub, pass }) {
        const user = await this.storage.get('u:' + sub);
        if (!user) return { error: 'no_user' };
        user.ppass = pass;
        user.ppassN = (user.ppassN || 0) + 1;
        await this.saveUser(user);
        return { ok: true, user: view(user) };
    },
    async refundPointPass({ sub, cost }) {
        const user = await this.storage.get('u:' + sub);
        if (!user) return { error: 'no_user' };
        spend(user, 'pass', -cost);   // 발급 실패 — 돌려준 것도 기록에 남는다
        delete user.ppass;
        await this.saveUser(user);
        return { ok: true };
    },

    async credit({ ref, amount }) {
        const sub = await this.storage.get('m:' + ref);
        const user = sub && await this.storage.get('u:' + sub);
        if (!user) return { ok: false };
        user.buy = Math.max(0, (user.buy || 0) + amount);
        await this.saveUser(user);
        return { ok: true };
    },

    // 랭킹: 별명을 정한 회원만 공개 목록에 오른다(상위 50명). 내 순위는 별명이 없어도 알려 준다(별명 없는 나를 끼워 센다).
    // 메모리의 랭킹 줄로 센다 — 회원이 몇 명이든 읽는 것은 내 기록 한 줄뿐이다.
    async ranking({ sub, limit }) {
        const list = await this.boardList();
        // 순위는 줄의 자리 그대로(2026-11-28 사장님 — "27등이 10명"처럼 같은 순위를 여럿 두지 않고, 같은 포인트면 먼저 가입한 회원이 앞)
        const top = list.slice(0, limit || 50).map((x, i) => Object.assign({ rank: i + 1, nick: x.nick, points: x.total, days: x.days }, x.tt ? { tt: x.tt } : {}));   // tt: 단 칭호 [한, 영](있을 때만)
        let me = null;
        const user = sub && await this.storage.get('u:' + sub);
        if (user && !user.staff) {   // 운영자는 순위에서 뺀다
            const s = score(user);
            // 줄에 있으면 그 자리, 별명이 없어 줄에 없으면 들어갈 자리(같은 포인트 · 가입 순 규칙 그대로)
            me = Object.assign({ rank: seat(list, { sub, total: s.total, created: user.createdAt || 0 }) + 1, of: list.length + (user.nick ? 0 : 1), nick: user.nick || null }, hideSecret(s));
        }
        return { top, me, total: list.length };
    },

    async sessionDelete({ hash }) {
        const s = await this.storage.get('s:' + hash);
        await this.storage.delete('s:' + hash);
        if (s) {
            const user = await this.storage.get('u:' + s.sub);
            if (user) {
                user.sess = (user.sess || []).filter(h => h !== hash);
                await this.saveUser(user);
            }
        }
        return { ok: true };
    },

    // 탈퇴: 계정·세션·내가 누른 좋아요·내가 쓴 댓글을 지운다. 무료 체험 기록(계정 번호 해시)만 1년 남는다.
    async userDelete({ sub }) {
        const user = await this.storage.get('u:' + sub);
        if (!user) return { ok: true };
        for (const [item, mine] of Object.entries(user.rx || {})) {
            const c = await this.storage.get('r:' + item);
            if (!c) continue;
            for (const t of REACT_TYPES) if (mine.includes(t)) c[t] = Math.max(0, (c[t] || 0) - 1);
            await this.storage.put('r:' + item, c);
        }
        for (const h of user.sess || []) await this.storage.delete('s:' + h);
        for (let i = 0; i < (user.cm || []).length; i += 128) await this.storage.delete(user.cm.slice(i, i + 128));   // 내가 쓴 블로그 댓글
        for (const post of new Set((user.cm || []).map(k => k.slice(2, k.lastIndexOf(':'))))) await shopFreshRecount(this.storage, post);   // 지도 'N!' 색인
        if (user.nick) await this.storage.delete('n:' + user.nick.toLowerCase());
        await this.storage.delete('q:' + sub);   // 자동 별명 대기열
        if (user.ref) await this.storage.delete('m:' + user.ref);
        await this.storage.delete('k:' + sub);   // 내 번호
        await this.storage.delete(['gh:' + sub, 'gl:' + sub]);   // 생성 이력 계정 보관(옛 gl: 줄까지)
        await this.storage.delete('nt:' + sub);  // 답글 알림
        if (user.terr || (await this.terrRow(sub))) await this.terrSet(sub, null);   // 영역 참여자 색인
        await this.storage.delete('hs:' + sub);   // 칸 알림 메일의 지난번 칸
        await this.each('ts:', async (rec, k) => {   // 분기 확정 순위: 그 회원 줄의 계정 번호 · 별명을 지운다(순위 자리는 남긴다)
            if (!rec.rank.some(r => r.sub === sub)) return;
            rec.rank = rec.rank.map(r => (r.sub === sub ? { nick: null, cells: r.cells, stores: r.stores } : r));
            await this.storage.put(k, rec);
        });
        this.terrLast = null;
        if (await this.storage.delete('ms:' + sub)) await this.bump('subs', -1);   // 추첨 결과 메일 구독
        await this.storage.delete('u:' + sub);
        await this.syncBoard(sub, null);
        await this.bump('users', -1);
        return { ok: true, trial: user.trial || null };
    },

    // 좋아요 누르기/취소. 하트와 달러는 따로 켜고 끈다.
    async react({ sub, item, type }) {
        const user = await this.storage.get('u:' + sub);
        if (!user) return { error: 'no_user' };
        const rx = user.rx || {};
        const mine = rx[item] || '';
        const on = !mine.includes(type);
        const next = REACT_TYPES.filter(t => (t === type ? on : mine.includes(t))).join('');
        if (next) rx[item] = next; else delete rx[item];
        user.rx = rx;
        const c = (await this.storage.get('r:' + item)) || { h: 0, d: 0, w: 0 };
        c[type] = Math.max(0, (c[type] || 0) + (on ? 1 : -1));
        await this.storage.put('r:' + item, c);
        await this.saveUser(user);
        return { counts: { h: c.h || 0, d: c.d || 0, w: c.w || 0 }, mine: next };
    },

    async counts({ items }) {
        const keys = items.map(i => 'r:' + i);
        const got = keys.length ? await this.storage.get(keys) : new Map();
        const out = {};
        items.forEach(i => {
            const c = got.get('r:' + i);
            out[i] = { h: (c && c.h) || 0, d: (c && c.d) || 0, w: (c && c.w) || 0 };
        });
        return { counts: out };
    },

    async stats() {
        return this.meta();
    },

    // 공유 · 출력 집계(index.js 의 /api/tap). 한국 날짜 하루에 한 줄, 종류별 횟수만
    async tap({ kind, now }) {
        const k = 'e:' + kstDay(now);
        const day = (await this.storage.get(k)) || {};
        day[kind] = (day[kind] || 0) + 1;
        await this.storage.put(k, day);
        return { ok: true };
    },

    // 블로그 조회수(index.js 의 /api/view · /api/views). 글마다 한 줄, 횟수만
    // 돌려주는 수에는 시작값(vbase)을 더한다
    async view({ post }) {
        const n = ((await this.storage.get('v:' + post)) || 0) + 1;
        await this.storage.put('v:' + post, n);
        return { views: { [post]: n + ((await this.baseViews())[post] || 0) } };
    },
    async views({ posts }) {
        const got = await this.storage.get(posts.map(p => 'v:' + p));
        const base = await this.baseViews();
        const out = {};
        posts.forEach(p => { out[p] = (got.get('v:' + p) || 0) + (base[p] || 0); });
        return { views: out };
    },

    // 관리자: 시작값을 통째로 갈아 끼운다(같은 값으로 다시 넣어도 두 번 더해지지 않는다). n 은 index.js 가 다듬어 넘긴다
    async setViewBase({ n, until, now }) {
        const rec = { n, until, at: now };
        await this.storage.put('vbase', rec);
        this.viewBase = rec;
        return { ok: true, posts: Object.keys(n).length };
    },
    // 관리자: 글별 직접 센 수와 시작값
    async viewStats() {
        const counted = {};
        await this.each('v:', (n, k) => { counted[k.slice(2)] = n; });
        const rec = (await this.storage.get('vbase')) || { n: {} };
        return { counted, base: rec.n, until: rec.until || null, at: rec.at || null };
    },

    // 로땅 블록 노출(index.js /api/hexview). 한국 날짜 하루에 한 줄 { "q,r": [가운데, 보임] }. 한 줄에 블록 6,000개까지(저장 한도 128KB 안)
    async hexView({ c, v, now }) {
        const k = 'hv:' + kstDay(now);
        const day = (await this.storage.get(k)) || {};
        let n = Object.keys(day).length;
        const bump = (key, i) => { let r = day[key]; if (!r) { if (n >= 6000) return; r = day[key] = [0, 0]; n++; } r[i]++; };
        c.forEach(key => bump(key, 0));
        v.forEach(key => bump(key, 1));
        await this.storage.put(k, day);
        return { ok: true };
    },
    // 관리자 페이지: 최근 days 일, 최근 날짜가 먼저 — [{ day, cells: { "q,r": [가운데, 보임] } }]
    async hexViews({ days }) {
        const out = [];
        await this.each('hv:', (v, k) => { out.push({ day: k.slice(3), cells: v }); });
        return { days: out.reverse().slice(0, days) };
    },

    // 관리자 페이지: 날짜별 집계, 최근 날짜가 먼저
    async taps() {
        const days = [];
        await this.each('e:', (v, k) => { days.push(Object.assign({ day: k.slice(2) }, v)); });
        return { days: days.reverse() };
    },

    // 광고 유입: utm 링크로 들어온 방문(index.js /api/arrive — 같은 브라우저 · 캠페인은 하루 한 번만 온다)
    async adLand({ ad, now, e }) {
        await this.adBump(ad, AD_LAND.includes(e) ? e : 'l', now || Date.now());
        return { ok: true };
    },
    // 관리자 페이지: 광고 유입 날짜별 집계, 최근 날짜가 먼저 — [{ day, rows: { '매체|종류|캠페인': { l, g, h, v } } }]
    async adStats() {
        const days = [];
        await this.each('ad:', (v, k) => { days.push({ day: k.slice(3), rows: v }); });
        return { days: days.reverse() };
    },

    // 관리자 백업: after 다음 줄부터 PAGE 줄. next 가 null 이면 끝
    async backupPage({ after }) {
        const page = await this.storage.list(Object.assign({ limit: PAGE }, after ? { startAfter: String(after) } : {}));
        const rows = [];
        let last = null;
        for (const [k, v] of page) { last = k; if (!BACKUP_SKIP.test(k)) rows.push([k, v]); }
        return { rows, next: page.size < PAGE ? null : last };
    },

    // 관리자 되살리기: [키, 값] 줄을 그대로 덮어쓴다(지우지는 않는다). 한 번에 PAGE 줄까지.
    // 회원(u:)이 이미 있으면 force 없이는 받지 않는다 — 백업 뒤 탈퇴한 회원 · 바뀐 별명이 되살아나기 때문
    async restoreRows({ rows, force }) {
        if (!Array.isArray(rows) || rows.length > PAGE) return { error: 'bad_rows' };
        const ok = rows.every(r => Array.isArray(r) && r.length === 2 && typeof r[0] === 'string' && r[0].length > 0
            && r[0].length <= BACKUP_KEY_MAX && r[1] !== undefined && r[1] !== null);
        if (!ok) return { error: 'bad_rows' };
        if (!force && (await this.storage.list({ prefix: 'u:', limit: 1 })).size) return { error: 'not_empty' };
        if (this.boardLoading) await this.boardLoading.catch(() => {});   // 랭킹 줄을 만드는 중이면 끝난 뒤에 비운다
        let put = 0;
        for (const [k, v] of rows) { if (BACKUP_SKIP.test(k)) continue; await this.storage.put(k, v); put++; }
        // 메모리에 들고 있던 것(랭킹 줄 · 조회수 시작값 · 메일 비밀값 · 영역)은 다음에 다시 읽는다
        this.board = null;
        this.viewBase = null;
        this.mailHmac = null;
        this.tp = null;
        this.terrCache = null;
        this.terrLast = null;
        return { put, skipped: rows.length - put };
    },

    // 되살리기 마지막: 백업은 여러 번 나눠 받아 그사이 바뀐 별명 색인(n:) · 랭킹 색인(b:)이 회원 기록(u:)과 어긋날 수 있다.
    // u: 를 기준으로 다시 맞춘다
    async restoreFinish() {
        if (this.boardLoading) await this.boardLoading.catch(() => {});
        const owner = new Map();   // 별명 소문자 → 계정
        let users = 0;
        await this.each('u:', async u => {
            users++;
            if (u.nick) owner.set(u.nick.toLowerCase(), u.sub);
            const e = boardEntry(u);
            if (e) await this.storage.put('b:' + u.sub, e); else await this.storage.delete('b:' + u.sub);
        });
        const stale = [];
        await this.each('n:', (sub, k) => { if (owner.get(k.slice(2)) !== sub) stale.push(k); });
        await this.each('b:', async (e, k) => { if (!(await this.storage.get('u:' + k.slice(2)))) stale.push(k); });
        for (let i = 0; i < stale.length; i += 128) await this.storage.delete(stale.slice(i, i + 128));
        for (const [key, sub] of owner) await this.storage.put('n:' + key, sub);
        const m = await this.meta();
        m.users = users;
        await this.storage.put('meta', m);
        this.board = null;
        return { users, removed: stale.length };
    },

    // 관리자 페이지: 회원 명부와 카드별 좋아요 합계
    async adminList() {
        const users = await this.storage.list({ prefix: 'u:', limit: 2000 });
        const members = [];
        for (const u of users.values()) {
            const rx = Object.values(u.rx || {});
            members.push({
                sub: u.sub, ref: u.ref || null, email: u.email, nick: u.nick || null, createdAt: u.createdAt, lastAt: u.lastAt,
                trial: u.trial && u.trial.keyId ? { keyId: u.trial.keyId, expiresAt: u.trial.expiresAt } : null,
                hearts: rx.filter(m => m.includes('h')).length, dollars: rx.filter(m => m.includes('d')).length,
                wons: rx.filter(m => m.includes('w')).length, score: score(u), buy: u.buy || 0, staff: !!u.staff, nickAuto: !!u.nickAuto, pointPasses: u.ppassN || 0,
                spend: { by: u.sb || {}, log: u.sl || [], colors: (u.vcolors || []).length, beam: !!u.tbeam },   // 회원별 포인트 사용량(관리자 화면)
            });
        }
        members.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
        const rows = await this.storage.list({ prefix: 'r:', limit: 2000 });
        const reactions = [];
        for (const [k, c] of rows.entries()) if ((c.h || 0) + (c.d || 0) + (c.w || 0) > 0) reactions.push({ id: k.slice(2), h: c.h || 0, d: c.d || 0, w: c.w || 0 });
        reactions.sort((a, b) => (b.h + b.d + b.w) - (a.h + a.d + a.w));
        return { members, reactions, meta: await this.meta() };
    },

    // 관리자가 부적절한 별명을 지운다 (이용약관 7조)
    async clearNick({ sub }) {
        const user = await this.storage.get('u:' + sub);
        if (!user) return { error: 'no_user' };
        if (user.nick) await this.storage.delete('n:' + user.nick.toLowerCase());
        user.nick = null;
        delete user.nickAuto;
        if (!user.staff) await this.queueNick(user, Date.now());   // 새 별명을 정하지 않으면 3일 뒤 자동 별명
        await this.saveUser(user);
        await renameComments(this.storage, user);
        return { ok: true };
    },

    // 한 시간 예약(index.js scheduled): 별명 없이 AUTO_NICK_DAYS 일이 지난 회원에게 자동 별명을 붙인다.
    // 처음 한 번은 u: 를 훑어 이 기능 전에 가입해 별명이 없는 회원을 대기열에 넣는다 — 바로 붙이지 않고 그때부터 3일
    async autoNicks({ now }) {
        if ((await this.storage.get('nickq')) !== 1) {
            await this.each('u:', async u => {
                if (u.nick || u.staff || u.nickDue) return;
                await this.queueNick(u, now);
                await this.storage.put('u:' + u.sub, u);
            });
            await this.storage.put('nickq', 1);
        }
        const due = [];
        await this.each('q:', (q, k) => { if (q.due <= now) due.push(k.slice(2)); });
        const named = [];
        for (const sub of due) {
            const user = await this.storage.get('u:' + sub);
            if (!user || user.nick || user.staff) {   // 그새 정했거나 운영자가 됐으면 대기열에서만 뺀다
                if (user && user.nickDue) { delete user.nickDue; await this.storage.put('u:' + sub, user); }
                await this.storage.delete('q:' + sub);
                continue;
            }
            const nick = await this.giveAutoNick(user, now);
            if (!nick) continue;   // 다 겹치면 다음 시간에 다시
            await this.saveUser(user);
            named.push(nick);
        }
        return { named };
    },

    /* ───── 블로그 댓글 ───── */

    // 쓰기: 별명이 있어야 하고, 15초에 한 번·하루 30개까지. 글 검사(링크·연락처·홍보)는 Worker 가 먼저 한다.
    // to: 답글을 다는 댓글 번호(같은 글). 답글은 한 단계만 — 답글에 답하면 맨 위 댓글 아래로 붙는다
    async commentAdd({ sub, post, text, now, to }) {
        const user = await this.storage.get('u:' + sub);
        if (!user) return { error: 'no_user' };
        if (!user.nick) return { error: 'need_nick' };
        const parent = to ? await this.storage.get('c:' + post + ':' + to) : null;
        if (to && !parent) return { error: 'not_found' };
        if (now - (user.cmAt || 0) < COMMENT.gapMs) return { error: 'slow' };
        const day = kstDay(now);
        const d = user.cmDay && user.cmDay.day === day ? user.cmDay : { day, n: 0 };
        if (d.n >= COMMENT.daily) return { error: 'daily' };
        const id = String(now).padStart(16, '0') + '-' + Math.random().toString(36).slice(2, 8);
        const c = { id, at: now, sub, nick: user.nick, text };
        if (parent) c.to = parent.to || parent.id;
        if (user.staff) c.staff = true;
        else if (await commentPoint(user, text, day)) c.pt = 1;   // 지울 때 점수를 되돌리려고 표시해 둔다
        const key = 'c:' + post + ':' + id;
        await this.storage.put(key, c);
        if (shopOf(post)) await this.storage.put('cn:' + shopOf(post), now);   // 지도 'N!' 색인
        user.cm = (user.cm || []).concat(key);
        user.cmAt = now;
        user.cmDay = { day, n: d.n + 1 };
        await this.saveUser(user);
        if (parent) {
            // 답한 댓글을 쓴 사람, 그리고 맨 위 댓글을 쓴 사람에게(나 자신은 빼고)
            const root = parent.to ? await this.storage.get('c:' + post + ':' + parent.to) : parent;
            const who = new Set([parent.sub, root && root.sub].filter(x => x && x !== sub));
            for (const w of who) await this.note(w, { at: now, post, id, to: c.to, nick: user.nick, text: text.slice(0, 80) });
        }
        const shop = /^shop-(\d{8})$/.exec(post);
        return { comment: Object.assign(pubComment(c, sub), shop && user.vpub && user.visits && user.visits[shop[1]] ? { visited: true } : {}) };
    },

    // 한 글의 댓글(오래된 것부터, 최근 200개). sub 가 있으면 내 댓글에 mine 표시.
    // 판매점 댓글(shop-번호)은 쓴 사람이 지금 그 판매점을 "다녀온 곳"으로 표시해 두었고 실방문자 표시를 켰으면 visited(2026-10-27 사장님 — 다녀온 사람과 구분, 2026-11-09 켠 사람만)
    async commentList({ post, sub }) {
        const rows = await this.storage.list({ prefix: 'c:' + post + ':', reverse: true, limit: COMMENT.list });
        const list = [...rows.values()].reverse();
        const shop = /^shop-(\d{8})$/.exec(post);
        const been = new Set();
        if (shop) {
            for (const who of new Set(list.map(c => c.sub))) {
                const u = await this.storage.get('u:' + who);
                if (u && u.vpub && u.visits && u.visits[shop[1]]) been.add(who);   // 회원이 마이페이지에서 켠 경우에만(2026-11-09)
            }
        }
        return { comments: list.map(c => Object.assign(pubComment(c, sub), been.has(c.sub) ? { visited: true } : {})) };
    },

    // 지도 'N!'(2026-12-10 사장님): 최근 7일 안에 댓글(답글 포함)이 달린 판매점 { 번호: 마지막 댓글 시각 }.
    // 처음 한 번은 이 기능 전에 달린 판매점 댓글로 색인을 채운다(cnv). 7일이 지난 줄은 여기서 지운다
    async commentFresh({ now }) {
        const from = now - COMMENT.freshMs;
        if ((await this.storage.get('cnv')) !== 1) {
            const last = new Map();
            await this.each('c:shop-', (c, k) => { const s = k.slice(7, 15); if (c && c.at > (last.get(s) || 0)) last.set(s, c.at); });
            for (const [s, at] of last) if (at >= from) await this.storage.put('cn:' + s, at);
            await this.storage.put('cnv', 1);
        }
        const shops = {}, stale = [];
        await this.each('cn:', (at, k) => { if (at >= from) shops[k.slice(3)] = at; else stale.push(k); });
        for (let i = 0; i < stale.length; i += 128) await this.storage.delete(stale.slice(i, i + 128));
        return { shops };
    },

    // 알림 목록(최근 것부터) + 안 읽은 수. read 면 모두 읽음으로
    async notes({ sub, read }) {
        const u = await this.storage.get('u:' + sub);
        if (!u) return { error: 'no_user' };
        const unread = u.ntN || 0;
        if (read && unread) { delete u.ntN; await this.saveUser(u); }
        return { notes: (await this.storage.get('nt:' + sub)) || [], unread: read ? 0 : unread };
    },

    // 내가 쓴 댓글(최근 것부터 MY_COMMENTS 개): 글 이름 · 번호 · 시간 · 내용 · 답글 대상
    async myComments({ sub }) {
        const u = await this.storage.get('u:' + sub);
        if (!u) return { error: 'no_user' };
        const keys = (u.cm || []).slice(-MY_COMMENTS).reverse();
        const got = new Map();
        for (let i = 0; i < keys.length; i += 128) for (const [k, v] of await this.storage.get(keys.slice(i, i + 128))) got.set(k, v);
        return { comments: keys.filter(k => got.has(k)).map(k => { const c = got.get(k); return Object.assign({ post: k.slice(2, k.lastIndexOf(':')), id: c.id, at: c.at, text: c.text }, c.to ? { to: c.to } : {}); }) };
    },

    // 지우기: 쓴 사람 또는 관리자(admin)
    async commentDelete({ sub, post, id, admin }) {
        const key = 'c:' + post + ':' + id;
        const c = await this.storage.get(key);
        if (!c) return { error: 'not_found' };
        if (!admin && c.sub !== sub) return { error: 'not_mine' };
        await this.storage.delete(key);
        await shopFreshRecount(this.storage, post);   // 지도 'N!' 색인
        const user = await this.storage.get('u:' + c.sub);
        if (user) {
            user.cm = (user.cm || []).filter(k => k !== key);
            if (c.pt && user.cmPt) user.cmPt.n = Math.max(0, user.cmPt.n - 1);
            await this.saveUser(user);
        }
        return { ok: true };
    },

    // 관리자: 모든 글의 최근 댓글(누가 썼는지 포함)
    async adminComments({ limit }) {
        const rows = await this.storage.list({ prefix: 'c:', limit: 5000 });
        const all = [];
        for (const [k, c] of rows.entries()) all.push(Object.assign({ post: k.slice(2, k.lastIndexOf(':')) }, c));
        all.sort((a, b) => b.at - a.at);
        return { comments: all.slice(0, limit || 200), total: all.length };
    },
};

/* ───── 내 번호 · 추첨 결과 메일 ───── */
// 생성 이력 줄: 2026-12-05 까지는 gl:<sub> 였는데, 위치 인증 기록(gl:<날짜>:…)과 머리가 같아 매시간 청소(geoHousekeep)가
// 숫자로 시작하는 gl:<sub> 를 '오래된 날짜'로 보고 지웠다. gh:<sub> 로 옮기고, 남은 옛 줄은 읽을 때 옮긴다
async function genLogRow(storage, sub) {
    const g = await storage.get('gh:' + sub);
    if (g) return g;
    const old = await storage.get('gl:' + sub);
    if (!old || !old.d) return null;
    await storage.put('gh:' + sub, old);
    await storage.delete('gl:' + sub);
    return old;
}
// OPS 에 합친다(아래 Object.assign). 번호는 index.js 가 다듬어(cleanGame) 넘긴다
const NUM_OPS = {
    // 생성 이력 계정 보관: gh:<sub> { d: { '한국 날짜': ['1,5,12,23,34,45', …] } } — 넣은 차례대로, 오래된 날은 넣을 때 · 볼 때 걷는다
    async genLogGet({ sub, now }) {
        const g = await genLogRow(this.storage, sub);
        const from = kstDay(now - (GENLOG.days - 1) * 86400000);
        const days = Object.keys((g && g.d) || {}).filter(d => d >= from).sort().reverse().map(day => ({ day, sets: g.d[day] }));
        return { days };
    },
    async genLogAdd({ sub, sets, now }) {
        const user = await this.storage.get('u:' + sub);
        if (!user) return { error: 'no_user' };
        const g = (await genLogRow(this.storage, sub)) || { d: {} };
        const day = kstDay(now), from = kstDay(now - (GENLOG.days - 1) * 86400000);
        g.d[day] = (g.d[day] || []).concat(sets.map(n => n.join(','))).slice(-GENLOG.perDay);
        for (const d of Object.keys(g.d)) if (d < from) delete g.d[d];
        await this.storage.put('gh:' + sub, g);
        return { today: g.d[day].length };
    },
    // 하루(day) 또는 전부(day 없음) 지우기 — 생성기 "초기화"는 오늘 것을 함께 지운다
    async genLogClear({ sub, day }) {
        const g = await genLogRow(this.storage, sub);
        if (!g) return { ok: true };
        if (day) delete g.d[day]; else g.d = {};
        if (Object.keys(g.d).length) await this.storage.put('gh:' + sub, g); else await this.storage.delete('gh:' + sub);
        return { ok: true };
    },

    async numbersGet({ sub }) {
        const k = (await this.storage.get('k:' + sub)) || { g: [] };
        return { games: k.g };
    },

    // games: [[6개], …] 같은 회차. 같은 회차에 이미 있는 조합은 건너뛴다
    async numbersAdd({ sub, round, games, src, now }) {
        const user = await this.storage.get('u:' + sub);
        if (!user) return { error: 'no_user' };
        const k = (await this.storage.get('k:' + sub)) || { g: [] };
        const have = new Set(k.g.filter(x => x.r === round).map(x => gameKey(x.n)));
        let room = MYNUM.perRound - have.size;
        let added = 0, dup = 0, full = 0;
        for (const n of games) {
            if (have.has(gameKey(n))) { dup++; continue; }
            if (room <= 0) { full++; continue; }
            have.add(gameKey(n));
            k.g.push({ id: Math.random().toString(36).slice(2, 10), r: round, n, s: src === 'g' ? 'g' : 'm', at: now });
            room--;
            added++;
        }
        // 최근 회차가 앞으로, 같은 회차는 넣은 차례대로
        k.g.sort((a, b) => (b.r - a.r) || (a.at - b.at));
        const rounds = [...new Set(k.g.map(x => x.r))];
        if (rounds.length > MYNUM.rounds) { const keep = new Set(rounds.slice(0, MYNUM.rounds)); k.g = k.g.filter(x => keep.has(x.r)); }
        if (k.g.length > MYNUM.total) k.g = k.g.slice(0, MYNUM.total);
        if (added) await this.storage.put('k:' + sub, k);
        return { games: k.g, added, dup, full };
    },

    // 한 게임(id) 또는 한 회차(round) 지우기
    async numbersDelete({ sub, id, round }) {
        const k = await this.storage.get('k:' + sub);
        if (!k) return { games: [] };
        const before = k.g.length;
        k.g = k.g.filter(x => (id ? x.id !== id : x.r !== round));
        if (k.g.length !== before) {
            if (k.g.length) await this.storage.put('k:' + sub, k); else await this.storage.delete('k:' + sub);
        }
        return { games: k.g, removed: before - k.g.length };
    },

    // 메일 켜기 · 끄기 (회원이 직접)
    async mailSet({ sub, on, ref, now }) {
        const user = await this.storage.get('u:' + sub);
        if (!user) return { error: 'no_user' };
        const cur = await this.storage.get('ms:' + sub);
        if (on && !cur) { await this.storage.put('ms:' + sub, { ref, at: now }); await this.bump('subs', 1); }
        if (!on && cur) { await this.storage.delete('ms:' + sub); await this.bump('subs', -1); }
        return { mail: !!on };
    },
    async mailGet({ sub }) {
        return { mail: !!(await this.storage.get('ms:' + sub)) };
    },

    // 수신 거부 링크(로그인 없이). 참조값 + 서명이 맞으면 끈다. 이미 꺼져 있어도 ok
    // kind 'hex': LottoHex 칸 알림 메일의 "알림 끄기"(서명이 따로 — 결과 메일 링크로는 칸 알림을 못 끄고, 그 반대도)
    async mailUnsub({ ref, token, kind }) {
        if (kind === 'hex') {
            if (!ref || !token || token !== await this.unsubToken('hex:' + ref)) return { error: 'bad_token' };
            const hsub = await this.storage.get('m:' + ref);
            const u = hsub ? await this.storage.get('u:' + hsub) : null;
            if (u && u.hxm !== false) { u.hxm = false; await this.saveUser(u); }
            return { ok: true };
        }
        if (!ref || !token || token !== await this.unsubToken(ref)) return { error: 'bad_token' };
        const sub = await this.storage.get('m:' + ref);
        if (sub && await this.storage.delete('ms:' + sub)) await this.bump('subs', -1);
        return { ok: true };
    },

    // 그 회차 결과 메일을 보낼 다음 묶음(구독자 최대 limit 명을 훑는다). 그 회차 번호를 내 번호에 저장한 구독자만 —
    // 저장한 번호가 없으면 건너뛴다(보낼 것이 당첨번호뿐이다). 등수는 index.js 가 당첨번호와 맞춘다
    async mailPrepare({ round, limit }) {
        const st = (await this.storage.get('mr:' + round)) || { cursor: '', sent: 0, tries: 0, done: false };
        if (st.done) return { items: [], state: st };
        const page = await this.storage.list(Object.assign({ prefix: 'ms:', limit }, st.cursor ? { startAfter: st.cursor } : {}));
        const subs = [...page.keys()].map(k => k.slice(3));
        const users = subs.length ? await this.storage.get(subs.map(s => 'u:' + s)) : new Map();
        const nums = subs.length ? await this.storage.get(subs.map(s => 'k:' + s)) : new Map();
        const items = [];
        let cursor = st.cursor;
        for (const sub of subs) {
            cursor = 'ms:' + sub;
            const m = page.get('ms:' + sub);
            const u = users.get('u:' + sub);
            const k = nums.get('k:' + sub);
            const games = k ? k.g.filter(x => x.r === round).map(x => x.n) : [];
            if (!u || !u.email || !games.length) continue;
            items.push({ sub, ref: m.ref, email: u.email, token: await this.unsubToken(m.ref), games });
        }
        return { items, cursor, more: page.size === limit, state: st };
    },

    // 보낸 묶음 기록: 어디까지 보냈는지 · 오늘 몇 통인지 올린다
    async mailCommit({ round, cursor, sent, done, now, day }) {
        const st = (await this.storage.get('mr:' + round)) || { cursor: '', sent: 0, tries: 0, done: false };
        st.cursor = cursor || st.cursor;
        st.sent += sent || 0;
        st.tries = 0;
        st.at = now;
        if (done) st.done = true;
        await this.storage.put('mr:' + round, st);
        if (sent) {
            const d = (await this.storage.get('mday')) || { day: '', n: 0 };
            if (d.day !== day) { d.day = day; d.n = 0; }
            d.n += sent;
            await this.storage.put('mday', d);
        }
        // 지난 회차 기록은 2주 뒤 지운다. 예전 생성 번호 메일의 같은 회차 기록(mw:, 1246회 하나뿐)도 함께
        await this.storage.delete(['mr:' + (round - 2), 'mr:' + (round - 3), 'mw:' + round]);
        return { state: st };
    },

    // 보내기 실패: 세 번 연달아 실패하면 그 회차는 그만둔다(index.js 가 알린다)
    async mailFail({ round, now, max }) {
        const st = (await this.storage.get('mr:' + round)) || { cursor: '', sent: 0, tries: 0, done: false };
        st.tries += 1;
        st.at = now;
        if (st.tries >= (max || 3)) { st.done = true; st.gaveUp = true; }
        await this.storage.put('mr:' + round, st);
        return { state: st };
    },

    // ───── LottoHex 칸 알림 메일(2026-11-12 사장님 — "처음부터 켜 두고, 메일마다 알림 끄기, 마이페이지 · 로땅 창 스위치, 하루 한 번 묶어서") ─────
    async setHexMail({ sub, on }) {
        const user = await this.storage.get('u:' + sub);
        if (!user) return { error: 'no_user' };
        if (on) delete user.hxm; else user.hxm = false;
        await this.saveUser(user);
        return { ok: true, user: view(user) };
    },
    // 하루 한 번(index.js hexMail): 참여자마다 지난번 칸(hs:)과 지금 칸을 견줘 잃은 칸이 있고 알림이 켜져 있으면 보낼 줄을 만든다.
    // 메일에는 잃은 칸 수 · 지금 그 칸 주인 별명(소식 띠에 이미 공개) · 지금 칸 수 · 순위만 — 어느 칸 · 언제는 넣지 않는다(위치가 드러나지 않게).
    // 지난번 칸이 없는 참여자(처음 · 새로 참여)는 이번엔 적기만 한다. snap 은 보낸 뒤 hexDigestCommit 이 적는다(못 보내면 다음에 그날 것까지 함께)
    async hexDigest({ site, day }) {
        const st = await this.storage.get('hxd');
        if (st && st.day === day) return { done: true, items: [], snap: {} };
        const t = await this.terrNow(site);
        const held = new Map();
        for (const [c, w] of Object.entries(t.cells)) { if (!held.has(w.sub)) held.set(w.sub, []); held.get(w.sub).push(c); }
        const rankOf = new Map(t.rank.map((r, i) => [r.sub, i + 1]));
        const subs = (await this.terrList()).map(p => p.sub);
        const prevs = await this.getMany(subs.map(s => 'hs:' + s));
        const users = await this.getMany(subs.map(s => 'u:' + s));
        const items = [], snap = {};
        for (const sub of subs) {
            const cur = held.get(sub) || [];
            snap[sub] = cur;
            const prev = prevs.get('hs:' + sub), u = users.get('u:' + sub);
            if (!prev || !u || !u.email || !u.ref || u.hxm === false) continue;
            const have = new Set(cur);
            const lost = prev.cells.filter(c => !have.has(c));
            if (!lost.length) continue;
            const by = [...new Set(lost.map(c => t.cells[c] && t.cells[c].sub).filter(x => x && x !== sub).map(x => (t.stat.get(x) || {}).nick).filter(Boolean))];
            items.push({ sub, email: u.email, ref: u.ref, token: await this.unsubToken('hex:' + u.ref), nick: u.nick || null,
                lost: lost.length, by: by.slice(0, 3), byMore: Math.max(0, by.length - 3), cells: cur.length, rank: rankOf.get(sub) || null });
        }
        return { done: false, items, snap };
    },
    async hexDigestCommit({ day, snap, sent, now, utc }) {
        const keep = new Set(Object.keys(snap || {}));
        for (const [sub, cells] of Object.entries(snap || {})) await this.storage.put('hs:' + sub, { cells, at: now });   // 한 요청 안의 쓰기는 Durable Object 가 모아서 쓴다
        const stale = [];
        await this.each('hs:', (v, k) => { if (!keep.has(k.slice(3))) stale.push(k); });   // 그 사이 그만둔 참여자
        for (let i = 0; i < stale.length; i += 128) await this.storage.delete(stale.slice(i, i + 128));
        await this.storage.put('hxd', { day, at: now, sent: sent || 0 });
        if (sent) {
            const d = (await this.storage.get('mday')) || { day: '', n: 0 };
            if (d.day !== utc) { d.day = utc; d.n = 0; }
            d.n += sent;
            await this.storage.put('mday', d);
        }
        return { ok: true };
    },

    async mailStatus({ round, day }) {
        const st = (await this.storage.get('mr:' + round)) || null;
        const d = (await this.storage.get('mday')) || { day: '', n: 0 };
        return { state: st, today: d.day === day ? d.n : 0, subs: (await this.meta()).subs || 0 };
    },
};
Object.assign(OPS, NUM_OPS);

const b64url = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

// 새로 얻은 칭호 · 마일스톤(화면 알림용)
function freshOut(f) {
    if (!f) return null;
    return { titles: f.titles.map(id => { const n = titleName(id) || [id, id]; return { id, ko: n[0], en: n[1] }; }), pts: f.pts, steps: f.steps };
}
function view(user) {
    const trial = user.trial && user.trial.key ? { key: user.trial.key, keyId: user.trial.keyId, expiresAt: user.trial.expiresAt } : null;
    return {
        email: user.email, nick: user.nick || null, createdAt: user.createdAt, trial, score: pubScore(user), staff: !!user.staff, gen: user.gen || null, visits: user.visits || {}, visitAt: user.vt || {}, visitColor: user.vc || null, visitBadge: !!user.vpub, geo: user.geo ? { at: user.geo.at, v: user.geo.v } : null, visitColors: user.vcolors || [], notes: user.ntN || 0,
        terr: user.terr ? { at: user.terr.at, v: user.terr.v } : null, terrSkin: user.tskin || null, terrBeam: user.tbeam ? { on: !!user.tbeam.on } : null, hexMail: user.hxm !== false,
        titles: myTitles(user), ach: user.ach || {},
        nickAuto: !!(user.nick && user.nickAuto), nickDue: !user.nick && user.nickDue ? user.nickDue : null,
        pointPass: user.ppass && user.ppass.key ? { key: user.ppass.key, keyId: user.ppass.keyId, expiresAt: user.ppass.expiresAt } : null,
    };
}

function reply(data, status) {
    return new Response(JSON.stringify(data), { status: status || 200, headers: { 'Content-Type': 'application/json' } });
}

// Worker 쪽에서 부르는 길. 저장소는 하나(이름 'main')뿐이다.
export async function community(env, op, args) {
    const ns = env.COMMUNITY;
    const stub = ns.get(ns.idFromName('main'));
    const res = await stub.fetch('https://community/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(Object.assign({ op }, args || {})),
    });
    const data = await res.json();
    if (!res.ok || data.error === 'server') throw new Error('community ' + op + ' failed: ' + res.status);
    return data;
}
