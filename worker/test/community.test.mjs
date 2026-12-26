// 회원(구글 로그인) · 무료 체험 · 좋아요 · 탈퇴. 구글 서버 대신 시험용 RSA 키로 ID 토큰을 만들어 넣는다.
import test from 'node:test';
import assert from 'node:assert/strict';
import worker, { _resetForTests, Community, NICK_RE, NICK_RESERVED } from '../src/index.js';
import { score, NICK_WORDS, AUTO_NICK_DAYS, POINTS } from '../src/community.js';
// 가입 축하 포인트(2026-11-24, POINTS.join 50)는 아래 '가입 축하 50P' 시험에서 따로 본다 — 다른 시험의 포인트 셈은 가입 축하 없이(그 전과 같은 숫자로)
const JOIN_POINTS = POINTS.join;
POINTS.join = 0;
import { _resetGoogleForTests } from '../src/google.js';
import { parseKey, b64urlEncode } from '../src/keys.js';

const ADMIN = 'admin-token-0123456789abcdef';
const ORIGIN = 'https://www.lottodraw.kr';
const CLIENT_ID = 'test-client.apps.googleusercontent.com';
const CERTS_URL = 'https://www.googleapis.com/oauth2/v3/certs';

function memoryKV() {
    const m = new Map();
    return {
        _m: m,
        async get(k, type) { const e = m.get(k); if (!e) return null; return type === 'json' ? JSON.parse(e.value) : e.value; },
        async put(k, value, opts) { m.set(k, { value: String(value), metadata: opts && opts.metadata }); },
        async delete(k) { m.delete(k); },
        async list({ prefix }) {
            return { keys: [...m.keys()].filter(k => k.startsWith(prefix || '')).sort().map(name => ({ name, metadata: m.get(name).metadata })), list_complete: true };
        },
    };
}

// Durable Object 흉내: 저장소는 Map, 요청은 클래스의 fetch 로 바로 넘긴다.
// _reads: 읽은 줄 수와 list 한 접두어(실서버 요금의 "읽은 행"), restart(): 메모리를 비우고 다시 뜬 것처럼
function memoryDO() {
    const map = new Map();
    const reads = { rows: 0, lists: [] };
    const clone = v => (v === undefined ? undefined : structuredClone(v));
    const storage = {
        async get(k) {
            if (Array.isArray(k)) { reads.rows += k.length; const out = new Map(); k.forEach(x => { if (map.has(x)) out.set(x, clone(map.get(x))); }); return out; }
            reads.rows += 1;
            return clone(map.get(k));
        },
        async put(k, v) { map.set(k, clone(v)); },
        async delete(k) {
            if (Array.isArray(k)) { let n = 0; k.forEach(x => { if (map.delete(x)) n++; }); return n; }
            return map.delete(k);
        },
        async list({ prefix, startAfter, limit, reverse } = {}) {
            let keys = [...map.keys()].filter(k => k.startsWith(prefix || '') && (startAfter === undefined || k > startAfter)).sort();
            if (reverse) keys.reverse();
            if (limit) keys = keys.slice(0, limit);
            reads.rows += keys.length;
            reads.lists.push(prefix || '');
            const out = new Map();
            keys.forEach(k => out.set(k, clone(map.get(k))));
            return out;
        },
    };
    let inst = new Community({ storage });
    return {
        _m: map, _reads: reads, restart() { inst = new Community({ storage }); },
        idFromName: n => n, get: () => ({ fetch: (url, init) => inst.fetch(new Request(url, init)) }),
    };
}

// 아래 시험들은 가입 체험을 켠 서버(SIGNUP_TRIAL_DAYS 3)로 돈다. 실서버 기본은 꺼짐(2026-10-11~) — '가입 체험 끔' 시험이 따로 본다
function makeEnv(extra) {
    return Object.assign({
        DB: memoryKV(), COMMUNITY: memoryDO(), GOOGLE_CLIENT_ID: CLIENT_ID, SIGNUP_TRIAL_DAYS: '3', CASH_SALES: 'on',   // 현금 판매 코드 시험(2026-11-24부터 기본 꺼짐)
        SITE_URL: 'https://www.lottodraw.kr', ALLOWED_ORIGINS: 'https://www.lottodraw.kr,https://lottodraw.kr', ADMIN_TOKEN: ADMIN,
    }, extra || {});
}

const ctx = { waitUntil() {} };
async function call(env, method, path, { body, headers } = {}) {
    const h = Object.assign({ Origin: ORIGIN }, headers || {});
    let payload;
    if (body !== undefined) { payload = JSON.stringify(body); h['Content-Type'] = 'application/json'; }
    const res = await worker.fetch(new Request('https://api.lottodraw.kr' + path, { method, headers: h, body: payload }), env, ctx);
    return { status: res.status, data: await res.json(), headers: res.headers };
}
const asAdmin = { Authorization: 'Bearer ' + ADMIN };
const auth = s => ({ Authorization: 'Bearer ' + s });

/* ───── 가짜 구글 ───── */
const enc = o => b64urlEncode(new TextEncoder().encode(JSON.stringify(o)));
async function rsaKey(kid) {
    const pair = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
    const jwk = await crypto.subtle.exportKey('jwk', pair.publicKey);
    return { kid, privateKey: pair.privateKey, jwk: { kty: 'RSA', n: jwk.n, e: jwk.e, kid, alg: 'RS256', use: 'sig' } };
}
const GOOD = await rsaKey('kid-1');
const EVIL = await rsaKey('kid-1');   // 같은 kid, 다른 키 — 위조

async function idToken(claims, key = GOOD) {
    const now = Math.floor(Date.now() / 1000);
    const head = enc({ alg: 'RS256', kid: key.kid, typ: 'JWT' });
    const body = enc(Object.assign({ iss: 'https://accounts.google.com', aud: CLIENT_ID, sub: '1001', email: 'Buyer@Gmail.com', email_verified: true, iat: now, exp: now + 3600 }, claims));
    const sig = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key.privateKey, new TextEncoder().encode(head + '.' + body)));
    return head + '.' + body + '.' + b64urlEncode(sig);
}

const realFetch = globalThis.fetch;
const outbound = [];
function fakeInternet() {
    outbound.length = 0;
    globalThis.fetch = async (url, init) => {
        const u = String(url);
        outbound.push(u);
        if (u === CERTS_URL) return new Response(JSON.stringify({ keys: [GOOD.jwk] }), { headers: { 'Cache-Control': 'public, max-age=20000' } });
        if (u.startsWith('https://api.telegram.org/') || u === 'https://api.resend.com/emails') return new Response('{}');
        return realFetch(url, init);
    };
}

async function fresh(extra) {
    _resetForTests();
    _resetGoogleForTests();
    fakeInternet();
    const env = makeEnv(extra);
    await call(env, 'POST', '/api/admin/setup-key', { headers: asAdmin });
    return env;
}
const login = async (env, claims) => call(env, 'POST', '/api/auth/google', { body: { credential: await idToken(claims) } });

test.after(() => { globalThis.fetch = realFetch; });

test('로그인 설정: 클라이언트 ID 가 없으면 꺼져 있고, 넣으면 /api/config 에 나온다', async () => {
    const off = await fresh({ GOOGLE_CLIENT_ID: '' });
    assert.equal((await call(off, 'GET', '/api/config')).data.login, null);
    assert.equal((await login(off)).data.error, 'no_login');
    const on = await fresh();
    assert.deepEqual((await call(on, 'GET', '/api/config')).data.login, { google: CLIENT_ID, trialDays: 3, gps: false, geoV: 1, terrV: 1 });
    const noTrial = await fresh({ SIGNUP_TRIAL_DAYS: undefined });
    assert.deepEqual((await call(noTrial, 'GET', '/api/config')).data.login, { google: CLIENT_ID, trialDays: 0, gps: false, geoV: 1, terrV: 1 }, '체험을 끄면 0');
});

test('가입 체험 끔(실서버 기본): 새 가입은 키 · 주문 · 체험 기록 없이 가입만, 텔레그램에 새 가입 알림, 예전 체험 키는 그대로', async () => {
    // 체험을 켠 서버에서 한 명이 체험을 받은 뒤 …
    const env = await fresh({ TELEGRAM_BOT_TOKEN: 't', TELEGRAM_CHAT_ID: '1' });
    const old = await login(env, { sub: '2001', email: 'old@gmail.com' });
    assert.equal(old.data.trialNew, true);
    assert.ok([...env.COMMUNITY._m.keys()].some(k => k.startsWith('t:')), '체험을 받은 계정 기록이 있다');
    // … 체험을 끈다 (SIGNUP_TRIAL_DAYS 를 지운 것과 같다)
    delete env.SIGNUP_TRIAL_DAYS;
    const sent = [];
    const telegram = globalThis.fetch;
    globalThis.fetch = async (url, init) => { if (String(url).startsWith('https://api.telegram.org/')) sent.push(JSON.parse(init.body).text); return telegram(url, init); };
    const waits = [];
    const res = await worker.fetch(new Request('https://api.lottodraw.kr/api/auth/google', { method: 'POST', headers: { Origin: ORIGIN, 'Content-Type': 'application/json' }, body: JSON.stringify({ credential: await idToken({ sub: '2002', email: 'new@gmail.com' }) }) }), env, { waitUntil: p => waits.push(p) });
    await Promise.all(waits);
    globalThis.fetch = telegram;
    const a = await res.json();
    assert.equal(res.status, 200, JSON.stringify(a));
    assert.equal(a.isNew, true);
    assert.equal(a.trialNew, false);
    assert.equal(a.user.trial, null, '새 가입에는 체험 키가 없다');
    assert.ok(sent.some(t => t.startsWith('새 가입')), '새 가입 알림: ' + JSON.stringify(sent));
    const orders = (await call(env, 'GET', '/api/admin/orders?status=paid', { headers: asAdmin })).data.orders;
    assert.equal(orders.length, 1, '체험 주문은 예전 것 하나뿐');
    assert.ok(![...env.COMMUNITY._m.keys()].some(k => k.startsWith('t:')), '체험을 받은 계정 기록(t:)은 지운다');
    // 예전에 받은 체험 키는 그대로, 다시 로그인해도 새로 받지 않는다
    const again = await login(env, { sub: '2001', email: 'old@gmail.com' });
    assert.equal(again.data.trialNew, false);
    assert.equal(again.data.user.trial.key, old.data.user.trial.key);
    const st = (await call(env, 'GET', '/api/admin/status', { headers: asAdmin })).data;
    assert.deepEqual(st.login, { users: 2, trials: 1, trialDays: 0 }, '관리자 상태: 체험 꺼짐');
});

