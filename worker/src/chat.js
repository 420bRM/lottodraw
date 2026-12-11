// 실시간 채팅방 하나(로비). Durable Object + WebSocket(잠들기 API — 말이 없을 때는 비용이 거의 없다).
//
// 원칙 (README "실시간 채팅", 예전 검토 문서 「임베드형 휘발성 채팅 위젯」의 권고)
//   · 메시지는 7일 뒤 사라진다(2026-12-11 사장님 — 이용자 의견 "채팅 내용이 안 없어지면 좋겠다", 그 전엔 24시간). 들어오면 최근 것만, 위로 올려 '이전 대화 더 보기'로 7일 안을 더 받는다.
//   · 읽기는 누구나, 쓰기는 로그인하고 별명을 정한 회원만. 비회원(로그인 전 소켓)에게도 메시지가 오는 것(별명 · 시각)은 실시간으로 보이지만,
//     12시간이 안 된 메시지는 내용을 빼고 보낸다(masked — 화면에 "비회원은 12시간 후 확인 가능합니다"). 2026-11-23 사장님 — 로그인 유도.
//     화면에서만 가리면 소켓으로 다 보이므로 서버에서 뺀다.
//   · 리딩방·도박 홍보가 몰리는 분야라 링크·전화번호·메신저 주소는 막는다. 쓰는 간격 제한은 없다(2026-12-11 사장님 — 이용자가 적다, 그 전 3초에 한 번. 다시 걸려면 GAP_MS).
//   · 운영자는 관리자 페이지에서 메시지를 지우고 회원의 채팅을 막는다.
//
// 저장 (이 방의 저장소)
//   msg:<시각 16자리>-<무작위>  { id, at, nick, text, sub, sys? }   — 7일 뒤 지운다. sub 는 관리자에게만 보인다. sys: 알림(점령 소식 — 별명 · sub 없음)
//   ban:<구글 계정 번호>        { at, nick }   — 채팅 금지. 블로그 댓글 쓰기도 함께 막는다
//
// 접속 수는 사람 수다(2026-10-14): 같은 계정은 한 명, 로그인 전이면 같은 브라우저를 한 명으로 센다. 브라우저는 화면이
// 주소에 붙여 오는 무작위 번호(?v=, 그 브라우저에 저장)로 알아보며, 소켓에 붙여 두기만 하고 저장소에는 남기지 않는다

import { community } from './community.js';

export const KEEP_MS = 7 * 24 * 3600 * 1000;
export const GUEST_DELAY_MS = 12 * 3600 * 1000;   // 비회원은 이만큼 지난 메시지의 내용만 본다
const HIST_GAP_MS = 60 * 1000;   // 비회원 화면이 목록을 다시 받는 간격의 하한(t: 'hist' — 12시간이 지난 내용을 채운다)
const HISTORY = 50;           // 들어올 때 보여 주는 최근 메시지 수
const MAX_KEEP = 5000;        // 저장해 두는 최대 개수(7일이 이보다 많으면 오래된 것부터)
const ADMIN_LIST = 500;       // 관리자 화면이 받는 최근 개수
const MORE_GAP_MS = 500;      // '이전 대화 더 보기' 한 소켓에서 이 간격보다 자주는 받지 않는다
const GAP_MS = 0;             // 한 사람이 다음 메시지를 쓰기까지(0 = 제한 없음, 2026-12-11 — 그 전 3000)
const MAX_LEN = 200;
const MIN_POINT_LEN = 2;      // 점수를 받는 최소 글자 수(공백·기호 빼고)
const BROWSER_ID = /^[A-Za-z0-9_-]{16,40}$/;   // 화면이 보내는 브라우저 번호(js/chat.js)

