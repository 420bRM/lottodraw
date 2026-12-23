/* 로땅 전투 그림 — 선과 도형으로 직접 그리는 움직이는 사람 · 몬스터 · 성(2026-12-22 사장님:
 * "아이콘으로 하지 말고, 궁수 아이콘처럼 간단한 사람 형태이되 움직이게"). 바깥 그림 파일 · 아이콘을 쓰지 않는다(출처 표기 없음).
 *   사람: 팀 색 한 가지로 채운 실루엣(바깥 흰 테두리 — 어느 지도 위에서도 보이게). 걸으면 다리가 번갈아 움직이고 몸이 들썩인다.
 *     전사 = 머리 위로 든 큰 칼 + 둥근 방패(공격 때 내리친다) · 궁수 = 몸만 한 활 + 걸린 화살(공격 때 시위를 당겼다 놓는다) · 마법사 = 고깔모자 + 긴 옷 + 지팡이 끝 구슬 — 번개(푸른 구슬, 공격 때 번개를 모은다) · 불꽃(주황 구슬, 공격 때 불길이 인다) 두 종류
 * draw(g, kind, x, y, h, col, st): (x, y) = 발 밑, h = 키(px). st = { walk: 걸음 위상, moving, run: 달리기, face: 1 오른쪽 · −1 왼쪽, aim: 표적 쪽 각(화면, 음수 위), atk: 0~1 공격 동작, el: 마법사 종류 'bolt' · 'fire', t: 초 }
 * kind: 0 전사 · 1 궁수 · 2 마법사 · 7 성 · 8 망루 · 9 큰 성 · 10 이무기 · 3 멧돼지 · 4 도깨비 · 5 쥐 · 6 구미호 · 7 성
 */