test('구글 가입: 처음 한 번 3일 무료 체험 키, 다시 로그인하면 같은 키, 메일은 보내지 않는다', async () => {
    const env = await fresh({ RESEND_API_KEY: 're_test', MAIL_FROM: 'lottodraw.kr <key@lottodraw.kr>', TELEGRAM_BOT_TOKEN: 't', TELEGRAM_CHAT_ID: '1' });
    const a = await login(env);
    assert.equal(a.status, 200, JSON.stringify(a.data));
    assert.equal(a.data.isNew, true);
    assert.equal(a.data.trialNew, true);
    assert.equal(a.data.user.email, 'buyer@gmail.com');
    const key = parseKey(a.data.user.trial.key);
    assert.equal(key.plan, 'trial');
    const days = (key.expiresAt - key.issuedAt) / 86400;
    assert.equal(days, 3);
    assert.ok(!outbound.includes('https://api.resend.com/emails'), '체험 키는 메일로 보내지 않는다');

    // 주문처럼 남는다 (0원, 무료 체험) — 이메일은 주문에 적지 않는다
    const orders = (await call(env, 'GET', '/api/admin/orders?status=paid', { headers: asAdmin })).data.orders;
    assert.equal(orders.length, 1);
    assert.equal(orders[0].m, 'trial');
    assert.equal(orders[0].a, 0);
    const order = (await call(env, 'GET', `/api/admin/orders/${orders[0].id}`, { headers: asAdmin })).data.order;
    assert.ok(!JSON.stringify(order).includes('gmail'), '주문에 이메일이 없다');

    // 다시 로그인 → 새 체험 없음, 같은 키
    const b = await login(env);
    assert.equal(b.data.isNew, false);
    assert.equal(b.data.trialNew, false);
    assert.equal(b.data.user.trial.key, a.data.user.trial.key);
    assert.equal((await call(env, 'GET', '/api/admin/orders?status=paid', { headers: asAdmin })).data.orders.length, 1);

    // 내 정보
    const me = await call(env, 'GET', '/api/me', { headers: auth(b.data.session) });
    assert.equal(me.status, 200);
    assert.equal(me.data.user.email, 'buyer@gmail.com');
    assert.ok(!('sub' in me.data.user), '구글 계정 번호는 내보내지 않는다');

    // 관리자 상태에 가입 수
    const st = (await call(env, 'GET', '/api/admin/status', { headers: asAdmin })).data;
    assert.deepEqual(st.login, { users: 1, trials: 1, trialDays: 3 });
});

test('번호 생성기 설정: 로그인한 회원만 저장 · 다듬어 저장 · 내 정보에만 · 지우기 · 탈퇴하면 함께 사라진다', async () => {
    const env = await fresh();
    const a = await login(env);
    const s = a.data.session;
    assert.equal(a.data.user.gen, null);
    // 로그인 없이는 안 된다
    assert.equal((await call(env, 'POST', '/api/me/generator', { body: { gen: { inc: [1] } } })).status, 401);
    // 엉뚱한 값은 걸러 낸다: 범위 밖 · 겹침 · 고정수 7개 · 제외수와 고정수 겹침 · 패턴 번호 · 칸 범위
    const saved = await call(env, 'POST', '/api/me/generator', { headers: auth(s), body: { gen: {
        inc: [7, 3, 3, 0, 46, 'x', 1, 2, 4, 5, 6], exc: [10, 3, 45, 45, 99], pat: [16, 1, 1, 17, 0], recent: 99, ac: 12.7, extra: 'nope' } } });
    assert.equal(saved.status, 200, JSON.stringify(saved.data));
    const g = saved.data.user.gen;
    assert.deepEqual(g.inc, [1, 2, 3, 4, 5, 6]);
    assert.deepEqual(g.exc, [10, 45], '고정수와 겹친 제외수는 뺀다');
    assert.deepEqual(g.pat, [1, 16]);
    assert.equal(g.recent, 10);
    assert.equal(g.ac, 10, 'AC값 조건은 0~10');
    assert.ok(!('extra' in g) && g.at > 0);
    // 내 정보에 나온다
    const me = await call(env, 'GET', '/api/me', { headers: auth(s) });
    assert.deepEqual(me.data.user.gen.inc, [1, 2, 3, 4, 5, 6]);
    // 이상한 본문은 거절
    assert.equal((await call(env, 'POST', '/api/me/generator', { headers: auth(s), body: { gen: 'x' } })).status, 400);
    // AC값이 이상하면 끔(0)
    const odd = await call(env, 'POST', '/api/me/generator', { headers: auth(s), body: { gen: { ac: 'x', acExact: true } } });
    assert.equal(odd.data.user.gen.ac, 0);
    assert.equal(odd.data.user.gen.acExact, false, 'AC값 조건이 꺼져 있으면 "이 값만"도 끔');
    // "이 값만": true 일 때만 켠다(문자열 · 숫자는 끔). 예전 설정(acExact 없음)은 범위(이상)로
    const exact = await call(env, 'POST', '/api/me/generator', { headers: auth(s), body: { gen: { ac: 8, acExact: true } } });
    assert.equal(exact.data.user.gen.ac, 8);
    assert.equal(exact.data.user.gen.acExact, true);
    const loose = await call(env, 'POST', '/api/me/generator', { headers: auth(s), body: { gen: { ac: 8, acExact: 'yes' } } });
    assert.equal(loose.data.user.gen.acExact, false);
    assert.equal(g.acExact, false, '없으면 범위(이상)');
    // 연속번호(0 · 2 · 3)와 나눠 가질 사람 줄이기(0~3): 범위 밖이면 끔 · 가장자리로
    assert.equal(g.run, 0, '없으면 끔');
    assert.equal(g.pop, 0, '없으면 끔');
    const runPop = await call(env, 'POST', '/api/me/generator', { headers: auth(s), body: { gen: { run: 3, pop: 2 } } });
    assert.equal(runPop.data.user.gen.run, 3);
    assert.equal(runPop.data.user.gen.pop, 2);
    const runOdd = await call(env, 'POST', '/api/me/generator', { headers: auth(s), body: { gen: { run: 4, pop: 9 } } });
    assert.equal(runOdd.data.user.gen.run, 0, '연속번호는 2 · 3 만');
    assert.equal(runOdd.data.user.gen.pop, 3, '나눠 가질 사람 줄이기는 0~3');
    // 직전 회차 번호(2026-11-30): 1 · 2 · 3 만, 그 밖은 끔
    assert.equal(g.carry, 0, '없으면 끔');
    assert.equal((await call(env, 'POST', '/api/me/generator', { headers: auth(s), body: { gen: { carry: 2 } } })).data.user.gen.carry, 2);
    assert.equal((await call(env, 'POST', '/api/me/generator', { headers: auth(s), body: { gen: { carry: 4 } } })).data.user.gen.carry, 0);
    // 패턴 번호: pv 2(2026-11-13 개편)면 1~20, 없으면 예전 1~16
    const pv2 = await call(env, 'POST', '/api/me/generator', { headers: auth(s), body: { gen: { pat: [20, 17, 21, 1], pv: 2 } } });
    assert.deepEqual(pv2.data.user.gen.pat, [1, 17, 20]);
    assert.equal(pv2.data.user.gen.pv, 2);
    const pv1 = await call(env, 'POST', '/api/me/generator', { headers: auth(s), body: { gen: { pat: [20, 16, 1] } } });
    assert.deepEqual(pv1.data.user.gen.pat, [1, 16], '판 표시가 없으면 예전 16개 번호');
    assert.ok(!('pv' in pv1.data.user.gen));
    // 지우기
    const cleared = await call(env, 'POST', '/api/me/generator', { headers: auth(s), body: { gen: null } });
    assert.equal(cleared.data.user.gen, null);
    // 다시 저장한 뒤 탈퇴하면 계정과 함께 사라진다
    await call(env, 'POST', '/api/me/generator', { headers: auth(s), body: { gen: { inc: [8] } } });
    assert.equal((await call(env, 'POST', '/api/me/delete', { body: { confirm: true }, headers: auth(s) })).status, 200);
    assert.ok(![...env.COMMUNITY._m.values()].some(v => v && v.gen), '탈퇴하면 설정도 지워진다');
});

test('판매점 지도 다녀온 곳: 로그인 회원만 · 번호 · 색 검사 · 지우기 · 내 정보에만 · 탈퇴하면 사라진다', async () => {
    const env = await fresh();
    const a = await login(env);
    const s = a.data.session;
    assert.deepEqual(a.data.user.visits, {});
    assert.equal((await call(env, 'POST', '/api/me/visits', { body: { id: '11100004', color: '#ff0000' } })).status, 401);
    // 번호는 8자리 숫자, 색은 #rrggbb 만
    assert.equal((await call(env, 'POST', '/api/me/visits', { headers: auth(s), body: { id: '1110', color: '#ff0000' } })).status, 400);
    assert.equal((await call(env, 'POST', '/api/me/visits', { headers: auth(s), body: { id: '11100004', color: 'red' } })).status, 400);
    assert.equal((await call(env, 'POST', '/api/me/visits', { headers: auth(s), body: { id: '11100004', color: '#ff00001' } })).status, 400);
    const one = await call(env, 'POST', '/api/me/visits', { headers: auth(s), body: { id: '11100004', color: '#FF8800' } });
    assert.equal(one.status, 200, JSON.stringify(one.data));
    assert.deepEqual(one.data.visits, { 11100004: '#ff8800' }, '색은 소문자로');
    await call(env, 'POST', '/api/me/visits', { headers: auth(s), body: { id: '11100016', color: '#3366cc' } });
    // 색 바꾸기 · 내 정보에 나온다
    await call(env, 'POST', '/api/me/visits', { headers: auth(s), body: { id: '11100004', color: '#00aa00' } });
    const me = await call(env, 'GET', '/api/me', { headers: auth(s) });
    assert.deepEqual(me.data.user.visits, { 11100004: '#00aa00', 11100016: '#3366cc' });
    // 지우기
    const del = await call(env, 'POST', '/api/me/visits', { headers: auth(s), body: { id: '11100016', color: null } });
    assert.deepEqual(del.data.visits, { 11100004: '#00aa00' });
    // 내 색 하나(2026-11-08): 처음 쓴 색이 내 색, { all: true, color } 로 바꾸면 이미 표시한 곳도 모두 그 색 · 내 정보 visitColor
    assert.equal(me.data.user.visitColor, '#ff8800', '처음 쓴 색이 내 색');
    await call(env, 'POST', '/api/me/visits', { headers: auth(s), body: { id: '11100016', color: '#ff8800' } });
    assert.equal((await call(env, 'POST', '/api/me/visits', { headers: auth(s), body: { all: true, color: 'blue' } })).status, 400);
    const allc = await call(env, 'POST', '/api/me/visits', { headers: auth(s), body: { all: true, color: '#3A86FF' } });
    assert.equal(allc.status, 200);
    assert.deepEqual(allc.data.visits, { 11100004: '#3a86ff', 11100016: '#3a86ff' }, '이미 표시한 곳도 모두 새 색');
    assert.equal(allc.data.visitColor, '#3a86ff');
    assert.equal((await call(env, 'GET', '/api/me', { headers: auth(s) })).data.user.visitColor, '#3a86ff');
    await call(env, 'POST', '/api/me/visits', { headers: auth(s), body: { id: '11100016', color: null } });
    // 탈퇴하면 함께 사라진다
    assert.equal((await call(env, 'POST', '/api/me/delete', { body: { confirm: true }, headers: auth(s) })).status, 200);
    assert.ok(![...env.COMMUNITY._m.values()].some(v => v && v.visits), '탈퇴하면 다녀온 곳도 지워진다');
});

test('다녀온 곳 색 열기: 30포인트로 한 색, 이미 연 색은 무료, 목록 밖 · 첫 색은 거절', async () => {
    const env = await fresh({ SIGNUP_TRIAL_DAYS: '' });
    const a = (await login(env, { sub: 'A', email: 'a@gmail.com' })).data;
    const open = color => call(env, 'POST', '/api/me/visit-color', { headers: auth(a.session), body: { color } });
    assert.equal((await call(env, 'POST', '/api/me/visit-color', { body: { color: '#3a86ff' } })).status, 401);
    assert.deepEqual(a.user.visitColors, []);
    assert.equal((await open('#e63946')).status, 400, '첫 색은 원래 열려 있다');
    assert.equal((await open('#123456')).status, 400, '목록 밖');
    assert.equal((await open('#3a86ff')).status, 402, '출석 10점뿐이면 모자란다');
    const u = env.COMMUNITY._m.get('u:A'); u.buy = 500; env.COMMUNITY._m.set('u:A', u);   // 50점 + 출석 10점
    let r = await open('#3A86FF');
    assert.equal(r.status, 200, JSON.stringify(r.data));
    assert.equal(r.data.cost, 30);
    assert.deepEqual(r.data.user.visitColors, ['#3a86ff']);
    assert.deepEqual([r.data.user.score.total, r.data.user.score.avail], [60, 30], '랭킹 점수는 그대로');
    r = await open('#3a86ff');
    assert.equal(r.data.cost, 0, '이미 연 색');
    assert.equal((await open('#8338ec')).status, 200);
    assert.equal((await open('#ff66b3')).status, 402, '남은 0점');
});

