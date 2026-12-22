/* 로땅 디펜스(시험판, 2026-12-22 사장님 — "디펜스 게임으로 발전시키는 것도 검토 · 완성품 수준으로").
 * 로땅 2D 지도 위에서 고른 블록(본진)을 지킨다. js/store-map.js 의 startDefense 가 둘레 블록 · 판매점 · 다녀온 곳을 넘긴다.
 *   - 탑: 내 블록 안, 내가 다녀온 판매점의 실제 자리. 일반 판매점 = 전사 초소(회색) · 2등 = 궁수탑(파랑) · 1등 = 마법탑(주황) — 판매점 점과 같은 색.
 *     안 다녀온 곳은 점선 자리. 본진(성)도 활을 쏜다(누구나 — 탑이 적은 사람도 첫 침공을 막게)
 *   - 침공 10차: 판 가장자리 세 문(빨강, 길을 옅게 그린다)에서 쥐떼 · 멧돼지 · 도깨비, 5 · 10차는 구미호. 잡으면 금(+N 이 뜬다), 금으로 탑 강화(3단계 — 테두리 은 · 금)
 *   - 오늘의 침공: 날짜(한국 시간)로 문 · 몬스터 순서를 정한다. 점수 = 막은 침공 × 100 + 남은 본진 체력. 이 기기에만 남긴다
 *   - 실제 블록 · 포인트는 바꾸지 않는다. 내 블록에 다녀온 곳이 없으면 체험(가상 탑)
 * 화면(12-22 점검 뒤): 판 안에는 내 탑 자리만(다른 판매점 점은 그리지 않음), 본진은 성 + 체력 고리, 아래 칸은 본진 체력 · 다음 침공 · 고른 탑, 설명은 ? 안에.
 *   탑은 받침 위의 움직이는 사람(같은 날 사장님 — 아이콘 말고 사람 형태, 화살은 진짜 날아가게): 전사는 내리치고, 궁수 화살 · 마법사 불덩이는 날아가 닿을 때 맞는다.
 * 좌표: 본진 칸 가운데를 0 으로 한 육각 평면(칸 크기 1 = 0.6km, y 는 북쪽이 +). 그림은 js/lottang-art.js.
 */
