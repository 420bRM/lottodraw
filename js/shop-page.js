/* 판매점 쪽(stores/shop/번호.html) 가운데 "전국 판매점 점 그래프"(2026-12-12).
 * stores/shop-xy.json([2등, 1등, 판매점 수])을 받아 가로 2등 · 세로 1등(제곱근 눈금)에 찍고, 이 판매점(data-x · data-y)에 빨간 고리.
 * 점선 = 2등으로 어림한 1등(2등 ÷ 6). 이 쪽 파일은 그 판매점에 1 · 2등이 나올 때만 바뀌고, 매주 바뀌는 전국 분포는 이 작은 파일에서 읽는다.
 * 그림 속 글자 크기는 그림에 맞춘 값(디자인 규칙 예외: 그래프) */
(function () {
    'use strict';
    const fig = document.querySelector('.shop-xy');
    if (!fig) return;
    const cv = fig.querySelector('canvas');
    const ctx = cv.getContext('2d');
    const me = { x: +fig.dataset.x, y: +fig.dataset.y };
    const css = (v, d) => (getComputedStyle(document.documentElement).getPropertyValue(v) || '').trim() || d;
    const en = () => !!(window.I18N && window.I18N.lang === 'en');
    let pts = null, W = 0, H = 0;
    fetch(fig.dataset.src).then(r => r.json()).then(j => { pts = j.pts; size(); new ResizeObserver(size).observe(fig); }).catch(() => { fig.hidden = true; });
    document.addEventListener('i18n:change', () => pts && draw());
    function size() {
        const r = window.devicePixelRatio || 1;
        W = fig.clientWidth; H = Math.round(Math.min(320, Math.max(220, W * 0.55)));
        cv.width = W * r; cv.height = H * r; cv.style.height = H + 'px';
        ctx.setTransform(r, 0, 0, r, 0, 0);
        draw();
    }
    function draw() {
        const X = Math.max(me.x, ...pts.map(p => p[0])), Y = Math.max(me.y, ...pts.map(p => p[1]));
        const M = { l: 36, r: 12, t: 12, b: 36 };
        const vx = v => M.l + Math.sqrt(v) / Math.sqrt(X || 1) * (W - M.l - M.r);
        const vy = v => H - M.b - Math.sqrt(v) / Math.sqrt(Y || 1) * (H - M.t - M.b);
        ctx.clearRect(0, 0, W, H);
        ctx.font = '12px system-ui, sans-serif';
        ctx.strokeStyle = css('--faint-line', '#bbb'); ctx.fillStyle = css('--faint', '#767676'); ctx.lineWidth = 1;
        [0, 1, 5, 10, 20, 50, 100, 200].filter(v => v <= X).forEach(v => { ctx.globalAlpha = 0.35; ctx.beginPath(); ctx.moveTo(vx(v), M.t); ctx.lineTo(vx(v), H - M.b); ctx.stroke(); ctx.globalAlpha = 1; ctx.textAlign = 'center'; ctx.fillText(v, vx(v), H - M.b + 16); });
        [0, 1, 5, 10, 20, 50, 100].filter(v => v <= Y).forEach(v => { ctx.globalAlpha = 0.35; ctx.beginPath(); ctx.moveTo(M.l, vy(v)); ctx.lineTo(W - M.r, vy(v)); ctx.stroke(); ctx.globalAlpha = 1; ctx.textAlign = 'right'; ctx.fillText(v, M.l - 6, vy(v) + 4); });
        ctx.textAlign = 'center'; ctx.fillText(en() ? '2nd prizes →' : '2등 →', M.l + (W - M.l - M.r) / 2, H - 4);
        ctx.save(); ctx.translate(12, M.t + (H - M.t - M.b) / 2); ctx.rotate(-Math.PI / 2); ctx.fillText(en() ? '1st prizes →' : '1등 →', 0, 0); ctx.restore();
        ctx.fillStyle = css('--brand', '#003087');
        pts.forEach(([x, y, n]) => { ctx.globalAlpha = Math.min(0.75, 0.25 + Math.log10(n + 1) * 0.15); ctx.beginPath(); ctx.arc(vx(x), vy(y), Math.min(9, 2 + Math.sqrt(n) * 0.3), 0, 7); ctx.fill(); });
        ctx.globalAlpha = 1;
        ctx.setLineDash([5, 4]); ctx.strokeStyle = '#c9a227'; ctx.lineWidth = 2; ctx.beginPath();
        for (let v = 0; v <= X; v += Math.max(0.5, X / 60)) (v ? ctx.lineTo(vx(v), vy(v / 6)) : ctx.moveTo(vx(0), vy(0)));
        ctx.stroke(); ctx.setLineDash([]);
        ctx.strokeStyle = '#e63946'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(vx(me.x), vy(me.y), 9, 0, 7); ctx.stroke();
    }
})();