test('구글 토큰 위조·다른 사이트·만료·미확인 이메일은 거절한다', async () => {
    const env = await fresh();
    const now = Math.floor(Date.now() / 1000);
    const bad = async (claims, key) => (await call(env, 'POST', '/api/auth/google', { body: { credential: await idToken(claims, key) } })).data.error;
    assert.equal(await bad({}, EVIL), 'bad_credential');
    assert.equal(await bad({ aud: 'other.apps.googleusercontent.com' }), 'bad_credential');
    assert.equal(await bad({ iss: 'https://evil.example' }), 'bad_credential');
    assert.equal(await bad({ exp: now - 600 }), 'bad_credential');
    assert.equal(await bad({ email_verified: false }), 'bad_credential');
    assert.equal((await call(env, 'POST', '/api/auth/google', { body: { credential: 'a.b.c' } })).data.error, 'bad_credential');
    assert.equal((await call(env, 'POST', '/api/auth/google', { body: {} })).data.error, 'bad_credential');
    assert.equal((await call(env, 'GET', '/api/me', { headers: auth('x'.repeat(43)) })).status, 401);
});

test('좋아요: 하트·달러를 따로 켜고 끄고, 누른 수는 누구나 보며, 누르려면 로그인', async () => {
    const env = await fresh();
    const a = (await login(env, { sub: 'A', email: 'a@gmail.com' })).data.session;
    const b = (await login(env, { sub: 'B', email: 'b@gmail.com' })).data.session;
    const counts = async () => (await call(env, 'GET', '/api/reactions?ids=statistics-sum,blog-ac-value-explained')).data.counts;
    assert.deepEqual((await counts())['statistics-sum'], { h: 0, d: 0, w: 0 });

    assert.equal((await call(env, 'POST', '/api/reactions', { body: { id: 'statistics-sum', type: 'h' } })).status, 401);
    const press = (s, id, type) => call(env, 'POST', '/api/reactions', { body: { id, type }, headers: auth(s) });
    assert.deepEqual((await press(a, 'statistics-sum', 'h')).data, { counts: { h: 1, d: 0, w: 0 }, mine: 'h' });
    assert.deepEqual((await press(a, 'statistics-sum', 'd')).data, { counts: { h: 1, d: 1, w: 0 }, mine: 'hd' });
    assert.deepEqual((await press(b, 'statistics-sum', 'h')).data, { counts: { h: 2, d: 1, w: 0 }, mine: 'h' });
    assert.deepEqual((await press(a, 'statistics-sum', 'h')).data, { counts: { h: 1, d: 1, w: 0 }, mine: 'd' }, '다시 누르면 취소');
    assert.deepEqual((await counts())['statistics-sum'], { h: 1, d: 1, w: 0 });
    assert.deepEqual((await call(env, 'GET', '/api/me', { headers: auth(a) })).data.reactions, { 'statistics-sum': 'd' });

    assert.equal((await press(a, 'Bad Id!', 'h')).data.error, 'bad_ids');
    assert.equal((await press(a, 'statistics-sum', 'x')).data.error, 'bad_type');
    assert.equal((await call(env, 'GET', '/api/reactions?ids=')).data.error, 'bad_ids');
    const many = Array.from({ length: 31 }, (_, i) => 'p' + i).join(',');
    assert.equal((await call(env, 'GET', '/api/reactions?ids=' + many)).data.error, 'bad_ids');
    assert.equal((await call(env, 'GET', '/api/admin/members')).status, 401, '회원 명부는 관리자만');
});

test('회원 명부: 별명·이메일·가입일·체험·누른 수를 보고, 별명을 지우거나 회원을 삭제한다', async () => {
    const env = await fresh();
    const a = (await login(env, { sub: 'A', email: 'a@gmail.com' })).data;
    const b = (await login(env, { sub: 'B', email: 'b@gmail.com' })).data;
    await call(env, 'POST', '/api/me/nickname', { body: { nickname: '바보멍청이' }, headers: auth(a.session) });
    await call(env, 'POST', '/api/reactions', { body: { id: 'index-stat-sum', type: 'h' }, headers: auth(a.session) });
    await call(env, 'POST', '/api/reactions', { body: { id: 'index-stat-sum', type: 'd' }, headers: auth(b.session) });

    let list = (await call(env, 'GET', '/api/admin/members', { headers: asAdmin })).data;
    assert.equal(list.members.length, 2);
    const ma = list.members.find(m => m.email === 'a@gmail.com');
    assert.equal(ma.nick, '바보멍청이');
    assert.equal(ma.hearts, 1);
    assert.ok(ma.trial && ma.trial.keyId && ma.trial.expiresAt);
    assert.ok(ma.createdAt && ma.lastAt);
    assert.deepEqual(list.reactions, [{ id: 'index-stat-sum', h: 1, d: 1, w: 0 }]);
    assert.deepEqual(list.meta, { users: 2, trials: 2 });

    // 별명 지우기 → 그 별명은 다시 쓸 수 있다
    assert.equal((await call(env, 'POST', `/api/admin/members/${ma.sub}/clear-nick`, { headers: asAdmin })).status, 200);
    assert.equal((await call(env, 'GET', '/api/me', { headers: auth(a.session) })).data.user.nick, null);
    assert.equal((await call(env, 'POST', '/api/me/nickname', { body: { nickname: '바보멍청이' }, headers: auth(b.session) })).status, 200);

    // 회원 삭제 → 로그인이 끝나고 좋아요 합계에서 빠진다
    assert.equal((await call(env, 'POST', `/api/admin/members/${ma.sub}/delete`, { headers: asAdmin })).status, 200);
    assert.equal((await call(env, 'GET', '/api/me', { headers: auth(a.session) })).status, 401);
    list = (await call(env, 'GET', '/api/admin/members', { headers: asAdmin })).data;
    assert.equal(list.members.length, 1);
    assert.deepEqual(list.reactions, [{ id: 'index-stat-sum', h: 0, d: 1, w: 0 }].filter(x => x.h + x.d > 0));
    assert.equal((await call(env, 'POST', '/api/admin/members/nobody/delete', { headers: asAdmin })).status, 200, '없는 회원 삭제는 그냥 지나간다');
    assert.equal((await call(env, 'POST', '/api/admin/members/A/clear-nick', { headers: asAdmin })).data.error, 'no_member');
});

test('로그아웃하면 세션이 끝나고, 탈퇴하면 계정·좋아요가 지워지며 다시 가입해도 체험은 한 번뿐', async () => {
    const env = await fresh();
    const first = (await login(env)).data;
    const s1 = first.session;
    const s2 = (await login(env)).data.session;
    await call(env, 'POST', '/api/reactions', { body: { id: 'index', type: 'd' }, headers: auth(s1) });

    // 로그아웃: 그 세션만 끝난다
    assert.equal((await call(env, 'POST', '/api/auth/logout', { headers: auth(s1) })).status, 200);
    assert.equal((await call(env, 'GET', '/api/me', { headers: auth(s1) })).status, 401);
    assert.equal((await call(env, 'GET', '/api/me', { headers: auth(s2) })).status, 200);

    // 탈퇴: 확인 없이는 안 된다
    assert.equal((await call(env, 'POST', '/api/me/delete', { body: {}, headers: auth(s2) })).data.error, 'need_confirm');
    assert.equal((await call(env, 'POST', '/api/me/delete', { body: { confirm: true }, headers: auth(s2) })).status, 200);
    assert.equal((await call(env, 'GET', '/api/me', { headers: auth(s2) })).status, 401);
    assert.deepEqual((await call(env, 'GET', '/api/admin/members', { headers: asAdmin })).data.reactions, [], '내 좋아요도 빠진다');
    assert.ok(![...env.COMMUNITY._m.values()].some(v => JSON.stringify(v).includes('gmail')), '저장소에 이메일이 남지 않는다');

    // 다시 가입: 새 계정이지만 체험은 이미 받았다
    const again = (await login(env)).data;
    assert.equal(again.isNew, true);
    assert.equal(again.trialNew, false);
    assert.equal(again.user.trial, null);
    assert.equal((await call(env, 'GET', '/api/admin/status', { headers: asAdmin })).data.login.trials, 1);
    // 받은 체험 키 자체는 기간까지 그대로 (정지 목록에 없다)
    assert.ok(!(await call(env, 'GET', '/api/revoked')).data.ids.includes(parseKey(first.user.trial.key).id));
});

test('가입 단추를 두 번 눌러 요청이 겹쳐도 체험 키는 하나만 발급된다', async () => {
    const env = await fresh();
    const [a, b] = await Promise.all([login(env), login(env)]);
    assert.equal(a.status, 200);
    assert.equal(b.status, 200);
    assert.equal([a.data.trialNew, b.data.trialNew].filter(Boolean).length, 1);
    assert.equal((await call(env, 'GET', '/api/admin/orders?status=paid', { headers: asAdmin })).data.orders.length, 1);
    const me = await call(env, 'GET', '/api/me', { headers: auth(b.data.session) });
    assert.ok(me.data.user.trial && me.data.user.trial.key, '겹친 쪽도 다음 조회에서 체험 키가 보인다');
});

test('별명: 정하고 바꾸고, 겹치거나 규칙에 안 맞으면 거절, 탈퇴하면 다른 사람이 쓸 수 있다', async () => {
    const env = await fresh();
    const a = (await login(env, { sub: 'A', email: 'a@gmail.com' })).data;
    const b = (await login(env, { sub: 'B', email: 'b@gmail.com' })).data;
    assert.equal(a.user.nick, null);
    const nick = (s, nickname) => call(env, 'POST', '/api/me/nickname', { body: { nickname }, headers: auth(s) });

    let r = await nick(a.session, '행운의곰');
    assert.equal(r.status, 200);
    assert.equal(r.data.user.nick, '행운의곰');
    assert.equal((await call(env, 'GET', '/api/me', { headers: auth(a.session) })).data.user.nick, '행운의곰');
    assert.equal((await login(env, { sub: 'A', email: 'a@gmail.com' })).data.user.nick, '행운의곰', '다시 로그인해도 남는다');

    assert.equal((await nick(b.session, '행운의곰')).data.error, 'taken_nick');
    assert.equal((await nick(b.session, 'a')).data.error, 'bad_nick');
    assert.equal((await nick(b.session, '띄어 쓰기')).data.error, 'bad_nick');
    assert.equal((await nick(b.session, '<script>')).data.error, 'bad_nick');
    assert.equal((await nick(b.session, '관리자님')).data.error, 'reserved_nick');
    assert.equal((await nick(b.session, 'LottoDraw1')).data.error, 'reserved_nick');
    assert.equal((await call(env, 'POST', '/api/me/nickname', { body: { nickname: '아무개' } })).status, 401);

    // 바꾸려면 500포인트가 필요하다 (가입한 날 출석 10점뿐이면 안 된다)
    const short = await nick(a.session, 'LuckyBear');
    assert.equal(short.status, 402);
    assert.equal(short.data.error, 'need_points');
    assert.equal((await nick(a.session, '행운의곰')).data.cost, 0, '같은 별명을 다시 넣는 것은 공짜');
    const give = (sub, won) => { const u = env.COMMUNITY._m.get('u:' + sub); u.buy = won; env.COMMUNITY._m.set('u:' + sub, u); };
    give('A', 6000);   // 600점 + 출석 10점

    // 바꾸면 옛 별명은 풀린다 (대소문자는 같은 별명으로 본다), 500포인트를 쓴다
    const changed = (await nick(a.session, 'LuckyBear')).data;
    assert.equal(changed.user.nick, 'LuckyBear');
    assert.equal(changed.cost, 500);
    assert.deepEqual([changed.user.score.total, changed.user.score.spent, changed.user.score.avail], [610, 500, 110], '랭킹 점수는 그대로, 쓸 수 있는 포인트만 준다');
    assert.equal((await nick(a.session, '또바꿈')).data.error, 'need_points', '남은 110점으로는 또 못 바꾼다');
    assert.equal((await nick(b.session, 'luckybear')).data.error, 'taken_nick');
    assert.equal((await nick(b.session, '행운의곰')).status, 200);

    // 탈퇴하면 별명도 풀린다
    await call(env, 'POST', '/api/me/delete', { body: { confirm: true }, headers: auth(a.session) });
    give('B', 5000);
    assert.equal((await nick(b.session, 'LuckyBear')).status, 200);
});