// 홍보·연락처로 보이는 것. 걸리면 보내지 않고 이유를 알려 준다.
const BLOCKS = [
    [/(https?:\/\/|www\.)/i, 'link'],
    [/[a-z0-9-]+\.(com|net|org|kr|co|io|me|ly|gg|xyz|top|site|shop|info|biz|app|link|kim)\b/i, 'link'],
    [/(open\.kakao|오픈\s*카톡|오픈\s*채팅|카톡\s*아이디|텔레\s*그램|텔그|라인\s*아이디|t\.me)/i, 'contact'],
    [/0\s*1\s*[016789][\s.-]*\d{3,4}[\s.-]*\d{4}/, 'contact'],
    [/(리딩\s*방|무료\s*번호\s*방|당첨\s*보장|적중률|토토|카지노|바카라|먹튀)/i, 'promo'],
];

// max: 글자 수 상한, multiline: 줄바꿈을 남긴다(블로그 댓글 — 빈 줄은 한 줄까지만)
export function checkText(raw, opts) {
    const o = opts || {};
    let text = String(raw == null ? '' : raw).replace(/\r\n?/g, '\n');
    text = o.multiline
        ? text.replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').replace(/[ \t\u00a0]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim()
        : text.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
    if (!text) return { error: 'empty' };
    if (text.length > (o.max || MAX_LEN)) return { error: 'too_long' };
    for (const [re, why] of BLOCKS) if (re.test(text)) return { error: why };
    return { text };
}

