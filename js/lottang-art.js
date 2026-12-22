/* 로땅 게임(전투 · 디펜스) 그림 — 선과 도형으로 직접 그리는 움직이는 사람 · 몬스터 · 성(2026-12-22 사장님:
 * "아이콘으로 하지 말고, 궁수 아이콘처럼 간단한 사람 형태이되 움직이게"). 바깥 그림 파일 · 아이콘을 쓰지 않는다(출처 표기 없음).
 *   사람: 팀 색 한 가지로 채운 실루엣(바깥 흰 테두리 — 어느 지도 위에서도 보이게). 걸으면 다리가 번갈아 움직이고 몸이 들썩인다.
 *     전사 = 머리 위로 든 큰 칼 + 둥근 방패(공격 때 내리친다) · 궁수 = 몸만 한 활 + 걸린 화살(공격 때 시위를 당겼다 놓는다) · 마법사 = 고깔모자 + 긴 옷 + 지팡이 끝 구슬(공격 때 빛난다)
 *   몬스터(디펜스): 쥐 · 멧돼지 · 도깨비(뿔 · 방망이) · 구미호(꼬리 아홉), 성(본진), 탑 받침
 * draw(g, kind, x, y, h, col, st): (x, y) = 발 밑, h = 키(px). st = { walk: 걸음 위상, moving, run: 달리기, face: 1 오른쪽 · −1 왼쪽, aim: 표적 쪽 각(화면, 음수 위), atk: 0~1 공격 동작, t: 초 }
 * kind: 0 전사 · 1 궁수 · 2 마법사 · 3 멧돼지 · 4 도깨비 · 5 쥐 · 6 구미호 · 7 성
 */