// 저장소에 바로 묻는다(한 시간 예약이 부르는 것과 같은 길) — 시각을 옮겨 가며 본다
const op = async (env, body) => (await env.COMMUNITY.get().fetch('https://community/', { method: 'POST', body: JSON.stringify(body) })).json();
const DAYMS = 86400 * 1000;
const AUTO_RE = new RegExp(`^(${NICK_WORDS.adj.join('|')})(${NICK_WORDS.noun.join('|')})[1-9][0-9]{3}$`);

test('자동 별명 낱말: 모든 조합이 별명 규칙(2~12자)에 맞고 막힌 낱말이 없으며, 숫자 4자리가 붙는다', () => {
    assert.equal(AUTO_NICK_DAYS, 3);
    for (const a of NICK_WORDS.adj) for (const n of NICK_WORDS.noun) for (const d of ['1000', '9999']) {
        const nick = a + n + d;
        assert.ok(NICK_RE.test(nick), nick);
        assert.ok(!NICK_RESERVED.test(nick), nick);
    }
    assert.equal(new Set(NICK_WORDS.adj).size, NICK_WORDS.adj.length);
    assert.equal(new Set(NICK_WORDS.noun).size, NICK_WORDS.noun.length);
});

test('자동 별명: 가입하고 3일 안에 별명을 정하지 않으면 한 시간 예약이 붙이고, 랭킹에 나오며, 한 번은 포인트 없이 바꾼다', async () => {
    const env = await fresh();
    const me = async s => (await call(env, 'GET', '/api/me', { headers: auth(s) })).data.user;
    const nick = (s, nickname) => call(env, 'POST', '/api/me/nickname', { body: { nickname }, headers: auth(s) });
    const t0 = Date.now();
    const a = (await login(env, { sub: 'A', email: 'a@gmail.com' })).data;   // 별명 없이 둔다
    const b = (await login(env, { sub: 'B', email: 'b@gmail.com' })).data;   // 바로 정한다
    assert.equal((await nick(b.session, '정한별명')).status, 200);

    const due = (await me(a.session)).nickDue;
    assert.ok(due >= t0 + 3 * DAYMS && due <= Date.now() + 3 * DAYMS, '가입 3일 뒤');
    assert.equal((await me(b.session)).nickDue, null);
    assert.equal(env.COMMUNITY._m.has('q:A'), true);
    assert.equal(env.COMMUNITY._m.has('q:B'), false, '별명을 정하면 대기열에서 빠진다');

    // 한 시간 예약이 실제로 부른다(처음이라 예전 회원 훑기 표시도 남는다). 아직 3일 전이라 붙이지 않는다
    const waits = [];
    await worker.scheduled({}, env, { waitUntil: p => waits.push(p) });
    await Promise.all(waits);
    assert.equal(env.COMMUNITY._m.get('nickq'), 1);
    assert.equal((await me(a.session)).nick, null);
    assert.deepEqual((await op(env, { op: 'autoNicks', now: due - 1 })).named, []);

    // 3일이 지나면 붙는다: 형용사 + 동물 + 숫자 4자리
    const got = (await op(env, { op: 'autoNicks', now: due })).named;
    assert.equal(got.length, 1);
    assert.match(got[0], AUTO_RE);
    const u = await me(a.session);
    assert.equal(u.nick, got[0]);
    assert.equal(u.nickAuto, true);
    assert.equal(u.nickDue, null);
    assert.equal(env.COMMUNITY._m.has('q:A'), false);
    assert.equal(env.COMMUNITY._m.get('n:' + got[0].toLowerCase()), 'A', '다른 사람이 같은 별명을 못 쓴다');
    assert.equal((await nick(b.session, got[0])).data.error, 'taken_nick');
    assert.deepEqual((await op(env, { op: 'autoNicks', now: due + 3600 * 1000 })).named, [], '한 번만 붙인다');
    assert.ok((await call(env, 'GET', '/api/ranking')).data.top.some(x => x.nick === got[0]), '별명이 생겨 랭킹에 나온다');

    // 한 번은 포인트 없이 바꾸고(출석 10점뿐이어도), 그 뒤로는 보통처럼 500포인트
    const changed = await nick(a.session, '내가정한별명');
    assert.equal(changed.status, 200);
    assert.equal(changed.data.cost, 0);
    assert.equal(changed.data.user.nickAuto, false);
    assert.equal(env.COMMUNITY._m.has('n:' + got[0].toLowerCase()), false, '자동 별명은 풀린다');
    assert.equal((await nick(a.session, '또바꿈')).data.error, 'need_points');
});

test('자동 별명: 예전 회원은 그때부터 3일, 관리자가 별명을 지우면 다시 3일, 운영자 · 탈퇴한 회원은 붙이지 않는다', async () => {
    const env = await fresh();
    const m = env.COMMUNITY._m;
    // 이 기능 전에 가입해 별명이 없는 회원(한 달 전 가입) — 대기열 기록이 없다
    await login(env, { sub: 'OLD', email: 'old@gmail.com' });
    const old = m.get('u:OLD'); delete old.nickDue; old.createdAt -= 30 * DAYMS; m.set('u:OLD', old); m.delete('q:OLD');
    // 운영자(별명 없음), 곧 탈퇴할 회원
    await login(env, { sub: 'STAFF', email: 'staff@gmail.com' });
    assert.equal((await call(env, 'POST', '/api/admin/members/STAFF/staff', { headers: asAdmin })).status, 200);
    const gone = (await login(env, { sub: 'GONE', email: 'gone@gmail.com' })).data;
    await call(env, 'POST', '/api/me/delete', { body: { confirm: true }, headers: auth(gone.session) });
    assert.equal(m.has('q:GONE'), false, '탈퇴하면 대기열에서도 지운다');

    const T = Date.now();
    assert.deepEqual((await op(env, { op: 'autoNicks', now: T })).named, [], '예전 회원에게 바로 붙이지 않는다');
    assert.equal(m.get('u:OLD').nickDue, T + 3 * DAYMS, '처음 도는 때부터 3일');
    const r = (await op(env, { op: 'autoNicks', now: T + 3 * DAYMS })).named;
    assert.equal(r.length, 1, '운영자에게는 붙이지 않는다');
    assert.equal(m.get('u:OLD').nick, r[0]);
    assert.equal(m.get('u:STAFF').nick, undefined);
    assert.equal(m.has('q:STAFF'), false);

    // 관리자가 (자동) 별명을 지우면 새로 3일
    const list = (await call(env, 'GET', '/api/admin/members', { headers: asAdmin })).data.members;
    assert.equal(list.find(x => x.sub === 'OLD').nickAuto, true, '관리자 명부에 자동 별명 표시');
    const before = Date.now();   // 같은 1ms 안에 돌면 T 와 같을 수 있어 '지운 때'로 잰다(예전엔 > T + 3일 이라 가끔 실패)
    assert.equal((await call(env, 'POST', '/api/admin/members/OLD/clear-nick', { headers: asAdmin })).status, 200);
    const due2 = m.get('u:OLD').nickDue;
    assert.ok(due2 >= before + 3 * DAYMS && due2 <= Date.now() + 3 * DAYMS, '지운 때부터 3일');
    assert.equal(m.get('u:OLD').nickAuto, undefined);
    assert.deepEqual((await op(env, { op: 'autoNicks', now: due2 - 1 })).named, []);
    assert.equal((await op(env, { op: 'autoNicks', now: due2 })).named.length, 1);
    assert.equal(m.get('u:OLD').nickAuto, true);
});

test('₩ 원화 반응도 따로 켜고 끈다', async () => {
    const env = await fresh();
    const a = (await login(env, { sub: 'A', email: 'a@gmail.com' })).data.session;
    const press = (id, type) => call(env, 'POST', '/api/reactions', { body: { id, type }, headers: auth(a) });
    assert.deepEqual((await press('index-stat-sum', 'w')).data, { counts: { h: 0, d: 0, w: 1 }, mine: 'w' });
    assert.deepEqual((await press('index-stat-sum', 'h')).data, { counts: { h: 1, d: 0, w: 1 }, mine: 'hw' });
    assert.deepEqual((await press('index-stat-sum', 'w')).data, { counts: { h: 1, d: 0, w: 0 }, mine: 'h' });
});