const sha256 = async s => {
    const d = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
    return btoa(String.fromCharCode(...d)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

const pub = m => Object.assign({ id: m.id, at: m.at, nick: m.nick, text: m.text }, m.staff ? { staff: true } : {}, m.sys ? { sys: m.sys } : {});   // sys: 알림(점령 소식 'cap') — 별명 없이 다른 색
// 비회원에게 보내는 모양: 12시간이 안 됐으면 내용(text) 없이 masked
const guestPub = (m, now) => (now - m.at >= GUEST_DELAY_MS ? pub(m) : Object.assign(pub(m), { text: null, masked: true }));

export class ChatRoom {
    constructor(state, env) {
        this.state = state;
        this.storage = state.storage;
        this.env = env;
        this.last = new Map();   // 계정 → 마지막으로 쓴 시각 (잠들면 비지만, 붙어 있는 소켓에도 같이 적는다)
    }

    async fetch(request) {
        const url = new URL(request.url);
        if (request.headers.get('Upgrade') === 'websocket') {
            const pair = new WebSocketPair();
            const [client, server] = Object.values(pair);
            this.state.acceptWebSocket(server);
            await this.welcome(server, url.searchParams.get('v'));
            return new Response(null, { status: 101, webSocket: client });
        }
        if (url.pathname === '/info') return reply({ online: this.online(), last: ((await this.recent()).slice(-1)[0] || {}).at || null });
        // 아래는 Worker 의 관리자 길로만 온다
        if (url.pathname === '/admin/list') return reply({ messages: await this.recent(ADMIN_LIST), bans: await this.bans() });
        const body = request.method === 'POST' ? await request.json().catch(() => ({})) : {};
        if (url.pathname === '/admin/delete') {
            await this.storage.delete('msg:' + body.id);
            this.broadcast({ t: 'del', id: body.id });
            return reply({ ok: true });
        }
        if (url.pathname === '/admin/ban') {
            await this.storage.put('ban:' + body.sub, { at: Date.now(), nick: body.nick || '' });
            // 그 사람이 쓴 메시지도 걷어 낸다
            for (const m of await this.recent(MAX_KEEP)) {
                if (m.sub === body.sub) { await this.storage.delete('msg:' + m.id); this.broadcast({ t: 'del', id: m.id }); }
            }
            return reply({ ok: true });
        }
        // 알림 한 줄(2026-11-10 — LottoHex 점령 소식). Worker 가 위치 인증 뒤에 부른다. 쓰는 사람이 없고 점수도 없다
        if (url.pathname === '/system' && request.method === 'POST') {
            const text = String(body.text || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, MAX_LEN);
            if (!text) return reply({ error: 'empty' }, 400);
            const now = Date.now(), id = String(now).padStart(16, '0') + '-' + Math.random().toString(36).slice(2, 8);
            const m = { id, at: now, nick: null, text, sys: /^[a-z]{1,8}$/.test(body.kind || '') ? body.kind : 'note' };
            await this.storage.put('msg:' + id, m);
            this.broadcastMsg(m);
            await this.trim();
            return reply({ ok: true, id });
        }
        // 채팅 보관(chatarchive.js — Worker 예약 실행만 부른다): 올린 마지막 날 · 그날 메시지(시각 · 별명 · 내용 · u)
        if (url.pathname === '/archive/state') {
            if (request.method === 'POST') {
                if (body.last) {
                    await this.storage.put('arch:last', String(body.last));
                    if (!(await this.storage.get('arch:first'))) await this.storage.put('arch:first', String(body.last));
                }
                if (body.erase !== undefined) await (body.erase ? this.storage.put('arch:erase', body.erase) : this.storage.delete('arch:erase'));
                return reply({ ok: true });
            }
            return reply({ last: (await this.storage.get('arch:last')) || null, first: (await this.storage.get('arch:first')) || null, erase: (await this.storage.get('arch:erase')) || null });
        }
        // 탈퇴(Worker deleteMe): 채팅방에 남은 그 회원 메시지를 지우고, 보관본에서도 지우도록 줄을 세운다(chatarchive.js 가 하루치씩 고쳐 올린다)
        if (url.pathname === '/archive/erase') {
            const sub = String(body.sub || '');
            if (!sub) return reply({ error: 'no_sub' }, 400);
            for (const m of await this.recent(MAX_KEEP)) {
                if (m.sub === sub) { await this.storage.delete('msg:' + m.id); this.broadcast({ t: 'del', id: m.id }); }
            }
            const first = await this.storage.get('arch:first');
            if (first) {
                const u = (await sha256('chat:' + sub)).slice(0, 16);
                const q = (await this.storage.get('arch:erase')) || { us: [] };
                if (!q.us.includes(u)) q.us.push(u);
                q.next = first;   // 처음부터 다시 훑는다
                await this.storage.put('arch:erase', q);
            }
            return reply({ ok: true });
        }
        if (url.pathname === '/archive/day') {
            const from = Number(body.from) || 0, to = Number(body.to) || 0;
            const rows = await this.storage.list({ prefix: 'msg:', start: 'msg:' + String(from).padStart(16, '0'), end: 'msg:' + String(to).padStart(16, '0') });
            const messages = [];
            for (const m of rows.values()) {
                if (m.at < from || m.at >= to) continue;
                messages.push(Object.assign({ at: m.at, nick: m.nick || null, text: m.text }, m.sub ? { u: (await sha256('chat:' + m.sub)).slice(0, 16) } : {}, m.sys ? { sys: m.sys } : {}, m.staff ? { staff: true } : {}));
            }
            return reply({ messages });
        }
        if (url.pathname === '/banned') return reply({ banned: !!(await this.storage.get('ban:' + body.sub)) });   // 블로그 댓글도 같은 금지를 따른다
        if (url.pathname === '/admin/unban') {
            await this.storage.delete('ban:' + body.sub);
            return reply({ ok: true });
        }
        return reply({ error: 'not_found' }, 404);
    }

    // 새로 들어온 소켓에 최근 메시지와 접속 수를 보내고, 모두에게 접속 수를 알린다. v: 브라우저 번호(없거나 이상하면 버린다)
    async welcome(ws, v) {
        ws.serializeAttachment(BROWSER_ID.test(v || '') ? { v } : {});
        ws.send(JSON.stringify(await this.hello(false)));
        this.broadcastCount();
    }

    // 들어올 때 · 로그인했을 때 · 비회원이 다시 받을 때 보내는 목록(최근 HISTORY 개). 비회원은 12시간이 안 된 것의 내용을 뺀다(delay: 시간)
    async hello(member) {
        const list = await this.recent(), now = Date.now();
        return { t: 'hello', history: list.map(m => (member ? pub(m) : guestPub(m, now))), more: list.length >= HISTORY, online: this.online(), delay: member ? 0 : GUEST_DELAY_MS / 3600000 };
    }

    // '이전 대화 더 보기': before(메시지 번호)보다 앞선 HISTORY 개(7일 안). 비회원은 12시간이 안 된 것의 내용을 뺀다
    async older(before, member) {
        const rows = await this.storage.list({ prefix: 'msg:', end: 'msg:' + before, reverse: true, limit: HISTORY });
        const now = Date.now(), cut = now - KEEP_MS;
        const list = [...rows.values()].filter(m => m.at > cut).reverse();
        return { t: 'more', history: list.map(m => (member ? pub(m) : guestPub(m, now))), more: list.length >= HISTORY };
    }

    // 접속 수 = 사람 수. 로그인한 소켓은 계정, 아니면 브라우저 번호로 묶는다. 로그인 확인 전인 탭도 같은 브라우저의 다른 탭이
    // 로그인돼 있으면 그 계정으로 친다. 번호가 없는 소켓(옛 화면)은 하나에 한 명. 닫히는 중인 소켓은 세지 않는다 (readyState 1 = 열림)
    online() {
        const open = this.state.getWebSockets()
            .filter(ws => ws.readyState === undefined || ws.readyState === 1)
            .map(ws => { try { return ws.deserializeAttachment() || {}; } catch (e) { return {}; } });
        const owner = new Map();
        for (const a of open) if (a.sub && a.v) owner.set(a.v, a.sub);
        const people = new Set();
        open.forEach((a, i) => {
            const sub = a.sub || owner.get(a.v);
            people.add(sub ? 'u:' + sub : a.v ? 'v:' + a.v : 's:' + i);
        });
        return people.size;
    }

    async recent(limit) {
        const rows = await this.storage.list({ prefix: 'msg:', reverse: true, limit: limit || HISTORY });
        const cut = Date.now() - KEEP_MS;
        return [...rows.values()].filter(m => m.at > cut).reverse();
    }

    async bans() {
        const rows = await this.storage.list({ prefix: 'ban:' });
        return [...rows.entries()].map(([k, v]) => Object.assign({ sub: k.slice(4) }, v));
    }

    broadcast(obj) {
        const data = JSON.stringify(obj);
        for (const ws of this.state.getWebSockets()) { try { ws.send(data); } catch (e) { /* 이미 닫힘 */ } }
    }

    broadcastCount() { this.broadcast({ t: 'count', online: this.online() }); }

    // 새 메시지: 로그인한 소켓에는 그대로, 비회원 소켓에는 내용 없이(masked — 12시간 뒤 'hist' 로 내용을 받는다)
    broadcastMsg(m) {
        const full = JSON.stringify({ t: 'msg', m: pub(m) }), masked = JSON.stringify({ t: 'msg', m: guestPub(m, m.at) });
        for (const ws of this.state.getWebSockets()) {
            let a = null;
            try { a = ws.deserializeAttachment(); } catch (e) { /* 없음 */ }
            try { ws.send(a && a.sub ? full : masked); } catch (e) { /* 이미 닫힘 */ }
        }
    }

    async webSocketMessage(ws, raw) {
        let msg;
        try { msg = JSON.parse(typeof raw === 'string' ? raw : new TextDecoder().decode(raw)); } catch (e) { return; }
        const me = ws.deserializeAttachment() || {};
        const say = obj => ws.send(JSON.stringify(obj));

        if (msg.t === 'auth') {
            const token = String(msg.session || '');
            if (!/^[A-Za-z0-9_-]{20,100}$/.test(token)) return say({ t: 'auth', ok: false });
            const got = await community(this.env, 'sessionGet', { hash: await sha256('sess:' + token), now: Date.now() }).catch(() => ({}));
            if (!got.user) return say({ t: 'auth', ok: false });
            const before = this.online();
            const att = { sub: got.sub, nick: got.user.nick || null, staff: !!got.user.staff };
            if (me.v) att.v = me.v;
            ws.serializeAttachment(att);
            say({ t: 'auth', ok: true, nick: att.nick, banned: !!(await this.storage.get('ban:' + att.sub)) });
            if (!me.sub) say(await this.hello(true));   // 로그인하면 실시간 목록으로 바꿔 준다
            if (this.online() !== before) this.broadcastCount();   // 다른 브라우저의 같은 계정과 합쳐지면 줄어든다
            return;
        }

        // 비회원 화면이 12시간 지난 대화를 다시 받는다(1분에 한 번까지). 회원은 실시간이라 필요 없지만 같은 길로 받는다
        if (msg.t === 'hist') {
            const now = Date.now();
            if (now - (me.histAt || 0) < HIST_GAP_MS) return;
            ws.serializeAttachment(Object.assign(me, { histAt: now }));
            return say(await this.hello(!!me.sub));
        }

        if (msg.t === 'more') {
            const before = String(msg.before || '');
            if (!/^\d{16}-[a-z0-9]{1,12}$/.test(before)) return;
            const now = Date.now();
            if (now - (me.moreAt || 0) < MORE_GAP_MS) return;
            ws.serializeAttachment(Object.assign(me, { moreAt: now }));
            return say(await this.older(before, !!me.sub));
        }

        if (msg.t === 'say') {
            if (!me.sub) return say({ t: 'err', code: 'need_login' });
            if (!me.nick) return say({ t: 'err', code: 'need_nick' });
            if (await this.storage.get('ban:' + me.sub)) return say({ t: 'err', code: 'banned' });
            const now = Date.now();
            const last = Math.max(this.last.get(me.sub) || 0, me.lastAt || 0);
            if (now - last < GAP_MS) return say({ t: 'err', code: 'slow' });
            const c = checkText(msg.text);
            if (c.error) return say({ t: 'err', code: c.error });
            this.last.set(me.sub, now);
            ws.serializeAttachment(Object.assign(me, { lastAt: now }));
            const id = String(now).padStart(16, '0') + '-' + Math.random().toString(36).slice(2, 8);
            const m = { id, at: now, nick: me.nick, text: c.text, sub: me.sub };
            if (me.staff) m.staff = true;   // 운영자 표시
            await this.storage.put('msg:' + id, m);
            this.broadcastMsg(m);
            await this.trim();
            // 랭킹 점수(한 마디 0.1점). 한 글자짜리·같은 말 반복은 세지 않는다 — 판단은 Community 가(하루 상한 포함)
            const plain = c.text.toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, '');
            if (!me.staff && plain.length >= MIN_POINT_LEN) {
                await community(this.env, 'chatPoint', { sub: me.sub, now, h: await sha256('chat:' + plain) }).catch(() => null);
            }
            return;
        }
    }

    async webSocketClose(ws) {
        try { ws.close(); } catch (e) { /* 이미 닫힘 */ }
        this.broadcastCount();
    }

    async webSocketError(ws) { this.broadcastCount(); }

    // 7일 지난 것을 지운다(열쇠가 시각 순이라 그 앞까지만 읽는다). 너무 많이 쌓인 것은 가끔(50번에 한 번) 센다
    async trim() {
        const cut = Date.now() - KEEP_MS;
        const old = [...(await this.storage.list({ prefix: 'msg:', end: 'msg:' + String(cut + 1).padStart(16, '0'), limit: 1000 })).keys()];
        if (Math.random() < 0.02) {
            const keys = [...(await this.storage.list({ prefix: 'msg:' })).keys()];
            if (keys.length > MAX_KEEP) old.push(...keys.slice(0, keys.length - MAX_KEEP).filter(k => !old.includes(k)));
        }
        for (let i = 0; i < old.length; i += 128) await this.storage.delete(old.slice(i, i + 128));
    }
}

function reply(data, status) {
    return new Response(JSON.stringify(data), { status: status || 200, headers: { 'Content-Type': 'application/json' } });
}

// Worker 쪽에서 부르는 길. 방은 하나(이름 'lobby').
export function chatStub(env) {
    return env.CHAT.get(env.CHAT.idFromName('lobby'));
}
