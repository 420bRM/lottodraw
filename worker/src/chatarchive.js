// 채팅 보관(2026-12-12 사장님 — "메시지 보관하자", 목적: 이용자 편의 증진 · 기간 2년 · Dropbox).
// 채팅방(ChatRoom)은 메시지를 7일 남긴다. 그 사이 매시간 예약 실행이 한국 날짜가 끝난 날을 하루씩 Dropbox 앱 폴더에
// /chat/YYYY/YYYY-MM-DD.json 으로 올리고(덮어쓰기 — 다시 올려도 같다), 2년(KEEP_DAYS) 지난 날의 파일은 지운다.
// 파일에는 시각 · 별명 · 내용 · u(계정 번호를 해시한 16자 — 탈퇴 · 요청 때 그 회원 것을 찾아 지우는 데만)를 넣는다. 이메일 · 계정 번호는 넣지 않는다.
// Dropbox 열쇠(DROPBOX_APP_KEY · DROPBOX_APP_SECRET · DROPBOX_REFRESH_TOKEN, 앱 폴더 권한)가 없으면 아무것도 하지 않는다 —
// 넣은 뒤에는 채팅방에 남아 있는(7일 안) 날부터 올린다. 올린 처음 · 마지막 날은 채팅방 저장소 arch:first · arch:last 에 적는다.
// 탈퇴하면(Worker deleteMe → 채팅방 /archive/erase) 그 회원의 u 를 줄(arch:erase)에 세우고, 매시간 하루치 20개씩 받아 걸러 다시 올린다.
import { chatStub } from './chat.js';

export const KEEP_DAYS = 730;
const DAY = 86400000, KST = 9 * 3600000;
const kstDay = ms => new Date(ms + KST).toISOString().slice(0, 10);
const dayStart = day => Date.parse(day + 'T00:00:00Z') - KST;   // 그 한국 날짜 0시(UTC ms)

export const dropboxReady = env => !!(env.DROPBOX_APP_KEY && env.DROPBOX_APP_SECRET && env.DROPBOX_REFRESH_TOKEN);

async function dropboxToken(env, fetcher) {
    const r = await fetcher('https://api.dropboxapi.com/oauth2/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: env.DROPBOX_REFRESH_TOKEN, client_id: env.DROPBOX_APP_KEY, client_secret: env.DROPBOX_APP_SECRET }).toString(),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.access_token) throw new Error('dropbox token ' + r.status);
    return j.access_token;
}

async function upload(token, path, body, fetcher) {
    const r = await fetcher('https://content.dropboxapi.com/2/files/upload', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/octet-stream', 'Dropbox-API-Arg': JSON.stringify({ path, mode: 'overwrite', mute: true }) },
        body,
    });
    if (!r.ok) throw new Error('dropbox upload ' + r.status + ' ' + (await r.text().catch(() => '')).slice(0, 200));
}

async function remove(token, path, fetcher) {
    const r = await fetcher('https://api.dropboxapi.com/2/files/delete_v2', {
        method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: JSON.stringify({ path }),
    });
    if (!r.ok && r.status !== 409) throw new Error('dropbox delete ' + r.status);   // 409 = 없음(이미 지웠거나 그날 대화가 없었다)
}

async function download(token, path, fetcher) {
    const r = await fetcher('https://content.dropboxapi.com/2/files/download', {
        method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Dropbox-API-Arg': JSON.stringify({ path }) },
    });
    if (r.status === 409) return null;   // 그날 파일 없음
    if (!r.ok) throw new Error('dropbox download ' + r.status);
    return r.json();
}

const pathOf = day => '/chat/' + day.slice(0, 4) + '/' + day + '.json';
const ERASE_PER_RUN = 20;   // 탈퇴한 회원 메시지 지우기: 한 번에 고쳐 올리는 날 수(2년이면 약 37시간에 다 훑는다)

// 매시간 부른다. 끝난 날(어제까지) 중 아직 안 올린 날을 하루에 최대 8일까지 올리고, 2년 지난 날 파일을 지운다
export async function chatArchive(env, now, fetcher = fetch) {
    if (!env.CHAT || !dropboxReady(env)) return { skipped: true };
    const room = chatStub(env);
    const st = await (await room.fetch('https://chat/archive/state')).json();
    const today = kstDay(now);
    const oldest = kstDay(now - 7 * DAY);   // 채팅방에 남아 있는 가장 오래된 날
    let day = st.last ? kstDay(dayStart(st.last) + DAY) : oldest;
    if (day < oldest) day = oldest;
    const done = [];
    let token = null;
    for (let i = 0; i < 8 && day < today; i++, day = kstDay(dayStart(day) + DAY)) {
        const r = await (await room.fetch('https://chat/archive/day', { method: 'POST', body: JSON.stringify({ from: dayStart(day), to: dayStart(day) + DAY }) })).json();
        token = token || await dropboxToken(env, fetcher);
        if (r.messages.length) await upload(token, pathOf(day), JSON.stringify({ day, saved: now, messages: r.messages }), fetcher);
        const gone = kstDay(dayStart(day) - KEEP_DAYS * DAY);   // 2년 지난 날
        await remove(token, pathOf(gone), fetcher);
        await room.fetch('https://chat/archive/state', { method: 'POST', body: JSON.stringify({ last: day }) });
        done.push(day + ':' + r.messages.length);
    }
    // 탈퇴한 회원의 메시지를 보관본에서 지운다: 줄(arch:erase { us, next })의 날부터 하루치씩 받아 걸러 다시 올린다
    let erased = 0;
    const q = st.erase;
    const last = done.length ? done[done.length - 1].slice(0, 10) : st.last;
    if (q && q.us && q.us.length && last) {
        token = token || await dropboxToken(env, fetcher);
        let d = q.next || st.first || last;
        for (let i = 0; i < ERASE_PER_RUN && d <= last; i++, d = kstDay(dayStart(d) + DAY)) {
            const f = await download(token, pathOf(d), fetcher);
            if (!f || !Array.isArray(f.messages)) continue;
            const keep = f.messages.filter(m => !q.us.includes(m.u));
            if (keep.length === f.messages.length) continue;
            erased += f.messages.length - keep.length;
            if (keep.length) await upload(token, pathOf(d), JSON.stringify(Object.assign(f, { messages: keep })), fetcher);
            else await remove(token, pathOf(d), fetcher);
        }
        await room.fetch('https://chat/archive/state', { method: 'POST', body: JSON.stringify({ erase: d > last ? null : Object.assign(q, { next: d }) }) });
    }
    return { done, erased };
}