test('랭킹: 출석(하루 한 번)·반응·로그인한 채 산 이용권으로 점수, 별명 있는 회원만 공개, 환불하면 빠진다', async () => {
    const env = await fresh({ DEPOSIT_HOOK_SECRET: 'hook-secret-0123456789', BANK_NAME: '우리은행', BANK_ACCOUNT: '1002-123-456789', BANK_HOLDER: '홍길동' });
    const a = (await login(env, { sub: 'A', email: 'a@gmail.com' })).data;
    const b = (await login(env, { sub: 'B', email: 'b@gmail.com' })).data;
    assert.equal(a.attended, true, '가입한 날이 첫 출석');
    assert.equal((await call(env, 'GET', '/api/me', { headers: auth(a.session) })).data.attended, false, '같은 날 두 번은 안 된다');
    await call(env, 'POST', '/api/me/nickname', { body: { nickname: '첫째' }, headers: auth(a.session) });

    // 반응 2개 → 4점
    await call(env, 'POST', '/api/reactions', { body: { id: 'index-stat-sum', type: 'h' }, headers: auth(a.session) });
    await call(env, 'POST', '/api/reactions', { body: { id: 'index-stat-sum', type: 'w' }, headers: auth(a.session) });

    // 로그인한 채 1일 이용권 주문 → 입금 → 결제 금액 100원당 10점
    const ord = (await call(env, 'POST', '/api/orders', { body: { plan: 'day', method: 'bank', name: '홍길동', contact: '', agree: true }, headers: Object.assign({ 'CF-Connecting-IP': '10.9.0.1' }, auth(a.session)) })).data;
    assert.ok(ord.order, JSON.stringify(ord));
    await call(env, 'POST', '/api/hooks/deposit', { body: { text: `입금 ${ord.order.amount}원 홍길동` }, headers: { Authorization: 'Bearer hook-secret-0123456789' } });
    const paid = (await call(env, 'GET', `/api/admin/orders/${ord.order.id}`, { headers: asAdmin })).data.order;
    assert.equal(paid.status, 'paid');
    assert.ok(paid.memberRef && !JSON.stringify(paid).includes('"A"'), '주문에는 계정 번호 대신 참조값만');
    const buyPts = Math.floor(ord.order.amount * 10 / 100);
    assert.ok(buyPts >= 140 && buyPts <= 150, '1일 이용권(1,401~1,499원) → 140~149점');

    // 로그인 없이 산 주문은 점수가 없다
    const anon = (await call(env, 'POST', '/api/orders', { body: { plan: 'day', method: 'bank', name: '김철수', contact: '', agree: true }, headers: { 'CF-Connecting-IP': '10.9.0.2' } })).data;
    assert.equal((await call(env, 'GET', `/api/admin/orders/${anon.order.id}`, { headers: asAdmin })).data.order.memberRef, undefined);

    let r = (await call(env, 'GET', '/api/ranking')).data;
    assert.deepEqual(r.top, [{ rank: 1, nick: '첫째', points: 10 + 4 + buyPts, days: 1 }], '별명 없는 B 는 공개 목록에 없다');
    assert.equal(r.me, null);
    assert.deepEqual(r.points, { attend: 10, react: 2, buyPer100: 10, nickChange: 500, dayPass: 30, roundPass: 70, monthPass: 300, join: 0 /* 시험에서는 0(맨 위) */, visitColor: 30, terrSkin: 30, terrBeam: 300, visit: 10, visitDaily: 50, terrRank: [1000, 500, 300, 100, 100, 100, 100, 100, 100, 100], terrHold: 0.1, weekWin1: 30, weekWin2: 10, holdVisit: 0.5 });

    // 내 순위: 별명이 없어도 알려 준다
    r = (await call(env, 'GET', '/api/ranking', { headers: auth(b.session) })).data;
    assert.equal(r.me.rank, 2);
    assert.equal(r.me.total, 10);
    assert.equal(r.me.nick, null);
    const meA = (await call(env, 'GET', '/api/me', { headers: auth(a.session) })).data.user.score;
    assert.deepEqual(meA, { total: 10 + 4 + buyPts, days: 1, reacts: 2, buy: buyPts, verified: 0, hex: 0, ms: 0, hold: 0, vbonus: 0, join: 0, spent: 0, avail: 10 + 4 + buyPts });

    // 환불하면 구매 점수가 빠진다
    await call(env, 'POST', `/api/admin/orders/${ord.order.id}/refund`, { headers: asAdmin });
    assert.equal((await call(env, 'GET', '/api/me', { headers: auth(a.session) })).data.user.score.buy, 0);
    assert.equal((await call(env, 'GET', '/api/ranking')).data.top[0].points, 14);
});

test('운영자 계정: 관리자가 지정하면 운영자 별명을 쓰고, 별명 바꾸기는 무료, 랭킹에서 빠진다', async () => {
    const env = await fresh();
    const op = (await login(env, { sub: 'OP', email: 'lottodraw.admin@gmail.com' })).data.session;
    const u = (await login(env, { sub: 'U', email: 'user@gmail.com' })).data.session;
    const nick = (s, nickname) => call(env, 'POST', '/api/me/nickname', { body: { nickname }, headers: auth(s) });
    await nick(u, '일반회원');
    assert.equal((await nick(op, '운영자')).data.error, 'reserved_nick', '지정 전에는 못 쓴다');

    assert.equal((await call(env, 'POST', '/api/admin/members/OP/staff', { headers: asAdmin })).status, 200);
    assert.equal((await call(env, 'POST', '/api/admin/members/OP/staff')).status, 401, '관리자 토큰 필요');
    assert.equal((await call(env, 'GET', '/api/me', { headers: auth(op) })).data.user.staff, true);
    assert.equal((await nick(op, '운영자')).status, 200);
    const again = (await nick(op, '로또드로우운영자')).data;
    assert.equal(again.user.nick, '로또드로우운영자');
    assert.equal(again.cost, 0, '운영자는 별명 바꾸기 무료');

    const r = (await call(env, 'GET', '/api/ranking')).data;
    assert.deepEqual(r.top.map(x => x.nick), ['일반회원'], '운영자는 랭킹에서 빠진다');
    assert.equal((await call(env, 'GET', '/api/admin/members', { headers: asAdmin })).data.members.find(m => m.sub === 'OP').staff, true);

    assert.equal((await call(env, 'POST', '/api/admin/members/OP/unstaff', { headers: asAdmin })).status, 200);
    assert.equal((await call(env, 'GET', '/api/me', { headers: auth(op) })).data.user.staff, false);
});

test('랭킹 색인: 볼 때 회원 기록을 다 읽지 않고, 점수 · 별명 · 운영자 · 탈퇴가 바로 반영되며, 다시 떠도 같다', async () => {
    const env = await fresh();
    const s = {};
    for (const [sub, nick] of [['A', '가나'], ['B', '다라'], ['C', null], ['D', '마바']]) {
        s[sub] = (await login(env, { sub, email: sub.toLowerCase() + '@gmail.com' })).data.session;
        if (nick) await call(env, 'POST', '/api/me/nickname', { body: { nickname: nick }, headers: auth(s[sub]) });
    }
    const react = (sub, id) => call(env, 'POST', '/api/reactions', { body: { id, type: 'h' }, headers: auth(s[sub]) });
    const board = async () => (await call(env, 'GET', '/api/ranking')).data.top.map(x => [x.rank, x.nick, x.points]);
    await react('B', 'index-stat-sum');   // B 12점, 나머지 출석 10점
    assert.deepEqual(await board(), [[1, '다라', 12], [2, '가나', 10], [3, '마바', 10]], '같은 점수면 먼저 가입한 회원이 위, 순위도 하나씩(2026-11-28)');

    // 줄을 만든 뒤에는 랭킹을 봐도 회원 기록을 훑지 않는다
    const reads = env.COMMUNITY._reads;
    reads.rows = 0; reads.lists.length = 0;
    await board(); await board();
    assert.equal(reads.rows, 0, '로그인하지 않은 랭킹은 저장소를 읽지 않는다');
    const meC = (await call(env, 'GET', '/api/ranking', { headers: auth(s.C) })).data;
    assert.deepEqual([meC.me.rank, meC.me.of, meC.me.nick, meC.me.total, meC.total], [3, 4, null, 10, 3], '별명 없는 C 는 자기를 끼워 센다(같은 10점 가나보다 늦게, 마바보다 먼저 가입)');
    assert.ok(reads.rows <= 3, '세션 · 내 기록만 읽는다: ' + reads.rows);
    assert.deepEqual(reads.lists, []);

    await react('D', 'index-stat-sum'); await react('D', 'index-stat-gap');
    assert.deepEqual(await board(), [[1, '마바', 14], [2, '다라', 12], [3, '가나', 10]]);
    await react('D', 'index-stat-gap');   // 취소
    assert.deepEqual(await board(), [[1, '다라', 12], [2, '마바', 12], [3, '가나', 10]]);
    await call(env, 'POST', '/api/admin/members/B/clear-nick', { headers: asAdmin });
    await call(env, 'POST', '/api/admin/members/A/staff', { headers: asAdmin });
    assert.deepEqual(await board(), [[1, '마바', 12]], '별명이 지워진 B · 운영자 A 는 빠진다');
    await call(env, 'POST', '/api/admin/members/A/unstaff', { headers: asAdmin });
    assert.equal((await call(env, 'POST', '/api/me/delete', { body: { confirm: true }, headers: auth(s.D) })).status, 200);
    assert.deepEqual(await board(), [[1, '가나', 10]], '운영자를 풀면 돌아오고, 탈퇴한 D 는 빠진다');
    assert.equal(env.COMMUNITY._m.has('b:D'), false);

    // 다시 떠도 색인(b:)만 읽어 같은 줄
    env.COMMUNITY.restart();
    reads.lists.length = 0;
    assert.deepEqual(await board(), [[1, '가나', 10]]);
    assert.deepEqual(reads.lists, ['b:']);

    // 색인이 생기기 전부터 있던 회원: 처음 한 번만 u: 를 훑어 색인을 채운다
    for (const k of [...env.COMMUNITY._m.keys()]) if (k.startsWith('b:') || k === 'board') env.COMMUNITY._m.delete(k);
    await call(env, 'POST', '/api/me/nickname', { body: { nickname: '사아' }, headers: auth(s.C) });
    env.COMMUNITY.restart();
    reads.lists.length = 0;
    assert.deepEqual(await board(), [[1, '가나', 10], [2, '사아', 10]]);
    assert.deepEqual(reads.lists, ['u:', 'b:']);
    env.COMMUNITY.restart();
    reads.lists.length = 0;
    await board();
    assert.deepEqual(reads.lists, ['b:'], '두 번째부터는 색인만');
});

// 예전 방식(회원 기록을 다 훑어 세기) 그대로 — 색인으로 센 결과와 견준다
function scanRanking(map, sub, limit) {
    const all = [];
    for (const k of [...map.keys()].filter(k => k.startsWith('u:')).sort()) {
        const u = map.get(k);
        if (!u.staff) all.push({ sub: u.sub, nick: u.nick || null, createdAt: u.createdAt || 0, s: score(u) });
    }
    const ord = (a, b) => (b.s.total - a.s.total) || (a.createdAt - b.createdAt) || (a.sub < b.sub ? -1 : a.sub > b.sub ? 1 : 0);
    all.sort(ord);
    const named = all.filter(x => x.nick);
    const rankOf = (list, x) => list.indexOf(x) + 1;   // 줄의 자리 그대로(같은 점수는 먼저 가입한 순, 2026-11-28)
    const top = named.slice(0, limit).map(x => ({ rank: rankOf(named, x), nick: x.nick, points: x.s.total, days: x.s.days }));
    let me = null;
    const mine = sub && all.find(x => x.sub === sub);
    if (mine) {
        const pool = mine.nick ? named : named.concat([mine]);
        const pub = Object.assign({}, mine.s);
        delete pub.chats; delete pub.comments;
        me = Object.assign({ rank: rankOf(pool.sort(ord), mine), of: pool.length, nick: mine.nick }, pub);
    }
    return { top, me, total: named.length };
}