(function () {
    'use strict';
    const TW = [   // 탑 — 그림 번호는 LottangArt(0 전사 · 1 궁수 · 2 마법사)
        { ko: '전사 초소', en: 'Warrior post', rng: 0.9, dmg: 14, cd: 0.7 },
        { ko: '궁수탑', en: 'Archer tower', rng: 2, dmg: 10, cd: 0.9 },
        { ko: '마법탑', en: 'Mage tower', rng: 1.5, dmg: 9, cd: 1.6, aoe: 0.55 },
    ];
    const MO = [   // 몬스터 — art: LottangArt 번호
        { ko: '쥐떼', en: 'Rats', art: 5, hp: 18, spd: 1.4, gold: 2, dmg: 1, sz: 0.85 },
        { ko: '멧돼지', en: 'Boar', art: 3, hp: 55, spd: 1, gold: 4, dmg: 1, sz: 1 },
        { ko: '도깨비', en: 'Dokkaebi', art: 4, hp: 200, spd: 0.6, gold: 10, dmg: 2, sz: 1.3 },
        { ko: '구미호', en: 'Nine-tailed fox', art: 6, hp: 520, spd: 0.7, gold: 30, dmg: 5, sz: 1.7 },
    ];
    const UP = [15, 35], WAVES = 10, HP0 = 20, DT = 0.05, RAD = 4, ME = '#2f6bff';
    const NB = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];
    const S3 = Math.sqrt(3);
    const mul = a => () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
    const hd = (q, r) => (Math.abs(q) + Math.abs(r) + Math.abs(q + r)) / 2;
    const art = () => window.LottangArt;
    const wavePlan = w => [4 + 2 * w, w >= 2 ? 2 + w : 0, w >= 4 ? w - 3 : 0, w === 5 || w === 10 ? 1 : 0];   // 쥐떼 · 멧돼지 · 도깨비 · 구미호

    let D = null;
    const kst = () => { const d = new Date(Date.now() + 9 * 3600e3); return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate() }; };

    // ───── 판 ─────
    function setup() {
        const o = D.opts, day = kst();
        D.seed = day.y * 10000 + day.m * 100 + day.d;
        D.dayLabel = day.m + '/' + day.d;
        const [bq, br] = o.base.split(',').map(Number);
        const hexes = [];
        for (let q = -RAD; q <= RAD; q++) for (let r = -RAD; r <= RAD; r++) if (hd(q, r) <= RAD) hexes.push({ q, r, k: (bq + q) + ',' + (br + r), d: hd(q, r), x: S3 * (q + r / 2), y: 1.5 * r });
        const cellOf = new Map(o.cells.map(c => [c.k, c]));
        const R = mul(D.seed * 7 + 1);
        hexes.forEach(h => { const c = cellOf.get(h.k); h.has = !!c; h.mine = o.demo ? h.d <= 1 && !!c : !!(c && c.mine); });
        const slots = [];
        hexes.forEach(h => {
            const c = cellOf.get(h.k);
            if (!c || !h.mine) return;   // 판 안에는 내 블록의 판매점만(탑 · 빈 자리)
            c.stores.forEach(s => {
                const [x, y] = o.toXY(s.lat, s.lng);
                slots.push({ t: s.t, x: x / o.R0 - D.bx, y: y / o.R0 - D.by, name: s.name, id: s.id, mine: true, vis: o.demo ? R() < 0.65 : s.visited, lv: 1, cd: 0 });
            });
        });
        slots.push({ t: 1, x: 0, y: 0, name: o.T('본진', 'Base'), base: true, mine: true, vis: true, lv: 1, cd: 0 });   // 본진 — 활을 쏜다
        Object.assign(D, { R: mul(D.seed), hexes, H: new Map(hexes.map(h => [h.q + ',' + h.r, h])), slots, wave: 0, hp: HP0, gold: 20, mons: [], fx: [], shots: [], queue: [], spawnT: 0, run: false, over: false, acc: 0, sel: null, left: 0 });
        pickGates();
    }
    function pickGates() {
        const R = mul(D.seed * 31 + D.wave + 1), ring = D.hexes.filter(h => h.d === RAD);
        D.gates = [];
        while (D.gates.length < 3) { const h = ring[Math.floor(R() * ring.length)]; if (!D.gates.includes(h)) D.gates.push(h); }
        // 문에서 본진까지 길(그림용) — 한 칸씩 본진 쪽으로, 갈림길은 본진에 더 가까운 칸
        D.paths = D.gates.map(g => { const p = [g]; let h = g; while (h.d > 0) { let best = null; for (const [a, b] of NB) { const n = D.H.get((h.q + a) + ',' + (h.r + b)); if (n && n.d < h.d && (!best || Math.hypot(n.x, n.y) < Math.hypot(best.x, best.y))) best = n; } h = best; p.push(h); } return p; });
    }
    function startWave() {
        if (D.run || D.over) return;
        D.wave++;
        const w = D.wave, R = mul(D.seed * 97 + w), q = [], n = wavePlan(w);
        n.forEach((c, k) => { for (let i = 0; i < c; i++) q.push(k); });
        for (let i = q.length - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); [q[i], q[j]] = [q[j], q[i]]; }
        if (n[3]) q.push(q.splice(q.indexOf(3), 1)[0]);   // 대장은 맨 끝
        D.queue = q.map((k, i) => ({ k, gate: D.gates[i % 3] }));
        D.left = q.length;
        D.spawnT = 0; D.run = true;
        banner(D.T(w + '차 침공', 'Wave ' + w), n[3] ? D.T('구미호가 옵니다', 'The nine-tailed fox is coming') : '');
        bar(); drawPanel();
    }
    function spawn(k, gate) {
        const m = MO[k], sc = 1 + 0.3 * (D.wave - 1), R = D.R;
        D.mons.push({ k, hp: m.hp * sc, max: m.hp * sc, x: gate.x + (R() - 0.5) * 0.6, y: gate.y + (R() - 0.5) * 0.6, at: gate, nx: null, ox: (R() - 0.5) * 0.6, oy: (R() - 0.5) * 0.6, slow: 0 });
    }
    function nextHex(m) {
        const c = [];
        for (const [a, b] of NB) { const h = D.H.get((m.at.q + a) + ',' + (m.at.r + b)); if (h && h.d < m.at.d) c.push(h); }
        return c[Math.floor(D.R() * c.length)];
    }
    function step() {
        if (D.queue.length) { D.spawnT -= DT; if (D.spawnT <= 0) { const s = D.queue.shift(); spawn(s.k, s.gate); D.spawnT = s.k === 0 ? 0.35 : 0.7; } }
        for (const m of D.mons) {
            const M = MO[m.k];
            if (!m.nx) {
                if (m.at.d === 0) { m.done = 1; D.left--; D.hp -= M.dmg; D.hitT = 0.4; D.fx.push({ t: 'txt', x: 0, y: 0.4, s: '−' + M.dmg, c: '#ff2d3f', l: 0.9, L: 0.9 }); continue; }
                m.nx = nextHex(m);
            }
            const tx = m.nx.x + (m.nx.d ? m.ox : 0), ty = m.nx.y + (m.nx.d ? m.oy : 0), dx = tx - m.x, dy = ty - m.y, d = Math.hypot(dx, dy), s = M.spd * DT * (m.slow > 0 ? 0.6 : 1);
            m.slow -= DT;
            m.walk = (m.walk || 0) + s * 16; if (Math.abs(dx) > 0.01) m.face = dx > 0 ? 1 : -1;
            if (d <= s + 0.02) { m.x = tx; m.y = ty; m.at = m.nx; m.nx = null; } else { m.x += dx / d * s; m.y += dy / d * s; }
        }
        for (const t of D.slots) {
            if (!t.vis) continue;
            t.cd -= DT;
            if (t.cd > 0) continue;
            const T = TW[t.t], rng = T.rng + 0.15 * (t.lv - 1), dmg = T.dmg * 1.6 ** (t.lv - 1);
            let best = null, bp = -1;
            for (const m of D.mons) { if (m.hp <= 0 || m.done || m.hp - (m.inc || 0) <= 0) continue; if (Math.hypot(m.x - t.x, m.y - t.y) <= rng) { const p = 10 - m.at.d - (m.nx ? 0.5 : 0); if (p > bp) { bp = p; best = m; } } }
            if (!best) continue;
            t.cd = T.cd; t.atk = 0.35; t.face = best.x >= t.x ? 1 : -1; t.aim = Math.atan2(-(best.y - t.y), Math.abs(best.x - t.x) + 1e-6);
            if (t.t === 0) { hurt(best, dmg); best.slow = 0.4; }   // 전사: 칼을 내리치는 순간
            else { if (!T.aoe) best.inc = (best.inc || 0) + dmg; D.shots.push({ k: t.t, x0: t.x, y0: t.y, tg: best, tx: best.x, ty: best.y, p: 0, dur: Math.hypot(best.x - t.x, best.y - t.y) / (t.t === 1 ? 8 : 4.5) + 0.04, dmg, aoe: T.aoe }); }   // 화살 · 불덩이는 날아가 닿을 때(날아가는 화살로 쓰러질 몬스터는 다음 탑이 건너뛴다)
        }
        for (const t of D.slots) if (t.atk > 0) t.atk -= DT;
        for (const sh of D.shots) {   // 날아가는 화살 · 불덩이: 표적을 따라가 닿으면 맞는다
            if (sh.tg.hp > 0 && !sh.tg.done) { sh.tx = sh.tg.x; sh.ty = sh.tg.y; }
            sh.p += DT / sh.dur;
            if (sh.p >= 1 && !sh.done) {
                sh.done = 1;
                if (sh.aoe) { for (const m of D.mons) if (Math.hypot(m.x - sh.tx, m.y - sh.ty) <= sh.aoe) hurt(m, sh.dmg); D.fx.push({ t: 'boom', x: sh.tx, y: sh.ty, r: sh.aoe, l: 0.35, L: 0.35 }); }
                else { sh.tg.inc = Math.max(0, (sh.tg.inc || 0) - sh.dmg); if (sh.tg.hp > 0 && !sh.tg.done) hurt(sh.tg, sh.dmg); }
            }
        }
        D.shots = D.shots.filter(sh => !sh.done);
        D.mons = D.mons.filter(m => m.hp > 0 && !m.done);
        for (const f of D.fx) { f.l -= DT; if (f.t === 'txt') f.y += DT * 0.5; }
        D.fx = D.fx.filter(f => f.l > 0);
        if (D.hitT > 0) D.hitT -= DT;
        if (D.hp <= 0) { D.hp = 0; end(false); return; }
        if (!D.queue.length && !D.mons.length) {
            D.run = false;
            const bonus = 5 + D.wave;
            D.gold += bonus;
            if (D.wave >= WAVES) end(true);
            else { pickGates(); banner(D.T(D.wave + '차 방어', 'Wave ' + D.wave + ' held'), D.T('금 +' + bonus, 'gold +' + bonus)); }
            bar(); drawPanel();
        }
    }
    function hurt(m, d) {
        if (m.hp <= 0) return;
        m.hp -= d;
        if (m.hp <= 0) {
            const g = MO[m.k].gold; D.gold += g; D.left--;
            D.fx.push({ t: 'txt', x: m.x, y: m.y + 0.15, s: '+' + g, c: '#f5b400', l: 0.8, L: 0.8 }, { t: 'pop', x: m.x, y: m.y, l: 0.3, L: 0.3 });
            if (m.k === 3) banner(D.T('구미호를 물리쳤습니다', 'The nine-tailed fox is down'), '');
        }
    }
    function end(win) {
        D.run = false; D.over = true;
        const cleared = win ? WAVES : D.wave - 1, score = cleared * 100 + D.hp;
        let best = 0;
        try { best = Number(localStorage.getItem('lt-def-' + D.seed)) || 0; if (score > best) localStorage.setItem('lt-def-' + D.seed, String(score)); } catch (e) { /* 이 기기에 남기지 못해도 판은 끝난다 */ }
        const box = D.ui.result;
        box.querySelector('h3').textContent = win ? D.T('방어 성공', 'Base held') : D.T('본진 함락', 'Base fell');
        box.querySelector('p').textContent = D.T((win ? '10차까지 모두 막았습니다' : cleared + '차까지 막았습니다') + ' · 점수 ' + score + (best > score ? ' · 오늘 최고 ' + best : ' · 오늘 최고'),
            (win ? 'All 10 waves held' : cleared + ' waves held') + ' · score ' + score + (best > score ? ' · today\'s best ' + best : ' · today\'s best'));
        box.hidden = false;
        bar(); drawPanel();
    }
    // 가운데 큰 글(침공 시작 · 방어 · 대장) — 1.6초
    function banner(big, small) {
        const b = D.ui && D.ui.banner;
        if (!b) return;
        b.querySelector('b').textContent = big;
        b.querySelector('small').textContent = small || '';
        b.classList.remove('is-on'); void b.offsetWidth; b.classList.add('is-on');
    }

    // ───── 그리기 ─────
    const HEX = [...Array(6)].map((_, i) => [Math.cos((30 + 60 * i) * Math.PI / 180), Math.sin((30 + 60 * i) * Math.PI / 180)]);
    function proj() {
        const map = D.map, o = D.opts, ll = (x, y) => o.toLL((D.bx + x) * o.R0, (D.by + y) * o.R0);
        const p0 = map.project(ll(0, 0)), px = map.project(ll(1, 0)), py = map.project(ll(0, 1));
        return { o: p0, ax: px.x - p0.x, ay: px.y - p0.y, bx: py.x - p0.x, by: py.y - p0.y };
    }
    function draw() {
        const cv = D.cv, g = D.g, w = cv.clientWidth, h = cv.clientHeight, dpr = window.devicePixelRatio || 1;
        if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
        g.setTransform(dpr, 0, 0, dpr, 0, 0);
        g.clearRect(0, 0, w, h);
        const P = proj(), X = (x, y) => P.o.x + P.ax * x + P.bx * y, Y = (x, y) => P.o.y + P.ay * x + P.by * y, unit = Math.hypot(P.ax, P.ay), night = D.opts.night();
        const hexPath = (c, s) => { HEX.forEach(([a, b], i) => { const x = X(c.x + a * s, c.y + b * s), y = Y(c.x + a * s, c.y + b * s); if (i) g.lineTo(x, y); else g.moveTo(x, y); }); g.closePath(); };
        // 판 밖은 어둡게, 판 안은 지도를 덮는다(판매점 점 · 길이 비치지 않게)
        g.beginPath(); g.rect(0, 0, w, h); D.hexes.forEach(c => hexPath(c, 1));
        g.fillStyle = night ? 'rgba(0,0,0,.5)' : 'rgba(20,24,32,.32)'; g.fill('evenodd');
        for (const c of D.hexes) {
            g.beginPath(); hexPath(c, 0.97);
            const gate = D.gates.includes(c);
            g.fillStyle = c.mine ? (night ? '#1d2c4a' : '#dfe8fb') : gate ? (night ? '#4a1f26' : '#fde3e6') : night ? '#1c222b' : '#f7f7f4';
            g.fill();
            g.lineWidth = c.mine ? 2 : 1;
            g.strokeStyle = c.mine ? ME : gate ? '#ff2d3f' : night ? '#2c333d' : '#dcdfe3';
            g.stroke();
        }
        // 길: 문 → 본진(옅은 점선)
        g.save(); g.setLineDash([6, 6]); g.lineWidth = Math.max(3, unit * 0.06); g.lineCap = 'round'; g.strokeStyle = night ? 'rgba(255,93,110,.45)' : 'rgba(255,45,63,.35)';
        for (const p of D.paths) { g.beginPath(); p.forEach((c, i) => { if (i) g.lineTo(X(c.x, c.y), Y(c.x, c.y)); else g.moveTo(X(c.x, c.y), Y(c.x, c.y)); }); g.stroke(); }
        g.restore();
        const A = art(), ph = Math.round(Math.max(26, Math.min(48, unit * 0.46))), now = performance.now() / 1000;
        for (const c of D.gates) {   // 문: 들어오는 쥐 한 마리
            g.globalAlpha = D.run ? 0.5 : 1; A.draw(g, 5, X(c.x, c.y), Y(c.x, c.y) + ph * 0.2, ph * 0.8, '', { walk: now * 6, moving: true, face: c.x > 0 ? -1 : 1, t: now }); g.globalAlpha = 1;
        }
        // 그릴 것들을 화면 위(먼 쪽)부터 — 앞에 있는 것이 위에 겹친다
        const items = [];
        for (const t of D.slots) if (!t.base) items.push({ y: Y(t.x, t.y), t });
        for (const m of D.mons) items.push({ y: Y(m.x, m.y), m });
        items.push({ y: Y(0, 0), base: true });
        items.sort((p, q) => p.y - q.y);
        for (const it of items) {
            if (it.t) {
                const t = it.t, x = X(t.x, t.y), y = Y(t.x, t.y);
                if (!t.vis) { g.beginPath(); g.arc(x, y, ph * 0.26, 0, 6.283); g.setLineDash([3, 3]); g.strokeStyle = A.TYPE_COL[t.t]; g.lineWidth = 2; g.stroke(); g.setLineDash([]); continue; }
                A.plinth(g, x, y, ph * 0.72, A.TYPE_COL[t.t], t.lv);
                A.draw(g, t.t, x, y - ph * 0.08, ph * 0.86, A.TYPE_COL[t.t], { face: t.face || 1, aim: t.aim || 0, atk: t.atk > 0 ? 1 - t.atk / 0.35 : 0, t: now });
            } else if (it.m) {
                const m = it.m, M = MO[m.k], x = X(m.x, m.y), y = Y(m.x, m.y) + ph * 0.3, h = ph * (M.art === 4 ? 1.05 : M.art === 6 ? 1.1 : M.art === 5 ? 0.75 : 1);
                A.draw(g, M.art, x, y, h, '', { walk: m.walk || 0, moving: true, face: m.face || 1, t: now });
                if (m.hp < m.max) { const bw = ph * 0.6; g.fillStyle = 'rgba(0,0,0,.55)'; g.fillRect(x - bw / 2, y + 2, bw, 4); g.fillStyle = '#ff4d4d'; g.fillRect(x - bw / 2, y + 2, bw * m.hp / m.max, 4); }
            } else {   // 본진: 성 + 체력 고리(남은 만큼 초록 → 노랑 → 빨강)
                const x = X(0, 0), y = Y(0, 0), rr = ph * 0.95, f = D.hp / HP0;
                g.beginPath(); g.arc(x, y - ph * 0.35, rr, 0, 6.283); g.lineWidth = 5; g.strokeStyle = night ? 'rgba(255,255,255,.15)' : 'rgba(0,0,0,.12)'; g.stroke();
                g.beginPath(); g.arc(x, y - ph * 0.35, rr, -Math.PI / 2, -Math.PI / 2 + 6.283 * f); g.strokeStyle = f > 0.5 ? '#2fbf71' : f > 0.25 ? '#f5b400' : '#ff2d3f'; g.lineCap = 'round'; g.stroke(); g.lineCap = 'butt';
                if (D.hitT > 0) { g.beginPath(); g.arc(x, y - ph * 0.35, rr + 6, 0, 6.283); g.strokeStyle = 'rgba(255,45,63,' + D.hitT * 2 + ')'; g.lineWidth = 4; g.stroke(); }
                A.draw(g, 7, x, y + ph * 0.25, ph * 1.3, '', { t: now });
                const bt = D.slots[D.slots.length - 1];
                A.draw(g, 1, x + ph * 0.05, y - ph * 0.55, ph * 0.6, '#111827', { face: bt.face || 1, aim: bt.aim || 0, atk: bt.atk > 0 ? 1 - bt.atk / 0.35 : 0, t: now });   // 성 위 궁수
            }
        }
        if (D.sel) { const t = D.sel; g.beginPath(); g.arc(X(t.x, t.y), Y(t.x, t.y), (TW[t.t].rng + 0.15 * (t.lv - 1)) * unit, 0, 6.283); g.fillStyle = 'rgba(47,107,255,.1)'; g.fill(); g.strokeStyle = ME; g.lineWidth = 1.5; g.setLineDash([4, 4]); g.stroke(); g.setLineDash([]); }
        // 날아가는 화살 · 불덩이(포물선)
        for (const sh of D.shots) {
            const at = q => { const dist = Math.hypot(sh.tx - sh.x0, sh.ty - sh.y0), arc = Math.min(0.9, dist * 0.22) * 4 * q * (1 - q); return [X(sh.x0 + (sh.tx - sh.x0) * q, sh.y0 + (sh.ty - sh.y0) * q + arc), Y(sh.x0 + (sh.tx - sh.x0) * q, sh.y0 + (sh.ty - sh.y0) * q + arc) - ph * 0.55]; };
            const p = Math.min(1, sh.p), [sx, sy] = at(p), [nx, ny] = at(Math.min(1, p + 0.04)), ang = Math.atan2(ny - sy, nx - sx);
            if (sh.k === 1) {
                const L = ph * 0.5;
                g.save(); g.translate(sx, sy); g.rotate(ang);
                g.lineCap = 'round'; g.lineWidth = 3.5; g.strokeStyle = 'rgba(255,255,255,.9)'; g.beginPath(); g.moveTo(-L / 2, 0); g.lineTo(L / 2, 0); g.stroke();
                g.lineWidth = 1.8; g.strokeStyle = '#7a4a24'; g.beginPath(); g.moveTo(-L / 2, 0); g.lineTo(L / 2, 0); g.stroke();
                g.fillStyle = '#3a414c'; g.beginPath(); g.moveTo(L / 2 + 4, 0); g.lineTo(L / 2 - 2, -3); g.lineTo(L / 2 - 2, 3); g.closePath(); g.fill();
                g.strokeStyle = '#3b6fd8'; g.lineWidth = 2; g.beginPath(); g.moveTo(-L / 2, 0); g.lineTo(-L / 2 - 3, -3); g.moveTo(-L / 2, 0); g.lineTo(-L / 2 - 3, 3); g.stroke();
                g.restore();
            } else {
                g.beginPath(); g.arc(sx, sy, ph * 0.22, 0, 6.283); g.fillStyle = 'rgba(255,160,40,.3)'; g.fill();
                g.beginPath(); g.arc(sx, sy, ph * 0.12, 0, 6.283); g.fillStyle = '#ffb02e'; g.fill(); g.lineWidth = 1.5; g.strokeStyle = '#fff'; g.stroke();
            }
        }
        for (const f of D.fx) {
            const a = f.l / f.L;
            if (f.t === 'txt') { g.font = '800 ' + Math.round(ph * 0.45) + 'px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineWidth = 3; g.strokeStyle = 'rgba(0,0,0,' + a * 0.6 + ')'; g.strokeText(f.s, X(f.x, f.y), Y(f.x, f.y) - ph * 0.5); g.fillStyle = f.c; g.globalAlpha = a; g.fillText(f.s, X(f.x, f.y), Y(f.x, f.y) - ph * 0.5); g.globalAlpha = 1; continue; }
            g.beginPath();
            if (f.t === 'boom') { g.arc(X(f.x, f.y), Y(f.x, f.y) - ph * 0.2, f.r * unit * (1.2 - a * 0.2), 0, 6.283); g.fillStyle = 'rgba(240,122,26,' + a * 0.25 + ')'; g.fill(); g.strokeStyle = 'rgba(240,122,26,' + a + ')'; g.lineWidth = 3; }
            else { g.arc(X(f.x, f.y), Y(f.x, f.y), ph * (0.7 - a * 0.3), 0, 6.283); g.strokeStyle = 'rgba(255,255,255,' + a + ')'; g.lineWidth = 3; }
            g.stroke();
        }
    }

    // ───── 화면 띠 ─────
    function el(tag, cls, txt) { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; }
    function btn(cls, txt) { const b = el('button', cls, txt); b.type = 'button'; return b; }
    function buildUi(root) {
        const T = D.T, ui = {};
        const wrap = el('div', 'lb-ui lb-def');
        const top = el('div', 'lb-top');
        ui.exit = btn('lb-exit', T('나가기', 'Leave'));
        const ttl = el('div', 'lb-ttl');
        ttl.append(el('b', 'lb-brand', T('로땅 디펜스', 'LottoHex defense')), ui.stat = el('span', 'lb-time'));
        ui.help = btn('lb-help-btn', '?'); ui.help.setAttribute('aria-label', T('규칙', 'Rules')); ui.help.setAttribute('aria-expanded', 'false');
        ui.speed = el('div', 'lb-seg'); ui.speed.setAttribute('role', 'group'); ui.speed.setAttribute('aria-label', T('속도', 'Speed'));
        [1, 2, 4].forEach(s => { const b = btn('', '×' + s); b.dataset.sp = s; b.setAttribute('aria-pressed', String(s === 1)); ui.speed.append(b); });
        ui.go = btn('lb-go');
        top.append(ui.exit, ttl, ui.help, ui.speed, ui.go);
        ui.banner = el('div', 'lb-banner'); ui.banner.setAttribute('aria-live', 'polite'); ui.banner.append(el('b'), el('small'));
        const bot = el('div', 'lb-bot');
        const hpRow = el('div', 'lb-hp');
        hpRow.append(ui.hpIco = el('span', 'lb-hp-ico'), ui.hpBar = el('span', 'lb-hp-bar'), ui.hpTxt = el('b', 'lb-hp-n'), ui.gold = el('b', 'lb-gold'));
        ui.hpIco.innerHTML = art().html(7, '', 22);
        ui.hpBar.append(el('i'));
        ui.panel = el('div', 'lb-panel');
        bot.append(hpRow, ui.panel);
        ui.helpBox = el('div', 'lb-helpbox'); ui.helpBox.hidden = true;
        const ic = (k, c) => art().html(k, c, 24), TC = art().TYPE_COL;
        ui.helpBox.innerHTML = '<p>' + [0, 1, 2].map(k => ic(k, TC[k]) + ' <b>' + T(TW[k].ko, TW[k].en) + '</b> ' + T(['일반', '2등', '1등'][k] + ' 판매점', ['regular', '2nd-prize', '1st-prize'][k] + ' retailer')).join('<br>') + '</p>' +
            '<p>' + MO.map(m => ic(m.art) + ' ' + T(m.ko, m.en)).join(' · ') + '</p>' +
            '<p>' + T('탑은 다녀온 판매점 자리에 섭니다. 복권을 살 필요는 없습니다.', 'Towers stand where you have visited. No purchase needed.') + '</p>';
        ui.result = el('div', 'lb-result'); ui.result.hidden = true;
        const rb = el('div', 'lb-result-in');
        rb.append(el('h3'), el('p'));
        const row = el('div', 'lb-row');
        const again = btn('lb-go', T('다시 하기', 'Play again')); again.dataset.lb = 'again';
        const leave = btn('', T('나가기', 'Leave')); leave.dataset.lb = 'leave';
        row.append(again, leave); rb.append(row); ui.result.append(rb);
        wrap.append(top, ui.helpBox, ui.banner, bot, ui.result);
        root.append(wrap);
        ui.wrap = wrap;
        ui.exit.addEventListener('click', close);
        ui.go.addEventListener('click', startWave);
        ui.help.addEventListener('click', () => { ui.helpBox.hidden = !ui.helpBox.hidden; ui.help.setAttribute('aria-expanded', String(!ui.helpBox.hidden)); });
        ui.speed.addEventListener('click', e => { const b = e.target.closest('[data-sp]'); if (!b) return; D.speed = +b.dataset.sp; ui.speed.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', String(x === b))); });
        ui.result.addEventListener('click', e => { const b = e.target.closest('[data-lb]'); if (!b) return; if (b.dataset.lb === 'leave') close(); else { setup(); ui.result.hidden = true; bar(); drawPanel(); } });
        return ui;
    }
    function bar() {
        const ui = D.ui, T = D.T, f = Math.max(0, D.hp / HP0);
        ui.stat.textContent = T(D.dayLabel + ' · ' + D.wave + '/' + WAVES + '차', D.dayLabel + ' · ' + D.wave + '/' + WAVES);
        ui.go.textContent = D.over ? T('끝', 'Over') : D.run ? T('남은 ' + Math.max(0, D.left), Math.max(0, D.left) + ' left') : T((D.wave + 1) + '차 시작', 'Wave ' + (D.wave + 1));
        ui.go.disabled = D.run || D.over;
        ui.hpBar.firstChild.style.width = (f * 100) + '%';
        ui.hpBar.dataset.lv = f > 0.5 ? 'ok' : f > 0.25 ? 'mid' : 'low';
        ui.hpTxt.textContent = D.hp + '/' + HP0;
        ui.gold.textContent = T('금 ' + D.gold, 'Gold ' + D.gold);
        if (D.sel && D.sel.vis) { const b = ui.panel.querySelector('[data-up]'); if (b) b.disabled = D.gold < UP[D.sel.lv - 1]; }
    }
    // 아래 칸: 고른 탑이 있으면 그 탑, 없으면 다음 침공 예고
    function drawPanel() {
        const ui = D.ui, T = D.T, t = D.sel, box = ui.panel;
        box.textContent = '';
        if (!t) {
            const head = el('p', 'lb-panel-t');
            const w = D.run ? D.wave : D.wave + 1;
            head.textContent = D.over ? T('오늘의 침공 끝', 'Today\'s raid is over') : D.run ? T(w + '차 침공 중', 'Wave ' + w + ' in progress') : T('다음 ' + w + '차', 'Next: wave ' + w);
            box.append(head);
            if (!D.over && w <= WAVES) {
                const n = wavePlan(w), row = el('p', 'lb-next');
                row.innerHTML = n.map((c, k) => (c ? '<span>' + art().html(MO[k].art, '', 28) + '<b>×' + c + '</b></span>' : '')).join('');
                box.append(row);
            }
            const towers = D.slots.filter(s => s.vis && !s.base).length, empty = D.slots.filter(s => !s.vis).length;
            const sub = el('p', 'lb-panel-s', D.opts.demo ? T('체험 — 내 블록에 다녀온 곳이 없어 가상의 탑 ' + towers + '개', 'Demo — ' + towers + ' sample towers (no visits in your blocks here)') : T('내 탑 ' + towers + '개 · 빈 자리 ' + empty + '곳', 'My towers ' + towers + ' · empty spots ' + empty));
            let best = 0; try { best = Number(localStorage.getItem('lt-def-' + D.seed)) || 0; } catch (e) { /* 기록 없음 */ }
            if (best) sub.textContent += T(' · 오늘 최고 ' + best + '점', ' · today\'s best ' + best);
            box.append(sub);
            return;
        }
        const W = TW[t.t], h = el('p', 'lb-panel-t');
        h.innerHTML = art().html(t.base ? 7 : t.t, art().TYPE_COL[t.t], 24) + ' ';
        h.append(el('b', '', t.name), document.createTextNode(' · ' + (t.base ? T('본진', 'Base') : T(W.ko, W.en))));
        const x = btn('lb-x', '×'); x.setAttribute('aria-label', T('닫기', 'Close')); x.addEventListener('click', () => { D.sel = null; drawPanel(); });
        h.append(x);
        box.append(h);
        if (!t.vis) { box.append(el('p', 'lb-panel-s', T('아직 안 다녀온 곳 — 다녀오면 ' + W.ko + '이 섭니다', 'Not visited yet — a ' + W.en.toLowerCase() + ' stands here once you visit'))); return; }
        const lvs = el('p', 'lb-lv');
        for (let i = 1; i <= 3; i++) lvs.append(el('i', i <= t.lv ? 'is-on' : ''));
        lvs.append(document.createTextNode(T(' 공격 ' + Math.round(W.dmg * 1.6 ** (t.lv - 1)) + ' · 사거리 ' + (W.rng + 0.15 * (t.lv - 1)).toFixed(1) + (W.aoe ? ' · 범위' : ''), ' damage ' + Math.round(W.dmg * 1.6 ** (t.lv - 1)) + ' · range ' + (W.rng + 0.15 * (t.lv - 1)).toFixed(1) + (W.aoe ? ' · splash' : ''))));
        box.append(lvs);
        if (t.lv < 3) {
            const c = UP[t.lv - 1], b = btn('lb-go', T((t.lv + 1) + '단계 · 금 ' + c, 'Level ' + (t.lv + 1) + ' · gold ' + c));
            b.dataset.up = '1';
            b.disabled = D.gold < c;
            b.addEventListener('click', () => { if (D.gold < c) return; D.gold -= c; t.lv++; bar(); drawPanel(); });
            box.append(b);
        }
    }
    function onMapClick(e) {
        const o = D.opts, [x, y] = o.toXY(e.lngLat.lat, e.lngLat.lng), wx = x / o.R0 - D.bx, wy = y / o.R0 - D.by;
        let best = null, bd = 0.45 * 0.45;   // 손가락으로도 맞게(칸의 반쯤)
        for (const t of D.slots) { const d = (t.x - wx) ** 2 + (t.y - wy) ** 2 * 1; if (d < bd) { bd = d; best = t; } }
        D.sel = best; drawPanel();
    }

    // ───── 돌리기 ─────
    let raf = 0, last = 0, barT = 0;
    function frame(now) {
        if (!D || !D.open) return;
        const e = Math.min(0.25, (now - last) / 1000); last = now;
        if (D.run) { D.acc += e * D.speed; let n = 0; while (D.acc >= DT && n < 12 && D.run) { step(); D.acc -= DT; n++; } if (n >= 12) D.acc = 0; }
        draw();
        barT += e; if (barT >= 0.25) { barT = 0; bar(); }
        raf = requestAnimationFrame(frame);
    }
    /* o: { map, root, base:'q,r', cells:[{k, mine, stores:[{t 0 일반 · 1 2등 · 2 1등, lat, lng, name, id, visited}]}], demo, toLL, toXY, R0, T, night(), onClose } */
    function open(o) {
        if (D && D.open) close();
        const [bq, br] = o.base.split(',').map(Number);
        D = { open: true, opts: o, map: o.map, T: o.T, speed: 1, bx: S3 * (bq + br / 2), by: 1.5 * br };
        setup();
        const cont = o.map.getContainer();
        D.cv = document.createElement('canvas'); D.cv.className = 'lb-cv'; D.cv.setAttribute('aria-hidden', 'true');
        cont.append(D.cv);
        D.g = D.cv.getContext('2d');
        o.root.classList.add('is-battle');
        D.root = o.root;
        D.ui = buildUi(o.root);
        o.map.on('click', onMapClick);
        bar(); drawPanel();
        // 판(가장자리 칸 가운데까지)이 띠 사이에 꽉 차게
        const ll = (x, y) => o.toLL((D.bx + x) * o.R0, (D.by + y) * o.R0);
        const mr = cont.getBoundingClientRect(), tr = D.ui.wrap.querySelector('.lb-top').getBoundingClientRect(), br2 = D.ui.wrap.querySelector('.lb-bot').getBoundingClientRect();
        const side = mr.width < 900 ? 0 : br2.right - mr.left;
        const pad = { top: Math.max(8, tr.bottom - mr.top + 4), bottom: mr.width < 900 ? Math.max(8, mr.bottom - br2.top + 4) : 16, left: 8 + side, right: 8 };
        if (pad.top + pad.bottom > mr.height - 160) pad.bottom = Math.max(8, mr.height - 160 - pad.top);
        o.map.fitBounds([ll(-RAD * S3 - 0.9, -RAD * 1.5 - 1), ll(RAD * S3 + 0.9, RAD * 1.5 + 1)], { padding: pad, pitch: 0, bearing: 0, duration: 700 });
        last = performance.now();
        raf = requestAnimationFrame(frame);
    }
    function close() {
        if (!D || !D.open) return;
        D.open = false; D.run = false;
        cancelAnimationFrame(raf);
        D.map.off('click', onMapClick);
        D.cv.remove(); D.ui.wrap.remove();
        D.root.classList.remove('is-battle');
        if (D.opts.onClose) D.opts.onClose();
    }
    window.LottangDefense = { open, close, isOpen: () => !!(D && D.open) };
})();
