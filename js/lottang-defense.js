/* 로땅 디펜스(시험판, 2026-12-22 사장님 — "디펜스 게임으로 발전시키는 것도 검토 · 완성품 수준으로").
 * 로땅 2D 지도 위에서 고른 블록(본진)을 지킨다. js/store-map.js 의 startDefense 가 둘레 블록 · 판매점 · 다녀온 곳을 넘긴다.
 *   - 탑: 내 블록 안, 내가 다녀온 판매점의 실제 자리. 일반 판매점 = 전사 초소 · 2등 = 궁수탑 · 1등 = 마법탑. 안 다녀온 곳은 점선 자리
 *   - 본진에도 탑 하나(누구나 — 탑이 적은 사람도 첫 침공을 막게)
 *   - 침공 10차: 판 가장자리 세 곳에서 쥐떼 · 멧돼지 · 도깨비, 5 · 10차는 구미호. 잡으면 금, 금으로 탑 강화(3단계)
 *   - 오늘의 침공: 날짜(한국 시간)로 판을 정해 그날은 누구나 같은 몬스터가 같은 문으로 온다. 점수 = 막은 침공 × 100 + 남은 본진 체력. 이 기기에만 남긴다
 *   - 실제 블록 · 포인트는 바꾸지 않는다. 내 블록이 없으면 체험(가상 탑)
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
        { ko: '쥐떼', en: 'Rats', art: 5, hp: 18, spd: 1.4, gold: 2, dmg: 1, sz: 0.8 },
        { ko: '멧돼지', en: 'Boar', art: 3, hp: 55, spd: 1, gold: 4, dmg: 1, sz: 1 },
        { ko: '도깨비', en: 'Dokkaebi', art: 4, hp: 200, spd: 0.6, gold: 10, dmg: 2, sz: 1.2 },
        { ko: '구미호', en: 'Nine-tailed fox', art: 6, hp: 520, spd: 0.7, gold: 30, dmg: 5, sz: 1.6 },
    ];
    const UP = [15, 35], WAVES = 10, HP0 = 20, DT = 0.05, RAD = 4, ME = '#2f6bff';
    const NB = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];
    const S3 = Math.sqrt(3);
    const STORE_COL = ['#7d8799', '#3b6fd8', '#f07a1a'];
    const mul = a => () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
    const hd = (q, r) => (Math.abs(q) + Math.abs(r) + Math.abs(q + r)) / 2;
    const art = () => window.LottangArt;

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
            if (!c) return;
            c.stores.forEach(s => {
                const [x, y] = o.toXY(s.lat, s.lng);
                slots.push({ t: s.t, x: x / o.R0 - D.bx, y: y / o.R0 - D.by, name: s.name, id: s.id, mine: h.mine, vis: h.mine && (o.demo ? R() < 0.65 : s.visited), lv: 1, cd: 0 });
            });
        });
        slots.push({ t: 1, x: 0, y: 0, name: o.T('본진', 'Base'), base: true, mine: true, vis: true, lv: 1, cd: 0 });   // 본진 궁수탑(누구나)
        Object.assign(D, { R: mul(D.seed), hexes, H: new Map(hexes.map(h => [h.q + ',' + h.r, h])), slots, wave: 0, hp: HP0, gold: 20, mons: [], fx: [], queue: [], spawnT: 0, run: false, over: false, acc: 0, sel: null });
        pickGates();
    }
    function pickGates() {
        const R = mul(D.seed * 31 + D.wave + 1), ring = D.hexes.filter(h => h.d === RAD);
        D.gates = [];
        while (D.gates.length < 3) { const h = ring[Math.floor(R() * ring.length)]; if (!D.gates.includes(h)) D.gates.push(h); }
    }
    function startWave() {
        if (D.run || D.over) return;
        D.wave++;
        const w = D.wave, R = mul(D.seed * 97 + w), q = [];
        const n = [4 + 2 * w, w >= 2 ? 2 + w : 0, w >= 4 ? w - 3 : 0, w === 5 || w === 10 ? 1 : 0];
        n.forEach((c, k) => { for (let i = 0; i < c; i++) q.push(k); });
        for (let i = q.length - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); [q[i], q[j]] = [q[j], q[i]]; }
        if (n[3]) q.push(q.splice(q.indexOf(3), 1)[0]);   // 대장은 맨 끝
        D.queue = q.map((k, i) => ({ k, gate: D.gates[i % 3] }));
        D.spawnT = 0; D.run = true;
        say(D.T(w + '차 침공 — ' + q.length + '마리' + (n[3] ? ' · 구미호' : ''), 'Wave ' + w + ' — ' + q.length + (n[3] ? ' · nine-tailed fox' : '')));
        bar();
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
                if (m.at.d === 0) { m.done = 1; D.hp -= M.dmg; say(D.T(M.ko + ' 본진 도착 −' + M.dmg, M.en + ' reached the base −' + M.dmg)); continue; }
                m.nx = nextHex(m);
            }
            const tx = m.nx.x + (m.nx.d ? m.ox : 0), ty = m.nx.y + (m.nx.d ? m.oy : 0), dx = tx - m.x, dy = ty - m.y, d = Math.hypot(dx, dy), s = M.spd * DT * (m.slow > 0 ? 0.6 : 1);
            m.slow -= DT;
            if (d <= s + 0.02) { m.x = tx; m.y = ty; m.at = m.nx; m.nx = null; } else { m.x += dx / d * s; m.y += dy / d * s; }
        }
        for (const t of D.slots) {
            if (!t.vis) continue;
            t.cd -= DT;
            if (t.cd > 0) continue;
            const T = TW[t.t], rng = T.rng + 0.15 * (t.lv - 1), dmg = T.dmg * 1.6 ** (t.lv - 1);
            let best = null, bp = -1;
            for (const m of D.mons) { if (m.hp <= 0 || m.done) continue; if (Math.hypot(m.x - t.x, m.y - t.y) <= rng) { const p = 10 - m.at.d - (m.nx ? 0.5 : 0); if (p > bp) { bp = p; best = m; } } }
            if (!best) continue;
            t.cd = T.cd;
            if (T.aoe) { for (const m of D.mons) if (Math.hypot(m.x - best.x, m.y - best.y) <= T.aoe) hurt(m, dmg); D.fx.push({ t: 'boom', x: best.x, y: best.y, r: T.aoe, l: 0.3, L: 0.3 }); }
            else { hurt(best, dmg); if (t.t === 0) best.slow = 0.4; D.fx.push({ t: t.t === 0 ? 'slash' : 'arrow', x: t.x, y: t.y, x2: best.x, y2: best.y, l: 0.15, L: 0.15 }); }
        }
        D.mons = D.mons.filter(m => m.hp > 0 && !m.done);
        for (const f of D.fx) f.l -= DT;
        D.fx = D.fx.filter(f => f.l > 0);
        if (D.hp <= 0) { D.hp = 0; end(false); return; }
        if (!D.queue.length && !D.mons.length) {
            D.run = false;
            const bonus = 5 + D.wave;
            D.gold += bonus;
            if (D.wave >= WAVES) end(true);
            else { pickGates(); say(D.T(D.wave + '차를 막았습니다 · 금 +' + bonus, 'Wave ' + D.wave + ' held · gold +' + bonus)); }
            bar();
        }
    }
    function hurt(m, d) {
        if (m.hp <= 0) return;
        m.hp -= d;
        if (m.hp <= 0) { D.gold += MO[m.k].gold; if (m.k === 3) say(D.T('구미호를 물리쳤습니다', 'The nine-tailed fox is down')); }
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
        bar();
    }
    function say(s) { D.toastT = 4; if (D.ui) D.ui.toast.textContent = s; }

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
        g.beginPath(); g.rect(0, 0, w, h); D.hexes.forEach(c => hexPath(c, 1));
        g.fillStyle = night ? 'rgba(0,0,0,.45)' : 'rgba(20,24,32,.28)'; g.fill('evenodd');
        const gatesOn = !D.run && !D.over;
        for (const c of D.hexes) {
            g.beginPath(); hexPath(c, 0.97);
            const gate = gatesOn && D.gates.includes(c);
            g.fillStyle = c.mine ? (night ? 'rgba(47,107,255,.36)' : 'rgba(47,107,255,.2)') : gate ? 'rgba(255,45,63,.3)' : c.has ? (night ? 'rgba(40,46,56,.72)' : 'rgba(249,249,246,.8)') : (night ? 'rgba(30,35,43,.72)' : 'rgba(230,232,226,.8)');
            g.fill();
            g.lineWidth = c.mine ? 2 : 1;
            g.strokeStyle = c.mine ? ME : gate ? '#ff2d3f' : night ? '#3a414c' : '#cfd3d8';
            g.stroke();
            if (gate) { g.font = 'bold ' + Math.round(unit * 0.5) + 'px sans-serif'; g.fillStyle = '#ff2d3f'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('!', X(c.x, c.y), Y(c.x, c.y)); }
        }
        const tp = Math.round(Math.max(18, Math.min(34, unit * 0.3)));
        for (const t of D.slots) {
            const x = X(t.x, t.y), y = Y(t.x, t.y);
            if (!t.mine) { g.beginPath(); g.arc(x, y, Math.max(2, unit * 0.05), 0, 6.283); g.fillStyle = STORE_COL[t.t]; g.globalAlpha = 0.6; g.fill(); g.globalAlpha = 1; continue; }
            if (!t.vis) { g.beginPath(); g.arc(x, y, tp / 2, 0, 6.283); g.setLineDash([3, 3]); g.strokeStyle = STORE_COL[t.t]; g.lineWidth = 2; g.stroke(); g.setLineDash([]); continue; }
            const z = t.base ? Math.round(tp * 1.3) : tp, s = art().sprite(t.t, t.base ? '#111827' : ME, z), d = s.width / dpr;
            g.drawImage(s, x - d / 2, y - d / 2, d, d);
            for (let i = 0; i < t.lv; i++) { g.beginPath(); g.arc(x - 6 + i * 6, y + d / 2 + 3, 2.4, 0, 6.283); g.fillStyle = '#f5b400'; g.fill(); }
        }
        if (D.sel) { const t = D.sel; g.beginPath(); g.arc(X(t.x, t.y), Y(t.x, t.y), (TW[t.t].rng + 0.15 * (t.lv - 1)) * unit, 0, 6.283); g.fillStyle = 'rgba(47,107,255,.1)'; g.fill(); g.strokeStyle = ME; g.lineWidth = 1.5; g.stroke(); }
        for (const m of D.mons) {
            const M = MO[m.k], s = art().sprite(M.art, '', Math.round(tp * M.sz)), d = s.width / dpr, x = X(m.x, m.y), y = Y(m.x, m.y);
            g.drawImage(s, x - d / 2, y - d / 2, d, d);
            if (m.hp < m.max) { g.fillStyle = 'rgba(0,0,0,.5)'; g.fillRect(x - d * 0.4, y + d / 2 - 1, d * 0.8, 3); g.fillStyle = '#ff4d4d'; g.fillRect(x - d * 0.4, y + d / 2 - 1, d * 0.8 * m.hp / m.max, 3); }
        }
        for (const f of D.fx) {
            const a = f.l / f.L;
            g.beginPath();
            if (f.t === 'boom') { g.arc(X(f.x, f.y), Y(f.x, f.y), f.r * unit, 0, 6.283); g.strokeStyle = 'rgba(240,122,26,' + a + ')'; g.lineWidth = 3; }
            else { g.moveTo(X(f.x, f.y), Y(f.x, f.y)); g.lineTo(X(f.x2, f.y2), Y(f.x2, f.y2)); g.strokeStyle = f.t === 'slash' ? 'rgba(255,255,255,' + a + ')' : 'rgba(59,111,216,' + a + ')'; g.lineWidth = f.t === 'slash' ? 3 : 2; }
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
        ttl.append(el('b', '', T('로땅 디펜스', 'LottoHex defense')), ui.stat = el('span', 'lb-time'));
        ui.speed = el('div', 'lb-seg'); ui.speed.setAttribute('role', 'group'); ui.speed.setAttribute('aria-label', T('속도', 'Speed'));
        [1, 2, 4].forEach(s => { const b = btn('', '×' + s); b.dataset.sp = s; b.setAttribute('aria-pressed', String(s === 1)); ui.speed.append(b); });
        ui.go = btn('lb-go');
        top.append(ui.exit, ttl, ui.speed, ui.go);
        ui.toast = el('p', 'lb-toast'); ui.toast.setAttribute('role', 'status');
        const bot = el('div', 'lb-bot');
        ui.sel = el('div', 'lb-sel');
        ui.legend = el('p', 'lb-legend');
        const ic = (k, c) => art().svg(k, c || 'currentColor', 16);
        ui.legend.innerHTML = [0, 1, 2].map(k => '<span>' + ic(k, ME) + ' <b>' + T(TW[k].ko, TW[k].en) + '</b> ' + T(['일반', '2등', '1등'][k] + ' 판매점', ['regular', '2nd-prize', '1st-prize'][k] + ' retailer') + '</span>').join('') +
            '<span>' + MO.map(m => ic(m.art)).join('') + ' ' + T('쥐떼 · 멧돼지 · 도깨비 · 구미호', 'rats · boar · dokkaebi · nine-tailed fox') + '</span>' +
            '<span>' + T('탑은 다녀온 판매점 자리에 섭니다. 복권을 살 필요는 없습니다.', 'Towers stand where you have visited. No purchase needed.') + '</span>' +
            '<span class="lb-credit"><a href="' + art().CREDIT.url + '" target="_blank" rel="noopener">' + T(art().CREDIT.ko, art().CREDIT.en) + '</a></span>';
        bot.append(ui.sel, ui.legend);
        ui.result = el('div', 'lb-result'); ui.result.hidden = true;
        const rb = el('div', 'lb-result-in');
        rb.append(el('h3'), el('p'));
        const row = el('div', 'lb-row');
        const again = btn('lb-go', T('다시 하기', 'Play again')); again.dataset.lb = 'again';
        const leave = btn('', T('나가기', 'Leave')); leave.dataset.lb = 'leave';
        row.append(again, leave); rb.append(row); ui.result.append(rb);
        wrap.append(top, ui.toast, bot, ui.result);
        root.append(wrap);
        ui.wrap = wrap;
        ui.exit.addEventListener('click', close);
        ui.go.addEventListener('click', startWave);
        ui.speed.addEventListener('click', e => { const b = e.target.closest('[data-sp]'); if (!b) return; D.speed = +b.dataset.sp; ui.speed.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', String(x === b))); });
        ui.result.addEventListener('click', e => { const b = e.target.closest('[data-lb]'); if (!b) return; if (b.dataset.lb === 'leave') close(); else { setup(); ui.result.hidden = true; drawSel(); bar(); } });
        return ui;
    }
    function bar() {
        const ui = D.ui, T = D.T;
        ui.stat.textContent = T(D.dayLabel + ' 침공 ' + D.wave + '/' + WAVES + ' · 본진 ' + D.hp + ' · 금 ' + D.gold, D.dayLabel + ' wave ' + D.wave + '/' + WAVES + ' · base ' + D.hp + ' · gold ' + D.gold);
        ui.go.textContent = D.over ? T('끝', 'Over') : D.run ? T('침공 중', 'Under attack') : T((D.wave + 1) + '차 시작', 'Wave ' + (D.wave + 1));
        ui.go.disabled = D.run || D.over;
        if (D.sel) drawSel();
    }
    function drawSel() {
        const ui = D.ui, T = D.T, t = D.sel, box = ui.sel;
        box.textContent = '';
        if (!t) {
            const n = D.slots.filter(s => s.vis && !s.base).length, empty = D.slots.filter(s => s.mine && !s.vis).length;
            box.append(el('p', 'lb-sel-t', D.opts.demo ? T('체험 — 내 블록이 없는 곳이라 가상의 탑 ' + n + '개로 지킵니다', 'Demo — you hold no block here, so ' + n + ' sample towers defend')
                : T('내 탑 ' + n + '개 · 빈 자리 ' + empty + '곳 · 탑을 누르면 강화', 'My towers ' + n + ' · empty spots ' + empty + ' · tap a tower to upgrade')));
            let best = 0; try { best = Number(localStorage.getItem('lt-def-' + D.seed)) || 0; } catch (e) { /* 기록 없음 */ }
            if (best) box.append(el('p', 'lb-sel-s', T('오늘 최고 ' + best + '점', 'Today\'s best: ' + best)));
            return;
        }
        const W = TW[t.t], h = el('p', 'lb-sel-t');
        h.innerHTML = art().svg(t.t, ME, 18) + ' ';
        h.append(el('b', '', t.name), document.createTextNode(' · ' + T(W.ko, W.en)));
        box.append(h);
        if (!t.mine) { box.append(el('p', 'lb-sel-s', T('내 블록 밖의 판매점입니다.', 'Outside your blocks.'))); return; }
        if (!t.vis) { box.append(el('p', 'lb-sel-s', T('아직 안 다녀온 곳입니다. 다녀오면 이 자리에 ' + W.ko + '이 섭니다.', 'Not visited yet — visit to raise a ' + W.en.toLowerCase() + ' here.'))); return; }
        box.append(el('p', 'lb-sel-s', T(t.lv + '단계 · 공격 ' + Math.round(W.dmg * 1.6 ** (t.lv - 1)) + ' · 사거리 ' + (W.rng + 0.15 * (t.lv - 1)).toFixed(1) + (W.aoe ? ' · 범위' : ''), 'Level ' + t.lv + ' · damage ' + Math.round(W.dmg * 1.6 ** (t.lv - 1)) + ' · range ' + (W.rng + 0.15 * (t.lv - 1)).toFixed(1) + (W.aoe ? ' · splash' : ''))));
        if (t.lv < 3) {
            const c = UP[t.lv - 1], b = btn('lb-go', T((t.lv + 1) + '단계로 강화 · 금 ' + c, 'Upgrade to ' + (t.lv + 1) + ' · gold ' + c));
            b.disabled = D.gold < c;
            b.addEventListener('click', () => { if (D.gold < c) return; D.gold -= c; t.lv++; bar(); drawSel(); });
            box.append(b);
        }
    }
    function onMapClick(e) {
        const o = D.opts, [x, y] = o.toXY(e.lngLat.lat, e.lngLat.lng), wx = x / o.R0 - D.bx, wy = y / o.R0 - D.by;
        let best = null, bd = 0.45 * 0.45;   // 손가락으로도 맞게(칸의 반쯤)
        for (const t of D.slots) { const d = (t.x - wx) ** 2 + (t.y - wy) ** 2; if (d < bd && (t.mine || !best)) { bd = d; best = t; } }
        D.sel = best; drawSel();
    }

    // ───── 돌리기 ─────
    let raf = 0, last = 0, barT = 0;
    function frame(now) {
        if (!D || !D.open) return;
        const e = Math.min(0.25, (now - last) / 1000); last = now;
        if (D.run) { D.acc += e * D.speed; let n = 0; while (D.acc >= DT && n < 12 && D.run) { step(); D.acc -= DT; n++; } if (n >= 12) D.acc = 0; }
        draw();
        barT += e; if (barT >= 0.25) { barT = 0; bar(); }
        if (D.toastT > 0) { D.toastT -= e; if (D.toastT <= 0) D.ui.toast.textContent = ''; }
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
        const ll = (x, y) => o.toLL((D.bx + x) * o.R0, (D.by + y) * o.R0);
        const mr = cont.getBoundingClientRect(), tr = D.ui.wrap.querySelector('.lb-top').getBoundingClientRect(), br2 = D.ui.wrap.querySelector('.lb-bot').getBoundingClientRect();
        const side = mr.width < 900 ? 0 : br2.right - mr.left;
        const pad = { top: Math.max(16, tr.bottom - mr.top + 8), bottom: mr.width < 900 ? Math.max(16, mr.bottom - br2.top + 8) : 16, left: 16 + side, right: 16 };
        if (pad.top + pad.bottom > mr.height - 160) pad.bottom = Math.max(16, mr.height - 160 - pad.top);
        o.map.fitBounds([ll(-RAD * S3 - 1, -RAD * 1.5 - 1), ll(RAD * S3 + 1, RAD * 1.5 + 1)], { padding: pad, pitch: 0, bearing: 0, duration: 700 });
        drawSel(); bar();
        say(o.T('빨간 ! 에서 몬스터가 옵니다', 'Monsters come from the red !'));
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
