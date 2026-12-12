/* 판매점 그래프(store-charts.html, 2026-12-12 사장님 — "모든 판매점이 그래프 위에 있고, 판매점 지도에서 그 위치를 하이라이트").
 * 1 · 2등이 나온 판매점 전부를 점 그래프 세 개에 찍는다. 자료는 판매점 지도와 같은 store-map-data.json · store-map-ids.json.
 *  - xy:    가로 2등 · 세로 1등(제곱근 눈금), 점선 = 2등으로 어림한 1등(2등 ÷ 6)
 *  - auto:  가로 1등 · 세로 1등 가운데 자동 비율(1등이 있는 곳만)
 *  - crowd: 가로 1km 안 다른 1 · 2등 판매점 수 · 세로 2등, 선 = 칸마다 2등 평균
 * 점을 누르면 그 판매점(판매점 쪽 · 지도 링크), "범위 고르기"를 켜고 끌면 네모 안 판매점들 → 판매점 지도 ?pick= 로 빨간 고리.
 * ?shop=판매점번호 로 오면 세 그래프 모두 그 판매점에 고리를 단다. 그림 속 글자 크기는 그림 크기에 맞춘 값(디자인 규칙 예외: 그래프) */
(function () {
    'use strict';
    // 판매점 그래프 쪽(#sc)과 판매점 쪽 가운데 그래프(.sc-root[data-lazy] — 화면에 들어올 때 받는다) 둘 다 이 파일이 그린다.
    // data-base: 링크 앞머리(판매점 쪽은 '../../'), data-shop: 고리를 달 판매점(없으면 주소의 ?shop=)
    const roots = [...document.querySelectorAll('.sc-root')];
    if (!roots.length) return;
    const en = () => !!(window.I18N && window.I18N.lang === 'en');
    const T = (ko, eng) => (en() ? eng : ko);
    const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const fmt = n => Number(n).toLocaleString(en() ? 'en-US' : 'ko-KR');
    const css = (v, d) => (getComputedStyle(document.documentElement).getPropertyValue(v) || '').trim() || d;
    let BASE = '';
    roots.forEach(root => {
        const go = () => start(root);
        if (root.dataset.lazy && 'IntersectionObserver' in window) {
            const io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) { io.disconnect(); go(); } }, { rootMargin: '400px' });
            io.observe(root);
        } else go();
    });

    function start(root) {
      BASE = root.dataset.base || '';
      const want = (root.dataset.shop || new URLSearchParams(location.search).get('shop') || '').trim();
      Promise.all([fetch(root.dataset.src).then(r => r.json()), fetch(root.dataset.ids).then(r => r.json())]).then(([d, ids]) => {
        const C = {}; d.cols.forEach((c, i) => { C[c] = i; });
        const shops = d.rows.map((r, i) => ({
            i, id: ids.w[i], lat: r[C.lat], lng: r[C.lng], w1: r[C.w1], w2: r[C.w2], name: r[C.name],
            place: (d.sido[r[C.sido]] || '') + ' ' + (r[C.gu] || ''), closed: !!r[C.closed], auto: r[C.auto] || 0,
            j1: hash(i * 2 + 1), j2: hash(i * 2 + 2),
        })).filter(s => s.w1 + s.w2 > 0 && typeof s.lat === 'number');
        crowd(shops);
        // 동행복권 인터넷 판매(판매점 번호 51100000) — 1 · 2등 그래프에만(동네 판매점 수는 뜻이 없다)
        if (d.net) shops.push({ i: -1, id: '51100000', net: true, lat: d.net.lat, lng: d.net.lng, w1: d.net.n1, w2: d.net.n2, name: T('동행복권 인터넷 판매', 'Donghaeng Lottery online'), place: T('인터넷', 'Online'), closed: false, auto: d.net.auto || 0, near: 0, j1: 0, j2: 0 });
        const me = want ? shops.find(s => s.id === want) : null;
        root.querySelectorAll('.sc-fig').forEach(fig => chart(fig, shops.filter(s => !s.net || fig.dataset.chart === 'xy'), me));
        if (me && !root.dataset.lazy) showOne(root.querySelector('.sc-fig'), me);
      }).catch(() => { root.querySelectorAll('.sc-fig canvas').forEach(c => { c.replaceWith(Object.assign(document.createElement('p'), { className: 'note', textContent: T('자료를 받지 못했습니다.', 'Could not load the data.') })); }); });
    }

    // 같은 판매점은 늘 같은 자리에 흩뿌린다(겹친 점을 조금씩 벌린다)
    function hash(n) { let x = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b); x ^= x >>> 13; x = Math.imul(x, 0xc2b2ae35); x ^= x >>> 16; return ((x >>> 0) / 4294967296) - 0.5; }
    // 1km 안의 다른 1 · 2등 판매점 수(0.01도 칸으로 나눠 센다)
    function crowd(list) {
        const g = new Map(), k = (a, b) => a + ',' + b;
        list.forEach(s => { const key = k(Math.floor(s.lat / 0.01), Math.floor(s.lng / 0.01)); if (!g.has(key)) g.set(key, []); g.get(key).push(s); });
        const rad = Math.PI / 180;
        list.forEach(s => {
            const a = Math.floor(s.lat / 0.01), b = Math.floor(s.lng / 0.01);
            let n = 0;
            for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const o of g.get(k(a + i, b + j)) || []) {
                if (o === s) continue;
                const x = (o.lng - s.lng) * rad * Math.cos(s.lat * rad), y = (o.lat - s.lat) * rad;
                if (Math.hypot(x, y) * 6371 <= 1) n++;
            }
            s.near = n;
        });
    }

    const KIND = {
        xy: {
            pts: list => list,
            x: s => s.w2, y: s => s.w1, sx: 'sqrt', sy: 'sqrt',
            xl: () => T('2등 (게임)', '2nd prizes'), yl: () => T('1등 (게임)', '1st prizes'),
            line: (X) => { const out = []; for (let v = 0; v <= X; v += Math.max(1, X / 60)) out.push([v, v / 6]); return out; },
        },
        auto: {
            pts: list => list.filter(s => s.w1 > 0),
            x: s => s.w1, y: s => s.auto / s.w1 * 100, sx: 'sqrt', sy: 'lin', ymax: 100,
            xl: () => T('1등 (게임)', '1st prizes'), yl: () => T('1등 가운데 자동 (%)', 'Share of 1st prizes on auto (%)'),
        },
        crowd: {
            pts: list => list,
            x: s => s.near, y: s => s.w2, sx: 'lin', sy: 'sqrt',
            xl: () => T('1km 안 다른 1 · 2등 판매점 (곳)', 'Other winning retailers within 1 km'), yl: () => T('2등 (게임)', '2nd prizes'),
            avg: true,
        },
    };

    function chart(fig, all, me) {
        const K = KIND[fig.dataset.chart];
        const pts = K.pts(all);
        const cv = fig.querySelector('canvas');
        const ctx = cv.getContext('2d');
        const pick = fig.querySelector('.sc-pick');
        let W = 0, H = 0, sel = null, drag = null, picking = false;
        const X = Math.max(...pts.map(K.x)), Y = K.ymax || Math.max(...pts.map(K.y));
        const tf = (kind, max) => kind === 'sqrt' ? v => Math.sqrt(Math.max(0, v)) / Math.sqrt(max || 1) : v => v / (max || 1);
        const fx = tf(K.sx, X), fy = tf(K.sy, Y);
        const M = { l: 44, r: 12, t: 12, b: 40 };
        const jit = (v, j, pctAxis) => (pctAxis ? Math.min(100, Math.max(0, v + j * 2)) : v === 0 ? Math.abs(j) * 0.6 : v + j * 0.7);   // 0 은 0 위로만
        const px = s => M.l + fx(jit(K.x(s), s.j1)) * (W - M.l - M.r);
        const py = s => H - M.b - fy(jit(K.y(s), s.j2, !!K.ymax)) * (H - M.t - M.b);
        const vx = v => M.l + fx(v) * (W - M.l - M.r), vy = v => H - M.b - fy(v) * (H - M.t - M.b);
        const ticks = (kind, max) => {
            const c = kind === 'sqrt' ? [0, 1, 2, 5, 10, 20, 50, 100, 200, 500] : [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 120, 150];
            return c.filter(v => v <= max);
        };
        function size() {
            const r = window.devicePixelRatio || 1;
            W = fig.clientWidth; H = Math.round(Math.min(440, Math.max(280, W * 0.62)));
            cv.width = W * r; cv.height = H * r; cv.style.height = H + 'px';
            ctx.setTransform(r, 0, 0, r, 0, 0);
            draw();
        }
        function draw() {
            const fg = css('--fg', '#333'), faint = css('--faint-line', '#bbb'), brand = css('--brand', '#003087');
            ctx.clearRect(0, 0, W, H);
            ctx.font = '12px system-ui, sans-serif';
            ctx.fillStyle = css('--faint', '#767676'); ctx.strokeStyle = faint; ctx.lineWidth = 1;
            ticks(K.sx, X).forEach(v => { const x = vx(v); ctx.globalAlpha = 0.35; ctx.beginPath(); ctx.moveTo(x, M.t); ctx.lineTo(x, H - M.b); ctx.stroke(); ctx.globalAlpha = 1; ctx.textAlign = 'center'; ctx.fillText(fmt(v), x, H - M.b + 16); });
            ticks(K.sy, Y).forEach(v => { const y = vy(v); ctx.globalAlpha = 0.35; ctx.beginPath(); ctx.moveTo(M.l, y); ctx.lineTo(W - M.r, y); ctx.stroke(); ctx.globalAlpha = 1; ctx.textAlign = 'right'; ctx.fillText(fmt(v), M.l - 6, y + 4); });
            ctx.textAlign = 'center'; ctx.fillText(K.xl(), M.l + (W - M.l - M.r) / 2, H - 6);
            ctx.save(); ctx.translate(12, M.t + (H - M.t - M.b) / 2); ctx.rotate(-Math.PI / 2); ctx.fillText(K.yl(), 0, 0); ctx.restore();
            // 점
            ctx.fillStyle = brand;
            pts.forEach(s => { ctx.globalAlpha = s.w1 ? 0.42 : 0.22; ctx.beginPath(); ctx.arc(px(s), py(s), s.w1 ? 2.4 : 1.8, 0, 7); ctx.fill(); });
            ctx.globalAlpha = 1;
            // 어림선 · 평균선
            if (K.line) { ctx.setLineDash([5, 4]); ctx.strokeStyle = '#c9a227'; ctx.lineWidth = 2; ctx.beginPath(); K.line(X).forEach(([a, b], i) => (i ? ctx.lineTo(vx(a), vy(b)) : ctx.moveTo(vx(a), vy(b)))); ctx.stroke(); ctx.setLineDash([]); }
            if (K.avg) {
                const bins = new Map(); pts.forEach(s => { const b = Math.min(K.x(s), 40); if (!bins.has(b)) bins.set(b, [0, 0]); const v = bins.get(b); v[0] += K.y(s); v[1]++; });
                ctx.strokeStyle = '#c9a227'; ctx.lineWidth = 2.5; ctx.beginPath();
                [...bins].filter(([, v]) => v[1] >= 15).sort((a, b) => a[0] - b[0]).forEach(([b, v], i) => (i ? ctx.lineTo(vx(b), vy(v[0] / v[1])) : ctx.moveTo(vx(b), vy(v[0] / v[1]))));
                ctx.stroke();
            }
            // 고른 것
            ctx.strokeStyle = '#e63946'; ctx.fillStyle = '#e63946';
            if (sel && sel.list) sel.list.forEach(s => { ctx.globalAlpha = 0.9; ctx.beginPath(); ctx.arc(px(s), py(s), 2.6, 0, 7); ctx.fill(); });
            ctx.globalAlpha = 1;
            const ring = s => { ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(px(s), py(s), 8, 0, 7); ctx.stroke(); };
            if (me && pts.includes(me)) ring(me);
            if (sel && sel.one) ring(sel.one);
            if (drag) { ctx.lineWidth = 1; ctx.setLineDash([4, 3]); ctx.strokeRect(drag.x0, drag.y0, drag.x1 - drag.x0, drag.y1 - drag.y0); ctx.setLineDash([]); }
            ctx.fillStyle = fg;
        }
        const at = e => { const r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
        cv.addEventListener('pointerdown', e => {
            if (!picking) return;
            const p = at(e); drag = { x0: p.x, y0: p.y, x1: p.x, y1: p.y }; cv.setPointerCapture(e.pointerId);
        });
        const tip = document.createElement('div'); tip.className = 'sc-tip'; tip.hidden = true; fig.appendChild(tip);
        const near = p => { let best = null, bd = 12; pts.forEach(s => { const dd = Math.hypot(px(s) - p.x, py(s) - p.y); if (dd < bd) { bd = dd; best = s; } }); return best; };
        cv.addEventListener('pointermove', e => {
            if (drag) { const p = at(e); drag.x1 = p.x; drag.y1 = p.y; draw(); return; }
            if (e.pointerType !== 'mouse') return;
            const p = at(e), s = near(p);   // 마우스를 올리면 이름(2026-12-12 사장님)
            if (!s) { tip.hidden = true; cv.style.cursor = picking ? 'crosshair' : 'default'; return; }
            cv.style.cursor = 'pointer';
            tip.innerHTML = `<b>${esc(s.name)}</b> <small>${esc(s.place)}</small><br>${T(`1등 ${s.w1} · 2등 ${s.w2}`, `1st ${s.w1} · 2nd ${s.w2}`)}`;
            tip.hidden = false;
            const left = Math.min(Math.max(0, px(s) + 12), W - tip.offsetWidth), top = py(s) - tip.offsetHeight - 8;
            tip.style.left = left + 'px'; tip.style.top = (top < 0 ? py(s) + 12 : top) + cv.offsetTop + 'px';
        });
        cv.addEventListener('pointerleave', () => { tip.hidden = true; });
        cv.addEventListener('pointerup', e => {
            const p = at(e);
            if (drag && Math.hypot(drag.x1 - drag.x0, drag.y1 - drag.y0) > 8) {
                const [a, b] = [Math.min(drag.x0, drag.x1), Math.max(drag.x0, drag.x1)], [c, d] = [Math.min(drag.y0, drag.y1), Math.max(drag.y0, drag.y1)];
                const list = pts.filter(s => { const x = px(s), y = py(s); return x >= a && x <= b && y >= c && y <= d; });
                drag = null; sel = { list }; draw(); showMany(fig, list); return;
            }
            drag = null;
            const best = near(p);
            sel = best ? { one: best } : null; draw();
            if (best) showOne(fig, best); else pick.hidden = true;
        });
        const tog = fig.querySelector('.sc-tog');
        if (tog) tog.addEventListener('click', () => {
            picking = !picking; tog.setAttribute('aria-pressed', String(picking)); cv.classList.toggle('is-pick', picking);
        });
        fig._redraw = draw;
        new ResizeObserver(size).observe(fig);
        document.addEventListener('i18n:change', draw);
        window.matchMedia && matchMedia('(prefers-color-scheme: dark)').addEventListener && matchMedia('(prefers-color-scheme: dark)').addEventListener('change', draw);
    }

    const shopLine = s => `<a href="${BASE}stores/shop/${s.id}.html">${esc(s.name)}</a> <small>${esc(s.place)}${s.closed ? ' · ' + T('폐점', 'closed') : ''}</small>`;
    function showOne(fig, s) {
        const box = fig.querySelector('.sc-pick');
        box.innerHTML = `<p>${shopLine(s)}</p><p class="sc-pick-n">${T(`1등 <b>${s.w1}</b> · 2등 <b>${s.w2}</b>${s.net ? '' : ` · 1km 안 1 · 2등 판매점 ${s.near}곳`}`, `1st <b>${s.w1}</b> · 2nd <b>${s.w2}</b>${s.net ? '' : ` · ${s.near} winning retailers within 1 km`}`)}</p>` +
            `<p class="sc-acts"><a class="btn-mini" href="${BASE}stores/shop/${s.id}.html">${T('판매점 정보', 'Retailer page')}</a><a class="btn-mini" href="${BASE}store-map.html?shop=${s.id}">${T('지도에서 보기', 'See on the map')}</a></p>`;
        box.hidden = false;
    }
    function showMany(fig, list) {
        const box = fig.querySelector('.sc-pick');
        if (!list.length) { box.hidden = true; return; }
        const top = list.slice().sort((a, b) => b.w1 - a.w1 || b.w2 - a.w2).slice(0, 8);
        const ids = list.slice().sort((a, b) => b.w1 + b.w2 - a.w1 - a.w2).slice(0, 500).map(s => s.id).join(',');
        box.innerHTML = `<p><b>${T(`${fmt(list.length)}곳`, `${fmt(list.length)} retailers`)}</b>${list.length > 500 ? ' <small>' + T('지도에는 1 · 2등이 많은 500곳', 'the map shows the top 500') + '</small>' : ''}</p>` +
            `<p class="sc-acts"><a class="btn-mini" href="${BASE}store-map.html?pick=${ids}">${T('판매점 지도에서 보기', 'See them on the map')}</a></p>` +
            `<ul class="sc-list">${top.map(s => `<li>${shopLine(s)} <small>${T(`1등 ${s.w1} · 2등 ${s.w2}`, `1st ${s.w1} · 2nd ${s.w2}`)}</small></li>`).join('')}</ul>`;
        box.hidden = false;
    }
})();
