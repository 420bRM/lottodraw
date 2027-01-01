/* 로땅 블록 광고 시험 화면 (2026-12-25 사장님 — "4번 6번 10번이 괜찮아 보이는데, 지도랑 같이 볼 순 없나? 3d 로 바뀌거나 확대하면")
 * 주소에 ?adtest=4 · 6 · 10 을 붙였을 때만 js/store-map.js 가 불러온다. 광고는 모두 가짜(상호를 바꾼 예시)이고 서버에 아무것도 보내지 않는다.
 *   4  가게 핀: 블록 안 실제 판매점 자리에 핀 모양 로고
 *   6  가운데만 말풍선: 다른 블록은 작은 점, 화면 가운데 블록 위에만 말풍선 광고가 떠서 따라다님
 *   10 코너 작은 육각형 · 11 블록 가운데 글자 로고 · 12 11번 + 3D 에서는 블록 위에 세운 간판(전투 ⚔️ 처럼)
 * 공통: 화면 가운데 블록 100%, 둘레 6칸 55%, 그 바깥 12칸 25%, 더 바깥 7% → 3%. 칸 단위 소수 거리로 재서 움직이는 동안 이어지게 변한다.
 */
(function () {
    'use strict';
    // 12/26 사장님 — 우리 사이트 풀네임 로고로 시험. [이름, 한 줄, 대표색, 글자색, 줄임, 글자 로고 조각[[글자, 색]], 주소]
    const BR = [
        ['TrueVolumes.com', '코인 거래량 분석', '#1f4bff', '#ffffff', 'TV', [['True', '#111827'], ['Volumes', '#1f4bff'], ['.com', '#6b7280']], 'https://truevolumes.com/'],
        ['lottodraw.kr', '로또 번호 · 판매점 지도', '#003087', '#ffffff', 'LD', [['lottodraw', '#003087'], ['.kr', '#6b7280']], 'https://lottodraw.kr/'],
        ['detailcrop.com', '상세컷 자르기', '#0f766e', '#ffffff', 'DC', [['detail', '#111827'], ['crop', '#0f766e'], ['.com', '#6b7280']], 'https://detailcrop.com/'],
        ['recompmate.com', '체성분 · 운동 기록', '#111111', '#ffffff', 'RM', [['RECOMP', '#111111'], ['mate', '#111111'], ['.com', '#6b7280']], 'https://recompmate.com/'],
        ['bigart.gallery', '대형 작품 액자', '#e8431e', '#ffffff', 'BA', [['BIG', '#191c1d'], ['ART', '#e8431e'], ['.gallery', '#6b7280']], 'https://bigart.gallery/'],
    ];
    const S3 = Math.sqrt(3), LAT0 = 36, LNG0 = 127.5, KY = 110.95, KX = 111.32 * Math.cos(LAT0 * Math.PI / 180);
    const hash = k => { let h = 2166136261; for (let i = 0; i < k.length; i++) h = Math.imul(h ^ k.charCodeAt(i), 16777619); h ^= h >>> 13; return (Math.imul(h, 1274126177) ^ (h >>> 16)) >>> 0; };
    // '광고 넣기'(12/29)로 이 기기에 걸어 둔 시험 광고 — localStorage lt-adtest-mine { "q,r": 광고 } (서버 · 결제 없음)
    const MINE_KEY = 'lt-adtest-mine';
    let mine = {}; try { mine = JSON.parse(localStorage.getItem(MINE_KEY) || '{}') || {}; } catch (e) { mine = {}; }
    const saveMine = () => { try { localStorage.setItem(MINE_KEY, JSON.stringify(mine)); } catch (e) { /* 저장 못 해도 이번 화면엔 보인다 */ } };
    const adOf = k => { if (mine[k]) return mine[k].ad; const h = hash(k); return h % 9 === 0 ? null : BR[h % BR.length]; };
    // 광고로 나가는 주소: 광고 효과를 잴 수 있게 utm 을 붙인다
    const outUrl = b => { try { const u = new URL(b[6]); u.searchParams.set('utm_source', 'lottodraw'); u.searchParams.set('utm_medium', 'block_ad'); u.searchParams.set('utm_campaign', 'adtest'); return u.href; } catch (e) { return b[6]; } };
    const go = b => { if (b && b[6]) window.open(outUrl(b), '_blank', 'noopener'); };
    // 광고 넣기에서 올린 로고 그림(12/29 사장님): b[7] = data URL. 처음 그릴 때 읽고, 다 읽으면 지도를 다시 그린다
    const imgs = new Map();
    const imgOf = (src, onload) => { let im = imgs.get(src); if (!im) { im = new Image(); im.onload = onload; im.src = src; imgs.set(src, im); } return im.complete && im.naturalWidth ? im : null; };
    const STILL = !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
    const fall = d => d <= 1 ? 1 - 0.45 * Math.max(0, (d - 0.35) / 0.65) : d <= 2 ? 0.55 - 0.3 * (d - 1) : d <= 3 ? 0.25 - 0.18 * (d - 2) : Math.max(0.03, 0.07 - (d - 3) * 0.02);
    const FONT = "'Pretendard', 'Noto Sans KR', system-ui, sans-serif";

    function start(o) {
        const { map, HX } = o;
        // 시험 환경(점령 자료 없음)에서 세운 아이디를 보려면 주소에 &fakeowner=1 — 블록 셋에 하나꼴로 가짜 주인
        if (/[?&]fakeowner=1/.test(location.search)) { const real = o.owner, NK = ['토스트구워와', '킹오브강남', '로갤러', 'Lv999로또헌터']; o.owner = k => real(k) || (hash(k) % 3 === 0 ? [NK[hash(k) % 4]] : null); }
        let mode = String(new URLSearchParams(location.search).get('adtest') || '4');
        if (!/^(4|6|10|11|12|13|14|15)$/.test(mode)) mode = '11';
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
        bar.innerHTML = '<b>광고 시험</b>' + ['4', '6', '10', '11', '12', '13', '14', '15'].map(m => `<button type="button" data-m="${m}">${m}번</button>`).join('');
        box.appendChild(bar);
        const paintBar = () => bar.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.m === mode)));
        bar.addEventListener('click', e => { const b = e.target.closest('button[data-m]'); if (!b) return; mode = b.dataset.m; paintBar(); bubble.hidden = true; map.triggerRepaint(); });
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
            if (!b) return;
            const mid = el('div', 'sm-adtest-mid');
            const top = el('div', 'sm-adtest-top');
            top.append(el('b', 'sm-adtest-tag', '광고'));
            const bl = o.block ? o.block(k) : ['', ''];
            top.append(el('span', '', [bl[0] || '블록', bl[1]].filter(Boolean).join(' · ')));
            const word = el('strong', 'sm-adtest-word');
            if (b[7]) { const im = el('img', 'sm-adtest-img'); im.src = b[7]; im.alt = b[0]; word.append(im); }
            else b[5].forEach(([t, c]) => { const sp = el('span', '', t); sp.style.color = c; word.append(sp); });
            mid.append(top, word, el('span', 'sm-adtest-own', b[1] + ' · 주인 ' + (ow && ow[0] ? ow[0] : '없음')));
            const a = el('a', 'sm-adtest-go', '사이트 보기');
            a.href = outUrl(b); a.target = '_blank'; a.rel = 'noopener';
            card.append(mid, a);
        }
        function placeCard() {
            // 채팅 줄과 같은 너비로 그 바로 위에(12/26 사장님 — 겹쳤다). 로땅 판이 더 높으면 판 위에
            const br = box.getBoundingClientRect();
            const vis = e => e && !e.hidden && e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden';
            const chat = document.getElementById('chat-fab'), terrEl = document.getElementById('sm-terr');
            let bottom = br.bottom;
            [chat, terrEl].forEach(e => { if (!vis(e)) return; const r = e.getBoundingClientRect(); if (r.height && r.top > br.top + br.height / 2 && r.top < bottom) bottom = r.top; });
            card.style.bottom = Math.max(8, br.bottom - bottom + 8) + 'px';
            const chatR = vis(chat) ? chat.getBoundingClientRect() : null;
            // 휴대폰은 채팅이 긴 줄이라 그 너비에 맞춘다. PC 는 채팅이 작은 단추라(12/30 — 카드가 단추 폭으로 눌려 글이 잘렸다) 기본 너비로
            if (chatR && chatR.width >= 240) { const r = chatR; card.style.left = (r.left - br.left) + 'px'; card.style.right = 'auto'; card.style.width = r.width + 'px'; card.style.maxWidth = 'none'; }
            else { card.style.left = ''; card.style.right = ''; card.style.width = ''; card.style.maxWidth = ''; }
        }
        // 10번: 점령자 이름(지도 글자 층 terr-name)을 블록 아래 왼쪽 반으로 비킨다 — 광고는 대각선 위 절반
        let nameMoved = null;
        function moveNames(on) {
            if (nameMoved === on || !map.getLayer('terr-name')) return;
            nameMoved = on;
            map.setPaintProperty('terr-name', 'text-translate', on ? ['interpolate', ['exponential', 2], ['zoom'], 11, ['literal', [-2, 4]], 16, ['literal', [-63, 120]]] : ['literal', [0, 0]]);
        }
        let namesHidden = null;
        function hideNames(on) {
            if (!on && namesHidden !== true) { namesHidden = false; return; }   // 숨긴 적이 없으면 건드리지 않는다(판매점 화면 등에서는 원래 꺼져 있음)
            if (namesHidden === on || !map.getLayer('terr-name')) return;
            namesHidden = on;
            map.setLayoutProperty('terr-name', 'visibility', on ? 'none' : 'visible');
        }
        let cardKey = null;
        const ringCache = new Map(), ctrCache = new Map();
        const ring = k => { let r = ringCache.get(k); if (!r) { r = HX.ringOf(k).slice(0, 6); ringCache.set(k, r); } return r; };
        const ctr = k => { let c = ctrCache.get(k); if (!c) { c = HX.centerOf(k); ctrCache.set(k, c); } return c; };
        const alpha = new Map(); let lastCenter = null, lastT = 0, hits = [], dpr0 = 1;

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
            dpr0 = dpr;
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
            hits = [];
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
            if (/^1[234]$/.test(mode) && map.getPitch() > 20) list.sort((a, b) => map.project(ctr(a[0])).y - map.project(ctr(b[0])).y);   // 세운 간판: 화면 뒤(위)부터 그려 앞 간판이 가린다
            else list.sort((a, b) => b[1] - a[1]);   // 먼 칸부터 그려 가운데가 위로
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
                    hits.push([p.x - s / 2, p.y - s * 1.25, s, s * 1.25, b]);
                } else if (mode === '6') {
                    const tr = pts[0], dx = p0.x + (tr.x - p0.x) * 0.55, dy = p0.y + (tr.y - p0.y) * 0.55;
                    if (!isC) { g.globalAlpha = Math.max(0.3, op); g.beginPath(); g.arc(dx, dy, Math.max(3, Math.min(6, rad * 0.06)), 0, 6.2832); g.fillStyle = b[2]; g.fill(); g.lineWidth = 1; g.strokeStyle = '#121829'; g.stroke(); g.globalAlpha = 1; }
                    else { const top = pts.reduce((m, p) => (p.y < m.y ? p : m), pts[0]); bub = { x: p0.x, y: top.y, b }; }
                } else if (mode === '15') {
                    // 15번(12/30 사장님 — "아이디가 3D 로 뜨고 광고는 평면으로, 육각형 놓이는 것처럼 원근을 고려"):
                    // 광고는 블록 땅에 그린 글씨처럼 눕힌다 — 블록 중심 둘레 지도 좌표 세 점(동 · 남 100m)을 화면에 투영해 그 축으로 그린다(블록 하나 안에서는 원근을 평면 기울기로 근사).
                    // 블록 가운데에서 남쪽으로 조금(세운 아이디 기둥과 안 겹치게). 글자 폭은 블록 폭(1,039m)의 78%
                    const tgt = isC ? 1 : 0, cur = alpha.get(k) || 0, nx = cur + (tgt - cur) * Math.min(1, dt / 90);
                    if (Math.abs(nx - tgt) > 0.01) moving = true;
                    if (nx > 0.01) alpha.set(k, nx); else alpha.delete(k);
                    if (rad < 18) continue;
                    const c = ctr(k), mLng = 100 / (111320 * Math.cos(c[1] * Math.PI / 180)), mLat = 100 / 110950;
                    const pe = map.project([c[0] + mLng, c[1]]), ps = map.project([c[0], c[1] - mLat]);
                    const ax = [(pe.x - p0.x) / 100, (pe.y - p0.y) / 100], ay = [(ps.x - p0.x) / 100, (ps.y - p0.y) / 100];
                    const oy = 230;   // 블록 중심에서 남쪽 230m
                    const a1 = Math.max(0.2, op) + (1 - Math.max(0.2, op)) * nx;
                    const im = b[7] ? imgOf(b[7], () => map.triggerRepaint()) : null;
                    g.save();
                    g.setTransform(dpr0 * ax[0], dpr0 * ax[1], dpr0 * ay[0], dpr0 * ay[1], dpr0 * (p0.x + ay[0] * oy), dpr0 * (p0.y + ay[1] * oy));
                    g.globalAlpha = a1;
                    let tw, th;
                    if (im) { const sc = Math.min(810 / im.naturalWidth, 260 / im.naturalHeight); tw = im.naturalWidth * sc; th = im.naturalHeight * sc; g.drawImage(im, -tw / 2, -th / 2, tw, th); }
                    else {
                        g.font = `800 100px ${FONT}`;
                        const w100 = b[5].reduce((x, [t]) => x + g.measureText(t).width, 0);
                        const fs = Math.min(180, 100 * 810 / Math.max(1, w100)) * (0.9 + 0.1 * nx);
                        g.font = `800 ${fs}px ${FONT}`; g.textBaseline = 'middle'; g.textAlign = 'left';
                        const ws = b[5].map(([t]) => g.measureText(t).width); tw = ws.reduce((x, y) => x + y, 0); th = fs * 1.3;
                        let x = -tw / 2;
                        g.lineJoin = 'round'; g.lineWidth = fs * 0.16; g.strokeStyle = 'rgba(255,255,255,.9)';
                        b[5].forEach(([t], i) => { g.strokeText(t, x, 0); x += ws[i]; });
                        x = -tw / 2;
                        b[5].forEach(([t, col], i) => { g.fillStyle = col; g.fillText(t, x, 0); x += ws[i]; });
                    }
                    g.restore();
                    // 누르는 자리: 눕힌 글자 네 모서리의 화면 위치를 감싸는 네모
                    const cs = [[-tw / 2, -th / 2], [tw / 2, -th / 2], [tw / 2, th / 2], [-tw / 2, th / 2]].map(([u, v]) => [p0.x + ay[0] * oy + ax[0] * u + ay[0] * v, p0.y + ay[1] * oy + ax[1] * u + ay[1] * v]);
                    const xs = cs.map(q => q[0]), ys = cs.map(q => q[1]);
                    hits.push([Math.min(...xs), Math.min(...ys), Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys), b]);
                } else if (/^1[1-4]$/.test(mode)) {
                    // 11번(12/26 사장님 — "중앙에 광고, 풀네임 로고, 로고 뒤 색 · 배경 효과는 빼"): 블록 가운데 위쪽에 글자 로고만.
                    // 가운데 블록은 크게 · 진하게, 나머지는 작게 · 거리만큼 투명. 점령자 이름(지도 글자)은 블록 가운데 그대로 그 아래
                    // 12 · 13 · 14번(12/29 사장님 — "전투 표시처럼 3D 로", "간판 다듬기"): 지도를 20° 넘게 기울였을 때만 선다. 2D 는 11번과 같다
                    //   12 모든 광고가 기둥 위 간판 · 13 가운데 블록만 일어서고(0.28초에 걸쳐 솟음) 나머지는 누운 글자 · 14 기둥 없이 떠서 천천히 오르내림
                    const tgt = isC ? 1 : 0, cur = alpha.get(k) || 0, nx = cur + (tgt - cur) * Math.min(1, dt / 90);
                    if (Math.abs(nx - tgt) > 0.01) moving = true;
                    if (nx > 0.01) alpha.set(k, nx); else alpha.delete(k);
                    const maxW = rad * 1.732 * 0.8, grow = 0.82 + 0.18 * nx;
                    const im = b[7] ? imgOf(b[7], () => map.triggerRepaint()) : null;
                    // 글자 로고는 블록 폭 안에 맞춘다(12/26 사장님 — "블록 넘치지 않도록"): 로고 줄 높이에서 블록 폭의 80%
                    g.font = `800 10px ${FONT}`;
                    const w10 = b[5].reduce((x, [t]) => x + g.measureText(t).width, 0) / 10;
                    let fs = Math.min(maxW / Math.max(1, w10), isC || nx > 0.5 ? 26 : 18) * grow, tw = 0, th = 0, ws = null;
                    if (im) { const mh = (isC || nx > 0.5 ? 44 : 30) * grow, sc = Math.min(maxW / im.naturalWidth, mh / im.naturalHeight); tw = im.naturalWidth * sc; th = im.naturalHeight * sc; fs = th / 1.4; }
                    const a1 = Math.max(0.2, op) + (1 - Math.max(0.2, op)) * nx;
                    if (fs >= 8) {
                        g.font = `800 ${fs}px ${FONT}`; g.textBaseline = 'middle'; g.textAlign = 'left';
                        if (!im) { ws = b[5].map(([t]) => g.measureText(t).width); tw = ws.reduce((x, y) => x + y, 0); th = fs * 1.4; }
                        const tilt = map.getPitch() > 20 && mode !== '11';
                        const up = !tilt ? 0 : mode === '13' ? nx : 1;
                        const yFlat = p0.y - rad * 0.34, yStand = p0.y - Math.max(th * 1.45, rad * 0.6);
                        const bob = mode === '14' && tilt && !STILL ? Math.sin(performance.now() / 700 + (hash(k) % 628) / 100) * th * 0.12 : 0;
                        if (bob) moving = true;
                        const y = yFlat + (yStand - yFlat) * up + bob;
                        if (up > 0.05) {
                            g.save(); g.globalAlpha = a1 * 0.35 * up; g.beginPath(); g.ellipse(p0.x, p0.y, Math.max(5, th * 0.6), Math.max(2, th * 0.16), 0, 0, 6.2832); g.fillStyle = '#121829'; g.fill(); g.restore();
                            if (mode !== '14') { g.globalAlpha = a1 * up; g.beginPath(); g.moveTo(p0.x, p0.y); g.lineTo(p0.x, y + th * 0.45); g.lineWidth = Math.max(1.5, th * 0.08); g.strokeStyle = '#8a93a6'; g.lineCap = 'round'; g.stroke(); }
                        }
                        g.globalAlpha = a1;
                        if (im) g.drawImage(im, p0.x - tw / 2, y - th / 2, tw, th);
                        else {
                            let x = p0.x - tw / 2;
                            g.lineJoin = 'round'; g.lineWidth = 3; g.strokeStyle = 'rgba(255,255,255,.92)';
                            b[5].forEach(([t], i) => { g.strokeText(t, x, y); x += ws[i]; });
                            x = p0.x - tw / 2;
                            b[5].forEach(([t, c], i) => { g.fillStyle = c; g.fillText(t, x, y); x += ws[i]; });
                        }
                        g.globalAlpha = 1;
                        hits.push([p0.x - tw / 2 - 4, y - th / 2, tw + 8, th, b]);
                    }
                } else {
                    // 10번(12/26 사장님 — "반쪽으로 하지 말고 작은 육각형을 우측 코너에"): 블록 오른쪽 위 꼭짓점 쪽에 작은 육각형 로고.
                    // 가운데 블록은 크게 · 원색 · 흰 테두리, 나머지는 거리만큼 투명. 점령자 이름은 블록 가운데 그대로
                    const cr = pts[1], hx = p0.x + (cr.x - p0.x) * 0.58, hy = p0.y + (cr.y - p0.y) * 0.58;
                    const tgt = isC ? 1 : 0, cur = alpha.get(k) || 0, nx = cur + (tgt - cur) * Math.min(1, dt / 90);
                    if (Math.abs(nx - tgt) > 0.01) moving = true;
                    if (nx > 0.01) alpha.set(k, nx); else alpha.delete(k);
                    const r0 = Math.max(8, Math.min(18, rad * 0.2)), hr = r0 * (1 + 0.45 * nx);
                    g.globalAlpha = Math.max(isC ? 1 : 0, Math.max(0.25, op) + (1 - Math.max(0.25, op)) * nx);
                    g.beginPath();
                    for (let i = 0; i < 6; i++) { const a2 = Math.PI / 180 * (60 * i - 90); const x = hx + hr * Math.cos(a2), y = hy + hr * Math.sin(a2); i ? g.lineTo(x, y) : g.moveTo(x, y); }
                    g.closePath(); g.fillStyle = b[2]; g.fill();
                    g.lineWidth = 1 + 1.5 * nx; g.strokeStyle = nx > 0.5 ? '#ffffff' : '#121829'; g.lineJoin = 'round'; g.stroke();
                    g.fillStyle = b[3]; g.textAlign = 'center'; g.textBaseline = 'middle';
                    g.font = `900 ${Math.max(9, hr * (b[4].length > 1 ? 0.62 : 0.85))}px ${FONT}`; g.fillText(b[4], hx, hy + 0.5);
                    g.globalAlpha = 1;
                    hits.push([hx - hr, hy - hr, hr * 2, hr * 2, b]);
                }
            }
            moveNames(false);   // 12/26: 10번도 이름은 블록 가운데 그대로
            // 15번: 지도를 20° 넘게 기울이면 점령자 아이디를 블록 가운데 기둥 위에 세운다(지도 글자 층 terr-name 은 그동안 숨김). 2D 는 지도 글자 그대로
            const standNames = mode === '15' && map.getPitch() > 20;
            hideNames(standNames);
            if (standNames) {
                const own = list.filter(([k]) => o.owner(k) && o.owner(k)[0]).map(([k, d]) => [k, d, map.project(ctr(k))]).sort((a, b) => a[2].y - b[2].y);
                g.textAlign = 'center'; g.textBaseline = 'middle';
                for (const [k, d, p0] of own) {
                    const pts = ring(k).map(p => map.project(p)), rad = Math.max(...pts.map(p => Math.hypot(p.x - p0.x, p.y - p0.y)));
                    if (rad < 18) continue;
                    const isC = k === center, name = o.owner(k)[0], fs = isC ? 13 : 12;
                    const hgt = Math.max(22, Math.min(64, rad * 0.55)) * (isC ? 1.15 : 1);
                    g.globalAlpha = isC ? 1 : Math.max(0.55, fall(d));
                    g.beginPath(); g.ellipse(p0.x, p0.y, 6, 2.5, 0, 0, 6.2832); g.fillStyle = 'rgba(18,24,41,.35)'; g.fill();
                    g.beginPath(); g.moveTo(p0.x, p0.y); g.lineTo(p0.x, p0.y - hgt); g.lineWidth = 2; g.strokeStyle = '#8a93a6'; g.stroke();
                    g.font = `700 ${fs}px ${FONT}`;
                    const w2 = g.measureText(name).width + 16, y2 = p0.y - hgt - 10;
                    rr(p0.x - w2 / 2, y2 - 10, w2, 20, 10); g.fillStyle = isC ? '#1b1f3a' : 'rgba(27,31,58,.88)'; g.fill();
                    g.fillStyle = '#ffffff'; g.fillText(name, p0.x, y2 + 0.5);
                }
                g.globalAlpha = 1;
            }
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
            if (center && adOf(center)) { const ck = center + (o.block && o.block(center)[0] ? '' : '?'); if (ck !== cardKey) { cardKey = ck; fillCard(center); } card.hidden = false; placeCard(); } else { card.hidden = true; cardKey = null; }
            if (moving) map.triggerRepaint();
            void pc;
        }
        map.on('render', draw);
        // 지도 위 로고를 누르면 그 사이트로(12/29 사장님). 겹치면 나중에 그린 것(가운데에 가까운 것)
        map.on('click', e => { for (let i = hits.length - 1; i >= 0; i--) { const [x, y, w2, h2, b] = hits[i]; if (e.point.x >= x && e.point.x <= x + w2 && e.point.y >= y && e.point.y <= y + h2) { go(b); return; } } });
        bubble.style.pointerEvents = 'auto'; bubble.style.cursor = 'pointer';
        bubble.addEventListener('click', () => { const k = lastCenter; if (k) go(adOf(k)); });
        initForm();
        map.triggerRepaint();

        // 광고 넣기(12/29 사장님 — 시험): 지금 가운데 블록에 내 광고를 이 기기에만 걸어 본다. 결제 · 심사 · 서버 없음
        function initForm() {
            const add = el('button', 'sm-adtest-add', '+ 광고 넣기'); add.type = 'button';
            bar.appendChild(add);
            const dlg = el('div', 'sm-adtest-form'); dlg.hidden = true; dlg.setAttribute('role', 'dialog'); dlg.setAttribute('aria-label', '블록 광고 넣기');
            box.appendChild(dlg);
            const today = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10), plus = n => new Date(Date.now() + (9 * 3600 + n * 86400) * 1000).toISOString().slice(0, 10);
            dlg.innerHTML = `<div class="sm-adtest-form-head"><b>블록 광고 넣기</b><button type="button" class="sm-adtest-x" aria-label="닫기">×</button></div>
<p class="sm-adtest-blk"></p>
<label>사이트 주소<input type="url" name="url" placeholder="https://" autocomplete="off" required></label>
<label>로고 글자<input type="text" name="name" maxlength="24" placeholder="예: mysite.com" required></label>
<label>로고 그림 (PNG · 배경 없는 그림, 고르지 않으면 글자 로고)<input type="file" name="img" accept="image/png,image/webp,image/jpeg,image/svg+xml"></label>
<div class="sm-adtest-prev" hidden><img alt="고른 로고"><button type="button" class="sm-adtest-imgdel">그림 빼기</button></div>
<div class="sm-adtest-row"><label>강조 색<input type="color" name="color" value="#1f4bff"></label><label>한 줄 소개<input type="text" name="line" maxlength="30"></label></div>
<div class="sm-adtest-row"><label>시작<input type="date" name="from" value="${today}"></label><label>끝<input type="date" name="to" value="${plus(6)}"></label></div>
<label>하루 입찰가(원)<input type="number" name="bid" min="1000" step="100" value="1000" inputmode="numeric"></label>
<p class="sm-adtest-sum"></p>
<p class="sm-adtest-err" role="alert"></p>
<div class="sm-adtest-row"><button type="button" class="sm-adtest-save">시험으로 걸기</button><button type="button" class="sm-adtest-del">내 시험 광고 지우기</button></div>
<p class="sm-adtest-note">시험이라 결제 · 심사 없이 이 기기 지도에만 걸립니다.</p>`;
            const f = n => dlg.querySelector(`[name="${n}"]`), errEl = dlg.querySelector('.sm-adtest-err');
            let key = null, pic = null;
            const prev = dlg.querySelector('.sm-adtest-prev');
            const showPic = () => { prev.hidden = !pic; if (pic) prev.querySelector('img').src = pic; };
            // 고른 그림은 긴 변 400px 로 줄여 PNG 로(이 기기 저장소에 넣으므로 작게). 투명은 그대로
            f('img').addEventListener('change', () => {
                const file = f('img').files && f('img').files[0];
                if (!file) return;
                if (file.size > 5 * 1024 * 1024) { errEl.textContent = '그림은 5MB 까지입니다.'; return; }
                const url = URL.createObjectURL(file), im = new Image();
                im.onload = () => {
                    const sc = Math.min(1, 400 / Math.max(im.naturalWidth || 400, im.naturalHeight || 400)), w = Math.max(1, Math.round((im.naturalWidth || 400) * sc)), h = Math.max(1, Math.round((im.naturalHeight || 400) * sc));
                    const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').drawImage(im, 0, 0, w, h);
                    pic = c.toDataURL('image/png'); URL.revokeObjectURL(url); errEl.textContent = ''; showPic();
                };
                im.onerror = () => { URL.revokeObjectURL(url); errEl.textContent = '그림을 읽지 못했습니다.'; };
                im.src = url;
            });
            dlg.querySelector('.sm-adtest-imgdel').addEventListener('click', () => { pic = null; f('img').value = ''; showPic(); });
            const days = () => { const a = Date.parse(f('from').value), b = Date.parse(f('to').value); return a && b && b >= a ? Math.round((b - a) / 86400000) + 1 : 0; };
            const sum = () => { const n = days(), bid = Math.max(0, Math.round(+f('bid').value || 0)); dlg.querySelector('.sm-adtest-sum').textContent = n ? `${n}일 × ${bid.toLocaleString('ko-KR')}원 = 최대 ${(n * bid).toLocaleString('ko-KR')}원 (낙찰된 날만 · 부가세 별도)` : '끝 날짜가 시작보다 빠릅니다.'; };
            dlg.addEventListener('input', sum);
            function open() {
                key = lastCenter;
                if (!key) return;
                const bl = o.block ? o.block(key) : ['', ''], m = mine[key];
                dlg.querySelector('.sm-adtest-blk').textContent = '블록 ' + ([bl[0], bl[1]].filter(Boolean).join(' · ') || key) + ' (지금 화면 가운데)';
                pic = m ? m.ad[7] || null : null; f('img').value = ''; showPic();
                if (m) { f('url').value = m.ad[6]; f('name').value = m.ad[0]; f('color').value = m.ad[2]; f('line').value = m.ad[1]; f('bid').value = m.bid; f('from').value = m.from; f('to').value = m.to; }
                dlg.querySelector('.sm-adtest-del').hidden = !m;
                errEl.textContent = ''; sum(); dlg.hidden = false; f('url').focus();
            }
            const close = () => { dlg.hidden = true; add.focus(); };
            add.addEventListener('click', () => (dlg.hidden ? open() : close()));
            dlg.querySelector('.sm-adtest-x').addEventListener('click', close);
            dlg.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
            dlg.querySelector('.sm-adtest-save').addEventListener('click', () => {
                let u; try { u = new URL(f('url').value.trim()); } catch (e) { u = null; }
                if (!u || !/^https?:$/.test(u.protocol) || !/\./.test(u.hostname)) { errEl.textContent = '사이트 주소를 https:// 로 시작하게 적어 주세요.'; f('url').focus(); return; }
                const name = f('name').value.trim();
                if (!name) { errEl.textContent = '로고 글자를 적어 주세요.'; f('name').focus(); return; }
                const bid = Math.round(+f('bid').value || 0);
                if (bid < 1000) { errEl.textContent = '하루 입찰가는 1,000원부터입니다.'; f('bid').focus(); return; }
                if (!days()) { errEl.textContent = '끝 날짜가 시작보다 빠릅니다.'; return; }
                const col = f('color').value, dot = name.lastIndexOf('.');
                const segs = dot > 0 ? [[name.slice(0, dot), col], [name.slice(dot), '#6b7280']] : [[name, col]];
                const ad = [name, f('line').value.trim() || u.hostname, col, '#ffffff', name.replace(/^www\./, '').slice(0, 2).toUpperCase(), segs, u.href, pic || undefined];
                mine[key] = { ad, bid, from: f('from').value, to: f('to').value, at: Date.now() };
                saveMine(); cardKey = null; close(); map.triggerRepaint();
            });
            dlg.querySelector('.sm-adtest-del').addEventListener('click', () => { if (key) delete mine[key]; saveMine(); cardKey = null; close(); map.triggerRepaint(); });
        }
    }
    window.LottangAdTest = { start };
})();
