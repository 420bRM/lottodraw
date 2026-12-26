// 채팅 보관(2026-12-12): 끝난 날을 하루씩 Dropbox 에 올리고, 2년 지난 날은 지우고, 열쇠가 없으면 아무것도 하지 않는다
import test from 'node:test';
import assert from 'node:assert/strict';
import { ChatRoom } from '../src/chat.js';
import { chatArchive, KEEP_DAYS } from '../src/chatarchive.js';

function memStorage() {
    const map = new Map();
    const clone = v => (v === undefined ? undefined : structuredClone(v));
    return {
        _m: map,
        async get(k) { return clone(map.get(k)); },
        async put(k, v) { map.set(k, clone(v)); },
        async delete(k) { if (Array.isArray(k)) { k.forEach(x => map.delete(x)); return k.length; } return map.delete(k); },
        async list({ prefix, reverse, limit, start, end } = {}) {
            let keys = [...map.keys()].filter(k => k.startsWith(prefix || '') && (start === undefined || k >= start) && (end === undefined || k < end)).sort();
            if (reverse) keys.reverse();
            if (limit) keys = keys.slice(0, limit);
            return new Map(keys.map(k => [k, clone(map.get(k))]));
        },
    };
}
function setup(extra) {
    const storage = memStorage();
    const room = new ChatRoom({ storage, acceptWebSocket() {}, getWebSockets: () => [] }, {});
    room.storage = storage;
    const env = Object.assign({ CHAT: { idFromName: () => 'lobby', get: () => ({ fetch: (u, init) => room.fetch(new Request(u, init)) }) } }, extra || {});
    return { env, room, storage };
}
const KEYS = { DROPBOX_APP_KEY: 'k', DROPBOX_APP_SECRET: 's', DROPBOX_REFRESH_TOKEN: 'r' };
const kst = (y, m, d, h = 12) => Date.UTC(y, m - 1, d, h - 9);
function fakeDropbox() {
    const files = new Map(), deleted = [];
    const fetcher = async (url, init) => {
        if (url.endsWith('/oauth2/token')) return new Response(JSON.stringify({ access_token: 'T' }), { status: 200 });
        if (url.endsWith('/files/upload')) { files.set(JSON.parse(init.headers['Dropbox-API-Arg']).path, JSON.parse(init.body)); return new Response('{}', { status: 200 }); }
        if (url.endsWith('/files/delete_v2')) { deleted.push(JSON.parse(init.body).path); return new Response('{}', { status: 409 }); }
        return new Response('no', { status: 404 });
    };
    return { files, deleted, fetcher };
}
const put = async (storage, at, o) => { const id = String(at).padStart(16, '0') + '-' + Math.random().toString(36).slice(2, 6); await storage.put('msg:' + id, Object.assign({ id, at }, o)); };

test('채팅 보관: 열쇠가 없으면 하지 않는다', async () => {
    const { env } = setup();
    const db = fakeDropbox();
    assert.deepEqual(await chatArchive(env, Date.now(), db.fetcher), { skipped: true });
    assert.equal(db.files.size, 0);
});