test('랭킹 색인: 무작위로 점수 · 별명 · 운영자 · 탈퇴를 바꿔도(다시 뜨기 · 색인 없던 때 포함) 다 훑어 센 것과 같다', async () => {
    const ns = memoryDO();
    const op = async (name, args) => (await ns.get().fetch('https://community/', { method: 'POST', body: JSON.stringify(Object.assign({ op: name }, args)) })).json();
    let seed = 20261013;
    const rnd = n => {   // mulberry32 — 늘 같은 순서의 난수
        seed = (seed + 0x6D2B79F5) | 0;
        let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) % n;
    };
    const subs = Array.from({ length: 40 }, (_, i) => 'S' + String(i).padStart(2, '0'));
    let now = Date.UTC(2026, 9, 1);
    const comments = [];
    let tied = 0;   // 별명 있는 회원이 여럿이고 같은 점수가 있는 순간을 몇 번 견줬는지
    const did = {};
    for (let i = 1; i <= 1200; i++) {
        const sub = subs[rnd(subs.length)];
        const k = rnd(12);
        if (k <= 1) { now += rnd(3) * 12 * 3600 * 1000; await op('login', { sub, email: sub + '@gmail.com', subHash: 'h' + sub, ref: 'ref-' + sub, now, trial: false }); }
        else if (k <= 3) await op('react', { sub, item: 'card-' + rnd(6), type: ['h', 'd', 'w'][rnd(3)] });
        else if (k === 4 || k === 11) { const nick = 'n' + rnd(50); await op('setNick', { sub, nick, key: nick, now }); }
        else if (k === 5) await op('credit', { ref: 'ref-' + sub, amount: rnd(2) ? 1500 : -1500 });
        else if (k === 6) await op('chatPoint', { sub, now: now += 1000, h: 'h' + rnd(4) });
        else if (k === 7) {
            const got = await op('commentAdd', { sub, post: 'p' + rnd(2), text: '댓글 열 글자를 넘게 써 봅니다 ' + rnd(100), now: now += 20000 });
            if (got.comment) comments.push(got.comment);
        } else if (k === 8 && comments.length) {
            const c = comments.splice(rnd(comments.length), 1)[0];
            await op('commentDelete', { post: 'p0', id: c.id, admin: true });
            await op('commentDelete', { post: 'p1', id: c.id, admin: true });
        } else if (k === 9) await op('setStaff', { sub, on: rnd(4) === 0 });
        else if (k === 10 && rnd(3) === 0) { const name = rnd(2) ? 'clearNick' : 'userDelete'; if ((await op(name, { sub })).ok) did[name] = (did[name] || 0) + 1; }
        if (i % 150 === 0) ns.restart();
        if (i === 600) {   // 색인이 없던 때로
            for (const key of [...ns._m.keys()]) if (key.startsWith('b:') || key === 'board') ns._m.delete(key);
            ns.restart();
        }
        if (i % 20 === 0) {
            for (const who of [null, subs[rnd(subs.length)]]) {
                const want = scanRanking(ns._m, who, 10);
                assert.deepEqual(await op('ranking', { sub: who, limit: 10 }), want, `${i}번째 바꾼 뒤 (${who})`);
                if (want.total >= 5 && want.top.some((x, j) => j && x.points === want.top[j - 1].points)) tied++;
            }
        }
    }
    assert.ok(tied >= 10, '같은 점수가 섞인 랭킹을 충분히 견줘야 시험이 된다: ' + tied);
    assert.ok(did.clearNick >= 3 && did.userDelete >= 3, '별명 지우기 · 탈퇴도 여러 번: ' + JSON.stringify(did));
});

test('포인트로 이용권(2026-11-24): 1일 30P · 이번 회차 70P · 30일 300P, 랭킹 점수는 그대로, 더 길게만 다시 열고, 발급이 실패하면 포인트를 돌려준다', async t => {
    // 시각을 수요일 낮(한국)으로 둔다 — 토요일에는 '이번 회차'가 하루보다 짧아 1일 · 회차 비교가 달라진다(2026-12-12 토요일에 실패해 고침)
    const realNow = Date.now, t0 = realNow(), fixed = Date.UTC(2026, 11, 9, 3, 0, 0);
    Date.now = () => fixed + (realNow() - t0);
    t.after(() => { Date.now = realNow; });
    const env = await fresh({ SIGNUP_TRIAL_DAYS: '' });
    const a = (await login(env, { sub: 'A', email: 'a@gmail.com' })).data;
    const pass = plan => call(env, 'POST', '/api/me/point-pass', Object.assign({ headers: auth(a.session) }, plan ? { body: { plan } } : {}));
    const me = async () => (await call(env, 'GET', '/api/me', { headers: auth(a.session) })).data;
    assert.equal((await call(env, 'POST', '/api/me/point-pass')).status, 401, '로그인 필요');
    const pts = (await me()).points;
    assert.deepEqual([pts.dayPass, pts.roundPass, pts.monthPass], [30, 70, 300]);
    assert.deepEqual((await call(env, 'GET', '/api/config')).data.pointPlans, { day: 30, round: 70, month: 300 }, '로그인 전에도 값을 보인다');

    // 가입한 날 출석 10점뿐이면 모자란다
    let r = await pass();
    assert.equal(r.status, 402);
    assert.equal(r.data.error, 'need_points');
    const u = env.COMMUNITY._m.get('u:A'); u.buy = 300; env.COMMUNITY._m.set('u:A', u);   // 30점 + 출석 10점

    r = await pass();   // plan 을 안 보내면 1일(예전 화면과 같은 길)
    assert.equal(r.status, 200);
    assert.equal(r.data.cost, 30);
    let p = parseKey(r.data.key);
    assert.equal(p.plan, 'pday');
    assert.equal(p.expiresAt - p.issuedAt, 86400, '24시간');
    const sc = (await me()).user.score;
    assert.deepEqual([sc.total, sc.spent, sc.avail], [40, 30, 10], '랭킹 점수는 그대로, 쓸 수 있는 포인트만 준다');
    assert.equal((await me()).user.pointPass.key, r.data.key, '다른 기기에서도 내 정보로 받는다');

    // 관리자 주문 목록에 0원 "포인트로 열기"로 남고, 정지 · 조회가 같은 길
    const orders = (await call(env, 'GET', '/api/admin/orders?status=paid', { headers: asAdmin })).data.orders;
    const o = orders.find(x => x.m === 'points');
    assert.ok(o, '주문으로 남는다');
    assert.equal(o.a, 0);

    // 살아 있는 동안 같은 길이는 또 쓰지 않는다(포인트를 더 모아도)
    const u2 = env.COMMUNITY._m.get('u:A'); u2.buy = 9000; env.COMMUNITY._m.set('u:A', u2);
    r = await pass('day');
    assert.equal(r.status, 409);
    assert.equal(r.data.error, 'active');
    // 더 길게(30일)는 연다 — 300P, 키 종류 month, 30일
    r = await pass('month');
    assert.equal(r.status, 200);
    assert.equal(r.data.cost, 300);
    p = parseKey(r.data.key);
    assert.equal(p.plan, 'month');
    assert.equal(p.expiresAt - p.issuedAt, 30 * 86400);
    assert.equal((await pass('round')).status, 409, '30일이 남아 있으면 이번 회차는 짧아서 안 연다');
    // 끝나면 이번 회차(70P) — 판매 중인 회차 토요일 밤 12시까지
    const u3 = env.COMMUNITY._m.get('u:A'); u3.ppass.expiresAt = Date.now() - 1000; env.COMMUNITY._m.set('u:A', u3);
    r = await pass('round');
    assert.equal(r.status, 200);
    assert.equal(r.data.cost, 70);
    p = parseKey(r.data.key);
    assert.equal(p.plan, 'round');
    assert.equal(new Date((p.expiresAt + 9 * 3600) * 1000).getUTCDay(), 0, '일요일 0시(토요일 밤 12시)에 끝난다');
    assert.equal((await me()).user.score.spent, 400);
    assert.equal(env.COMMUNITY._m.get('u:A').ppassN, 3);
    // 모르는 종류는 1일로 본다 — 이번 회차가 하루보다 많이 남았으면 안 연다. 한국 토요일에는 이번 회차가 하루도 안 남아 1일이 더 길어 연다(더 길게만 다시 연다)
    const roundLeft = p.expiresAt - Math.floor(Date.now() / 1000);
    assert.equal((await pass('lifetime')).status, roundLeft > 86400 ? 409 : 200, '모르는 종류는 1일로 본다 — 남은 이번 회차보다 길 때만 연다');

    // 서명 키가 없어 발급하지 못하면 쓴 포인트를 돌려준다
    const env2 = makeEnv({ SIGNUP_TRIAL_DAYS: '' });   // 서명 키를 만들지 않은 서버
    _resetForTests();
    const b = (await login(env2, { sub: 'B', email: 'b@gmail.com' })).data;
    const ub = env2.COMMUNITY._m.get('u:B'); ub.buy = 5000; env2.COMMUNITY._m.set('u:B', ub);
    r = await call(env2, 'POST', '/api/me/point-pass', { headers: auth(b.session), body: { plan: 'month' } });
    assert.equal(r.status, 503);
    const back = env2.COMMUNITY._m.get('u:B');
    assert.equal(back.spent || 0, 0, '포인트를 돌려받는다');
    assert.equal(back.ppass, undefined);
});

test('가입 축하 50P(2026-11-24): 새로 가입한 회원만 한 번, 1일 이용권을 맛보기로 열 수 있다', async () => {
    POINTS.join = JOIN_POINTS;
    try {
        assert.equal(POINTS.join, 50);
        const env = await fresh({ SIGNUP_TRIAL_DAYS: '' });
        const a = (await login(env, { sub: 'N', email: 'n@gmail.com' })).data;
        const me = async () => (await call(env, 'GET', '/api/me', { headers: auth(a.session) })).data;
        let sc = (await me()).user.score;
        assert.deepEqual([sc.join, sc.total, sc.avail], [50, 60, 60], '가입 50 + 출석 10');
        await login(env, { sub: 'N', email: 'n@gmail.com' });   // 다시 로그인해도 한 번뿐
        assert.equal((await me()).user.score.join, 50);
        const r = await call(env, 'POST', '/api/me/point-pass', { headers: auth(a.session), body: { plan: 'day' } });
        assert.equal(r.status, 200, '맛보기 1일 이용권');
        assert.equal((await me()).user.score.avail, 30);
        // 이 날 전에 가입한 회원(jb 없음)은 받지 않는다
        const old = env.COMMUNITY._m.get('u:N'); delete old.jb; env.COMMUNITY._m.set('u:N', old);
        assert.equal(score(env.COMMUNITY._m.get('u:N')).join, 0);
    } finally {
        POINTS.join = 0;
    }
});

test('현금 판매는 기본 꺼짐(2026-11-24): 결제 페이지에 현금 이용권이 없고 주문은 410, 이미 판 키 조회 · 정지 길은 그대로, 지킴이는 쉰다', async () => {
    const env = await fresh({ SIGNUP_TRIAL_DAYS: '', CASH_SALES: '', BANK_NAME: '우리은행', BANK_ACCOUNT: '1002-123-456789', BANK_HOLDER: '홍길동', DEPOSIT_HOOK_SECRET: 'hook-secret-0123456789' });
    const cfg = (await call(env, 'GET', '/api/config')).data;
    assert.equal(cfg.sales, false);
    assert.deepEqual(cfg.methods, { bank: false, payapp: false }, '계좌가 있어도 주문 방법은 닫힌다');
    assert.deepEqual(cfg.plans, {});
    assert.deepEqual(cfg.pointPlans, { day: 30, round: 70, month: 300 });
    const r = await call(env, 'POST', '/api/orders', { body: { plan: 'day', method: 'bank', name: '김철수', contact: '', agree: true } });
    assert.equal(r.status, 410);
    assert.equal(r.data.error, 'sales_closed');
    // 지킴이: 휴대폰 신호가 오래 없어도 알리지 않는다
    await env.DB.put('meta:hook', JSON.stringify({ lastAt: Date.now() - 48 * 3600 * 1000 }));
    let told = 0;
    const realFetch = globalThis.fetch;
    globalThis.fetch = async () => { told++; return new Response('{}'); };
    try {
        await worker.scheduled({ cron: '0 * * * *', scheduledTime: Date.now() }, Object.assign({}, env, { TELEGRAM_BOT_TOKEN: 't', TELEGRAM_CHAT_ID: 'c' }), { waitUntil: p => p });
    } catch (e) { /* 다른 예약 일은 이 시험 밖 */ } finally { globalThis.fetch = realFetch; }
    const h = await env.DB.get('meta:hook', 'json');
    assert.equal(h.alertedAt, undefined, '현금 판매가 꺼져 있으면 끊김 경보를 보내지 않는다');
});