(function () {
    'use strict';
    const OUT = '#ffffff';

    // 사람(12-22 다시 그림 — 사장님 "궁수 아이콘과 비교해 봐": 막대 사람 → 한 색으로 채운 실루엣).
    // 원칙: 작은 머리 · 긴 다리 · 벌린 다리 · 몸 크기만 한 무기 · 활에는 걸린 화살. 팀 색 한 가지로 칠하고 바깥에만 흰 테두리(한 번에 — 안쪽에 흰 금이 생기지 않게).
    // 좌표는 키 100 기준(발 밑 0, 위로 −), 그릴 때 h/100 로 줄인다.
    function render(g, ops, col, u) {
        const ow = Math.min(2.6, 100 * u * 0.05) / u;   // 바깥 흰 테두리(화면 2.6px, 작게 그릴 때는 키의 5%)
        g.lineCap = 'round'; g.lineJoin = 'round';
        const path = o => { g.beginPath(); if (o.c) g.arc(o.c[0], o.c[1], o.c[2], 0, 6.283); else if (o.q) { g.moveTo(o.q[0], o.q[1]); g.quadraticCurveTo(o.q[2], o.q[3], o.q[4], o.q[5]); } else { const pts = o.l || o.p; g.moveTo(pts[0], pts[1]); for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i], pts[i + 1]); if (o.p) g.closePath(); } };
        for (const o of ops) {   // 1) 흰 테두리
            if (o.nol) continue;
            path(o); g.strokeStyle = OUT; g.fillStyle = OUT;
            if (o.c || o.p) { g.lineWidth = ow * 2; g.stroke(); g.fill(); } else { g.lineWidth = o.w + ow * 2; g.stroke(); }
        }
        for (const o of ops) {   // 2) 색
            path(o); const c = o.col || col; g.strokeStyle = c; g.fillStyle = c;
            if (o.c || o.p) g.fill(); else { g.lineWidth = o.w; g.stroke(); }
        }
    }
    // ── 관절(12-22 — 사장님 "관절이 너무 없어서 어색"): 팔꿈치 · 무릎은 두 마디 역운동학(IK, 코사인 법칙)으로 손 · 발 자리에서 구한다.
    // 걷기는 접지 → 내려앉음 → 지나감 → 올라섬 네 자세를 한 위상(walk)으로 돌린다: 다리가 벌어질 때 몸이 가장 낮고 모일 때 가장 높다, 팔은 다리와 엇갈려 흔든다.
    // 공격은 준비(뒤로 당김) → 타격 → 마무리(되돌아옴) 세 토막(atk 0~1).
    function ik(a, b, L1, L2, bend) {   // a: 어깨 · 엉덩이, b: 손 · 발 목표 → 팔꿈치 · 무릎
        const dx = b[0] - a[0], dy = b[1] - a[1], d = Math.max(Math.abs(L1 - L2) + 0.01, Math.min(L1 + L2 - 0.01, Math.hypot(dx, dy)));
        const base = Math.atan2(dy, dx), off = Math.acos(Math.max(-1, Math.min(1, (L1 * L1 + d * d - L2 * L2) / (2 * L1 * d))));
        const ang = base + bend * off, j = [a[0] + Math.cos(ang) * L1, a[1] + Math.sin(ang) * L1];
        const r = Math.hypot(dx, dy) > L1 + L2 ? [a[0] + Math.cos(base) * (L1 + L2), a[1] + Math.sin(base) * (L1 + L2)] : b;   // 닿지 않으면 뻗은 끝
        const ang2 = Math.atan2(r[1] - j[1], r[0] - j[0]);
        return [j, [j[0] + Math.cos(ang2) * L2, j[1] + Math.sin(ang2) * L2]];
    }
    const lerp = (p, q, f) => [p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f];
    const ease = f => f < 0.5 ? 2 * f * f : 1 - 2 * (1 - f) * (1 - f);
    // 열쇠 자세 사이를 잇는다: keys = [[시점, 값], …] (값은 [x, y, 덤…])
    function key(keys, t) {
        for (let i = 1; i < keys.length; i++) if (t <= keys[i][0]) { const [t0, v0] = keys[i - 1], [t1, v1] = keys[i], f = ease((t - t0) / (t1 - t0 || 1)); return v0.map((v, j) => v + (v1[j] - v) * f); }
        return keys[keys.length - 1][1];
    }
    function person(g, kind, h, col, st) {
        const u = h / 100, ph = st.walk || 0, atk = st.atk || 0, mv = !!st.moving, t = st.t || 0, run = !!st.run && mv;
        const aim = Math.max(-1.1, Math.min(1.1, st.aim || 0));   // 표적 쪽 각도(화면, 얼굴 쪽 기준 — 음수 위 · 양수 아래)
        const rot = (p, c, a) => { const x = p[0] - c[0], y = p[1] - c[1]; return [c[0] + x * Math.cos(a) - y * Math.sin(a), c[1] + x * Math.sin(a) + y * Math.cos(a)]; };
        g.save(); g.scale(u, u);
        const ops = [];
        // 공격 열쇠 자세: [손 x, 손 y, 몸 기울기, 칼 · 지팡이 각]
        let pose = null;
        if (kind === 0) pose = key([[0, [12, 14, 0, -1.25]], [0.35, [-6, -24, -5, -2.7]], [0.55, [26, 6, 7, 0.5]], [1, [12, 14, 0, -1.25]]], atk > 0 ? atk : 0);
        if (kind === 2) pose = key([[0, [14, 18, 0, 0]], [0.4, [8, -8, -4, -0.25]], [0.6, [24, 4, 6, 0.35]], [1, [14, 18, 0, 0]]], atk > 0 ? atk : 0);
        const lean = (kind === 1 ? -5 - (atk > 0 && atk < 0.7 ? atk / 0.7 * 4 : 0) : pose ? pose[2] : 0) + (run ? 11 : mv ? 3 : 0) + aim * 5;   // 달리면 앞으로 숙이고, 위를 겨누면 뒤로 젖힌다
        // 걷기: 위상 하나로 두 발. 걷지 않을 때는 벌려 서서 숨쉬기만
        const breathe = mv ? 0 : Math.sin(t * 2.2) * 0.8;
        const bob = mv ? -(run ? 4.5 : 2.8) * Math.cos(2 * ph) : breathe;   // 지나갈 때(다리 모임) 높고, 접지(다리 벌어짐) 때 낮다
        const hip = [0, -44 + bob], chest = [lean * 0.9 + 1, -74 + bob], neck = [lean * 1.1 + 1, -78 + bob], head = [lean * 1.25 + Math.cos(aim) * 1.5 - 1.5, -88 + bob + (mv ? Math.cos(2 * ph) * 0.6 : 0) + Math.sin(aim) * 3];   // 고개도 표적 쪽으로
        const stance = kind === 0 ? 11 : kind === 1 ? 10 : 7;
        const foot = i => {
            if (!mv) return [i ? stance + (kind === 0 && atk > 0.35 && atk < 0.8 ? 6 : 0) : -stance, 0];
            const p = ph + i * Math.PI;
            return run ? [hip[0] + 3 + 21 * Math.sin(p), -14 * Math.max(0, Math.cos(p))] : [hip[0] + 15 * Math.sin(p), -8 * Math.max(0, Math.cos(p))];   // 앞으로 나가는 발은 들린다(달리면 보폭 · 들림이 크다)
        };
        const leg = i => { const f = foot(i), [k, a] = ik(hip, f, 23, 23, -1); return { k, a }; };   // 무릎은 앞으로
        const L = [leg(0), leg(1)];
        const legOps = (l, i) => { ops.push({ l: [hip[0], hip[1], l.k[0], l.k[1]], w: 9.5 }); ops.push({ l: [l.k[0], l.k[1], l.a[0], l.a[1]], w: 8 }); ops.push({ l: [l.a[0], l.a[1], l.a[0] + 7, l.a[1] + (mv && i === 0 ? 0 : 0.5)], w: 6 }); };
        const sh = chest;
        // 팔(두 마디): 손 목표에서 팔꿈치를 구한다. 팔꿈치는 아래 · 뒤로 접힌다
        const arm = (hand, bend) => { const [e, w] = ik(sh, hand, 17, 16, bend == null ? 1 : bend); ops.push({ l: [sh[0], sh[1], e[0], e[1]], w: 7.5 }); ops.push({ l: [e[0], e[1], w[0], w[1]], w: 6.5 }); ops.push({ c: [w[0], w[1], 3.6] }); return w; };
        const swing = mv ? Math.sin(ph) * (run ? 1.8 : 1) : 0;   // 팔은 다리와 엇갈려(달리면 크게)
        // 뒤쪽부터: 뒷다리 · 뒷팔 · 몸통 · 앞다리 · 앞팔 · 머리 · 무기
        if (kind !== 2) legOps(L[1], 1);
        if (kind === 0) arm([sh[0] + 6 - swing * 6, sh[1] + 18]);   // 방패 팔(앞으로 든다 — 방패는 앞에 그림)
        else if (kind === 1) { /* 활 팔은 아래 */ }
        else arm(atk > 0.3 && atk < 0.8 ? [sh[0] + 18, sh[1] + 2] : [sh[0] - 8 - swing * 10, sh[1] + 28], 1);   // 마법사: 걸을 땐 흔들고, 주문 땐 손바닥을 앞으로
        if (kind === 2) {   // 긴 옷: 자락이 두 발을 따라 흔들리고 조금 늦게 따라온다
            const f0 = foot(0), f1 = foot(1), lag = mv ? Math.sin(ph - 0.6) * 4 : Math.sin(t * 2) * 1;
            ops.push({ p: [sh[0] - 8, sh[1] - 1, sh[0] + 8, sh[1] - 1, Math.max(f0[0], f1[0]) + 9 + lag, -3, (f0[0] + f1[0]) / 2 + lag, 0, Math.min(f0[0], f1[0]) - 10 + lag, -3] });
            ops.push({ l: [f0[0], f0[1] - 2, f0[0] + 6, f0[1] - 1], w: 6 }, { l: [f1[0], f1[1] - 2, f1[0] + 6, f1[1] - 1], w: 6 });
        } else ops.push({ p: [sh[0] - 7.5, sh[1] - 1, sh[0] + 7.5, sh[1] - 1, hip[0] + 5.5, hip[1] + 2, hip[0] - 5.5, hip[1] + 2] });
        if (kind !== 2) legOps(L[0], 0);
        if (kind === 1) {   // 궁수: 활 손은 어깨 높이로 뻗고, 당기는 손은 시위를 뺨까지(0~0.7) → 놓으면 뒤로 튕긴다(0.7~0.85) → 다시 건다
            const B = [sh[0] + 31, sh[1] - 3 + (atk > 0.7 && atk < 0.85 ? -3 : 0)];
            const D = atk > 0 ? key([[0, [21, -3]], [0.7, [-1, -7]], [0.8, [-8, -10]], [1, [21, -3]]], atk) : [21 - 3, -3 + swing * 0.5];
            const draw = rot([sh[0] + D[0], sh[1] + D[1]], sh, aim);
            const bw = arm(rot(B, sh, aim), 1), dw = arm(draw, 1);   // 표적 쪽으로 팔 · 활을 돌린다(위 · 아래 · 대각선)
            const T = rot([bw[0] - 12, bw[1] - 40], bw, aim), Bt = rot([bw[0] - 12, bw[1] + 40], bw, aim), C = rot([bw[0] + 12 + (bw[0] - dw[0]) / 34 * 8, bw[1]], bw, aim);
            ops.push({ q: [T[0], T[1], C[0], C[1], Bt[0], Bt[1]], w: 6 });
            ops.push({ l: [T[0], T[1], dw[0], dw[1], Bt[0], Bt[1]], w: 1.4, nol: true, col: '#1f2937' });
            if (atk === 0 || atk < 0.7) { const ad = [Math.cos(aim), Math.sin(aim)], tipA = [bw[0] + ad[0] * 18, bw[1] + ad[1] * 18]; ops.push({ l: [dw[0], dw[1], tipA[0], tipA[1]], w: 3 }); ops.push({ p: [tipA[0] + ad[0] * 9, tipA[1] + ad[1] * 9, tipA[0] - ad[1] * 5, tipA[1] + ad[0] * 5, tipA[0] + ad[1] * 5, tipA[1] - ad[0] * 5] }); }
        } else if (kind === 0) {   // 전사: 칼 손(앞에 세워 든 칼 → 머리 뒤로 → 앞으로 내리침 → 제자리)
            const aw = atk > 0.3 ? aim * 0.7 : 0, hand = arm(rot([sh[0] + pose[0] + swing * 3, sh[1] + pose[1]], sh, aw), 1);   // 내리치는 방향도 표적 쪽으로
            const a = pose[3] + aw, sd = [Math.cos(a), Math.sin(a)];
            ops.push({ l: [hand[0] - sd[0] * 7, hand[1] - sd[1] * 7, hand[0] + sd[0] * 56, hand[1] + sd[1] * 56], w: 6 });
            ops.push({ l: [hand[0] + sd[1] * 9, hand[1] - sd[0] * 9, hand[0] - sd[1] * 9, hand[1] + sd[0] * 9], w: 5 });
            ops.push({ c: [sh[0] + 13 - swing * 5, sh[1] + 16, 14] });   // 방패
            ops.push({ c: [sh[0] + 13 - swing * 5, sh[1] + 16, 4.5], col: OUT, nol: true });
            if (atk > 0.4 && atk < 0.62) ops.push({ q: [hand[0] - 20, hand[1] - 50, hand[0] + 40, hand[1] - 30, hand[0] + 50, hand[1] + 20], w: 2.5, nol: true, col: 'rgba(255,255,255,.75)' });   // 칼바람 자국
        } else {   // 마법사: 지팡이 손(올림 → 앞으로 내밈), 지팡이는 손에서 위아래로
            const am = atk > 0.3 ? aim * 0.6 : 0, hand = arm(rot([sh[0] + pose[0] + swing * 3, sh[1] + pose[1]], sh, am), 1), a = pose[3] + am;
            const up = [Math.sin(a), -Math.cos(a)];
            const top = [hand[0] + up[0] * 52, hand[1] + up[1] * 52], bot = [hand[0] - up[0] * 38, hand[1] - up[1] * 38];
            ops.push({ l: [bot[0], bot[1], top[0], top[1]], w: 5 });
            const glow = 1 + (atk > 0.35 && atk < 0.75 ? 1.4 : 0) + Math.sin(t * 4) * 0.1;
            const fire = st.el === 'fire';   // 마법사 두 종류: 번개(푸른 구슬) · 불꽃(주황 구슬)
            ops.push({ c: [top[0], top[1] - 4, 9 * glow], col: fire ? 'rgba(255,140,40,.4)' : 'rgba(127,211,255,.4)', nol: true });
            ops.push({ c: [top[0], top[1] - 4, 6.5], col: fire ? '#ff7a1a' : '#7fd3ff' });
            if (atk > 0.35 && atk < 0.75) {
                if (fire) ops.push({ p: [top[0] - 5, top[1] - 6, top[0] - 2, top[1] - 20 - Math.sin(t * 20) * 3, top[0] + 1, top[1] - 12, top[0] + 4, top[1] - 22 + Math.cos(t * 17) * 3, top[0] + 6, top[1] - 6], nol: true, col: '#ffb02e' });   // 구슬 위 불길
                else ops.push({ l: [top[0] - 6, top[1] - 14, top[0] + 2, top[1] - 8, top[0] - 3, top[1] - 4, top[0] + 6, top[1] + 4], w: 2.2, nol: true, col: '#ffffff' });   // 구슬 둘레 작은 번개
            }
        }
        // 목 · 머리(작게) + 머리 장식
        ops.push({ l: [chest[0], chest[1], neck[0], neck[1]], w: 6 });
        ops.push({ c: [head[0], head[1], 9] });
        if (kind === 2) { const sway = mv ? Math.sin(ph - 1) * 3 : Math.sin(t * 2) * 1; ops.push({ p: [head[0] - 16, head[1] - 3, head[0] + 14, head[1] - 3, head[0] - 2 + sway * 0.4, head[1] - 22, head[0] - 12 + sway, head[1] - 34] }); }   // 고깔모자(끝이 늦게 흔들린다)
        if (kind === 0) ops.push({ p: [head[0] - 10, head[1] - 2, head[0] - 9, head[1] - 10, head[0], head[1] - 13, head[0] + 9, head[1] - 10, head[0] + 10, head[1] - 2, head[0] + 4, head[1] - 4, head[0] - 4, head[1] - 4] });   // 투구
        render(g, ops, col, u);
        g.restore();
    }
    function draw(g, kind, x, y, h, col, st) {
        st = st || {};
        g.save(); g.translate(x, y);
        if (kind === 10) { g.restore(); const pts = []; for (let i = 0; i < 12; i++) pts.push([x + 22 * h / 100 - i * 4 * h / 100, y - 18 * h / 100 + Math.sin(i * 0.8) * 8 * h / 100]); serpent(g, pts, h * 0.9, col, st.t || 0, 1, false); return; }
        if (kind >= 7) { fort(g, kind, h, col, st); g.restore(); return; }
        if ((st.face || 1) < 0) g.scale(-1, 1);
        person(g, kind, h, col, st);
        g.restore();
    }
    // 이무기(블록 12개 지렁이에서 나옴): pts = 화면 점 [머리, …, 꼬리], h = 머리 크기 기준. 마디마다 팀 색 원 + 흰 테두리, 머리에 뿔 · 눈
    function serpent(g, pts, h, col, t, face, atk) {
        if (!pts.length) return;
        const r0 = h * 0.2, n = pts.length;
        for (let pass = 0; pass < 2; pass++) for (let i = n - 1; i >= 1; i--) {
            const r = r0 * (0.45 + 0.55 * (1 - i / n)), [x, y] = pts[i];
            g.beginPath(); g.arc(x, y - r + Math.sin(t * 6 + i * 0.7) * r * 0.25, pass ? r : r + 1.6, 0, 6.283);
            g.fillStyle = pass ? (i % 2 ? col : alpha2(col)) : '#ffffff'; g.fill();
        }
        const [hx, hy] = pts[0], hr = r0 * 1.15, cy = hy - hr;
        g.beginPath(); g.ellipse(hx, cy, hr * 1.25 + 1.6, hr + 1.6, 0, 0, 6.283); g.fillStyle = '#ffffff'; g.fill();
        g.beginPath(); g.ellipse(hx, cy, hr * 1.25, hr, 0, 0, 6.283); g.fillStyle = col; g.fill();
        g.fillStyle = '#fffaf0'; [-1, 1].forEach(d => { g.beginPath(); g.moveTo(hx + d * hr * 0.4, cy - hr * 0.7); g.lineTo(hx + d * hr * 0.9, cy - hr * 1.9); g.lineTo(hx + d * hr * 0.05, cy - hr * 0.8); g.closePath(); g.fill(); });   // 뿔
        g.fillStyle = '#ffd34d'; g.beginPath(); g.arc(hx + face * hr * 0.55, cy - hr * 0.15, hr * 0.22, 0, 6.283); g.fill();
        if (atk) { g.fillStyle = '#ffffff'; g.beginPath(); g.moveTo(hx + face * hr * 1.1, cy + hr * 0.2); g.lineTo(hx + face * hr * 1.9, cy + hr * 0.5); g.lineTo(hx + face * hr * 1.1, cy + hr * 0.6); g.closePath(); g.fill(); }   // 벌린 입
    }
    const alpha2 = c => { const n = parseInt(c.slice(1), 16); return 'rgb(' + Math.min(255, (n >> 16) + 40) + ',' + Math.min(255, (n >> 8 & 255) + 40) + ',' + Math.min(255, (n & 255) + 40) + ')'; };   // 마디 줄무늬(밝게)
    // 성 · 망루 · 큰 성(12-22 — 블록 모양으로 생김): 돌 몸통 + 팀 색 깃발 · 띠, 성벽 위 궁수(쏠 때 활을 당긴다). (0, 0) = 바닥 가운데, h = 높이
    function fort(g, kind, h, col, st) {
        const u = h / 100, t = st.t || 0, STONE = '#6b7280', DARK = '#4b5563', LINE = '#ffffff';
        g.save(); g.scale(u, u); g.lineJoin = 'round';
        const wall = (x0, x1, top, merl) => {   // 톱니 성벽 한 덩어리
            g.beginPath(); g.moveTo(x0, 0); g.lineTo(x0, top);
            const n = Math.max(2, Math.round((x1 - x0) / 9)), w = (x1 - x0) / (n * 2 - 1);
            for (let i = 0; i < n * 2 - 1; i++) { const x = x0 + i * w; if (i % 2 === 0) { g.lineTo(x, top - merl); g.lineTo(x + w, top - merl); } g.lineTo(x + w, top); }
            g.lineTo(x1, 0); g.closePath();
        };
        const fill = (path, c) => { path(); g.lineWidth = 5 / u > 6 ? 6 : 5; g.strokeStyle = LINE; g.stroke(); path(); g.fillStyle = c; g.fill(); };
        const flag = (x, y, s) => { g.lineWidth = 2.5; g.strokeStyle = '#e5e7eb'; g.beginPath(); g.moveTo(x, y); g.lineTo(x, y - 22 * s); g.stroke(); g.beginPath(); g.moveTo(x, y - 22 * s); g.quadraticCurveTo(x + 10 * s, y - 20 * s + Math.sin(t * 5 + x) * 2, x + 18 * s, y - 17 * s); g.lineTo(x, y - 12 * s); g.closePath(); g.fillStyle = col; g.fill(); };
        const archer = (x, y, s) => { g.save(); g.translate(x, y); if ((st.face || 1) < 0) g.scale(-1, 1); g.scale(1 / u, 1 / u); person(g, 1, 26 * s * u, col, { atk: st.atk || 0, aim: st.aim || 0, t }); g.restore(); };
        if (kind === 8) {   // 망루: 가는 탑 + 꼭대기 궁수
            fill(() => wall(-11, 11, -62, 7), STONE);
            g.fillStyle = col; g.fillRect(-11, -40, 22, 6);
            g.fillStyle = DARK; g.fillRect(-3, -28, 6, 10);
            archer(0, -66, 1);
            flag(8, -62, 0.7);
        } else {
            const big = kind === 9, W = big ? 40 : 30;
            if (big) { fill(() => wall(-W - 4, -W + 14, -70, 8), STONE); fill(() => wall(W - 14, W + 4, -70, 8), STONE); }
            fill(() => wall(-W, W, -46, 8), STONE);
            if (!big) fill(() => wall(-12, 12, -64, 7), STONE);   // 가운데 높은 탑
            g.fillStyle = col; g.fillRect(-W, -30, W * 2, 6);   // 팀 색 띠
            g.beginPath(); g.arc(0, -12, 8, Math.PI, 0); g.lineTo(8, 0); g.lineTo(-8, 0); g.closePath(); g.fillStyle = '#1f2937'; g.fill();   // 문
            if (big) { archer(-W + 5, -76, 0.9); archer(W - 5, -76, 0.9); flag(-W + 5, -70 - 26, 0.8); flag(W - 5, -70 - 26, 0.8); flag(0, -52, 1); }
            else { archer(-W + 8, -52, 0.85); archer(W - 8, -52, 0.85); flag(0, -70, 1); }
        }
        g.restore();
    }
    // 글 속 작은 그림(설명 · 아래 칸): 서 있는 모습 한 장을 <img> 로
    const imgs = new Map();
    function html(kind, col, size) {
        size = size || 24;
        const id = kind + '|' + col + '|' + size;
        if (!imgs.has(id)) {
            const d = 2, c = document.createElement('canvas'); c.width = c.height = size * d;
            const g = c.getContext('2d'); g.scale(d, d);
            draw(g, kind, size / 2, size * 0.92, size * (kind >= 7 ? 0.72 : 0.8), col || '#2f6bff', { atk: kind === 1 ? 0.5 : 0 });
            imgs.set(id, c.toDataURL());
        }
        return '<img src="' + imgs.get(id) + '" width="' + size + '" height="' + size + '" alt="" style="vertical-align:-6px">';
    }
    window.LottangArt = { draw, html, serpent };
})();
