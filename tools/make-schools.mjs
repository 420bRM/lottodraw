#!/usr/bin/env node
// 판매점 지도 검색창의 학교 찾기(2026-12-11 사장님 — "지도에서 학교가 검색이 안돼. 학교 검색을 하게 하면 좋겠고") 목록을 만든다 → store-map-schools.json
//
// 원자료: OpenStreetMap(© OpenStreetMap 기여자, ODbL 1.0) — 한국 안의 학교(amenity=school · university · college). 역 목록(make-stations.mjs)과 같은 출처 · 같은 라이선스(출처 표시는 지도 "시도별 · 안내" 칸).
// 학교마다 이름 · 위치 · 종류(1 초 · 2 중 · 3 고 · 4 대학 · 0 그 밖 — 이름 끝말로) · 지역(가장 가까운 읍·면·동 — store-map-places.json 의 g 번호) · 영어 이름만 남긴다.
// 같은 이름이 1.5km 안에 여럿이면(건물 · 운동장이 따로 찍힌 것) 하나로. 학원 · 유치원 · 어린이집 · 교습소처럼 학교가 아닌 이름, 대학 안 건물(“○○대학교 공과대학”)은 뺀다.
// 학교가 생기거나 바뀌었을 때만 다시 돌린다(매주 X):
//   node tools/make-schools.mjs                 (Overpass API 에서 받는다 — 이 환경에서는 막혀 있어 일회용 GitHub 워크플로로 받았다)
//   node tools/make-schools.mjs --save DIR      (받은 원자료를 DIR/schools.json 으로도 남긴다)
//   node tools/make-schools.mjs schools.json    (받아 둔 원자료로)
import fs from 'fs';

const BBOX = '33.0,124.5,38.65,131.0';   // 남한을 덮는 네모(북한 · 일본 쪽은 가장 가까운 읍·면·동이 멀면 뺀다)
const Q = '[out:json][timeout:300];nwr["amenity"~"^(school|university|college)$"]["name"](' + BBOX + ');out center tags;';
const MIRRORS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
async function fetchOverpass(query) {
    for (let round = 0; round < 3; round++) {
        for (const url of MIRRORS) {
            try {
                const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'lottodraw.kr school list (one-off build)' }, body: 'data=' + encodeURIComponent(query), signal: AbortSignal.timeout(320000) });
                if (r.ok) return await r.json();
                console.log(url, r.status);
            } catch (e) { console.log(url, e.message); }
        }
        await new Promise(r => setTimeout(r, 20000));
    }
    throw new Error('Overpass 를 받지 못했습니다');
}
// 원자료는 필요한 태그만 남긴다
const KEEP = ['name', 'name:ko', 'name:en', 'amenity', 'disused', 'abandoned'];
const trim = j => ({ elements: (j.elements || []).map(e => {
    const t = e.tags || {}, lat = e.lat != null ? e.lat : e.center && e.center.lat, lon = e.lon != null ? e.lon : e.center && e.center.lon;
    const tags = {};
    for (const k of KEEP) if (t[k]) tags[k] = t[k];
    return lat == null ? null : { lat, lon, tags };
}).filter(Boolean) });

const args = process.argv.slice(2), saveAt = args.indexOf('--save'), saveDir = saveAt >= 0 ? args.splice(saveAt, 2)[1] : null;
const raw = args[0] ? trim(JSON.parse(fs.readFileSync(args[0], 'utf8'))) : trim(await fetchOverpass(Q));
if (saveDir) {
    fs.mkdirSync(saveDir, { recursive: true });
    fs.writeFileSync(saveDir + '/schools.json', JSON.stringify(raw));
}

