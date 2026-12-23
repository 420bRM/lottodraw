/* 로땅 전투(시험판, 2026-12-22 사장님) — 로땅 2D 지도 위에서 바로 하는 자동 전투.
 * js/store-map.js 가 고른 블록 둘레의 블록 · 판매점 · 주인을 넘겨 주면, 지도 위에 캔버스 한 장을 얹어 병사를 그린다(다른 쪽으로 가지 않는다).
 *   - 병사: 블록 주인이 그 블록에서 다녀온 판매점 수만큼 — 1곳 전사 3 · 2곳 +궁수 1 · 3곳 전사 4 · 궁수 1 · 마법사 1 · 4곳부터 1곳마다 1명(최대 10)
 *   - 상성: 전사 > 궁수 > 마법사 > 전사(이기는 쪽 1.5배). 마법사는 범위 공격
 *   - 자원: 일반 판매점 = 식량(지원군) · 2등 판매점 = 철(강화) · 1등 판매점 = 마나(유성)
 *   - 주인 없는 블록(회색지대)에는 몬스터(멧돼지 · 도깨비)가 산다. 블록을 지키고, 잡으면 자원을 준다. 가끔 새로 나온다
 *   - 시간 제한 없음. 다른 참여자를 모두 없애면 끝(혼자뿐이면 몬스터를 모두 잡으면 끝)
 *   - 결과는 실제 블록 주인 · 포인트를 바꾸지 않는다. 계산은 이 기기에서만(서버 없음)
 * 좌표: 칸 크기를 1 로 한 육각 평면(js/hexgrid.js 와 같은 축, 1 = 0.6km). 화면 좌표는 매 그림마다 map.project 세 점으로 맞춘다.
 */