test('회원별 포인트 사용량(2026-11-18): 쓴 곳마다 종류별 합계 · 최근 내역, 돌려준 것은 음수, 이전에 쓴 것은 따로, 관리자 명부에 나온다', async () => {
    const env = await fresh({ SIGNUP_TRIAL_DAYS: '' });
    const a = (await login(env, { sub: 'A', email: 'a@gmail.com' })).data;
    const u = env.COMMUNITY._m.get('u:A'); u.buy = 9000; u.spent = 70; env.COMMUNITY._m.set('u:A', u);   // 900점 + 출석 10점, 기록 전에 70점을 썼던 회원
    assert.equal((await call(env, 'POST', '/api/me/visit-color', { headers: auth(a.session), body: { color: '#3a86ff' } })).status, 200);
    assert.equal((await call(env, 'POST', '/api/me/point-pass', { headers: auth(a.session) })).status, 200);
    await call(env, 'POST', '/api/me/nickname', { body: { nickname: '첫별명' }, headers: auth(a.session) });   // 첫 별명은 무료 — 기록 없음
    const st = env.COMMUNITY._m.get('u:A');
    assert.equal(st.spent, 130, '합계는 그대로(70 + 30 + 30)');
    assert.deepEqual(st.sb, { color: 30, pass: 30 });
    assert.deepEqual(st.sl.map(x => [x[1], x[2]]), [['pass', 30], ['color', 30]], '최근 것이 먼저, 무료는 남기지 않는다');

    const m = (await call(env, 'GET', '/api/admin/members', { headers: asAdmin })).data.members.find(x => x.email === 'a@gmail.com');
    assert.deepEqual(m.spend.by, { color: 30, pass: 30 });
    assert.equal(m.spend.colors, 1);
    assert.equal(m.spend.beam, false);
    assert.equal(m.spend.log.length, 2);
    assert.deepEqual([m.score.spent, m.score.avail], [130, 780], '이전 70점은 spent - 종류별 합계로 화면이 계산한다');

    // 발급 실패로 돌려주면 합계 · 종류별 · 내역이 함께 돌아온다
    const env2 = makeEnv({ SIGNUP_TRIAL_DAYS: '' });
    _resetForTests();
    const b = (await login(env2, { sub: 'B', email: 'b@gmail.com' })).data;
    const ub = env2.COMMUNITY._m.get('u:B'); ub.buy = 5000; env2.COMMUNITY._m.set('u:B', ub);
    assert.equal((await call(env2, 'POST', '/api/me/point-pass', { headers: auth(b.session) })).status, 503);
    const back = env2.COMMUNITY._m.get('u:B');
    assert.equal(back.spent, 0);
    assert.deepEqual(back.sb, { pass: 0 });
    assert.deepEqual(back.sl.map(x => [x[1], x[2]]), [['pass', -30], ['pass', 30]]);
});

test('결제 흐름 집계: 결제 페이지 · 고름은 화면이, 주문 · 입금 · 포인트로 열기는 서버가 센다(화면에서는 못 보냄), 로봇은 세지 않는다', async () => {
    const env = await fresh({ SIGNUP_TRIAL_DAYS: '', BANK_NAME: '우리은행', BANK_ACCOUNT: '1002-123-456789', BANK_HOLDER: '홍길동' });
    const tap = (k, ua) => worker.fetch(new Request('https://api.lottodraw.kr/api/tap', {
        method: 'POST', headers: Object.assign({ 'Content-Type': 'text/plain;charset=UTF-8', Origin: ORIGIN }, ua ? { 'User-Agent': ua } : {}), body: JSON.stringify({ k }),
    }), env, ctx);
    assert.equal((await tap('pay-view')).status, 204);
    assert.equal((await tap('pay-view')).status, 204);
    assert.equal((await tap('pay-view', 'Mozilla/5.0 (compatible; Googlebot/2.1)')).status, 204, '로봇은 받기만 하고 세지 않는다');
    assert.equal((await tap('pay-pick')).status, 204);
    for (const k of ['pay-order', 'pay-paid', 'pay-point']) assert.equal((await tap(k)).status, 400, k + ' 는 화면에서 못 보낸다');

    const waits = [];
    const wctx = { waitUntil: p => waits.push(p) };
    const res = await worker.fetch(new Request('https://api.lottodraw.kr/api/orders', { method: 'POST', headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
        body: JSON.stringify({ plan: 'round', method: 'bank', name: '홍길동', agree: true }) }), env, wctx);
    const order = (await res.json()).order;
    await Promise.all(waits);
    assert.equal((await call(env, 'POST', `/api/admin/orders/${order.id}/confirm`, { headers: asAdmin })).status, 200);
    assert.equal((await call(env, 'POST', `/api/admin/orders/${order.id}/confirm`, { headers: asAdmin })).status, 200, '두 번 눌러도');

    const a = (await login(env, { sub: 'A', email: 'a@gmail.com' })).data;
    const u = env.COMMUNITY._m.get('u:A'); u.buy = 3000; env.COMMUNITY._m.set('u:A', u);
    const pw = [];
    await worker.fetch(new Request('https://api.lottodraw.kr/api/me/point-pass', { method: 'POST', headers: { Origin: ORIGIN, Authorization: 'Bearer ' + a.session } }), env, { waitUntil: p => pw.push(p) });
    await Promise.all(pw);

    const today = new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
    const day = (await call(env, 'GET', '/api/admin/taps', { headers: asAdmin })).data.days.find(d => d.day === today);
    assert.deepEqual(day, { day: today, 'pay-view': 2, 'pay-pick': 1, 'pay-order': 1, 'pay-paid': 1, 'pay-point': 1 });
});

test('공유 · 출력 집계: 우리 사이트에서 보낸 종류만 한국 날짜별로 세고, 관리자만 본다', async () => {
    const env = await fresh();
    // 브라우저 sendBeacon 처럼 text/plain 으로 보낸다(미리 묻기 없음)
    const tap = (body, origin = ORIGIN) => worker.fetch(new Request('https://api.lottodraw.kr/api/tap', {
        method: 'POST', headers: Object.assign({ 'Content-Type': 'text/plain;charset=UTF-8' }, origin ? { Origin: origin } : {}), body: JSON.stringify(body),
    }), env, ctx);
    for (const k of ['gen-share', 'gen-print', 'gen-print', 'post-share', 'post-sns', 'post-sns', 'post-sns']) assert.equal((await tap({ k })).status, 204);
    assert.equal((await tap({ k: 'gen-copy' })).status, 400, '복사 · 모르는 종류는 세지 않는다');
    assert.equal((await tap({ k: 'gen-share' }, 'https://evil.example')).status, 403, '다른 사이트');
    assert.equal((await tap({ k: 'gen-share' }, null)).status, 403, 'Origin 없음');

    const today = new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
    assert.equal((await call(env, 'GET', '/api/admin/taps')).status, 401);
    const r = await call(env, 'GET', '/api/admin/taps', { headers: asAdmin });
    assert.equal(r.status, 200);
    assert.deepEqual(r.data.days, [{ day: today, 'gen-share': 1, 'gen-print': 2, 'post-share': 1, 'post-sns': 3 }]);
    assert.ok(![...env.COMMUNITY._m.values()].some(v => JSON.stringify(v).includes('evil')), '누가 보냈는지는 남기지 않는다');

    // 날짜가 바뀌면 줄이 새로 생기고, 최근 날짜가 먼저
    env.COMMUNITY._m.set('e:2026-01-02', { 'gen-print': 5 });
    env.COMMUNITY._m.set('e:2026-01-01', { 'gen-share': 1 });
    const days = (await call(env, 'GET', '/api/admin/taps', { headers: asAdmin })).data.days.map(d => d.day);
    assert.deepEqual(days, [today, '2026-01-02', '2026-01-01']);

    // 같은 IP 가 너무 자주 보내면 막는다
    env.TAP_LIMIT = { limit: async () => ({ success: false }) };
    assert.equal((await tap({ k: 'gen-share' })).status, 429);
});

test('로땅 블록 노출: 블록 이름만 받아 한국 날짜 · 블록별로 가운데 · 보임을 세고, 관리자만 본다', async () => {
    const env = await fresh();
    const hv = (body, origin = ORIGIN) => worker.fetch(new Request('https://api.lottodraw.kr/api/hexview', {
        method: 'POST', headers: Object.assign({ 'Content-Type': 'text/plain;charset=UTF-8' }, origin ? { Origin: origin } : {}), body: JSON.stringify(body),
    }), env, ctx);
    assert.equal((await hv({ c: ['12,-3'], v: ['12,-3', '13,-3', '13,-3'] })).status, 204);
    assert.equal((await hv({ c: ['12,-3', 'evil<script>', 'x'], v: [] })).status, 204);
    assert.equal((await hv({ c: ['12,-3'] }, null)).status, 403, 'Origin 없음');
    const today = new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
    assert.equal((await call(env, 'GET', '/api/admin/hexviews')).status, 401);
    const r = await call(env, 'GET', '/api/admin/hexviews', { headers: asAdmin });
    assert.equal(r.status, 200);
    assert.deepEqual(r.data.days, [{ day: today, cells: { '12,-3': [2, 1], '13,-3': [0, 1] } }]);
    assert.ok(![...env.COMMUNITY._m.values()].some(v => JSON.stringify(v).includes('evil')), '블록 이름이 아닌 것은 버린다');
    env.VIEW_LIMIT = { limit: async () => ({ success: false }) };
    assert.equal((await hv({ c: ['12,-3'] })).status, 429);
});

test('블로그 조회수: 우리 사이트에서 연 글만 세고, 누구나 글별 수를 본다', async () => {
    const env = await fresh();
    // 브라우저 fetch(text/plain) 처럼 보낸다(미리 묻기 없음)
    const view = async (body, { origin = ORIGIN, ua = 'Mozilla/5.0 (iPhone) Safari/604.1' } = {}) => {
        const res = await worker.fetch(new Request('https://api.lottodraw.kr/api/view', {
            method: 'POST', body: JSON.stringify(body),
            headers: Object.assign({ 'Content-Type': 'text/plain;charset=UTF-8', 'User-Agent': ua }, origin ? { Origin: origin } : {}),
        }), env, ctx);
        return { status: res.status, data: await res.json(), cors: res.headers.get('Access-Control-Allow-Origin') };
    };
    let r = await view({ p: 'lotto-tax-guide' });
    assert.equal(r.status, 200);
    assert.deepEqual(r.data.views, { 'lotto-tax-guide': 1 }, '센 뒤의 수를 돌려준다');
    assert.equal(r.cors, ORIGIN, '글 페이지가 돌려받은 수를 읽을 수 있다');
    await view({ p: 'lotto-tax-guide' });
    await view({ p: 'is-number-34-special' });

    assert.equal((await view({ p: 'Bad Slug!' })).status, 400, '글 이름 모양이 아니면 거절');
    assert.equal((await view({})).status, 400);
    assert.equal((await view({ p: 'lotto-tax-guide' }, { origin: 'https://evil.example' })).status, 403, '다른 사이트');
    assert.equal((await view({ p: 'lotto-tax-guide' }, { origin: null })).status, 403, 'Origin 없음');
    for (const ua of ['Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)', 'Mozilla/5.0 (compatible; Yeti/1.1; +https://naver.me/spd)',
        'Mozilla/5.0 (X11; Linux x86_64) HeadlessChrome/120.0', 'Mozilla/5.0 Chrome/120.0 Chrome-Lighthouse']) {
        r = await view({ p: 'lotto-tax-guide' }, { ua });
        assert.equal(r.status, 200);
        assert.deepEqual(r.data.views, {}, '로봇은 세지 않는다: ' + ua);
    }

    // 읽기: 아무 사이트에서나(CORS *), 없는 글은 0
    const g = await call(env, 'GET', '/api/views?ids=lotto-tax-guide,is-number-34-special,why-jackpots-split,lotto-tax-guide', { headers: { Origin: 'https://elsewhere.example' } });
    assert.equal(g.status, 200);
    assert.deepEqual(g.data.views, { 'lotto-tax-guide': 2, 'is-number-34-special': 1, 'why-jackpots-split': 0 });
    assert.equal(g.headers.get('Access-Control-Allow-Origin'), '*');
    assert.match(g.headers.get('Cache-Control'), /max-age=60/);
    assert.equal((await call(env, 'GET', '/api/views')).status, 400);
    assert.equal((await call(env, 'GET', '/api/views?ids=a,B')).status, 400);
    assert.equal((await call(env, 'GET', '/api/views?ids=' + Array.from({ length: 101 }, (_, i) => 'p' + i).join(','))).status, 400, '한 번에 100개까지');
    assert.equal(env.COMMUNITY._m.get('v:lotto-tax-guide'), 2, '글마다 숫자 한 줄');
    assert.ok(![...env.COMMUNITY._m.values()].some(v => JSON.stringify(v).includes('iPhone')), '누가 읽었는지는 남기지 않는다');

    // 같은 IP 가 너무 자주 보내면 막는다
    env.VIEW_LIMIT = { limit: async () => ({ success: false }) };
    assert.equal((await view({ p: 'lotto-tax-guide' })).status, 429);
    assert.equal(env.COMMUNITY._m.get('v:lotto-tax-guide'), 2);
});