// 지역: 가장 가까운 읍·면·동(make-stations.mjs 와 같은 규칙) → places 의 g 번호
const P = JSON.parse(fs.readFileSync(new URL('../store-map-places.json', import.meta.url), 'utf8'));
function regionOf(lng, lat) {
    let best = null, bd = Infinity;
    const k = Math.cos(lat * Math.PI / 180);
    for (const d of P.d) { const dx = (d[2] - lng) * k, dy = d[3] - lat, v = dx * dx + dy * dy; if (v < bd) { bd = v; best = d; } }
    if (Math.sqrt(bd) * 111 > 12) return -1;   // 남한 밖(북한 · 일본)
    return best[0];
}
// 종류: 이름 끝말로
const kindOf = n => (/초등학교$/.test(n) ? 1 : /중학교$/.test(n) ? 2 : /고등학교$/.test(n) ? 3 : /(대학교|대학|대학원)$/.test(n) ? 4 : 0);
const NOT_SCHOOL = /(학원|교습소|유치원|어린이집|공부방|교회|성당|운전|어학원|아카데미|센터|평생교육원|문화원|연수원|도서관|기숙사|체육관|운동장|강당|식당|후문|정문|주차장)$/;
const out = [], dropped = new Map();
const drop = why => dropped.set(why, (dropped.get(why) || 0) + 1);
for (const e of raw.elements) {
    const t = e.tags;
    if (t.disused || t.abandoned) { drop('폐교 표시'); continue; }
    let name = String(t['name:ko'] || t.name || '').replace(/\s+/g, ' ').trim();
    if (!/[가-힣]/.test(name)) { drop('한글 이름 없음'); continue; }
    name = name.replace(/\s*\((폐교|구|옛)[^)]*\)$/, '').trim();
    if (/폐교/.test(name)) { drop('폐교'); continue; }
    if (NOT_SCHOOL.test(name)) { drop('학교 아님'); continue; }
    if (!/(학교|대학|대학원|캠퍼스|분교장?|분교)$/.test(name.replace(/\s*\([^)]*\)$/, ''))) { drop('끝말이 학교 아님'); continue; }
    if (/(대학교|대학)\s+\S+/.test(name) && !/캠퍼스$|분교$/.test(name)) { drop('대학 안 건물'); continue; }   // "서울대학교 공과대학"
    const g = regionOf(e.lon, e.lat);
    if (g < 0) { drop('남한 밖'); continue; }
    out.push({ name, en: String(t['name:en'] || '').trim(), lat: e.lat, lng: e.lon, g, kind: kindOf(name.replace(/\s*\([^)]*\)$/, '')) });
}
// 같은 이름 1.5km 안 → 하나로(무게중심)
const km = (a, b) => Math.hypot((a.lng - b.lng) * 88.2, (a.lat - b.lat) * 111);
const merged = [];
for (const p of out) {
    const m = merged.find(o => o.name === p.name && km(o, p) < 1.5);
    if (m) { m.n++; m.lat += (p.lat - m.lat) / m.n; m.lng += (p.lng - m.lng) / m.n; if (!m.en && p.en) m.en = p.en; }
    else merged.push(Object.assign({ n: 1 }, p));
}
merged.forEach(p => { p.g = regionOf(p.lng, p.lat); });
merged.sort((a, b) => a.g - b.g || a.name.localeCompare(b.name, 'ko'));
const r5 = v => Math.round(v * 1e5) / 1e5;
// s: [이름, 경도, 위도, 종류, 지역(places g 번호), 영어 이름?]
const rows = merged.map(p => { const r = [p.name, r5(p.lng), r5(p.lat), p.kind, p.g]; if (p.en) r.push(p.en); return r; });
const kinds = [0, 0, 0, 0, 0];
merged.forEach(p => kinds[p.kind]++);
fs.writeFileSync(new URL('../store-map-schools.json', import.meta.url), JSON.stringify({
    note: '판매점 지도 검색창의 학교 찾기 — OpenStreetMap(© OpenStreetMap 기여자, ODbL 1.0)에서 뽑음. s: [이름, 경도, 위도, 종류(1 초 · 2 중 · 3 고 · 4 대학 · 0 그 밖), 지역(store-map-places.json 의 g 번호), 영어 이름?]. tools/make-schools.mjs',
    ver: new Date().toISOString().slice(0, 10), s: rows }));
console.log('학교', merged.length, '곳 — 초', kinds[1], '· 중', kinds[2], '· 고', kinds[3], '· 대학', kinds[4], '· 그 밖', kinds[0]);
console.log('뺀 것:', [...dropped.entries()].map(([k, v]) => k + ' ' + v).join(', '));