test('채팅 보관: 끝난 날만 하루씩 올리고(시각 · 별명 · 내용 · u, 계정 번호 없음), 2년 지난 날 파일을 지우고, 다시 돌려도 같은 날을 또 올리지 않는다', async () => {
    const { env, storage } = setup(KEYS);
    const db = fakeDropbox();
    await put(storage, kst(2026, 12, 10, 10), { nick: '종로산책', text: '안녕하세요', sub: '1001' });
    await put(storage, kst(2026, 12, 10, 23), { nick: null, text: '점령 소식', sys: 'cap' });
    await put(storage, kst(2026, 12, 11, 1), { nick: '을지로러', text: '반갑습니다', sub: '1002', staff: true });
    await put(storage, kst(2026, 12, 12, 9), { nick: '오늘', text: '아직 안 끝난 날', sub: '1003' });
    const now = kst(2026, 12, 12, 13);
    const r = await chatArchive(env, now, db.fetcher);
    assert.ok(r.done.includes('2026-12-10:2') && r.done.includes('2026-12-11:1'), JSON.stringify(r));
    assert.ok(!db.files.has('/chat/2026/2026-12-12.json'), '오늘은 아직 올리지 않는다');
    const d10 = db.files.get('/chat/2026/2026-12-10.json');
    assert.deepEqual(d10.messages.map(m => [m.nick, m.text]), [['종로산책', '안녕하세요'], [null, '점령 소식']]);
    assert.equal(d10.messages[0].u.length, 16);
    assert.equal(d10.messages[0].sub, undefined, '계정 번호는 넣지 않는다');
    assert.equal(db.files.get('/chat/2026/2026-12-11.json').messages[0].staff, true);
    assert.ok(db.deleted.includes('/chat/2024/' + new Date(Date.UTC(2026, 11, 10) - KEEP_DAYS * 86400e3).toISOString().slice(0, 10) + '.json'), '2년 지난 날을 지운다');
    assert.equal(await storage.get('arch:last'), '2026-12-11');
    db.files.clear();
    const again = await chatArchive(env, now + 3600e3, db.fetcher);
    assert.deepEqual(again.done, [], '이미 올린 날은 다시 올리지 않는다');
    const next = await chatArchive(env, kst(2026, 12, 13, 1), db.fetcher);
    assert.deepEqual(next.done, ['2026-12-12:1'], '다음 날이 되면 어제를 올린다');
});

test('채팅 보관: 탈퇴하면 채팅방 메시지를 지우고 보관본에서도 그 회원 메시지만 걸러 다시 올린다(다 지워진 날은 파일을 지운다)', async () => {
    const { env, room, storage } = setup(KEYS);
    const db = fakeDropbox();
    const fetcher = async (url, init) => {
        if (url.endsWith('/files/download')) { const p = JSON.parse(init.headers['Dropbox-API-Arg']).path; return db.files.has(p) ? new Response(JSON.stringify(db.files.get(p)), { status: 200 }) : new Response('{}', { status: 409 }); }
        if (url.endsWith('/files/delete_v2')) { const p = JSON.parse(init.body).path; db.deleted.push(p); const had = db.files.delete(p); return new Response('{}', { status: had ? 200 : 409 }); }
        return db.fetcher(url, init);
    };
    // 채팅방은 7일 지난 메시지를 보이지 않는다(KEEP_MS). 시험 날짜가 고정이라 시계를 그날로 맞춘다 — 안 그러면 12/18 부터 저절로 실패
    const realNow = Date.now;
    Date.now = () => kst(2026, 12, 11, 13);
    try {
    await put(storage, kst(2026, 12, 9, 10), { nick: '떠날사람', text: '혼자 쓴 날', sub: 'BYE' });
    await put(storage, kst(2026, 12, 10, 10), { nick: '떠날사람', text: '안녕', sub: 'BYE' });
    await put(storage, kst(2026, 12, 10, 11), { nick: '남을사람', text: '반가워요', sub: 'STAY' });
    await put(storage, kst(2026, 12, 11, 11), { nick: '떠날사람', text: '아직 채팅방에', sub: 'BYE' });
    await chatArchive(env, kst(2026, 12, 11, 13), fetcher);
    assert.ok(db.files.has('/chat/2026/2026-12-09.json') && db.files.has('/chat/2026/2026-12-10.json'));
    const r = await room.fetch(new Request('https://chat/archive/erase', { method: 'POST', body: JSON.stringify({ sub: 'BYE' }) }));
    assert.equal(r.status, 200);
    assert.deepEqual((await room.recent()).map(m => m.text), ['반가워요'], '채팅방에 남은 그 회원 메시지도 지운다');
    const x = await chatArchive(env, kst(2026, 12, 11, 14), fetcher);
    assert.equal(x.erased, 2);
    assert.ok(!db.files.has('/chat/2026/2026-12-09.json'), '그 회원 것만 있던 날은 파일을 지운다');
    assert.deepEqual(db.files.get('/chat/2026/2026-12-10.json').messages.map(m => m.nick), ['남을사람']);
    assert.equal(await storage.get('arch:erase'), undefined, '다 훑으면 줄을 비운다');
    } finally { Date.now = realNow; }
});