(function () {
    'use strict';
    const TYPE_COL = ['#5b6575', '#3b6fd8', '#f07a1a'];   // 디펜스 탑 색 = 판매점 색(일반 회색 · 2등 파랑 · 1등 주황)
    const LV_COL = ['#ffffff', '#c7ccd6', '#f5b400'];     // 탑 받침 테두리: 1 흰 · 2 은 · 3 금
    const WOOD = '#7a4a24', STEEL = '#e3e7ee', OUT = '#ffffff';

    // 사람(12-22 다시 그림 — 사장님 "궁수 아이콘과 비교해 봐": 막대 사람 → 한 색으로 채운 실루엣).
    // 원칙: 작은 머리 · 긴 다리 · 벌린 다리 · 몸 크기만 한 무기 · 활에는 걸린 화살. 팀 색 한 가지로 칠하고 바깥에만 흰 테두리(한 번에 — 안쪽에 흰 금이 생기지 않게).
    // 좌표는 키 100 기준(발 밑 0, 위로 −), 그릴 때 h/100 로 줄인다.
    function render(g, ops, col, u) {
        const ow = 2.6 / u;   // 바깥 흰 테두리(화면 2.6px)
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
            ops.push({ c: [top[0], top[1] - 4, 9 * glow], col: 'rgba(255,176,46,.35)', nol: true });
            ops.push({ c: [top[0], top[1] - 4, 6.5], col: '#ffb02e' });
        }
        // 목 · 머리(작게) + 머리 장식
        ops.push({ l: [chest[0], chest[1], neck[0], neck[1]], w: 6 });
        ops.push({ c: [head[0], head[1], 9] });
        if (kind === 2) { const sway = mv ? Math.sin(ph - 1) * 3 : Math.sin(t * 2) * 1; ops.push({ p: [head[0] - 16, head[1] - 3, head[0] + 14, head[1] - 3, head[0] - 2 + sway * 0.4, head[1] - 22, head[0] - 12 + sway, head[1] - 34] }); }   // 고깔모자(끝이 늦게 흔들린다)
        if (kind === 0) ops.push({ p: [head[0] - 10, head[1] - 2, head[0] - 9, head[1] - 10, head[0], head[1] - 13, head[0] + 9, head[1] - 10, head[0] + 10, head[1] - 2, head[0] + 4, head[1] - 4, head[0] - 4, head[1] - 4] });   // 투구
        render(g, ops, col, u);
        g.restore();
    }
    function legs4(g, cx, cy, w, len, walk, moving, col) {   // 네 발 짐승의 다리
        g.lineCap = 'round'; g.lineWidth = Math.max(1.4, len * 0.28); g.strokeStyle = col;
        [-0.38, -0.18, 0.2, 0.4].forEach((p, i) => { const a = moving ? Math.sin(walk + (i % 2 ? Math.PI : 0)) * 0.5 : 0; g.beginPath(); g.moveTo(cx + p * w, cy); g.lineTo(cx + p * w + Math.sin(a) * len, cy + Math.cos(a) * len); g.stroke(); });
    }
    function beast(g, kind, h, st) {
        const s = h / 24, walk = st.walk || 0, moving = st.moving, t = st.t || 0;
        const bob = moving ? Math.abs(Math.sin(walk)) * 1.2 * s : 0;
        if (kind === 5) {   // 쥐: 작은 몸 · 긴 꼬리
            const by = -5 * s - bob;
            g.lineWidth = 1.6 * s; g.strokeStyle = '#c9a6a0'; g.beginPath(); g.moveTo(-6 * s, by); g.quadraticCurveTo(-12 * s, by - 6 * s + Math.sin(t * 8) * 2 * s, -15 * s, by - 2 * s); g.stroke();
            legs4(g, 0, by + 2 * s, 10 * s, 3 * s, walk * 1.6, moving, '#6e5b4e');
            g.beginPath(); g.ellipse(0, by, 7 * s, 4.5 * s, 0, 0, 6.283); g.fillStyle = '#8c7766'; g.fill(); g.lineWidth = 1.5; g.strokeStyle = OUT; g.stroke();
            g.beginPath(); g.ellipse(7 * s, by - 1 * s, 3.6 * s, 3 * s, -0.3, 0, 6.283); g.fillStyle = '#8c7766'; g.fill(); g.stroke();
            g.beginPath(); g.arc(6 * s, by - 4 * s, 1.8 * s, 0, 6.283); g.fillStyle = '#e8b4b0'; g.fill();
            g.beginPath(); g.arc(9 * s, by - 1.6 * s, 0.8 * s, 0, 6.283); g.fillStyle = '#111'; g.fill();
            return;
        }
        if (kind === 3) {   // 멧돼지: 큰 몸 · 엄니 · 갈기
            const by = -9 * s - bob;
            legs4(g, 0, by + 4 * s, 18 * s, 5 * s, walk, moving, '#3e271b');
            g.beginPath(); g.ellipse(0, by, 10 * s, 6.5 * s, 0, 0, 6.283); g.fillStyle = '#5b3a29'; g.fill(); g.lineWidth = 1.5; g.strokeStyle = OUT; g.stroke();
            g.lineWidth = 1.6 * s; g.strokeStyle = '#2a1a12'; for (let i = -6; i <= 4; i += 2.5) { g.beginPath(); g.moveTo(i * s, by - 6 * s); g.lineTo((i - 1) * s, by - 9 * s); g.stroke(); }
            g.beginPath(); g.moveTo(8 * s, by - 4 * s); g.lineTo(15 * s, by + 1 * s); g.lineTo(13 * s, by + 4 * s); g.lineTo(7 * s, by + 4 * s); g.closePath(); g.fillStyle = '#5b3a29'; g.fill(); g.lineWidth = 1.5; g.strokeStyle = OUT; g.stroke();
            g.lineWidth = 1.6 * s; g.strokeStyle = '#fffaf0'; g.beginPath(); g.moveTo(13 * s, by + 3 * s); g.quadraticCurveTo(16 * s, by + 2 * s, 15.5 * s, by - 1 * s); g.stroke();
            g.beginPath(); g.arc(10.5 * s, by - 1 * s, 0.9 * s, 0, 6.283); g.fillStyle = '#ff5d5d'; g.fill();
            return;
        }
        if (kind === 4) {   // 도깨비: 붉은 덩치(같은 실루엣 방식) · 흰 뿔 · 어깨에 멘 방망이
            const u = h / 100, sw = moving ? Math.sin(walk) : 0, b = moving ? Math.abs(Math.cos(walk)) * 2.5 : 0, col = '#d6453a';
            g.save(); g.scale(u, u);
            const hip = [0, -44 - b], sh = [0, -74 - b], hd = [2, -86 - b], ops = [];
            const leg = a => [hip[0], hip[1], hip[0] + Math.sin(a) * 22, hip[1] + Math.cos(a) * 22, hip[0] + Math.sin(a) * 44, hip[1] + Math.cos(a) * 44];
            ops.push({ l: leg(-0.32 - sw * 0.4), w: 12 }, { l: leg(0.32 + sw * 0.4), w: 12 });
            ops.push({ p: [sh[0] - 13, sh[1] - 2, sh[0] + 13, sh[1] - 2, hip[0] + 9, hip[1] + 2, hip[0] - 9, hip[1] + 2] });
            const ca = -1.1 + Math.sin(t * 3) * 0.2, hand = [sh[0] + Math.cos(ca) * 20 + 8, sh[1] + Math.sin(ca) * 20 + 6];
            ops.push({ l: [sh[0] + 6, sh[1], hand[0], hand[1]], w: 9 }, { l: [sh[0] - 6, sh[1] + 2, sh[0] - 14, sh[1] + 26], w: 9 });
            ops.push({ l: [hand[0], hand[1], hand[0] - 14, hand[1] - 34], w: 11, col: WOOD });
            ops.push({ c: [hd[0], hd[1], 12] });
            ops.push({ p: [hd[0] - 9, hd[1] - 6, hd[0] - 15, hd[1] - 24, hd[0] - 4, hd[1] - 10], col: '#fffaf0' }, { p: [hd[0] + 7, hd[1] - 8, hd[0] + 15, hd[1] - 24, hd[0] + 12, hd[1] - 5], col: '#fffaf0' });
            ops.push({ c: [hd[0] + 5, hd[1] - 1, 2.6], col: '#ffd34d', nol: true });
            render(g, ops, col, u);
            g.restore();
            return;
        }
        if (kind === 6) {   // 구미호: 주황 몸 · 꼬리 아홉
            const by = -9 * s - bob;
            for (let i = 0; i < 9; i++) {
                const a = Math.PI + (i - 4) * 0.16 + Math.sin(t * 3 + i) * 0.06, L = 13 * s;
                const ex = -8 * s + Math.cos(a) * L, ey = by - 2 * s + Math.sin(a) * L - 4 * s;
                g.lineCap = 'round'; g.lineWidth = 3 * s; g.strokeStyle = '#f08a24'; g.beginPath(); g.moveTo(-7 * s, by); g.quadraticCurveTo(-11 * s, by - 2 * s, ex, ey); g.stroke();
                g.lineWidth = 3 * s; g.strokeStyle = '#fff6e6'; g.beginPath(); g.moveTo(ex, ey); g.lineTo(ex - Math.cos(a) * -1.5 * s, ey - Math.sin(a) * -1.5 * s); g.stroke();
            }
            legs4(g, 0, by + 3 * s, 14 * s, 6 * s, walk, moving, '#b85c12');
            g.beginPath(); g.ellipse(0, by, 9 * s, 5 * s, 0, 0, 6.283); g.fillStyle = '#f08a24'; g.fill(); g.lineWidth = 1.5; g.strokeStyle = OUT; g.stroke();
            g.beginPath(); g.moveTo(7 * s, by - 3 * s); g.lineTo(9 * s, by - 10 * s); g.lineTo(11 * s, by - 5 * s); g.lineTo(15 * s, by - 2 * s); g.lineTo(9 * s, by + 2 * s); g.closePath(); g.fillStyle = '#f08a24'; g.fill(); g.stroke();
            g.beginPath(); g.arc(11 * s, by - 3 * s, 0.9 * s, 0, 6.283); g.fillStyle = '#111'; g.fill();
        }
    }
    function castle(g, h, st) {
        const s = h / 24, t = st.t || 0;
        g.lineJoin = 'round';
        const body = () => { g.beginPath(); g.moveTo(-10 * s, 0); g.lineTo(-10 * s, -14 * s); for (let i = 0; i < 5; i++) { const x = -10 * s + i * 5 * s; g.lineTo(x, -17 * s); g.lineTo(x + 2.5 * s, -17 * s); g.lineTo(x + 2.5 * s, -14 * s); g.lineTo(x + 5 * s, -14 * s); } g.lineTo(10 * s, 0); g.closePath(); };
        body(); g.lineWidth = 3; g.strokeStyle = OUT; g.stroke(); g.fillStyle = '#4b5563'; g.fill();
        g.fillStyle = '#374151'; g.fillRect(-3 * s, -14 * s, 6 * s, -6 * s); g.fillRect(-4 * s, -20 * s, 8 * s, 2 * s);
        g.beginPath(); g.arc(0, -4 * s, 3.2 * s, Math.PI, 0); g.lineTo(3.2 * s, 0); g.lineTo(-3.2 * s, 0); g.closePath(); g.fillStyle = '#1f2937'; g.fill();
        g.lineWidth = 1.2 * s; g.strokeStyle = '#e5e7eb'; g.beginPath(); g.moveTo(0, -20 * s); g.lineTo(0, -27 * s); g.stroke();
        g.beginPath(); g.moveTo(0, -27 * s); g.quadraticCurveTo(4 * s, -26 * s + Math.sin(t * 5) * s, 7 * s, -25 * s); g.lineTo(0, -23 * s); g.closePath(); g.fillStyle = '#ff2d3f'; g.fill();
    }
    // 디펜스 탑 받침(판매점 색 · 단계 테두리) — 사람은 그 위에 선다
    function plinth(g, x, y, w, col, lv) {
        g.save(); g.translate(x, y);
        g.beginPath(); g.roundRect(-w / 2, -w * 0.22, w, w * 0.44, w * 0.14);
        g.fillStyle = 'rgba(0,0,0,.25)'; g.fill();
        g.beginPath(); g.roundRect(-w / 2, -w * 0.3, w, w * 0.4, w * 0.14);
        g.fillStyle = col; g.fill(); g.lineWidth = lv > 1 ? 3 : 1.5; g.strokeStyle = LV_COL[(lv || 1) - 1]; g.stroke();
        g.restore();
    }
    function draw(g, kind, x, y, h, col, st) {
        st = st || {};
        g.save(); g.translate(x, y);
        if (kind !== 7 && (st.face || 1) < 0) g.scale(-1, 1);
        if (kind <= 2) person(g, kind, h, col, st);
        else if (kind === 7) castle(g, h, st);
        else beast(g, kind, h, st);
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
            const h = kind >= 3 && kind !== 4 ? size * 0.95 : size * 0.8;
            draw(g, kind, size / 2 - (kind === 3 || kind === 6 ? size * 0.05 : 0), size * (kind === 7 ? 0.95 : 0.92), h, col || '#2f6bff', { atk: kind === 1 ? 0.5 : 0 });
            imgs.set(id, c.toDataURL());
        }
        return '<img src="' + imgs.get(id) + '" width="' + size + '" height="' + size + '" alt="" style="vertical-align:-6px">';
    }
    window.LottangArt = { draw, plinth, html, TYPE_COL };
})();
