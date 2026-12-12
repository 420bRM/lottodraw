/* 판매점 쪽(stores/shop/번호.html) — 2026-12-12.
 * 1) 연도별 막대: 마우스를 올리면(휴대폰은 누르면) 그 해 1 · 2등, 누르면 당첨 이력을 그 해만 보여 준다("전체 보기"로 되돌림).
 * 2) 로땅 정보: 이 판매점이 있는 블록의 주인 별명 · 다녀간 참여자 수, 로땅 참여자 수, 지금 접속 수(/api/territory · /api/chat/info — 로땅 지도에 이미 공개된 값).
 * 전국 판매점 점 그래프는 js/store-charts.js 가 그린다 */
(function () {
    'use strict';
    const en = () => !!(window.I18N && window.I18N.lang === 'en');
    const T = (ko, eng) => (en() ? eng : ko);
    const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const fmt = n => Number(n).toLocaleString(en() ? 'en-US' : 'ko-KR');

    // ── 1) 연도별 막대 ──
    const wrap = document.querySelector('.shop-years-w');
    if (wrap) {
        const tip = wrap.querySelector('.shop-years-tip');
        const svg = wrap.querySelector('svg');
        const show = g => {
            const a = +g.dataset.a, b = +g.dataset.b;
            tip.innerHTML = `<b>${T(g.dataset.y + '년', g.dataset.y)}</b> ${T(`1등 ${a} · 2등 ${b}`, `1st ${a} · 2nd ${b}`)}`;
            tip.hidden = false;
            const r = g.getBoundingClientRect(), w = wrap.getBoundingClientRect();
            tip.style.left = Math.min(Math.max(0, r.left - w.left + r.width / 2 - tip.offsetWidth / 2), w.width - tip.offsetWidth) + 'px';
            tip.style.top = '0px';
            svg.querySelectorAll('.yr.is-on').forEach(x => x.classList.remove('is-on'));
            g.classList.add('is-on');
        };
        svg.addEventListener('pointerover', e => { const g = e.target.closest('.yr'); if (g) show(g); });
        svg.addEventListener('pointerleave', () => { tip.hidden = true; svg.querySelectorAll('.yr.is-on').forEach(x => x.classList.remove('is-on')); });
        const pick = g => { if (+g.dataset.a + +g.dataset.b) { show(g); onlyYear(g.dataset.y); } };
        svg.addEventListener('click', e => { const g = e.target.closest('.yr'); if (g) pick(g); });
        svg.addEventListener('keydown', e => { const g = e.target.closest('.yr'); if (g && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); pick(g); } });
    }
    function onlyYear(y) {
        const sec = document.querySelector('.shop-hist') && document.querySelector('.shop-hist').closest('.shop-sec');
        if (!sec) return;
        const more = sec.querySelector('.shop-more');
        if (more) more.open = true;
        let n = 0;
        sec.querySelectorAll('.shop-hist > li').forEach(li => { const d = (li.querySelector('small') || {}).textContent || ''; const on = !y || d.indexOf(y) === 0; li.hidden = !on; if (on) n++; });
        let bar = sec.querySelector('.shop-year-on');
        if (!bar) {
            bar = document.createElement('p'); bar.className = 'shop-year-on';
            sec.querySelector('.shop-h').after(bar);
            bar.addEventListener('click', e => { if (e.target.closest('button')) { onlyYear(null); bar.hidden = true; } });
        }
        if (!y) { if (more) more.querySelector('summary').hidden = false; return; }
        bar.hidden = false;
        bar.innerHTML = `<span>${T(`${y}년 ${n}줄`, `${y}: ${n}`)}</span> <button type="button" class="btn-mini">${T('전체 보기', 'Show all')}</button>`;
        if (more) more.querySelector('summary').hidden = true;
        sec.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    // ── 2) 로땅 정보 ──
    const info = document.querySelector('.shop-hexinfo');
    if (info) {
        const api = String((window.PREMIUM_CONFIG && window.PREMIUM_CONFIG.apiBase) || 'https://api.lottodraw.kr').replace(/\/+$/, '');
        const set = (k, html) => { const el = info.querySelector(`[data-k="${k}"]`); if (el) el.innerHTML = html; };
        const load = () => {
            fetch(api + '/api/territory').then(r => (r.ok ? r.json() : Promise.reject(new Error('territory')))).then(t => {
                const c = (t.cells || {})[info.dataset.cell];
                if (c) {
                    const col = String(c[4] || '').split(',')[0];
                    set('owner', (/^[0-9a-f]{6}$/.test(col) ? `<i class="shop-skin" style="background:#${col}"></i>` : '') + esc(c[0] || T('이름 없음', 'Unnamed')));
                    set('ownerN', T(`이 블록 판매점 ${c[1]}곳 다녀옴`, `visited ${c[1]} retailer${c[1] > 1 ? 's' : ''} here`));
                    set('k', T(`${fmt(c[3])}명`, fmt(c[3])));
                } else {
                    set('owner', T('주인 없음', 'No holder yet'));
                    set('k', T('0명', '0'));
                }
                if (typeof t.players === 'number') set('players', T(`${fmt(t.players)}명`, fmt(t.players)));
                info.hidden = false;
            }).catch(() => { /* 서버가 꺼져 있으면 칸을 숨긴 채 둔다 */ });
            fetch(api + '/api/chat/info').then(r => (r.ok ? r.json() : null)).then(d => { if (d && typeof d.online === 'number') set('online', T(`${fmt(d.online)}명`, fmt(d.online))); }).catch(() => {});
        };
        if ('IntersectionObserver' in window) {
            const io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) { io.disconnect(); load(); } }, { rootMargin: '600px' });
            io.observe(info.closest('.shop-sec') || info);
        } else load();
    }
})();
