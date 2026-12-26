/* 로땅 블록 광고 시험 화면 (2026-12-25 사장님 — "4번 6번 10번이 괜찮아 보이는데, 지도랑 같이 볼 순 없나? 3d 로 바뀌거나 확대하면")
 * 주소에 ?adtest=4 · 6 · 10 을 붙였을 때만 js/store-map.js 가 불러온다. 광고는 모두 가짜(상호를 바꾼 예시)이고 서버에 아무것도 보내지 않는다.
 *   4  가게 핀: 블록 안 실제 판매점 자리에 핀 모양 로고
 *   6  가운데만 말풍선: 다른 블록은 작은 점, 화면 가운데 블록 위에만 말풍선 광고가 떠서 따라다님
 *   10 가운데만 펼침: 화면 가운데 블록만 광고로 채워지고 점령자 이름은 위 리본으로
 * 공통: 화면 가운데 블록 100%, 둘레 6칸 55%, 그 바깥 12칸 25%, 더 바깥 7% → 3%. 칸 단위 소수 거리로 재서 움직이는 동안 이어지게 변한다.
 */
(function () {
    'use strict';
    const BR = [   // [이름, 한 줄, 바탕, 글자, 줄임]
        ['메고커피', 'MEGO COFFEE', '#ffd84a', '#2b1d10', 'MG'], ['빽다빵', '저가 커피 · 빵', '#f2c200', '#3a2208', '빽'],
        ['박가네', '김밥 · 분식', '#d7262e', '#fff35c', '박'], ['다있소', '생활용품', '#e60012', '#ffffff', '다'],
        ['파리바켓', 'BAKERY', '#0d2c6c', '#ffffff', 'P'], ['교춘치킨', 'CHICKEN', '#161616', '#d9ac52', '교'],
        ['스타북스', '북카페', '#00704a', '#ffffff', 'S'], ['CV', '편의점 24', '#6a2c91', '#a8dc5a', 'CV'],
        ['N blog', '동네맛집일기', '#03c75a', '#ffffff', 'N'], ['T story', '코인 공부 노트', '#eb531f', '#ffffff', 'T'],
        ['TrueVolumes', 'truevolumes.com', '#ffffff', '#1f4bff', 'TV'], ['맘스터취', 'BURGER', '#c8102e', '#ffffff', '맘'],
        ['올리브엉', '헬스 · 뷰티', '#8cc63f', '#123d12', 'O'],
    ];
    const S3 = Math.sqrt(3), LAT0 = 36, LNG0 = 127.5, KY = 110.95, KX = 111.32 * Math.cos(LAT0 * Math.PI / 180);
    const hash = k => { let h = 2166136261; for (let i = 0; i < k.length; i++) h = Math.imul(h ^ k.charCodeAt(i), 16777619); h ^= h >>> 13; return (Math.imul(h, 1274126177) ^ (h >>> 16)) >>> 0; };
    const adOf = k => { const h = hash(k); return h % 9 === 0 ? null : BR[h % BR.length]; };
    const fall = d => d <= 1 ? 1 - 0.45 * Math.max(0, (d - 0.35) / 0.65) : d <= 2 ? 0.55 - 0.3 * (d - 1) : d <= 3 ? 0.25 - 0.18 * (d - 2) : Math.max(0.03, 0.07 - (d - 3) * 0.02);
    const FONT = "'Pretendard', 'Noto Sans KR', system-ui, sans-serif";

    function start(o) {
        const { map, HX } = o;
        let mode = String(new URLSearchParams(location.search).get('adtest') || '4');
        if (!/^(4|6|10)$/.test(mode)) mode = '4';
        const box = map.getContainer();
        const cv = document.createElement('canvas');
        cv.className = 'sm-adtest';
        cv.setAttribute('aria-hidden', 'true');
        cv.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:1';
        box.appendChild(cv);
        const g = cv.getContext('2d');
        // 시험 표시 · 시안 바꾸기
        const bar = document.createElement('div');
        bar.className = 'sm-adtest-bar';
        bar.innerHTML = '<b>광고 시험 · 가짜 광고</b>' + ['4', '6', '10'].map(m => `<button type="button" data-m="${m}">${m}번</button>`).join('');
        box.appendChild(bar);
        const paintBar = () => bar.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.m === mode)));
        bar.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; mode = b.dataset.m; paintBar(); bubble.hidden = true; map.triggerRepaint(); });
        paintBar();
        // 6번 말풍선(DOM — 글자가 또렷하고, 자리를 옮길 때 CSS 로 부드럽게)
        const bubble = document.createElement('div');
        bubble.className = 'sm-adtest-bubble';
        bubble.hidden = true;
        box.appendChild(bubble);

        // 아래 광고 정보 카드: 화면 가운데 블록의 광고 · 주인(2026-12-26 사장님 — "아래 광고정보까지 뜨게")
        const card = document.createElement('div');
        card.className = 'sm-adtest-card';
        card.hidden = true;
        box.appendChild(card);
        const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
        function fillCard(k) {
            const b = adOf(k), ow = o.owner(k);
            card.textContent = '';
            const logo = el('i', 'sm-adtest-logo', b ? b[4] : '');
            if (b) { logo.style.background = b[2]; logo.style.color = b[3]; }
            const mid = el('div', 'sm-adtest-mid');
            const top = el('div', 'sm-adtest-top');
            if (b) top.append(el('b', 'sm-adtest-tag', '광고'));
            const bl = o.block ? o.block(k) : ['', ''];
            top.append(el('span', '', [bl[0] || '블록', bl[1]].filter(Boolean).join(' · ')));
            mid.append(top, el('strong', '', b ? b[0] + ' — ' + b[1] : '이 블록의 광고 자리가 비어 있습니다'));
            const own = el('span', 'sm-adtest-own', '주인 · ' + (ow && ow[0] ? ow[0] : '없음'));
            mid.append(own);
            const site = b && /blog|story|\./i.test(b[0] + b[1]);
            const go = el('a', 'sm-adtest-go', b ? (site ? '사이트 보기' : '가게 보기') : '광고 넣기');
            go.href = '#'; go.addEventListener('click', e => e.preventDefault());
            card.append(logo, mid, go);
        }
        function placeCard() {
            // 채팅 줄과 같은 너비로 그 바로 위에(12/26 사장님 — 겹쳤다). 로땅 판이 더 높으면 판 위에
            const br = box.getBoundingClientRect();
            const vis = e => e && !e.hidden && e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden';
            const chat = document.getElementById('chat-fab'), terrEl = document.getElementById('sm-terr');
            let bottom = br.bottom;
            [chat, terrEl].forEach(e => { if (!vis(e)) return; const r = e.getBoundingClientRect(); if (r.height && r.top > br.top + br.height / 2 && r.top < bottom) bottom = r.top; });
            card.style.bottom = Math.max(8, br.bottom - bottom + 8) + 'px';
            if (vis(chat)) { const r = chat.getBoundingClientRect(); card.style.left = (r.left - br.left) + 'px'; card.style.right = 'auto'; card.style.width = r.width + 'px'; card.style.maxWidth = 'none'; }
            else { card.style.left = ''; card.style.right = ''; card.style.width = ''; card.style.maxWidth = ''; }
        }
        // 10번: 점령자 이름(지도 글자 층 terr-name)을 블록 아래 왼쪽 반으로 비킨다 — 광고는 대각선 위 절반
        let nameMoved = null;
        function moveNames(on) {
            if (nameMoved === on || !map.getLayer('terr-name')) return;
            nameMoved = on;
            map.setPaintProperty('terr-name', 'text-translate', on ? ['interpolate', ['exponential', 2], ['zoom'], 11, ['literal', [-2, 4]], 16, ['literal', [-63, 120]]] : ['literal', [0, 0]]);
        }
        let cardKey = null;
        const ringCache = new Map(), ctrCache = new Map();
        const ring = k => { let r = ringCache.get(k); if (!r) { r = HX.ringOf(k).slice(0, 6); ringCache.set(k, r); } return r; };
        const ctr = k => { let c = ctrCache.get(k); if (!c) { c = HX.centerOf(k); ctrCache.set(k, c); } return c; };
        const alpha = new Map(); let lastCenter = null, lastT = 0;

        function frac(lng, lat) {
            const x = (lng - LNG0) * KX, y = (lat - LAT0) * KY;
            return [(S3 / 3 * x - y / 3) / HX.R, (2 / 3 * y) / HX.R];
        }
        function hexDist(k, fq, fr) {
            const p = k.split(','), q = +p[0], r = +p[1];
            return Math.max(Math.abs(q - fq), Math.abs(r - fr), Math.abs(q + r - fq - fr));
        }
        function size() {
            const dpr = Math.min(2, window.devicePixelRatio || 1), w = box.clientWidth, h = box.clientHeight;
            if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
            g.setTransform(dpr, 0, 0, dpr, 0, 0);
            return [w, h];
        }
        function rr(x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
        function pin(x, y, s, b) {
            g.save(); g.translate(x, y); g.scale(s / 24, s / 24);
            g.beginPath(); g.moveTo(0, 0); g.bezierCurveTo(-4, -7, -11, -10, -11, -18); g.arc(0, -18, 11, Math.PI, 0); g.bezierCurveTo(11, -10, 4, -7, 0, 0); g.closePath();
            g.fillStyle = b[2]; g.fill(); g.lineWidth = 1.5; g.strokeStyle = '#121829'; g.stroke();
            g.fillStyle = b[3]; g.font = `900 ${b[4].length > 1 ? 9 : 11}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(b[4], 0, -18);
            g.restore();
        }
        function draw() {
            const [w, h] = size();
            g.clearRect(0, 0, w, h);
            const cells = o.cells();
            const z = map.getZoom();
            if (!cells || z < 11.5) { bubble.hidden = true; card.hidden = true; return; }
            // 판정 자리 = 보이는 지도의 정가운데(위 도구줄 아래 ~ 아래 카드 · 채팅 줄 · 로땅 판 위). 지도 중심(padding 이 들어감)과 다를 수 있다
            const br = box.getBoundingClientRect(), topEl = document.querySelector('.sm-top');
            const yTop = topEl ? Math.max(0, topEl.getBoundingClientRect().bottom - br.top) : 0;
            const yBot = card.hidden ? (parseFloat(card.style.bottom) ? h - parseFloat(card.style.bottom) : h) : card.getBoundingClientRect().top - br.top;
            const vc = map.unproject([w / 2, (yTop + Math.max(yTop + 40, yBot)) / 2]), c0 = vc, [fq, fr] = frac(c0.lng, c0.lat);
            const b0 = map.getBounds(), pad = 0.02;
            const W = b0.getWest() - pad, E = b0.getEast() + pad, S = b0.getSouth() - pad, N = b0.getNorth() + pad;
            const pc = map.project([c0.lng, c0.lat]);
            // 칸 하나의 화면 크기(가운데에서 잰 반지름 px)
            let center = null, best = 9;
            const list = [];
            cells.forEach((stores, k) => {
                const c = ctr(k);
                if (c[0] < W || c[0] > E || c[1] < S || c[1] > N) return;
                const d = hexDist(k, fq, fr);
                if (d < best) { best = d; center = k; }
                list.push([k, d, stores]);
            });
            const now = performance.now(), dt = Math.min(64, now - (lastT || now)); lastT = now;
            if (center !== lastCenter) lastCenter = center;
            let moving = false;
            list.sort((a, b) => b[1] - a[1]);   // 먼 칸부터 그려 가운데가 위로
            let bub = null;
            for (const [k, d, stores] of list) {
                const b = adOf(k);
                if (!b) continue;
                const isC = k === center;
                const op = isC ? 1 : Math.min(0.85, fall(d));
                const pts = ring(k).map(p => map.project(p));
                const p0 = map.project(ctr(k));
                const rad = Math.max(...pts.map(p => Math.hypot(p.x - p0.x, p.y - p0.y)));
                if (mode === '4') {
                    const st = stores[hash(k) % stores.length], ll = o.storeLL(st);
                    const p = ll ? map.project([ll[1], ll[0]]) : p0;
                    const s = Math.max(18, Math.min(40, rad * 0.42)) * (isC ? 1.3 : 1);
                    g.globalAlpha = op; pin(p.x, p.y, s, b); g.globalAlpha = 1;
                } else if (mode === '6') {
                    const tr = pts[0], dx = p0.x + (tr.x - p0.x) * 0.55, dy = p0.y + (tr.y - p0.y) * 0.55;
                    if (!isC) { g.globalAlpha = Math.max(0.3, op); g.beginPath(); g.arc(dx, dy, Math.max(3, Math.min(6, rad * 0.06)), 0, 6.2832); g.fillStyle = b[2]; g.fill(); g.lineWidth = 1; g.strokeStyle = '#121829'; g.stroke(); g.globalAlpha = 1; }
                    else { const top = pts.reduce((m, p) => (p.y < m.y ? p : m), pts[0]); bub = { x: p0.x, y: top.y, b }; }
                } else {
                    // 10번(12/26 다시): 반쪽 광고는 가운데 블록에만(다른 블록까지 깔면 사선 줄무늬로 보였다).
                    // 가운데 반쪽은 0.9 — 판매점 점이 비친다. 나머지는 블록 위쪽 반에 작은 로고 네모만, 거리만큼 투명
                    const up = [pts[3], pts[2], pts[1], pts[0]];
                    const cx = (up[0].x + up[1].x + up[2].x + up[3].x) / 4, cy = (up[0].y + up[1].y + up[2].y + up[3].y) / 4;
                    const tgt = isC ? 0.9 : 0, cur = alpha.get(k) || 0, nx = cur + (tgt - cur) * Math.min(1, dt / 90);
                    if (Math.abs(nx - tgt) > 0.01) moving = true;
                    if (nx > 0.01) alpha.set(k, nx); else alpha.delete(k);
                    if (nx > 0.01) {
                        g.globalAlpha = nx; g.beginPath(); up.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y))); g.closePath();
                        g.fillStyle = b[2]; g.fill();
                        g.globalAlpha = Math.min(1, nx / 0.9); g.lineWidth = 2.5; g.strokeStyle = '#ffffff'; g.lineJoin = 'round'; g.stroke();
                        const fs = Math.max(12, Math.min(22, rad * 0.22));
                        g.fillStyle = b[3]; g.textAlign = 'center'; g.textBaseline = 'middle';
                        g.font = `900 ${fs}px ${FONT}`; g.fillText(b[0], cx + rad * 0.04, cy - fs * 0.1);
                        g.font = `700 ${Math.max(11, fs * 0.55)}px ${FONT}`; g.fillText(b[1], cx + rad * 0.04, cy + fs * 0.85);
                    }
                    const sq = Math.max(12, Math.min(24, rad * 0.24)), so = (isC ? 0 : 1) * (1 - nx / 0.9) * Math.max(0.25, op);
                    if (so > 0.02) {
                        g.globalAlpha = so; rr(cx - sq / 2, cy - sq / 2, sq, sq, sq * 0.25); g.fillStyle = b[2]; g.fill(); g.lineWidth = 1; g.strokeStyle = '#121829'; g.stroke();
                        g.fillStyle = b[3]; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `900 ${Math.max(9, sq * (b[4].length > 1 ? 0.4 : 0.55))}px ${FONT}`; g.fillText(b[4], cx, cy + 0.5);
                    }
                    g.globalAlpha = 1;
                }
            }
            moveNames(mode === '10');
            if (mode === '6' && bub) {
                const b = bub.b, key = b[0];
                if (bubble.dataset.k !== key) {
                    bubble.dataset.k = key;
                    bubble.innerHTML = '';
                    const m = document.createElement('i'); m.textContent = b[4]; m.style.background = b[2]; m.style.color = b[3];
                    const t = document.createElement('span'); const n = document.createElement('b'); n.textContent = b[0]; const s = document.createElement('small'); s.textContent = b[1];
                    t.append(n, s); bubble.append(m, t);
                }
                bubble.hidden = false;
                bubble.style.transform = `translate(${Math.round(bub.x)}px, ${Math.round(bub.y)}px) translate(-50%, -100%)`;
            } else bubble.hidden = true;
            if (center) { const ck = center + (o.block && o.block(center)[0] ? '' : '?'); if (ck !== cardKey) { cardKey = ck; fillCard(center); } card.hidden = false; placeCard(); } else card.hidden = true;
            if (moving) map.triggerRepaint();
            void pc;
        }
        map.on('render', draw);
        map.triggerRepaint();
    }
    window.LottangAdTest = { start };
})();