(function () {
    'use strict';
    const UT = [   // 0 전사 · 1 궁수 · 2 마법사 · 3 멧돼지 · 4 도깨비
        { ko: '전사', en: 'Warrior', ico: '🗡️', hp: 110, dmg: 11, rng: 0.45, spd: 0.95, cd: 0.8 },
        { ko: '궁수', en: 'Archer', ico: '🏹', hp: 65, dmg: 9, rng: 2.6, spd: 0.85, cd: 1 },
        { ko: '마법사', en: 'Mage', ico: '🧙', hp: 55, dmg: 10, rng: 2, spd: 0.75, cd: 1.7, aoe: 0.75 },
        { ko: '멧돼지', en: 'Boar', ico: '🐗', hp: 90, dmg: 8, rng: 0.45, spd: 0.9, cd: 1 },
        { ko: '도깨비', en: 'Dokkaebi', ico: '👹', hp: 300, dmg: 16, rng: 0.55, spd: 0.6, cd: 1.4 },
        null, null,   // 5 · 6 비움(예전 몬스터 자리)
        { ko: '성', en: 'Castle', hp: 800, rng: 2.6, cd: 1.2 },           // 7 — 둘레 6블록 중 4개 이상이 내 블록
        { ko: '망루', en: 'Watchtower', hp: 300, rng: 2.3, cd: 1.1 },     // 8 — 서로 맞닿은 내 블록 셋이 만나는 꼭짓점
        { ko: '큰 성', en: 'Great castle', hp: 1400, rng: 2.8, cd: 1 },   // 9 — 둘레 6블록이 모두 내 블록(벌집)
        { ko: '이무기', en: 'Imugi', hp: 900, dmg: 18, rng: 0.75, spd: 0.8, cd: 1.2, aoe: 0.7 },   // 10 — 블록 12개 지렁이(칭호 '이무기')에서 한 마리
    ];
    const BEAT = [1, 2, 0], COUNTER = [2, 0, 1];
    const STRAT = {
        rush: { ko: '돌격', en: 'Charge', aggro: 7 },
        grow: { ko: '확장', en: 'Expand', aggro: 3.5 },
        hold: { ko: '수비', en: 'Defend', aggro: 4.5 },
    };
    const STORE_COL = ['#7d8799', '#3b6fd8', '#f07a1a'];
    const MON_COL = '#6b4f3a';
    const DMG = 0.12, HOME = 0.85, CASTLE_IN = 0.7, UNDER_CAP = 1.25, RATE = { food: 0.22, iron: 0.1, mana: 0.07 }, FOOD_COST = 30, MANA_COST = 70, DT = 0.05, CELL = 2;
    const S3 = Math.sqrt(3);
    const mul = a => () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
    const hd = (a, b) => (Math.abs(a.q - b.q) + Math.abs(a.r - b.r) + Math.abs(a.q + a.r - b.q - b.r)) / 2;
    const clock = t => { t = Math.max(0, Math.floor(t)); return Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0'); };

    let B = null;   // 지금 전투(하나만)

    // ───── 판 만들기 ─────
    function setup(o) {
        const R = mul(o.seed);
        const blocks = o.cells.map(c => { const [q, r] = c.k.split(',').map(Number); return { k: c.k, q, r, x: S3 * (q + r / 2), y: 1.5 * r, st: c.stores, owner: -1, n: c.own ? c.own.n : 0, prog: 0, cap: -1, oid: c.own ? c.own.id : null }; });
        // 팀: 나 + 블록이 많은 다른 참여자 5명까지. 나머지 참여자의 블록은 이번 판에서 회색지대
        const cnt = new Map();
        o.cells.forEach(c => { if (c.own) { const v = cnt.get(c.own.id) || { id: c.own.id, nick: c.own.nick, col: c.own.col, me: c.own.me, b: 0 }; v.b++; cnt.set(c.own.id, v); } });
        const list = [...cnt.values()].sort((a, b) => (b.me ? 1e9 : 0) + b.b - (a.me ? 1e9 : 0) - a.b).slice(0, 6);
        const strats = Object.keys(STRAT);
        const teams = list.map((p, i) => ({ i, id: p.id, name: p.me ? o.T('나', 'Me') : p.nick, col: p.col, me: !!p.me, mon: false, food: 0, iron: 0, mana: 0, lv: 0,
            strat: p.me ? o.strat : strats[Math.floor(R() * 3)], alive: true, out: 0, kills: 0 }));
        const mon = { i: teams.length, id: 'mon', name: o.T('몬스터', 'Monsters'), col: MON_COL, mon: true, alive: true, food: 0, iron: 0, mana: 0, lv: 0, strat: 'hold' };
        teams.push(mon);
        const byId = new Map(teams.map(t => [t.id, t.i]));
        blocks.forEach(b => { b.owner = b.oid && byId.has(b.oid) ? byId.get(b.oid) : -1; if (b.owner < 0) b.n = 0; });
        B = Object.assign(B || {}, { R, blocks, teams, mon: mon.i, units: [], fx: [], met: [], shots: [], t: 0, run: false, over: false, acc: 0, capT: 0, incT: 0, monT: 0, quietT: 0, uid: 0, me: teams.findIndex(t => t.me), log: '' });
        blocks.forEach((b, bi) => {
            if (b.owner < 0) {   // 회색지대: 몬스터 — 1등 판매점이 있으면 도깨비가 지키기도 한다
                // 회색지대는 빈 땅(중립 몬스터는 12-22 사장님 결정으로 뺌) — 먼저 가서 차지하면 된다
                return;
            }
            const n = Math.max(1, b.n);
            const ks = n === 1 ? [0, 0, 0] : n === 2 ? [0, 0, 0, 1] : [0, 0, 0, 0, 1, 2];
            const ex = [1, 0, 2, 0];
            for (let i = 3; i < Math.min(n, 7); i++) ks.push(ex[(i - 3) % 4]);
            ks.slice(0, 10).forEach(k => spawn(b.owner, k, bi));
        });
        build();
        B.solo = teams.filter(t => !t.mon).length <= 1;
    }
    // ── 블록 모양으로 짓는 것(12-22 사장님 — "블록이 모여 있는 모양에 따라 성"): 판을 만들 때 한 번
    //   큰 성 = 둘레 6블록이 모두 내 것(로땅 칭호 '벌집'과 같은 모양) · 성 = 둘레 6블록 중 4개 이상 · 망루 = 서로 맞닿은 내 블록 셋이 만나는 꼭짓점.
    //   성끼리는 붙지 않게, 망루는 성 · 다른 망루가 쓴 블록과 겹치지 않게 고른다. 성이 서 있는 블록은 빼앗을 수 없다(성 안 병사는 피해 30% 덜).
    const NB = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];
    function build() {
        const at = new Map(B.blocks.map((b, i) => [b.q + ',' + b.r, i])), used = new Set();
        B.at = at; B.roads = [];
        // 도넛(칭호 '도넛' — 둘레 6블록은 내 것, 가운데는 아님): 포위 — 가운데가 회색지대면 내 블록이 되고, 남의 블록이면 그 안 적 병사는 체력 70%로 시작
        B.blocks.forEach(c => {
            const ring = NB.map(([a, d]) => at.get((c.q + a) + ',' + (c.r + d)));
            if (ring.some(j => j == null)) return;
            const o = B.blocks[ring[0]].owner;
            if (o < 0 || c.owner === o || !ring.every(j => B.blocks[j].owner === o)) return;
            c.siege = o;
            if (c.owner < 0) c.owner = o;
            else B.units.forEach(u => { if (u.tm === c.owner && (u.x - c.x) ** 2 + (u.y - c.y) ** 2 < 1) u.hp *= 0.7; });
        });
        const own = (b, dq, dr) => { const j = at.get((b.q + dq) + ',' + (b.r + dr)); return j != null && B.blocks[j].owner === b.owner ? j : -1; };
        const cand = B.blocks.map((b, i) => ({ i, n: b.owner < 0 ? 0 : NB.filter(([a, c]) => own(b, a, c) >= 0).length })).filter(c => c.n >= 4).sort((a, b) => b.n - a.n);
        for (const c of cand) {
            const b = B.blocks[c.i];
            if (NB.some(([a, d]) => { const j = at.get((b.q + a) + ',' + (b.r + d)); return j != null && B.blocks[j].castle; })) continue;
            b.castle = addStruct(b.owner, c.n === 6 ? 9 : 7, b.x, b.y, c.i);
            used.add(c.i);
        }
        // 꼭짓점: 칸마다 여섯 꼭짓점을 모아, 같은 주인 블록 셋이 만나는 곳
        const vx = new Map();
        B.blocks.forEach((b, i) => { if (b.owner < 0) return; for (let k = 0; k < 6; k++) { const a = (30 + 60 * k) * Math.PI / 180, x = b.x + Math.cos(a), y = b.y + Math.sin(a), key = Math.round(x * 100) + ':' + Math.round(y * 100); let v = vx.get(key); if (!v) vx.set(key, v = { x, y, bl: [] }); v.bl.push(i); } });
        for (const v of vx.values()) {
            if (v.bl.length !== 3 || v.bl.some(i => used.has(i))) continue;
            const o = B.blocks[v.bl[0]].owner;
            if (!v.bl.every(i => B.blocks[i].owner === o)) continue;
            addStruct(o, 8, v.x, v.y, v.bl[0]);
            v.bl.forEach(i => used.add(i));
        }
        // 팀마다 블록 묶음 · 지렁이 · 한 줄
        B.teams.forEach(T => {
            if (T.mon) return;
            const mine = B.blocks.map((b, i) => (b.owner === T.i ? i : -1)).filter(i => i >= 0), set = new Set(mine);
            const nbr = i => NB.map(([a, d]) => at.get((B.blocks[i].q + a) + ',' + (B.blocks[i].r + d))).filter(j => j != null && set.has(j));
            const comps = [], seen = new Set();
            for (const i of mine) { if (seen.has(i)) continue; const st = [i], c = []; seen.add(i); while (st.length) { const x = st.pop(); c.push(x); for (const y of nbr(x)) if (!seen.has(y)) { seen.add(y); st.push(y); } } comps.push(c); }
            // 지렁이(칭호 꼬마지렁이 4 · 왕지렁이 7 · 이무기 12 — 블록마다 앞뒤 블록하고만 맞닿게 이어짐): 가장 긴 것 하나가 길이 된다
            let worm = null;
            for (const L of [12, 7, 4]) { for (const c of comps) { if (c.length < L) continue; const pth = inducedPath(new Set(c), nbr, L); if (pth) { worm = pth; break; } } if (worm) break; }
            if (worm) {
                const n = worm.length, f = n >= 12 ? 1.6 : n >= 7 ? 1.5 : 1.3;
                B.roads.push({ tm: T.i, path: worm, f, kind: 'worm', name: n >= 12 ? '이무기' : n >= 7 ? '왕지렁이' : '꼬마지렁이' });
                if (n >= 7) T.wormSpawn = worm;   // 왕지렁이부터: 지원군 절반이 길 위에서 나온다
                if (n >= 12) { const b = B.blocks[worm[0]], c = B.blocks[worm[1]], dx = b.x - c.x, dy = b.y - c.y, dl = Math.hypot(dx, dy) || 1, trail = []; for (let i = 1; i <= 16; i++) trail.push([b.x - dx / dl * i * 0.09, b.y - dy / dl * i * 0.09 + Math.sin(i * 0.9) * 0.06]); B.units.push({ id: B.uid++, tm: T.i, k: 10, x: b.x, y: b.y, hp: UT[10].hp, max: UT[10].hp, cd: 0, tg: null, rt: 0, goal: -1, home: worm[0], ox: 0, oy: 0, trail }); }   // 몸통이 처음부터 보이게 꼬리 자리를 미리 깐다
            }
            // 한 줄(칭호 일자 진격 5 · 고속도로 8): 세 축 중 가장 긴 줄
            let line = null;
            for (const i of mine) for (const [dq, dr] of NB.slice(0, 3)) {
                const b = B.blocks[i]; if (set.has(at.get((b.q - dq) + ',' + (b.r - dr)))) continue;
                const l = [i]; let j; while ((j = at.get((b.q + dq * l.length) + ',' + (b.r + dr * l.length))) != null && set.has(j)) l.push(j);
                if (l.length >= 5 && (!line || l.length > line.length)) line = l;
            }
            if (line) B.roads.push({ tm: T.i, path: line, f: line.length >= 8 ? 1.6 : 1.3, kind: 'line', name: line.length >= 8 ? '고속도로' : '일자 진격' });
            // 섬나라(묶음 5개 이상): 성 · 망루가 없는 묶음마다 망루 하나
            if (comps.length >= 5) for (const c of comps) { if (c.some(i => used.has(i) || B.blocks[i].castle)) continue; const b = B.blocks[c[0]]; addStruct(T.i, 8, b.x, b.y - 0.35, c[0]); c.forEach(i => used.add(i)); }
        });
        B.blocks.forEach(b => { b.road = {}; });
        for (const r of B.roads) for (const i of r.path) B.blocks[i].road[r.tm] = Math.max(B.blocks[i].road[r.tm] || 1, r.f);
    }
    // 유도 경로(칭호와 같은 셈 — worker/src/titles.js inducedPath): 길이 L 을 찾으면 그 칸 차례를, 못 찾으면 null(계산량 상한)
    function inducedPath(set, nbr, L, budget = 20000) {
        let steps = 0; const path = [], inP = new Set();
        const dfs = () => {
            if (path.length >= L) return true;
            if (++steps > budget) return false;
            const last = path[path.length - 1];
            for (const x of nbr(last)) { if (inP.has(x) || nbr(x).some(y => y !== last && inP.has(y))) continue; path.push(x); inP.add(x); if (dfs()) return true; path.pop(); inP.delete(x); }
            return false;
        };
        for (const s0 of set) { path.length = 0; inP.clear(); path.push(s0); inP.add(s0); if (dfs()) return path.slice(); if (steps > budget) break; }
        return null;
    }
    function addStruct(tm, k, x, y, bi) {
        const u = UT[k], S = { id: B.uid++, tm, k, st: k === 8 ? 'tower' : k === 9 ? 'big' : 'castle', x, y, hp: u.hp, max: u.hp, cd: B.R() * u.cd, home: bi, sp: 0 };
        B.units.push(S);
        return S;
    }
    function spawn(tm, k, bi) {
        const b = B.blocks[bi], T = B.teams[tm], a = B.R() * 6.283, d = B.R() * 0.55, u = UT[k], m = 1 + 0.1 * T.lv;
        B.units.push({ id: B.uid++, tm, k, x: b.x + Math.cos(a) * d, y: b.y + Math.sin(a) * d, hp: u.hp * m, max: u.hp * m, cd: B.R() * u.cd, tg: null, rt: 0, goal: -1, home: bi, ox: (B.R() - 0.5) * 0.7, oy: (B.R() - 0.5) * 0.7, el: k === 2 ? (B.R() < 0.5 ? 'fire' : 'bolt') : null });   // 마법사는 반씩 번개 · 불꽃
    }

    // ───── 계산 ─────
    const grid = new Map();
    const key = (x, y) => (Math.floor(x / CELL) + 512) * 2048 + Math.floor(y / CELL) + 512;
    function buildGrid() { grid.clear(); for (const u of B.units) { const k = key(u.x, u.y); let c = grid.get(k); if (!c) grid.set(k, c = []); c.push(u); } }
    function near(x, y, r, fn) {
        const g = Math.ceil(r / CELL), gx = Math.floor(x / CELL) + 512, gy = Math.floor(y / CELL) + 512;
        for (let i = gx - g; i <= gx + g; i++) for (let j = gy - g; j <= gy + g; j++) { const c = grid.get(i * 2048 + j); if (c) for (const u of c) fn(u); }
    }
    function findEnemy(u, r, hx, hy, leash) {
        let best = null, bd = r * r;
        near(u.x, u.y, r, v => {
            if (v.tm === u.tm || v.hp <= 0) return;
            if (leash && (v.x - hx) ** 2 + (v.y - hy) ** 2 > leash * leash) return;
            const d = (v.x - u.x) ** 2 + (v.y - u.y) ** 2; if (d < bd) { bd = d; best = v; }
        });
        return best;
    }
    function pickGoal(u) {
        const T = B.teams[u.tm], st = T.strat, enemyBlocks = B.blocks.some(c => c.owner >= 0 && c.owner !== u.tm);
        let best = -1, bv = 1e9;
        B.blocks.forEach((b, i) => {
            if (b.owner === u.tm) return;
            if (st === 'rush' && b.owner < 0 && enemyBlocks) return;
            const v = Math.hypot(b.x - u.x, b.y - u.y) - (st === 'grow' ? 0.6 * b.st.length : 0) + B.R() * 0.8;
            if (v < bv) { bv = v; best = i; }
        });
        return best;
    }
    function moveTo(u, x, y, dt) { const dx = x - u.x, dy = y - u.y, d = Math.hypot(dx, dy); if (d < 0.05) return; const rb = blockAt(u.x, u.y), rf = rb && rb.owner === u.tm && rb.road[u.tm] || 1; const s = Math.min(d, UT[u.k].spd * dt * rf);   // 내 길(지렁이 · 한 줄) 위에서는 빨라진다
        if (u.trail) { const h = u.trail[0]; if (!h || Math.hypot(h[0] - u.x, h[1] - u.y) > 0.09) { u.trail.unshift([u.x, u.y]); if (u.trail.length > 16) u.trail.pop(); } } u.x += dx / d * s; u.y += dy / d * s; u.walk = (u.walk || 0) + s * (u.run ? 10 : 14); u.mv = 0.15; if (Math.abs(dx) > 0.02) u.face = dx > 0 ? 1 : -1; }
    function hit(u, v, base) {
        const T = B.teams[u.tm];
        // 균형 보정(12-22, 백테스트로 세기를 고름): 자기 블록 안에서 맞으면 15% 덜, 서 있는 성 블록 안의 병사는 30% 더 덜, 약한 팀은 공격력 최대 1.25배(T.um, income 에서 1초마다)
        let m = T.um || 1;
        const bb = blockAt(v.x, v.y);
        if (bb && bb.owner === v.tm) m *= HOME;
        if (bb && bb.castle && bb.castle.hp > 0 && bb.castle.tm === v.tm && !v.st) m *= CASTLE_IN;
        v.hp -= base * DMG * (u.k < 3 && BEAT[u.k] === v.k ? 1.5 : 1) * (1 + 0.12 * T.lv) * m;
        if (v.st && v.hp <= 0 && !v.dead) { B.fx.push({ t: 'ruin', x: v.x, y: v.y, r: 0.6, c: '#6b7280', l: 0.8, L: 0.8 }); if (v.tm === B.me || u.tm === B.me) say(B.T((v.tm === B.me ? '내 ' : B.teams[v.tm].name + '의 ') + UT[v.k].ko + '이(가) 무너졌습니다', (v.tm === B.me ? 'Your ' : B.teams[v.tm].name + '\'s ') + UT[v.k].en.toLowerCase() + ' fell')); }
        if (!T.mon && !B.teams[v.tm].mon) B.quietT = 0;
        if (v.hp <= 0 && !v.dead) { v.dead = 1; killed(u.tm, v); }
    }
    function blockAt(x, y) {   // 그 자리의 블록(칸 반올림)
        const fr = y / 1.5, fq = x / S3 - fr / 2, fs = -fq - fr;
        let q = Math.round(fq), r = Math.round(fr); const sR = Math.round(fs), dq = Math.abs(q - fq), dr = Math.abs(r - fr), ds = Math.abs(sR - fs);
        if (dq > dr && dq > ds) q = -r - sR; else if (dr > ds) r = -q - sR;
        const j = B.at && B.at.get(q + ',' + r); return j == null ? null : B.blocks[j];
    }
    function killed(by, v) {
        const T = B.teams[by];
        if (T.mon || !B.teams[v.tm].mon) return;
        if (v.k === 3) T.food += 12; else { T.mana += 25; T.iron += 20; if (by === B.me) say(B.T('도깨비를 잡았습니다 — 마나 +25 · 철 +20', 'Dokkaebi down — mana +25 · iron +20')); }
    }
    function step() {
        const dt = DT, mon = B.mon;
        B.t += dt; B.quietT += dt;
        buildGrid();
        for (const u of B.units) {
            if (u.hp <= 0) continue;
            const ut = UT[u.k], T = B.teams[u.tm];
            u.cd -= dt; u.rt -= dt; if (u.atk > 0) u.atk -= dt; if (u.mv > 0) u.mv -= dt; u.run = false; u.aim = 0;
            if (u.st) {   // 성 · 망루: 움직이지 않고 성벽 위 궁수가 쏜다(성은 두 발). 큰 성은 15초마다 전사 한 명
                if (u.cd <= 0) { const v = findEnemy(u, ut.rng); if (v) { u.cd = ut.cd; u.atk = 0.35; u.face = v.x >= u.x ? 1 : -1; u.aim = Math.atan2(-(v.y - u.y), Math.abs(v.x - u.x) + 1e-6); u.lastAim = u.aim; const d = Math.hypot(v.x - u.x, v.y - u.y); for (let i = 0; i < (u.st === 'tower' ? 1 : 2); i++) B.shots.push({ k: 1, src: u, tm: u.tm, x0: u.x + (i ? 0.3 : -0.3) * (u.st === 'tower' ? 0 : 1), y0: u.y + 0.5, tg: v, tx: v.x, ty: v.y, p: 0, dur: d / 6 + 0.05 + i * 0.08 }); } }
                if (u.st === 'big') { u.sp += dt; if (u.sp >= 15) { u.sp = 0; spawn(u.tm, 0, u.home); } }
                continue;
            }
            if (u.tm === mon) {   // 몬스터: 제 블록 둘레만 지킨다
                const h = B.blocks[u.home];
                if (!u.tg || u.tg.hp <= 0 || u.rt <= 0) { u.tg = findEnemy(u, 1.8, h.x, h.y, 2.2); u.rt = 0.4 + B.R() * 0.2; }
            } else if (!u.tg || u.tg.hp <= 0 || u.rt <= 0) { u.tg = findEnemy(u, STRAT[T.strat].aggro); u.rt = 0.35 + B.R() * 0.2; }
            const v = u.tg;
            if (v) {
                const d = Math.hypot(v.x - u.x, v.y - u.y);
                if (d <= ut.rng) {
                    if (u.cd <= 0) {
                        u.cd = ut.cd;
                        u.atk = 0.35; u.face = v.x >= u.x ? 1 : -1;
                        if (u.k === 10) { near(v.x, v.y, ut.aoe, w => { if (w.tm !== u.tm && w.hp > 0 && (w.x - v.x) ** 2 + (w.y - v.y) ** 2 <= ut.aoe ** 2) hit(u, w, ut.dmg); }); B.fx.push({ t: 'boom', x: v.x, y: v.y, r: ut.aoe, c: B.teams[u.tm].col, l: 0.3, L: 0.3 }); }   // 이무기: 몸으로 휩쓴다
                        else if (u.k === 0) hit(u, v, ut.dmg);   // 전사: 칼을 내리치는 순간
                        else B.shots.push({ k: u.k, src: u, tm: u.tm, x0: u.x, y0: u.y - 0.25, tg: v, tx: v.x, ty: v.y, p: 0, el: u.el, dur: u.k === 1 ? d / 6 + 0.05 : u.el === 'fire' ? d / 4 + 0.08 : 0.18 });   // 궁수 화살 · 불꽃 마법사 불덩이는 날아가 닿을 때, 번개 마법사는 0.18초 모았다가 표적 위 하늘에서 내리친다
                    }
                } else {
                    // 전사는 두 블록(칸 사이 √3 × 2) 안의 적에게는 달려든다
                    u.run = u.k === 0 && d < 2 * Math.sqrt(3);
                    moveTo(u, v.x, v.y, dt * (u.run ? 1.8 : 1));
                }
                u.aim = Math.atan2(-(v.y - u.y), Math.abs(v.x - u.x) + 1e-6);   // 겨누는 각(화면은 북쪽이 위)
            } else if (u.tm === mon || T.strat === 'hold') {
                let h = B.blocks[u.home];
                if (u.tm !== mon && h.owner !== u.tm) { u.home = Math.max(0, B.blocks.findIndex(c => c.owner === u.tm)); h = B.blocks[u.home]; }
                moveTo(u, h.x + u.ox, h.y + u.oy, dt);
            } else {
                if (u.goal < 0 || B.blocks[u.goal].owner === u.tm || B.R() < 0.004) u.goal = pickGoal(u);
                if (u.goal >= 0) { const b = B.blocks[u.goal]; moveTo(u, b.x + u.ox * 0.6, b.y + u.oy * 0.6, dt); }
            }
            let px = 0, py = 0;
            near(u.x, u.y, 0.3, w => { if (w === u || w.tm !== u.tm) return; const dx = u.x - w.x, dy = u.y - w.y, d2 = dx * dx + dy * dy; if (d2 < 0.07 && d2 > 1e-6) { const d = Math.sqrt(d2); px += dx / d * (0.27 - d); py += dy / d * (0.27 - d); } });
            u.x += px * 0.5; u.y += py * 0.5;
        }
        for (const m of B.met) {
            m.l -= dt;
            if (m.l <= 0 && !m.done) {
                m.done = 1;
                const T = B.teams[m.tm], src = { tm: m.tm, k: 9 };
                near(m.x, m.y, 1.2, w => { if (w.tm !== m.tm && w.hp > 0 && (w.x - m.x) ** 2 + (w.y - m.y) ** 2 <= 1.44) hit(src, w, 30 / DMG); });
                B.fx.push({ t: 'meteor', x: m.x, y: m.y, r: 1.2, c: T.col, l: 0.6, L: 0.6 });
            }
        }
        B.met = B.met.filter(m => !m.done);
        // 날아가는 화살 · 모으는 천둥: 표적을 따라가 닿으면(천둥은 0.18초 뒤) 맞는다(표적이 먼저 쓰러지면 그 자리에)
        for (const sh of B.shots) {
            if (sh.tg.hp > 0) { sh.tx = sh.tg.x; sh.ty = sh.tg.y; }
            sh.p += dt / sh.dur;
            if (sh.p >= 1 && !sh.done) {
                sh.done = 1;
                const ut = UT[sh.k];
                if (sh.k === 2) { near(sh.tx, sh.ty, ut.aoe, w => { if (w.tm !== sh.tm && w.hp > 0 && (w.x - sh.tx) ** 2 + (w.y - sh.ty) ** 2 <= ut.aoe ** 2) hit(sh.src, w, ut.dmg); }); B.fx.push(sh.el === 'fire' ? { t: 'flame', x: sh.tx, y: sh.ty, r: ut.aoe, c: '#f07a1a', l: 0.55, L: 0.55, seed: Math.random() * 1e4 | 0 } : { t: 'bolt', x: sh.tx, y: sh.ty, r: ut.aoe, c: '#7fd3ff', l: 0.3, L: 0.3, seed: Math.random() * 1e4 | 0 }); }
                else if (sh.tg.hp > 0) hit(sh.src, sh.tg, ut.dmg);
            }
        }
        B.shots = B.shots.filter(sh => !sh.done);
        B.units = B.units.filter(u => u.hp > 0);
        for (const f of B.fx) f.l -= dt;
        B.fx = B.fx.filter(f => f.l > 0);
        B.capT += dt; if (B.capT >= 0.25) { B.capT = 0; capture(); }
        B.incT += dt; if (B.incT >= 1) { B.incT = 0; income(); }
        if (B.quietT > 30 && !B.solo) {   // 싸움이 멎으면 모두 돌격(끝없이 버티는 판을 막는다)
            B.quietT = -1e9;
            B.teams.forEach(T => { if (!T.mon && !T.me) T.strat = 'rush'; });
            say(B.T('전선이 조용해 모두 돌격합니다', 'The front went quiet — everyone charges'));
        }
        check();
    }
    function capture() {
        buildGrid();
        B.blocks.forEach(b => {
            const p = new Set();
            near(b.x, b.y, 0.9, u => { if ((u.x - b.x) ** 2 + (u.y - b.y) ** 2 < 0.81) p.add(u.tm); });
            if (p.size === 1) {
                const t = [...p][0];
                if (t !== b.owner && t !== B.mon) {
                    if (b.cap !== t) { b.cap = t; b.prog = 0; }
                    b.prog += 0.25;
                    if (b.prog >= 2.5) {
                        const was = b.owner; b.owner = t; b.prog = 0; b.cap = -1;
                        if (t === B.me) say(B.T('블록을 차지했습니다', 'Block taken'));
                        else if (was === B.me && B.me >= 0) say(B.T(B.teams[t].name + '님이 내 블록을 빼앗았습니다', B.teams[t].name + ' took one of your blocks'));
                    }
                    return;
                }
            }
            b.prog = Math.max(0, b.prog - 0.25); if (!b.prog) b.cap = -1;
        });
    }
    function income() {
        // 자원 체감: 블록이 많을수록 블록 하나가 내는 자원이 준다(팀 전체 자원 ∝ √블록 수 — 25블록에서 지금과 같음)
        const nb = B.teams.map(() => 0);
        for (const b of B.blocks) if (b.owner >= 0) nb[b.owner]++;
        for (const b of B.blocks) {
            if (b.owner < 0) continue;
            const T = B.teams[b.owner], fm = 5 / Math.sqrt(nb[b.owner]);
            for (const s of b.st) { if (s === 0) T.food += fm * RATE.food * (T.strat === 'hold' ? 1.3 : 1); else if (s === 1) T.iron += fm * RATE.iron; else T.mana += fm * RATE.mana; }
        }
        // 약자 보정: 가장 센 상대보다 체력 합이 적으면 공격력을 √(상대 ÷ 나)배, 최대 1.25배
        { const hp = B.teams.map(() => 0); for (const u of B.units) hp[u.tm] += u.hp; for (const T of B.teams) { if (T.mon) continue; const foe = Math.max(0, ...B.teams.filter(o => !o.mon && o !== T).map(o => hp[o.i])); T.um = hp[T.i] > 0 && foe > hp[T.i] ? Math.min(UNDER_CAP, Math.sqrt(foe / hp[T.i])) : 1; } }
        const comp = B.teams.map(() => [0, 0, 0]);
        for (const u of B.units) if (u.k < 3) comp[u.tm][u.k]++;
        for (const T of B.teams) {
            if (!T.alive || T.mon) continue;
            const own = B.blocks.map((b, i) => (b.owner === T.i ? i : -1)).filter(i => i >= 0);
            const en = [0, 0, 0];
            comp.forEach((c, i) => { if (i !== T.i) c.forEach((n, k) => { en[k] += n; }); });
            const top = en.indexOf(Math.max(...en));
            const ws = (T.wormSpawn || []).filter(i => B.blocks[i].owner === T.i);
            while (T.food >= FOOD_COST && own.length) { T.food -= FOOD_COST; spawn(T.i, B.R() < 0.6 ? COUNTER[top] : Math.floor(B.R() * 3), ws.length && B.R() < 0.5 ? ws[Math.floor(B.R() * ws.length)] : own[Math.floor(B.R() * own.length)]); }
            if (T.lv < 5 && T.iron >= 50 * (T.lv + 1)) {
                T.iron -= 50 * (T.lv + 1); T.lv++;
                for (const u of B.units) if (u.tm === T.i) { u.max *= 1.1; u.hp *= 1.1; }
                if (T.i === B.me) say(B.T('철로 강화 ' + T.lv + '단계', 'Iron upgrade, level ' + T.lv));
            }
            if (T.mana >= MANA_COST) {
                const foes = B.units.filter(u => u.tm !== T.i);
                if (foes.length) {
                    T.mana -= MANA_COST;
                    buildGrid();
                    let best = foes[0], bn = -1;
                    for (let i = 0; i < 40; i++) { const f = foes[Math.floor(B.R() * foes.length)]; let n = 0; near(f.x, f.y, 1.2, w => { if (w.tm !== T.i && (w.x - f.x) ** 2 + (w.y - f.y) ** 2 < 1.44) n++; }); if (n > bn) { bn = n; best = f; } }
                    B.met.push({ x: best.x, y: best.y, tm: T.i, l: 0.9, L: 0.9 });
                    if (T.i === B.me) say(B.T('마나로 유성 — 적 ' + bn + '명 범위', 'Meteor from mana — ' + bn + ' in range'));
                    else if (best.tm === B.me) say(B.T(T.name + '님의 유성이 떨어집니다', 'Meteor incoming from ' + T.name));
                }
            }
        }
    }
    function monsters() {   // 회색지대에 멧돼지가 새로 나온다(몬스터가 너무 많으면 쉰다)
        if (B.solo) return;
        const free = B.blocks.map((b, i) => (b.owner < 0 ? i : -1)).filter(i => i >= 0);
        const live = B.units.filter(u => u.tm === B.mon).length;
        if (!free.length || live > free.length * 1.5) return;
        const bi = free[Math.floor(B.R() * free.length)], b = B.blocks[bi];
        let busy = false; near(b.x, b.y, 1.2, () => { busy = true; });
        if (!busy) { spawn(B.mon, B.R() < 0.15 && b.st.includes(2) ? 4 : 3, bi); spawn(B.mon, 3, bi); }
    }
    function check() {
        const cnt = B.teams.map(() => 0);
        for (const u of B.units) cnt[u.tm]++;
        for (const T of B.teams) if (!T.mon && T.alive && !cnt[T.i]) {
            T.alive = false; T.out = B.t;
            for (const b of B.blocks) if (b.owner === T.i) b.owner = -1;
            banner(T.me ? B.T('내 병사가 모두 쓰러졌습니다', 'All your units fell') : B.T(T.name + ' 섬멸', T.name + ' wiped out'), '');
            if (T.me && !B.watch) { finish(cnt); return; }
        }
        const alive = B.teams.filter(T => !T.mon && T.alive);
        if (!B.solo && alive.length <= 1) finish(cnt);
    }
    function finish(cnt) {
        if (B.over) return;
        B.run = false; B.over = true;
        const me = B.me >= 0 ? B.teams[B.me] : null;
        const left = B.teams.filter(T => !T.mon && T.alive);
        const won = me && me.alive && left.length === 1;
        const title = !me ? (left[0] ? B.T(left[0].name + ' 승리', left[0].name + ' wins') : B.T('끝', 'Over')) : won ? B.T('승리', 'Victory') : me.alive ? B.T('끝', 'Over') : B.T('패배', 'Defeat');
        const sub = won ? B.T('다른 참여자를 모두 물리쳤습니다 · ' + clock(B.t), 'Every rival defeated · ' + clock(B.t))
            : me && !me.alive ? B.T(clock(B.t) + '에 섬멸되었습니다', 'Wiped out at ' + clock(B.t)) : clock(B.t);
        const rank = B.teams.filter(T => !T.mon).sort((a, b) => (b.alive ? 1e9 + cnt[b.i] : b.out) - (a.alive ? 1e9 + cnt[a.i] : a.out));
        const box = B.ui.result;
        box.querySelector('h3').textContent = title;
        box.querySelector('p').textContent = sub;
        const ol = box.querySelector('ol'); ol.textContent = '';
        rank.forEach(T => { const li = document.createElement('li'); li.textContent = T.name + ' — ' + (T.alive ? B.T('병사 ' + cnt[T.i] + '명', cnt[T.i] + ' units') : B.T(clock(T.out) + ' 섬멸', 'out at ' + clock(T.out))); ol.append(li); });
        box.querySelector('[data-lb=watch]').hidden = !(me && !me.alive && left.length > 1);
        box.hidden = false;
        drawBar();
    }
    function say(s) { B.log = s; B.logT = 4; if (B.ui) B.ui.toast.textContent = s; }
    // 가운데 큰 글(시작 · 섬멸) — 1.6초
    function banner(big, small) {
        const b = B.ui && B.ui.banner;
        if (!b) return;
        b.querySelector('b').textContent = big;
        b.querySelector('small').textContent = small || '';
        b.classList.remove('is-on'); void b.offsetWidth; b.classList.add('is-on');
    }

    // ───── 그리기(지도 위 캔버스) ─────
    const ico = (k, col) => window.LottangArt.html(k, col || '#5b6575', 20);   // 글 속 작은 사람 그림(js/lottang-art.js)
    const mulb = a => () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };   // 번개 모양을 한 번 정해 깜빡이지 않게
    const alpha = (c, a) => { const n = parseInt(c.slice(1), 16); return 'rgba(' + (n >> 16) + ',' + (n >> 8 & 255) + ',' + (n & 255) + ',' + a + ')'; };
    const HEX = [...Array(6)].map((_, i) => [Math.cos((30 + 60 * i) * Math.PI / 180), Math.sin((30 + 60 * i) * Math.PI / 180)]);
    function draw() {
        const cv = B.cv, g = B.g, map = B.map, w = cv.clientWidth, h = cv.clientHeight, dpr = window.devicePixelRatio || 1;
        if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
        g.setTransform(dpr, 0, 0, dpr, 0, 0);
        g.clearRect(0, 0, w, h);
        // 육각 평면 → 화면: 가운데 · x 로 1 · y 로 1 세 점을 지도에 비춰 1차식으로(위에서 본 2D 면 정확하다)
        const ll = (x, y) => B.toLL(x * B.R0, y * B.R0);
        const o = map.project(ll(B.cx, B.cy)), ex = map.project(ll(B.cx + 1, B.cy)), ey = map.project(ll(B.cx, B.cy + 1));
        const ax = ex.x - o.x, ay = ex.y - o.y, bx = ey.x - o.x, by = ey.y - o.y;
        const X = (x, y) => o.x + ax * (x - B.cx) + bx * (y - B.cy), Y = (x, y) => o.y + ay * (x - B.cx) + by * (y - B.cy);
        const unit = Math.hypot(ax, ay);   // 1 칸 크기(px)
        const night = B.night();
        // 전장 밖은 어둡게, 전장 블록은 전투 속 주인 색으로
        g.beginPath(); g.rect(0, 0, w, h);
        const hexPath = (b, s) => { HEX.forEach(([a, c], i) => { const px = X(b.x + a * s, b.y + c * s), py = Y(b.x + a * s, b.y + c * s); if (i) g.lineTo(px, py); else g.moveTo(px, py); }); g.closePath(); };
        B.blocks.forEach(b => hexPath(b, 1));
        g.fillStyle = night ? 'rgba(0,0,0,.45)' : 'rgba(20,24,32,.28)'; g.fill('evenodd');
        for (const b of B.blocks) {
            g.beginPath(); hexPath(b, 0.97);
            g.fillStyle = b.owner >= 0 ? alpha(B.teams[b.owner].col, night ? 0.42 : 0.34) : night ? 'rgba(40,46,56,.7)' : 'rgba(246,246,243,.78)';
            g.fill();
            if (b.prog > 0 && b.cap >= 0) { g.fillStyle = alpha(B.teams[b.cap].col, 0.4 * b.prog / 2.5); g.fill(); }
            g.lineWidth = b.owner === B.me && B.me >= 0 ? 2.5 : 1;
            g.strokeStyle = b.owner >= 0 ? alpha(B.teams[b.owner].col, 0.9) : night ? '#4a5260' : '#c2c7cf';
            g.stroke();
            const n = b.st.length, rr = n > 1 ? 0.5 : 0, sr = Math.max(2.5, unit * 0.08);
            b.st.forEach((t, i) => { const a = i / n * 6.283 - 1.57; g.beginPath(); g.arc(X(b.x + Math.cos(a) * rr, b.y + Math.sin(a) * rr), Y(b.x + Math.cos(a) * rr, b.y + Math.sin(a) * rr), sr, 0, 6.283); g.lineWidth = Math.max(1.5, unit * 0.025); g.strokeStyle = alpha(STORE_COL[t], 0.55); g.stroke(); });
        }
        // 길(지렁이 · 한 줄): 블록 가운데를 잇는 흙길 + 팀 색 점선, 지렁이는 구불구불
        for (const r of B.roads) {
            const pts = r.path.map(i => [X(B.blocks[i].x, B.blocks[i].y), Y(B.blocks[i].x, B.blocks[i].y)]);
            const path = () => { g.beginPath(); pts.forEach((p, i) => { if (!i) { g.moveTo(p[0], p[1]); return; } const q = pts[i - 1]; if (r.kind === 'worm') { const mx = (p[0] + q[0]) / 2 + (p[1] - q[1]) * 0.18 * (i % 2 ? 1 : -1), my = (p[1] + q[1]) / 2 - (p[0] - q[0]) * 0.18 * (i % 2 ? 1 : -1); g.quadraticCurveTo(mx, my, p[0], p[1]); } else g.lineTo(p[0], p[1]); }); };
            g.lineCap = 'round'; g.lineJoin = 'round';
            path(); g.lineWidth = Math.max(4, unit * 0.22); g.strokeStyle = night ? 'rgba(120,100,70,.55)' : 'rgba(214,190,140,.75)'; g.stroke();
            path(); g.setLineDash([Math.max(3, unit * 0.12), Math.max(3, unit * 0.12)]); g.lineWidth = Math.max(1.5, unit * 0.05); g.strokeStyle = alpha(B.teams[r.tm].col, 0.9); g.stroke(); g.setLineDash([]);
        }
        for (const b of B.blocks) if (b.siege != null && b.siege >= 0) {   // 도넛 포위: 가운데 블록에 팀 색 고리
            g.beginPath(); g.arc(X(b.x, b.y), Y(b.x, b.y), unit * 0.62, 0, 6.283); g.setLineDash([2, 4]); g.lineWidth = 2.5; g.strokeStyle = alpha(B.teams[b.siege].col, 0.9); g.stroke(); g.setLineDash([]);
        }
        for (const m of B.met) { g.beginPath(); g.arc(X(m.x, m.y), Y(m.x, m.y), 1.2 * unit, 0, 6.283); g.setLineDash([4, 4]); g.strokeStyle = B.teams[m.tm].col; g.lineWidth = 2; g.stroke(); g.setLineDash([]); }
        // 병사: 움직이는 사람 그림(js/lottang-art.js), 한 명씩 모두(×N 묶음은 12-22 사장님 결정으로 뺌). 화면 위(먼 쪽)부터 그려 앞사람이 위에. 체력 막대는 절반 밑으로 다친 병사만
        // 병사 키는 지도와 같은 비율(12-22 사장님 — "줌아웃한다고 같이 커질 필요 없다"): 칸 크기의 0.44, 아주 작아도 5px
        const ph = Math.max(5, unit * 0.44), now = B.t;
        const list = B.units.map(u => ({ u, x: X(u.x, u.y), y: Y(u.x, u.y) })).sort((p, q) => p.y - q.y);
        for (const { u, x, y: y0 } of list) {
            const y = y0 + ph * 0.45;
            if (u.k === 10) {   // 이무기: 지나온 자리를 따라 몸통이 이어진다
                const pts = [[x, y0], ...(u.trail || []).map(p => [X(p[0], p[1]), Y(p[0], p[1])])];
                window.LottangArt.serpent(g, pts, ph * 1.9, B.teams[u.tm].col, now, u.face || 1, u.atk > 0);
                const f = u.hp / u.max; if (f < 1 && ph >= 8) { const bw = ph * 1.2; g.fillStyle = 'rgba(0,0,0,.55)'; g.fillRect(x - bw / 2, y0 + ph * 0.5, bw, 4); g.fillStyle = B.teams[u.tm].col; g.fillRect(x - bw / 2, y0 + ph * 0.5, bw * Math.max(0, f), 4); }
                continue;
            }
            if (u.st) {   // 성 · 망루(js/lottang-art.js) + 다치면 체력 막대
                const sh = ph * (u.st === 'big' ? 2.6 : u.st === 'castle' ? 2.1 : 1.8), sy = y0 + (u.st === 'tower' ? ph * 0.3 : ph * 0.5);
                window.LottangArt.draw(g, u.k, x, sy, sh, B.teams[u.tm].col, { t: now, aim: u.lastAim || 0, face: u.face || 1, atk: u.atk > 0 ? 1 - u.atk / 0.35 : 0 });
                if (u.hp < u.max && ph >= 8) { const bw = sh * 0.7, bh = Math.max(3, Math.min(5, ph / 6)); g.fillStyle = 'rgba(0,0,0,.55)'; g.fillRect(x - bw / 2, sy + 3, bw, bh); g.fillStyle = B.teams[u.tm].col; g.fillRect(x - bw / 2, sy + 3, bw * Math.max(0, u.hp / u.max), bh); }
                continue;
            }
            window.LottangArt.draw(g, u.k, x, y, ph, B.teams[u.tm].col, { walk: u.walk || 0, moving: u.mv > 0, run: u.run, aim: u.aim || 0, face: u.face || 1, atk: u.atk > 0 ? 1 - u.atk / 0.35 : 0, el: u.el, t: now });
            const f = u.hp / u.max;
            if (f < 0.5 && ph >= 12) { const bw = ph * 0.6, bh = Math.max(2, Math.min(4, ph / 8)); g.fillStyle = 'rgba(0,0,0,.55)'; g.fillRect(x - bw / 2, y + 2, bw, bh); g.fillStyle = '#ff4d4d'; g.fillRect(x - bw / 2, y + 2, bw * Math.max(0, f), bh); }
        }
        // 날아가는 화살 · 불덩이(포물선). 번개 마법사는 모으는 동안 그리지 않고 내리칠 때(fx 'bolt') 그린다
        for (const sh of B.shots) {
            if (sh.k === 2 && sh.el !== 'fire') continue;
            const p = Math.min(1, sh.p), dist = Math.hypot(sh.tx - sh.x0, sh.ty - sh.y0), arc = Math.min(0.9, dist * 0.22) * 4 * p * (1 - p);
            const wx = sh.x0 + (sh.tx - sh.x0) * p, wy = sh.y0 + (sh.ty - sh.y0) * p + arc;
            const p2 = Math.min(1, p + 0.04), arc2 = Math.min(0.9, dist * 0.22) * 4 * p2 * (1 - p2), wx2 = sh.x0 + (sh.tx - sh.x0) * p2, wy2 = sh.y0 + (sh.ty - sh.y0) * p2 + arc2;
            const sx = X(wx, wy), sy = Y(wx, wy) - ph * 0.5, ang = Math.atan2(Y(wx2, wy2) - Y(wx, wy), X(wx2, wy2) - X(wx, wy));
            if (sh.k === 1) {
                const k = Math.min(1.6, ph / 26), L = 13;
                g.save(); g.translate(sx, sy); g.rotate(ang); g.scale(k, k); g.translate(0, 0);
                g.lineCap = 'round'; g.lineWidth = 3.5; g.strokeStyle = 'rgba(255,255,255,.9)'; g.beginPath(); g.moveTo(-L / 2, 0); g.lineTo(L / 2, 0); g.stroke();
                g.lineWidth = 1.8; g.strokeStyle = '#7a4a24'; g.beginPath(); g.moveTo(-L / 2, 0); g.lineTo(L / 2, 0); g.stroke();
                g.fillStyle = '#3a414c'; g.beginPath(); g.moveTo(L / 2 + 4, 0); g.lineTo(L / 2 - 2, -3); g.lineTo(L / 2 - 2, 3); g.closePath(); g.fill();
                g.strokeStyle = B.teams[sh.tm].col; g.lineWidth = 2; g.beginPath(); g.moveTo(-L / 2, 0); g.lineTo(-L / 2 - 3, -3); g.moveTo(-L / 2, 0); g.lineTo(-L / 2 - 3, 3); g.stroke();
                g.restore();
            } else {   // 불덩이: 꼬리를 끌며 날아간다
                const r = Math.max(3, ph * 0.16), dq = Math.hypot(sh.tx - sh.x0, sh.ty - sh.y0);
                for (let i = 4; i >= 1; i--) { const q = Math.max(0, p - i * 0.06), aq = Math.min(0.9, dq * 0.22) * 4 * q * (1 - q); const tx = X(sh.x0 + (sh.tx - sh.x0) * q, sh.y0 + (sh.ty - sh.y0) * q + aq), ty = Y(sh.x0 + (sh.tx - sh.x0) * q, sh.y0 + (sh.ty - sh.y0) * q + aq) - ph * 0.5; g.beginPath(); g.arc(tx, ty, r * (1 - i * 0.15), 0, 6.283); g.fillStyle = 'rgba(255,' + (120 + i * 20) + ',40,' + (0.5 - i * 0.1) + ')'; g.fill(); }
                g.beginPath(); g.arc(sx, sy, r * 1.6, 0, 6.283); g.fillStyle = 'rgba(255,140,40,.35)'; g.fill();
                g.beginPath(); g.arc(sx, sy, r, 0, 6.283); g.fillStyle = '#ff7a1a'; g.fill(); g.lineWidth = 1.5; g.strokeStyle = '#ffe08a'; g.stroke();
            }
        }
        for (const f of B.fx) {
            const a = f.l / f.L; g.strokeStyle = alpha(f.c, a);
            if (f.t === 'ruin') {   // 무너짐: 먼지 구름
                const bx = X(f.x, f.y), by = Y(f.x, f.y), g2 = 1 - a;
                for (let i = 0; i < 6; i++) { const an = i / 6 * 6.283; g.beginPath(); g.arc(bx + Math.cos(an) * unit * 0.4 * g2, by + Math.sin(an) * unit * 0.15 * g2 - unit * 0.2 * g2, unit * (0.18 + g2 * 0.2), 0, 6.283); g.fillStyle = 'rgba(120,113,108,' + a * 0.5 + ')'; g.fill(); }
                continue;
            }
            if (f.t === 'flame') {   // 불꽃: 떨어진 자리에서 불길이 솟았다 잦아든다
                const bx = X(f.x, f.y), by = Y(f.x, f.y), R = mulb(f.seed), rr = f.r * unit, grow = 1 - a;
                g.beginPath(); g.ellipse(bx, by, rr * (0.8 + grow * 0.3), rr * 0.45 * (0.8 + grow * 0.3), 0, 0, 6.283); g.fillStyle = 'rgba(255,110,30,' + a * 0.3 + ')'; g.fill(); g.lineWidth = 2.5; g.strokeStyle = 'rgba(220,70,20,' + a + ')'; g.stroke();
                const rise = Math.min(1, grow * 3);   // 빨리 솟고 천천히 잦아든다
                for (let i = 0; i < 9; i++) {   // 불길 혀
                    const fx = bx + (R() - 0.5) * rr * 1.4, fy = by + (R() - 0.5) * rr * 0.5, fh = (ph * 0.8 + R() * ph * 0.8) * rise * (0.3 + a * 0.7), fw = Math.max(2.5, ph * 0.15);
                    g.beginPath(); g.moveTo(fx - fw, fy); g.quadraticCurveTo(fx - fw * 0.6, fy - fh * 0.6, fx, fy - fh); g.quadraticCurveTo(fx + fw * 0.6, fy - fh * 0.6, fx + fw, fy); g.closePath();
                    g.fillStyle = 'rgba(255,' + (90 + (i % 3) * 50) + ',20,' + Math.min(1, a * 1.4) + ')'; g.fill();
                }
                continue;
            }
            if (f.t === 'bolt') {   // 천둥: 표적 위 하늘에서 지그재그로 내리꽂고, 땅에 푸른 고리
                const bx = X(f.x, f.y), by = Y(f.x, f.y), top = by - Math.max(40, ph * 4), R = mulb(f.seed), pts = [[bx + (R() - 0.5) * ph, top]];
                for (let i = 1; i < 7; i++) pts.push([bx + (R() - 0.5) * ph * 0.9 * (1 - i / 7), top + (by - top) * i / 7]);
                pts.push([bx, by - ph * 0.2]);
                const path = () => { g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]))); };
                g.lineCap = 'round'; g.lineJoin = 'round';
                // 밝은 지도에서도 보이게: 진한 파랑 테두리 → 하늘색 빛 → 흰 심
                path(); g.lineWidth = Math.max(6, ph * 0.42); g.strokeStyle = 'rgba(29,78,216,' + a * 0.55 + ')'; g.stroke();
                path(); g.lineWidth = Math.max(4, ph * 0.26); g.strokeStyle = 'rgba(127,211,255,' + a + ')'; g.stroke();
                path(); g.lineWidth = Math.max(1.8, ph * 0.1); g.strokeStyle = 'rgba(255,255,255,' + a + ')'; g.stroke();
                g.beginPath(); g.arc(bx, by, f.r * unit * (1.15 - a * 0.25), 0, 6.283); g.fillStyle = 'rgba(59,130,246,' + a * 0.25 + ')'; g.fill(); g.lineWidth = 3; g.strokeStyle = 'rgba(29,78,216,' + a + ')'; g.stroke();
                g.beginPath(); g.arc(bx, by - ph * 0.2, Math.max(4, ph * 0.3) * (0.6 + a), 0, 6.283); g.fillStyle = 'rgba(255,255,255,' + a * 0.9 + ')'; g.fill();   // 떨어진 자리 섬광
                continue;
            }
            if (f.t === 'arrow') { g.lineWidth = 2; g.beginPath(); g.moveTo(X(f.x, f.y), Y(f.x, f.y)); g.lineTo(X(f.x2, f.y2), Y(f.x2, f.y2)); g.stroke(); }
            else { g.lineWidth = f.t === 'meteor' ? 4 : 2; g.beginPath(); g.arc(X(f.x, f.y), Y(f.x, f.y), f.r * unit * (f.t === 'meteor' ? 1 - a * 0.5 : 1), 0, 6.283); if (f.t === 'meteor') { g.fillStyle = alpha('#f07a1a', a * 0.35); g.fill(); } g.stroke(); }
        }
    }

    // ───── 화면 글(지도 위 띠) ─────
    function el(tag, cls, txt) { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; }
    function buildUi(root) {
        const T = B.T, ui = {};
        const wrap = el('div', 'lb-ui');
        const top = el('div', 'lb-top');
        ui.exit = el('button', 'lb-exit', T('나가기', 'Leave')); ui.exit.type = 'button';
        const ttl = el('div', 'lb-ttl'); ttl.append(el('b', 'lb-brand', T('로땅 전투', 'LottoHex battle')), ui.time = el('span', 'lb-time', '0:00'));
        ui.help = el('button', 'lb-help-btn', '?'); ui.help.type = 'button'; ui.help.setAttribute('aria-label', T('규칙', 'Rules')); ui.help.setAttribute('aria-expanded', 'false');
        ui.power = el('div', 'lb-power'); ui.power.setAttribute('aria-hidden', 'true');
        ui.go = el('button', 'lb-go', T('시작', 'Start')); ui.go.type = 'button';
        ui.speed = el('div', 'lb-seg'); ui.speed.setAttribute('role', 'group'); ui.speed.setAttribute('aria-label', T('속도', 'Speed'));
        [1, 2, 4].forEach(s => { const b = el('button', '', '×' + s); b.type = 'button'; b.dataset.sp = s; b.setAttribute('aria-pressed', String(s === 1)); ui.speed.append(b); });
        top.append(ui.exit, ttl, ui.help, ui.speed, ui.go, ui.power);
        ui.banner = el('div', 'lb-banner'); ui.banner.setAttribute('aria-live', 'polite'); ui.banner.append(el('b'), el('small'));
        ui.toast = el('p', 'lb-toast'); ui.toast.setAttribute('role', 'status');
        const bottom = el('div', 'lb-bot');
        ui.strat = el('div', 'lb-seg lb-strat'); ui.strat.setAttribute('role', 'group'); ui.strat.setAttribute('aria-label', T('내 전략', 'My plan'));
        Object.keys(STRAT).forEach(k => { const b = el('button', '', T(STRAT[k].ko, STRAT[k].en)); b.type = 'button'; b.dataset.st = k; b.setAttribute('aria-pressed', String(k === B.strat)); ui.strat.append(b); });
        if (B.me < 0) ui.strat.hidden = true;
        ui.teams = el('ul', 'lb-teams');
        ui.legend = el('div', 'lb-helpbox'); ui.legend.hidden = true;
        ui.legend.innerHTML = '<span><b>' + [0, 1, 2, 0].map(k => ico(k) + ' ' + T(UT[k].ko, UT[k].en)).join(' &gt; ') + '</b> ' + T('(이기는 쪽 1.5배)', '(×1.5 vs the next)') + '</span>' +
            '<span>' + T('회색지대는 빈 땅 — 먼저 가면 차지', 'Grey blocks are free to take') + '</span>' +
            '<span>' + ico(7) + ' ' + T('성: 둘레 6블록 중 4개가 내 블록(6개 모두면 큰 성 — 전사가 나옴). 성이 서 있는 블록은 빼앗기지 않음', 'Castle: 4 of the 6 neighbours are yours (all 6: great castle, makes warriors). Its block can\'t be taken while it stands') + '</span>' +
            '<span>' + ico(8) + ' ' + T('망루: 내 블록 셋이 만나는 꼭짓점 · 섬나라(떨어진 묶음 5개 이상)면 묶음마다', 'Watchtower: where three of your blocks meet; with 5+ separate groups, one per group') + '</span>' +
            '<span>' + T('길: 지렁이(블록 4 · 7 · 12개가 가지 없이 이어짐)와 한 줄(5 · 8개) 위에서 내 병사가 1.3~1.6배 빠름. 왕지렁이부터 지원군 절반이 길 위에서, 이무기(12개)는 큰 뱀 한 마리', 'Roads: on a worm (4, 7, 12 blocks chained) or a straight line (5, 8) your units move 1.3–1.6× faster; from 7, half the reinforcements appear on it; at 12 an imugi serpent joins') + '</span>' +
            '<span>' + T('도넛(둘레 6블록이 내 것, 가운데는 아님): 가운데를 포위 — 회색지대면 내 블록, 적 블록이면 그 안 적은 체력 70%로 시작', 'Donut (6 around a block that is not yours): siege — a grey centre becomes yours, enemies inside start at 70%') + '</span>' +
            '<span>' + T('자기 블록 안에서는 피해를 덜 받고, 약한 쪽은 공격력이 조금 오른다', 'Units take less damage on their own blocks; the weaker side hits a little harder') + '</span>' +
            '<span><i style="border-color:' + STORE_COL[0] + '"></i>' + T('식량', 'food') + ' <i style="border-color:' + STORE_COL[1] + '"></i>' + T('철(2등)', 'iron (2nd)') + ' <i style="border-color:' + STORE_COL[2] + '"></i>' + T('마나(1등)', 'mana (1st)') + '</span>';
        bottom.append(ui.strat, ui.teams);
        ui.result = el('div', 'lb-result'); ui.result.hidden = true;
        const rb = el('div', 'lb-result-in');
        rb.append(el('h3'), el('p'), el('ol'));
        const row = el('div', 'lb-row');
        const again = el('button', 'lb-go', T('새 판', 'New battle')); again.type = 'button'; again.dataset.lb = 'again';
        const watch = el('button', '', T('계속 보기', 'Keep watching')); watch.type = 'button'; watch.dataset.lb = 'watch';
        const leave = el('button', '', T('나가기', 'Leave')); leave.type = 'button'; leave.dataset.lb = 'leave';
        row.append(again, watch, leave); rb.append(row); ui.result.append(rb);
        wrap.append(top, ui.legend, ui.banner, ui.toast, bottom, ui.result);
        root.append(wrap);
        ui.wrap = wrap;
        ui.exit.addEventListener('click', close);
        ui.help.addEventListener('click', () => { ui.legend.hidden = !ui.legend.hidden; ui.help.setAttribute('aria-expanded', String(!ui.legend.hidden)); });
        ui.go.addEventListener('click', () => { if (B.over) return; B.run = !B.run; drawBar(); if (B.run && B.t === 0) banner(B.T('전투 시작', 'Battle on'), ''); });
        ui.speed.addEventListener('click', e => { const b = e.target.closest('[data-sp]'); if (!b) return; B.speed = +b.dataset.sp; ui.speed.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', String(x === b))); });
        ui.strat.addEventListener('click', e => {
            const b = e.target.closest('[data-st]'); if (!b) return;
            B.strat = b.dataset.st; try { localStorage.setItem('lt-battle-st', B.strat); } catch (x) { /* 저장 못 해도 이번 판은 된다 */ }
            ui.strat.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
            if (B.me >= 0) { B.teams[B.me].strat = B.strat; B.units.forEach(u => { if (u.tm === B.me) u.goal = -1; }); }
        });
        ui.result.addEventListener('click', e => {
            const b = e.target.closest('[data-lb]'); if (!b) return;
            if (b.dataset.lb === 'leave') close();
            else if (b.dataset.lb === 'watch') { B.watch = true; B.over = false; B.run = true; ui.result.hidden = true; drawBar(); }
            else restart();
        });
        return ui;
    }
    function drawBar() {
        const ui = B.ui, T = B.T;
        ui.go.textContent = B.over ? T('끝', 'Over') : B.run ? T('멈춤', 'Pause') : B.t ? T('계속', 'Resume') : T('시작', 'Start');
        ui.go.disabled = B.over || B.solo;   // 둘레에 상대가 없으면 시작하지 않는다
        ui.time.textContent = clock(B.t);
        const cnt = B.teams.map(() => Array(11).fill(0));
        for (const u of B.units) cnt[u.tm][u.k]++;
        const rows = B.teams.filter(Tm => !Tm.mon).map(Tm => {
            const c = cnt[Tm.i], li = el('li', Tm.alive ? (Tm.me ? 'is-me' : '') : 'is-out');
            const sw = el('i'); sw.style.background = Tm.mon ? MON_COL : Tm.col;
            const nm = el('b', '', Tm.name + (Tm.mon ? '' : ' · ' + T(STRAT[Tm.strat].ko, STRAT[Tm.strat].en)));
            if (Tm.me) nm.style.color = Tm.col;   // 내 이름은 내 팀 색(12-22 점검 — 빨간 글자라 빨간 팀으로 읽혔다)
            const n = el('span', 'lb-n');
            const fort = (c[7] || 0) + (c[9] || 0), tw = c[8] || 0, im = c[10] || 0;
            n.innerHTML = Tm.alive ? ico(0, Tm.col) + c[0] + ' ' + ico(1, Tm.col) + c[1] + ' ' + ico(2, Tm.col) + c[2] + (fort ? ' ' + ico(7, Tm.col) + fort : '') + (tw ? ' ' + ico(8, Tm.col) + tw : '') + (im ? ' ' + ico(10, Tm.col) + im : '') : T('섬멸', 'out');
            li.append(sw, nm, n);
            if (Tm.me && Tm.alive) li.append(el('small', '', T('식량 ' + (Tm.food | 0) + ' · 철 ' + (Tm.iron | 0) + ' · 마나 ' + (Tm.mana | 0) + ' · 강화 ' + Tm.lv + '단계', 'Food ' + (Tm.food | 0) + ' · Iron ' + (Tm.iron | 0) + ' · Mana ' + (Tm.mana | 0) + ' · Lv ' + Tm.lv)));
            return li;
        });
        ui.teams.replaceChildren(...rows);
        // 위 띠 아래 세력 막대: 참여자 팀마다 남은 체력 합의 비율
        const hp = B.teams.map(() => 0);
        for (const u of B.units) hp[u.tm] += u.hp;
        const tot = B.teams.reduce((a, Tm) => a + (Tm.mon ? 0 : hp[Tm.i]), 0) || 1;
        ui.power.replaceChildren(...B.teams.filter(Tm => !Tm.mon && hp[Tm.i] > 0).map(Tm => { const i = el('i', Tm.me ? 'is-me' : ''); i.style.width = (hp[Tm.i] / tot * 100) + '%'; i.style.background = Tm.col; return i; }));
    }

    // ───── 돌리기 ─────
    let raf = 0, last = 0, barT = 0;
    function frame(now) {
        if (!B || !B.open) return;
        const el2 = Math.min(0.25, (now - last) / 1000); last = now;
        if (B.run) { B.acc += el2 * B.speed; let n = 0; while (B.acc >= DT && n < 12 && B.run) { step(); B.acc -= DT; n++; } if (n >= 12) B.acc = 0; }
        draw();
        barT += el2; if (barT >= 0.25) { barT = 0; drawBar(); }
        if (B.logT > 0) { B.logT -= el2; if (B.logT <= 0) B.ui.toast.textContent = ''; }
        raf = requestAnimationFrame(frame);
    }
    function restart() {
        setup(B.opts);
        B.ui.result.hidden = true;
        B.watch = false;
        say(B.solo ? B.T('둘레에 다른 참여자가 없어 싸울 상대가 없습니다', 'No rivals around this block') : '');
        drawBar();
    }
    /* o: { map, root(#sm), cells:[{k, stores:[0 일반 · 1 2등 · 2 1등], own:{id, nick, col, n, me}|null}], toLL, R0(km), T, night(), onClose } */
    function open(o) {
        if (B && B.open) close();
        let st = 'grow'; try { st = localStorage.getItem('lt-battle-st') || st; } catch (e) { /* 기본 전략 */ }
        B = { open: true, map: o.map, T: o.T, toLL: o.toLL, R0: o.R0, night: o.night || (() => false), speed: 1, strat: STRAT[st] ? st : 'grow', onClose: o.onClose };
        B.opts = { cells: o.cells, seed: (Math.random() * 1e9) | 0, T: o.T, get strat() { return B.strat; } };
        setup(B.opts);
        let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
        B.blocks.forEach(b => { x0 = Math.min(x0, b.x); x1 = Math.max(x1, b.x); y0 = Math.min(y0, b.y); y1 = Math.max(y1, b.y); });
        B.cx = (x0 + x1) / 2; B.cy = (y0 + y1) / 2;
        const cont = o.map.getContainer();
        B.cv = document.createElement('canvas'); B.cv.className = 'lb-cv'; B.cv.setAttribute('aria-hidden', 'true');
        cont.append(B.cv);
        B.g = B.cv.getContext('2d');
        o.root.classList.add('is-battle');
        B.root = o.root;
        B.ui = buildUi(o.root);
        const sw = o.toLL((x0 - 1) * B.R0, (y0 - 1) * B.R0), ne = o.toLL((x1 + 1) * B.R0, (y1 + 1) * B.R0);
        const mr = cont.getBoundingClientRect(), tr = B.ui.wrap.querySelector('.lb-top').getBoundingClientRect(), br = B.ui.wrap.querySelector('.lb-bot').getBoundingClientRect();
        const side = br.left - mr.left > 200 || mr.width < 900 ? 0 : br.right - mr.left;   // PC: 아래 띠가 왼쪽 칸이면 그만큼 비킨다
        const pad = { top: Math.max(16, tr.bottom - mr.top + 8), bottom: mr.width < 900 ? Math.max(16, mr.bottom - br.top + 8) : 16, left: 16 + side, right: 16 };
        if (pad.top + pad.bottom > mr.height - 160) pad.bottom = Math.max(16, mr.height - 160 - pad.top);
        o.map.fitBounds([sw, ne], { padding: pad, pitch: 0, bearing: 0, duration: 700 });
        say(B.solo ? B.T('둘레에 다른 참여자가 없어 싸울 상대가 없습니다', 'No rivals around this block') : B.me < 0 ? B.T('내 블록이 없는 곳이라 구경만 합니다', 'You hold no block here — watching only') : '');
        drawBar();
        last = performance.now();
        raf = requestAnimationFrame(frame);
    }
    function close() {
        if (!B || !B.open) return;
        B.open = false; B.run = false;
        cancelAnimationFrame(raf);
        B.cv.remove(); B.ui.wrap.remove();
        B.root.classList.remove('is-battle');
        if (B.onClose) B.onClose();
    }
    window.LottangBattle = { open, close, isOpen: () => !!(B && B.open) };
})();