test('블로그 조회수 시작값: 관리자가 통째로 갈아 끼우고, 보이는 수 = 직접 센 수 + 시작값', async () => {
    const env = await fresh();
    const view = p => worker.fetch(new Request('https://api.lottodraw.kr/api/view', {
        method: 'POST', body: JSON.stringify({ p }), headers: { Origin: ORIGIN, 'Content-Type': 'text/plain;charset=UTF-8' },
    }), env, ctx).then(r => r.json());
    const views = ids => call(env, 'GET', '/api/views?ids=' + ids).then(r => r.data.views);
    await view('lotto-tax-guide');
    await view('lotto-tax-guide');

    const base = { 'lotto-tax-guide': 120, 'is-number-34-special': 45, 'why-jackpots-split': 0 };
    assert.equal((await call(env, 'POST', '/api/admin/views/base', { body: { base } })).status, 401, '관리자만');
    let r = await call(env, 'POST', '/api/admin/views/base', { headers: asAdmin, body: { base, until: '2026-10-18T09:41:00Z' } });
    assert.equal(r.status, 200);
    assert.equal(r.data.posts, 2, '0 은 담지 않는다');
    assert.deepEqual(await views('lotto-tax-guide,is-number-34-special,why-jackpots-split'), { 'lotto-tax-guide': 122, 'is-number-34-special': 45, 'why-jackpots-split': 0 });
    assert.deepEqual((await view('is-number-34-special')).views, { 'is-number-34-special': 46 }, '센 뒤의 수에도 시작값이 붙는다');

    // 같은 값을 다시 넣어도 두 번 더해지지 않는다. 서버가 다시 떠도(메모리 비움) 그대로
    await call(env, 'POST', '/api/admin/views/base', { headers: asAdmin, body: { base, until: '2026-10-18T09:41:00Z' } });
    env.COMMUNITY.restart();
    assert.deepEqual(await views('lotto-tax-guide,is-number-34-special'), { 'lotto-tax-guide': 122, 'is-number-34-special': 46 });

    r = await call(env, 'GET', '/api/admin/views', { headers: asAdmin });
    assert.equal(r.status, 200);
    assert.deepEqual(r.data.counted, { 'lotto-tax-guide': 2, 'is-number-34-special': 1 });
    assert.deepEqual(r.data.base, { 'lotto-tax-guide': 120, 'is-number-34-special': 45 });
    assert.equal(r.data.until, '2026-10-18T09:41:00Z');
    assert.equal((await call(env, 'GET', '/api/admin/views')).status, 401);

    for (const bad of [null, [], { 'Bad Slug': 1 }, { a: -1 }, { a: 1.5 }, { a: '10' }]) {
        assert.equal((await call(env, 'POST', '/api/admin/views/base', { headers: asAdmin, body: { base: bad } })).status, 400, JSON.stringify(bad).slice(0, 40));
    }
    // 빈 값으로 갈아 끼우면 시작값이 빠진다
    await call(env, 'POST', '/api/admin/views/base', { headers: asAdmin, body: { base: {} } });
    assert.deepEqual(await views('lotto-tax-guide,is-number-34-special'), { 'lotto-tax-guide': 2, 'is-number-34-special': 1 });
});

test('회원 자료 백업: 1,000줄씩 끊어 내려받고(세션 빼고), 빈 저장소에 되살리면 회원 · 별명 · 랭킹이 그대로', async () => {
    const env = await fresh();
    const a = (await login(env, { sub: 'A', email: 'a@gmail.com' })).data.session;
    await login(env, { sub: 'B', email: 'b@gmail.com' });
    assert.equal((await call(env, 'POST', '/api/me/nickname', { headers: auth(a), body: { nickname: '백업왕' } })).status, 200);
    // 1,000줄을 넘겨 끊어 읽기를 본다
    for (let i = 0; i < 1500; i++) env.COMMUNITY._m.set('v:' + 'post-' + String(i).padStart(4, '0'), i);

    assert.equal((await call(env, 'GET', '/api/admin/backup')).status, 401, '관리자만');
    const rows = [];
    let after = null, pages = 0;
    do {
        const r = await call(env, 'GET', '/api/admin/backup' + (after ? '?after=' + encodeURIComponent(after) : ''), { headers: asAdmin });
        assert.equal(r.status, 200);
        assert.ok(r.data.rows.length <= 1000);
        rows.push(...r.data.rows);
        after = r.data.next;
        pages++;
    } while (after);
    assert.ok(pages >= 2, '여러 쪽으로 나뉜다');
    const keys = rows.map(r => r[0]);
    assert.equal(new Set(keys).size, keys.length, '겹치는 줄 없음');
    assert.ok(!keys.some(k => k.startsWith('s:')), '로그인 세션은 빠진다');
    const all = [...env.COMMUNITY._m.keys()].filter(k => !k.startsWith('s:')).sort();
    assert.deepEqual([...keys].sort(), all, '세션 말고는 모두 들어 있다');
    assert.ok(keys.includes('u:A') && keys.includes('n:백업왕'));

    // 새 저장소(잘못된 배포로 비었다고 치고)에 되살린다
    const env2 = await fresh();
    const skip = await call(env2, 'POST', '/api/admin/restore', { headers: asAdmin, body: { rows: [['s:x', { sub: 'A' }], ['mr:1247', { done: false }], ['mday', { n: 3 }]] } });
    assert.deepEqual(skip.data, { put: 0, skipped: 3 }, '세션 · 메일 발송 기록 줄은 건너뛴다');
    assert.ok(![...env2.COMMUNITY._m.keys()].some(k => /^(s:|mr:|mday)/.test(k)));
    assert.equal((await call(env2, 'POST', '/api/admin/restore', { headers: asAdmin, body: { rows: [['u:x']] } })).status, 400, '모양이 틀리면 거절');
    assert.equal((await call(env2, 'POST', '/api/admin/restore', { body: { rows: [] } })).status, 401, '관리자만');
    for (let i = 0; i < rows.length; i += 1000) {
        const r = await call(env2, 'POST', '/api/admin/restore', { headers: asAdmin, body: { rows: rows.slice(i, i + 1000), force: i > 0 } });
        assert.equal(r.status, 200);
        assert.equal(r.data.put, rows.slice(i, i + 1000).length);
    }
    assert.equal((await call(env2, 'POST', '/api/admin/restore/finish', { headers: asAdmin })).data.users, 2);
    const list = (await call(env2, 'GET', '/api/admin/members', { headers: asAdmin })).data;
    assert.deepEqual(list.members.map(m => m.email).sort(), ['a@gmail.com', 'b@gmail.com']);
    assert.equal(list.members.find(m => m.email === 'a@gmail.com').nick, '백업왕');
    // 세션은 없으니 다시 로그인하면 같은 계정으로 들어온다
    assert.equal((await call(env2, 'GET', '/api/me', { headers: auth(a) })).status, 401);
    const again = await login(env2, { sub: 'A', email: 'a@gmail.com' });
    assert.equal((await call(env2, 'GET', '/api/me', { headers: auth(again.data.session) })).data.user.nick, '백업왕');
    // 별명은 여전히 내 것이라 다른 사람이 못 쓴다
    const b2 = (await login(env2, { sub: 'B', email: 'b@gmail.com' })).data.session;
    assert.notEqual((await call(env2, 'POST', '/api/me/nickname', { headers: auth(b2), body: { nickname: '백업왕' } })).status, 200);
});

test('회원 자료 되살리기: 한 번에 1,000줄 · 1MB 를 넘기면 거절', async () => {
    const env = await fresh();
    const many = Array.from({ length: 1001 }, (_, i) => ['v:p' + i, 1]);
    assert.equal((await call(env, 'POST', '/api/admin/restore', { headers: asAdmin, body: { rows: many } })).status, 400);
    const big = [['vbase', { n: { x: 'a'.repeat(1100 * 1024) } }]];
    assert.equal((await call(env, 'POST', '/api/admin/restore', { headers: asAdmin, body: { rows: big } })).status, 413);
});

test('회원 자료 되살리기: 회원이 있는 저장소는 force 없이 거절, 끝에 별명 · 랭킹 색인을 회원 기록에 맞춘다', async () => {
    const env = await fresh();
    const a = (await login(env, { sub: 'A', email: 'a@gmail.com' })).data.session;
    await call(env, 'POST', '/api/me/nickname', { headers: auth(a), body: { nickname: '옛별명' } });
    const rows = (await call(env, 'GET', '/api/admin/backup', { headers: asAdmin })).data.rows;
    // 받는 사이에 별명이 바뀐 것처럼: u: 는 새 별명인데 n: 은 옛 별명만 있다
    const u = rows.find(r => r[0] === 'u:A');
    u[1].nick = '새별명';
    const r1 = await call(env, 'POST', '/api/admin/restore', { headers: asAdmin, body: { rows } });
    assert.equal(r1.status, 409, '회원이 있으면 확인 없이는 덮어쓰지 않는다');
    assert.equal((await call(env, 'POST', '/api/admin/restore', { headers: asAdmin, body: { rows, force: true } })).status, 200);
    const fin = await call(env, 'POST', '/api/admin/restore/finish', { headers: asAdmin });
    assert.equal(fin.data.users, 1);
    const m = env.COMMUNITY._m;
    assert.equal(m.get('n:새별명'), 'A');
    assert.ok(!m.has('n:옛별명'), '옛 별명은 풀린다');
    assert.equal(m.get('b:A').nick, '새별명');
    assert.equal((await call(env, 'POST', '/api/admin/restore/finish')).status, 401, '관리자만');
});

test('회원 자료 되살리기: 본문 1MB 는 바이트로 잰다(한글 댓글)', async () => {
    const env = await fresh();
    const text = '가'.repeat(400);   // 글자로는 400, UTF-8 로는 1,200바이트
    const rows = Array.from({ length: 1000 }, (_, i) => ['c:p:' + String(i).padStart(16, '0'), { id: 'x' + i, text }]);
    const body = JSON.stringify({ rows });
    assert.ok(body.length < 1024 * 1024 && new TextEncoder().encode(body).length > 1024 * 1024);
    const res = await worker.fetch(new Request('https://api.lottodraw.kr/api/admin/restore', {
        method: 'POST', headers: { Origin: ORIGIN, Authorization: 'Bearer ' + ADMIN, 'Content-Type': 'application/json' }, body,
    }), env, ctx);
    assert.equal(res.status, 413);
});
