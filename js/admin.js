// 주문 관리 화면 (admin.html). 판매자만 쓴다 — 그래서 한국어만 있고 번역 사전을 쓰지 않는다.
// 서버 주소는 js/premium-config.js 의 apiBase, 인증은 Worker 비밀값 ADMIN_TOKEN.
(function () {
    'use strict';

    const api = String((window.PREMIUM_CONFIG || {}).apiBase || '').replace(/\/+$/, '');
    const TOKEN_STORE = 'lottodraw.admin.token';
    const $ = id => document.getElementById(id);
    const STATUS = { pending: '입금 대기', paid: '발급 완료', refund_requested: '환불 요청', refunded: '환불', cancelled: '취소' };
    const METHOD = { bank: '계좌이체', payapp: '카드(페이앱)', manual: '직접 발급', trial: '가입 무료 체험', points: '포인트로 열기' };
    const PLAN = { day: '1일', round: '이번 회차', pday: '1일(포인트)', week: '1주', month: '1개월', lifetime: '평생', trial: '3일 체험', custom: '기간 지정' };

    let token = null;
    let tab = 'pending';
    let status = null;
    let timer = null;
    let autoLeft = 30;   // 자동 새로고침 횟수 상한 (KV 목록 조회 하루 한도를 아끼려고)
    const focusId = (location.hash.match(/^#([0-9A-Z]{8})$/) || [])[1] || null;

    // 토큰은 기본으로 이 탭에만(sessionStorage) 둔다. "이 기기에서 기억"을 켰을 때만 localStorage.
    // localStorage 는 같은 사이트의 다른 페이지(광고·분석 스크립트가 도는 곳)에서도 읽힌다.
    const store = {
        get(k) {
            try { return sessionStorage.getItem(k) || localStorage.getItem(k); } catch (e) { return null; }
        },
        set(k, v, remember) {
            try {
                sessionStorage.setItem(k, v);
                if (remember) localStorage.setItem(k, v); else localStorage.removeItem(k);
            } catch (e) { /* 프라이빗 모드 */ }
        },
        del(k) { try { sessionStorage.removeItem(k); localStorage.removeItem(k); } catch (e) { /* 프라이빗 모드 */ } },
        remembered(k) { try { return !!localStorage.getItem(k); } catch (e) { return false; } },
    };

    const won = n => Number(n || 0).toLocaleString('ko-KR') + '원';
    const when = ms => {
        if (!ms) return '';
        const d = new Date(ms);
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} `
            + `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    };

    function el(tag, props, children) {
        const node = document.createElement(tag);
        Object.keys(props || {}).forEach(k => {
            if (k === 'text') node.textContent = props[k];
            else if (k === 'className') node.className = props[k];
            else if (k === 'on') Object.keys(props.on).forEach(ev => node.addEventListener(ev, props.on[ev]));
            else node.setAttribute(k, props[k]);
        });
        (children || []).forEach(c => { if (c) node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
        return node;
    }

    function say(id, text, isError) {
        $(id).textContent = text || '';
        $(id).classList.toggle('error', !!isError);
    }

    async function call(path, opts) {
        opts = opts || {};
        const init = { method: opts.method || 'GET', headers: { Accept: 'application/json', Authorization: 'Bearer ' + token } };
        if (opts.body !== undefined) {
            init.headers['Content-Type'] = 'application/json';
            init.body = JSON.stringify(opts.body);
        }
        const res = await fetch(api + '/api/admin' + path, init);
        let data = null;
        try { data = await res.json(); } catch (e) { data = null; }
        if (!res.ok) {
            const err = new Error((data && data.message) || ('HTTP ' + res.status));
            err.status = res.status;
            throw err;
        }
        return data;
    }

    // 복사가 됐는지 돌려준다. 휴대폰 브라우저는 서버에 다녀온 뒤에는 복사를 막는 일이 있어,
    // 실패를 "복사했습니다"로 덮지 않는다 (예전 클립보드 값을 잘못 붙여 넣지 않게).
    async function copy(text, btn) {
        let ok = false;
        try { await navigator.clipboard.writeText(text); ok = true; } catch (e) {
            const ta = el('textarea', { style: 'position:fixed;left:-9999px' });
            ta.value = text;
            document.body.appendChild(ta);
            ta.select();
            try { ok = document.execCommand('copy'); } catch (e2) { ok = false; }
            ta.remove();
        }
        if (btn) { const old = btn.textContent; btn.textContent = ok ? '복사했습니다' : '복사 안 됨 — 직접 복사'; setTimeout(() => { btn.textContent = old; }, 2500); }
        return ok;
    }

    function keyBox(order) {
        return el('div', { className: 'admin-key' }, [
            el('code', { className: 'key-code', text: order.key }),
            el('p', { className: 'co-actions' }, [
                el('button', { type: 'button', className: 'btn btn-mini', text: '키 복사', on: { click: e => copy(order.key, e.currentTarget) } }),
                el('button', { type: 'button', className: 'btn btn-secondary btn-mini', text: '열기 링크 복사',
                    on: { click: e => copy('https://www.lottodraw.kr/statistics.html#key=' + order.key, e.currentTarget) } }),
            ]),
            el('p', { className: 'card-note', text: `키 번호 ${String(order.keyId || '').toUpperCase()} · ${order.expiresAt ? when(order.expiresAt) + '까지' : '기간 제한 없음'}` }),
        ]);
    }

    /* ───── 로그인 ───── */

    async function login(t) {
        token = t;
        say('login-status', '확인하는 중…');
        try {
            status = await call('/status');
            store.set(TOKEN_STORE, token, $('admin-remember').checked);
            $('login-card').hidden = true;
            $('admin-app').hidden = false;
            renderSetup();
            await loadOrders();
            loadMembers();
            loadTaps();
            loadHexViews();
            loadInflow();
            loadChat();
            loadComments();
            loadHexNotice();
        } catch (err) {
            token = null;
            store.del(TOKEN_STORE);
            $('login-card').hidden = false;
            $('admin-app').hidden = true;
            say('login-status', err.status === 401 ? '토큰이 맞지 않습니다.' : '서버에 연결하지 못했습니다: ' + err.message, true);
        }
    }

    function logout() {
        token = null;
        store.del(TOKEN_STORE);
        location.reload();
    }

    function renderSetup() {
        const s = status;
        const c = s.counts || {};
        $('admin-summary').textContent = `입금 대기 ${c.pending || 0} · 발급 ${c.paid || 0}`
            + (c.refund_requested ? ` · 환불 송금 필요 ${c.refund_requested}` : '') + ` · 환불 ${c.refunded || 0}`;
        renderHook();
        const list = $('setup-list');
        list.textContent = '';
        const items = [
            [s.methods.bank, '계좌이체', '켜짐', 'BANK_NAME · BANK_ACCOUNT · BANK_HOLDER 비밀값이 필요합니다'],
            [s.methods.payapp, '카드(페이앱)', '켜짐', '페이앱 심사 통과 뒤 PAYAPP_USERID · PAYAPP_LINKKEY · PAYAPP_LINKVAL 을 넣으면 켜집니다'],
            [s.notify.telegram || s.notify.url, '새 주문 알림', s.notify.telegram ? '텔레그램' : '알림 주소', 'TELEGRAM_BOT_TOKEN · TELEGRAM_CHAT_ID 또는 NOTIFY_URL 을 넣으면 휴대폰으로 받습니다'],
            [s.mail, '키 메일 발송', '켜짐 — 이메일을 적은 구매자에게 키를 메일로도 보냅니다', 'RESEND_API_KEY · MAIL_FROM 을 넣으면 키를 구매자 이메일로도 보냅니다 (README 4번)'],
            [s.login && !s.login.error, '구글 로그인 · 좋아요', s.login ? `켜짐 — 가입 ${s.login.users || 0}명 · 가입 무료 체험 ${s.login.trialDays ? s.login.trialDays + '일 켜짐' : '꺼짐'}(지금까지 ${s.login.trials || 0}건)` : '',
                s.login && s.login.error ? '켜 두었지만 회원 저장소에 연결하지 못했습니다 — 잠시 뒤 새로 고쳐 보세요' : 'GOOGLE_CLIENT_ID 를 넣으면 켜집니다 (README 4번 8단계)'],
            [s.mail && s.weekly, '추첨 결과 메일', s.weekly ? `켜짐 — 구독 ${s.weekly.subs}명 · ${s.weekly.round}회 ${s.weekly.state ? (s.weekly.state.gaveUp ? '보내기 실패로 멈춤' : s.weekly.state.done ? '발송 끝' : '보내는 중') + ` ${s.weekly.state.sent}통` : '일요일 09시부터 발송'} · 오늘 ${s.weekly.today}/${s.weekly.daily}통` : '',
                '키 메일(Resend)과 구글 로그인이 켜져 있으면 저절로 켜집니다'],
            [s.hooks.alive, '입금 자동 확인', '켜짐 (휴대폰 연결 살아 있음)', '꺼짐 — 위 "입금 알림 연결"을 설정하면 새벽에도 자동으로 열립니다'],
        ];
        items.forEach(([on, name, yes, how]) => {
            list.appendChild(el('li', { className: on ? 'on' : 'off' }, [
                el('b', { text: (on ? '✔ ' : '✘ ') + name }), ' ', el('span', { text: on ? yes : how }),
            ]));
        });
        list.appendChild(el('li', { className: s.kid ? 'on' : 'off' }, [
            el('b', { text: s.kid ? '✔ 서명 키' : '✘ 서명 키' }), ' ',
            el('span', { text: s.kid ? `kid ${s.kid}${s.keySource === 'secret' ? ' (비밀값)' : ''}` : '아직 없음 — 아래 "서명 키 만들기"를 누르세요. 없으면 키를 발급할 수 없습니다' }),
        ]));
        if (s.kid) {
            const b = {
                ok: [true, '맞음 — GitHub Secret LICENSE_PRIVATE_JWK 가 지금 서명 키와 같습니다'],
                none: [false, '없음 — 아래 "서명 키 백업 복사" 값을 GitHub Secret LICENSE_PRIVATE_JWK 에 넣어 두세요 (권장)'],
                invalid: [false, '형식이 잘못됨 — LICENSE_PRIVATE_JWK 를 지우고, 아래 백업 값({"kty":"EC"… 한 줄 전체)을 다시 넣으세요'],
                mismatch: [false, '다른 키 — LICENSE_PRIVATE_JWK 를 지우고, 아래 백업 값을 다시 넣으세요'],
            }[s.keyBackup] || [false, '알 수 없음'];
            list.appendChild(el('li', { className: b[0] ? 'on' : 'off' }, [el('b', { text: (b[0] ? '✔ ' : '✘ ') + '서명 키 백업' }), ' ', el('span', { text: b[1] })]));
        }
        $('setup-key-box').hidden = !!s.kid;
        $('key-tools').hidden = !s.kid;
        $('key-backup-btn').hidden = s.keySource !== 'kv';
        const prices = Object.keys(s.plans).map(id => `${PLAN[id] || id} ${won(s.plans[id].amount)}`).join(' · ');
        list.appendChild(el('li', { className: 'on' }, [el('b', { text: '가격' }), ' ', el('span', { text: prices })]));
    }

    /* ───── 주문 목록 ───── */

    /* ───── 회원 명부 (구글 로그인을 켰을 때) ───── */

    let members = [];

    async function loadMembers() {
        const on = !!(status && status.login && !status.login.error);
        $('members-card').hidden = !on;
        if (!on) return;
        say('members-status', '불러오는 중…');
        try {
            const r = await call('/members');
            members = r.members || [];
            if (lastOrders) renderOrders(lastOrders);   // 주문 카드에 회원 별명을 붙인다
            const m = r.meta || {};
            $('members-sum').textContent = `가입 ${m.users || members.length}명 · 무료 체험 ${m.trials || 0}건`;
            renderMembers();
            renderReactionTotals(r.reactions || []);
            say('members-status', `${when(Date.now())} 기준`);
        } catch (err) {
            say('members-status', '회원 명부를 불러오지 못했습니다: ' + err.message, true);
        }
    }

    function renderMembers() {
        const q = $('members-q').value.trim().toLowerCase();
        const list = q ? members.filter(m => (m.nick || '').toLowerCase().includes(q) || (m.email || '').includes(q)) : members;
        const table = $('members-table');
        table.textContent = '';
        table.appendChild(el('thead', {}, [el('tr', {}, ['별명', '이메일', '가입', '최근 로그인', '무료 체험', '♥', '$', '₩', '점수', '쓴 P', '남은 P', ''].map(h => el('th', { text: h })))]));
        const body = el('tbody');
        if (!list.length) body.appendChild(el('tr', {}, [el('td', { colspan: '12', text: q ? '찾는 회원이 없습니다.' : '아직 가입한 회원이 없습니다.' })]));
        list.forEach(m => {
            const trial = m.trial ? `${m.trial.keyId.toUpperCase()} · ${m.trial.expiresAt > Date.now() ? when(m.trial.expiresAt) + '까지' : '끝남'}` : '—';
            const tools = el('td', { className: 'admin-row-tools' }, [
                el('button', { type: 'button', className: 'btn btn-secondary btn-mini', text: m.staff ? '운영자 해제' : '운영자 지정', on: { click: () => memberAct(m, m.staff ? 'unstaff' : 'staff') } }),
                m.nick ? el('button', { type: 'button', className: 'btn btn-secondary btn-mini', text: '별명 지우기', on: { click: () => memberAct(m, 'clear-nick') } }) : null,
                el('button', { type: 'button', className: 'btn btn-secondary btn-mini danger', text: '삭제', on: { click: () => memberAct(m, 'delete') } }),
            ]);
            body.appendChild(el('tr', {}, [
                el('td', { text: (m.staff ? '🛡 ' : '') + (m.nick || '—') + (m.nick && m.nickAuto ? ' (자동)' : '') }), el('td', { text: m.email || '' }), el('td', { text: when(m.createdAt) }),
                el('td', { text: m.lastAt ? when(m.lastAt) : '' }), el('td', { text: trial }),
                el('td', { text: String(m.hearts || 0) }), el('td', { text: String(m.dollars || 0) }), el('td', { text: String(m.wons || 0) }),
                el('td', { title: m.score ? `출석 ${m.score.days}일 · 반응 ${m.score.reacts}개 · 채팅 ${m.score.chats || 0}개 · 댓글 ${m.score.comments || 0}개 · 이용권 ${(m.buy || 0).toLocaleString()}원` : '', text: m.score ? String(m.score.total) : '0' }),
                el('td', { title: spendTip(m), text: m.score && m.score.spent ? fmtP(m.score.spent) : '—' }), el('td', { text: m.score ? fmtP(m.score.avail) : '0' }), tools,
            ]));
        });
        table.appendChild(body);
        renderSpend(list);
    }

    // 회원별 포인트 사용량(2026-11-18 사장님). 종류별 합계는 기록을 시작한 뒤(2026-11-18)부터 — 그 전에 쓴 것은 "이전"(쓴 합계 - 종류별 합계)
    const SPEND_NAME = { pass: '이용권', nick: '별명 바꾸기', color: '다녀온 곳 색', skin: '칸 모양', beam: '빛 벽' };
    const fmtP = n => `${Math.round(n * 10) / 10}P`.replace(/^(-?)(\d+)/, (x, s, d) => s + Number(d).toLocaleString('ko-KR'));
    const spendOf = m => {
        const by = (m.spend && m.spend.by) || {}, spent = (m.score && m.score.spent) || 0;
        const known = Object.keys(SPEND_NAME).reduce((a, k) => a + (by[k] || 0), 0);
        return { by, spent, before: Math.max(0, Math.round((spent - known) * 10) / 10) };
    };
    const spendTip = m => {
        const o = spendOf(m);
        if (!o.spent) return '';
        return Object.keys(SPEND_NAME).filter(k => o.by[k]).map(k => `${SPEND_NAME[k]} ${fmtP(o.by[k])}`).concat(o.before ? [`이전(내역 없음) ${fmtP(o.before)}`] : []).join(' · ');
    };
    function renderSpend(list) {
        const table = $('spend-table');
        if (!table) return;
        const rows = list.filter(m => (m.score && m.score.spent) || (m.spend && m.spend.log && m.spend.log.length)).sort((a, b) => ((b.score && b.score.spent) || 0) - ((a.score && a.score.spent) || 0));
        table.textContent = '';
        table.appendChild(el('thead', {}, [el('tr', {}, ['회원', '모은 점수', '쓴 포인트', '남은 포인트', '이용권', '별명 바꾸기', '다녀온 곳 색', '칸 모양', '빛 벽', '이전(내역 없음)', '최근 사용'].map(h => el('th', { text: h })))]));
        const body = el('tbody');
        if (!rows.length) body.appendChild(el('tr', {}, [el('td', { colspan: '11', text: '아직 포인트를 쓴 회원이 없습니다.' })]));
        const sum = { total: 0, spent: 0, avail: 0, before: 0, by: {} };
        rows.forEach(m => {
            const o = spendOf(m), sp = m.spend || {}, by = o.by;
            sum.total += m.score.total || 0; sum.spent += o.spent; sum.avail += m.score.avail || 0; sum.before += o.before;
            Object.keys(SPEND_NAME).forEach(k => { sum.by[k] = (sum.by[k] || 0) + (by[k] || 0); });
            const cell = (k, extra) => el('td', { text: (by[k] ? fmtP(by[k]) : '—') + (extra || '') });
            const log = (sp.log || []).slice(0, 3).map(([at, k, p]) => `${when(at).slice(5)} ${SPEND_NAME[k] || k} ${p < 0 ? '돌려줌 ' + fmtP(-p) : fmtP(p)}`).join('\n');
            body.appendChild(el('tr', {}, [
                el('td', { title: m.email || '', text: (m.staff ? '🛡 ' : '') + (m.nick || m.email || '—') }),
                el('td', { text: fmtP(m.score.total || 0) }), el('td', { text: fmtP(o.spent) }), el('td', { text: fmtP(m.score.avail || 0) }),
                cell('pass', m.pointPasses ? ` · ${m.pointPasses}회` : ''), cell('nick'), cell('color', sp.colors ? ` · ${sp.colors}색 열림` : ''), cell('skin'), cell('beam', sp.beam ? ' · 있음' : ''),
                el('td', { text: o.before ? fmtP(o.before) : '—' }),
                el('td', { className: 'admin-spend-log', title: (sp.log || []).map(([at, k, p]) => `${when(at)} ${SPEND_NAME[k] || k} ${fmtP(p)}`).join('\n'), text: log || '—' }),
            ]));
        });
        if (rows.length > 1) body.appendChild(el('tr', { className: 'admin-sum-row' }, [
            el('td', { text: `합계 ${rows.length}명` }), el('td', { text: fmtP(sum.total) }), el('td', { text: fmtP(sum.spent) }), el('td', { text: fmtP(sum.avail) }),
            ...Object.keys(SPEND_NAME).map(k => el('td', { text: sum.by[k] ? fmtP(sum.by[k]) : '—' })), el('td', { text: sum.before ? fmtP(sum.before) : '—' }), el('td', { text: '' }),
        ]));
        table.appendChild(body);
    }

    function renderReactionTotals(rows) {
        const table = $('reactions-table');
        table.textContent = '';
        table.appendChild(el('thead', {}, [el('tr', {}, ['카드', '♥ 좋아요', '$ 대박 기원', '₩ 원화'].map(h => el('th', { text: h })))]));
        const body = el('tbody');
        if (!rows.length) body.appendChild(el('tr', {}, [el('td', { colspan: '4', text: '아직 누른 사람이 없습니다.' })]));
        rows.forEach(r => body.appendChild(el('tr', {}, [el('td', { text: r.id }), el('td', { text: String(r.h) }), el('td', { text: String(r.d) }), el('td', { text: String(r.w || 0) })])));
        table.appendChild(body);
    }

    async function memberAct(m, action) {
        const who = m.nick ? `${m.nick} (${m.email})` : m.email;
        const ask = {
            delete: `${who} 회원을 삭제합니까?\n계정·별명·로그인·좋아요가 지워집니다. 받은 체험 키는 기간까지 그대로이고, 1년 안에 다시 가입해도 체험은 다시 받지 못합니다.`,
            'clear-nick': `${who} 의 별명 "${m.nick}" 을 지웁니까? 회원은 새 별명을 정할 수 있습니다.`,
            staff: `${who} 을(를) 운영자로 지정합니까?\n랭킹에서 빠지고, 채팅에 "운영자" 표시가 붙고, "운영자" 같은 별명을 쓸 수 있습니다.`,
            unstaff: `${who} 의 운영자 지정을 풉니까?`,
        }[action];
        if (!window.confirm(ask)) return;
        try {
            await call(`/members/${encodeURIComponent(m.sub)}/${action}`, { method: 'POST' });
            say('members-status', { delete: `${who} 회원을 삭제했습니다.`, 'clear-nick': `${who} 의 별명을 지웠습니다.`, staff: `${who} 을(를) 운영자로 지정했습니다.`, unstaff: `${who} 의 운영자 지정을 풀었습니다.` }[action]);
            status = await call('/status').catch(() => status);
            await loadMembers();
        } catch (err) {
            say('members-status', '처리하지 못했습니다: ' + err.message, true);
        }
    }

    /* ───── 회원 자료 백업 ───── */

    const BACKUP_KIND = 'lottodraw-members';
    const RESTORE_CHUNK = 900 * 1024;   // 한 번에 보내는 바이트(UTF-8 — 한글은 한 글자 3바이트. 서버는 1MB 까지 받는다)
    const utf8 = new TextEncoder();
    const backupBusy = on => { $('backup-download').disabled = on; $('backup-pick').disabled = on; };

    async function backupDownload() {
        backupBusy(true);
        try {
            const rows = [];
            let after = null;
            do {
                say('backup-status', `받는 중… ${rows.length.toLocaleString('ko-KR')}줄`);
                const r = await call('/backup' + (after ? '?after=' + encodeURIComponent(after) : ''));
                rows.push(...(r.rows || []));
                after = r.next;
            } while (after);
            const now = new Date();
            const file = { kind: BACKUP_KIND, version: 1, at: now.toISOString(), count: rows.length, rows };
            const blob = new Blob([JSON.stringify(file)], { type: 'application/json' });
            const a = document.createElement('a');
            const day = new Date(now.getTime() + 9 * 3600 * 1000).toISOString().slice(0, 10).replace(/-/g, '');
            a.href = URL.createObjectURL(blob);
            a.download = `lottodraw-members-${day}.json`;
            document.body.appendChild(a);
            a.click();
            a.remove();
            setTimeout(() => URL.revokeObjectURL(a.href), 10000);
            const users = rows.filter(r => r[0].startsWith('u:')).length;
            say('backup-status', `${rows.length.toLocaleString('ko-KR')}줄(회원 ${users.toLocaleString('ko-KR')}명)을 받았습니다. 이메일이 들어 있으니 안전한 곳에 보관하세요.`);
        } catch (err) {
            say('backup-status', '내려받지 못했습니다: ' + err.message, true);
        } finally {
            backupBusy(false);
        }
    }

    async function backupRestore(e) {
        const input = e.target;
        const f = input.files && input.files[0];
        input.value = '';
        if (!f) return;
        let file;
        try { file = JSON.parse(await f.text()); } catch (err) { file = null; }
        if (!file || file.kind !== BACKUP_KIND || !Array.isArray(file.rows)) {
            say('backup-status', '이 관리자 페이지에서 내려받은 회원 자료 파일이 아닙니다.', true);
            return;
        }
        const users = file.rows.filter(r => Array.isArray(r) && String(r[0]).startsWith('u:')).length;
        const at = new Date(file.at);
        const atText = isNaN(at) ? '(시각 모름)' : at.toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' });
        const ask = `${f.name}\n${atText}(한국 시간)에 받은 ${file.rows.length.toLocaleString('ko-KR')}줄, 회원 ${users.toLocaleString('ko-KR')}명을 되살립니까?\n` +
            '같은 키의 지금 값은 파일 값으로 덮어써집니다. 그 뒤에 바뀐 점수 · 별명 · 댓글은 되돌아갑니다.';
        if (!window.confirm(ask)) return;
        backupBusy(true);
        let sent = 0, force = false;
        try {
            let chunk = [], size = 0;
            const flush = async () => {
                if (!chunk.length) return;
                try {
                    await call('/restore', { method: 'POST', body: { rows: chunk, force } });
                } catch (err) {
                    if (err.status !== 409 || force) throw err;
                    // 저장소에 회원이 이미 있다 — 백업 뒤 탈퇴한 회원 · 메일 구독도 되살아난다
                    const n = members.length ? `지금 회원 ${members.length.toLocaleString('ko-KR')}명이 있습니다.` : '지금 저장소에 회원이 있습니다.';
                    const typed = window.prompt(`${n}\n덮어쓰면 백업 뒤에 탈퇴한 회원과 그 메일 구독도 되살아납니다. 저장소가 망가졌을 때만 하세요.\n계속하려면 "덮어쓰기"라고 적으세요.`, '');
                    if ((typed || '').trim() !== '덮어쓰기') { const stop = new Error('취소했습니다'); stop.cancel = true; throw stop; }
                    force = true;
                    await call('/restore', { method: 'POST', body: { rows: chunk, force } });
                }
                force = true;   // 첫 묶음을 쓴 뒤로는 회원이 있는 게 당연하다
                sent += chunk.length;
                chunk = []; size = 0;
                say('backup-status', `되살리는 중… ${sent.toLocaleString('ko-KR')} / ${file.rows.length.toLocaleString('ko-KR')}줄`);
            };
            for (const row of file.rows) {
                const len = utf8.encode(JSON.stringify(row)).length + 1;
                if (chunk.length && (chunk.length >= 1000 || size + len > RESTORE_CHUNK)) await flush();
                chunk.push(row);
                size += len;
            }
            await flush();
            const fin = await call('/restore/finish', { method: 'POST' });
            say('backup-status', `${sent.toLocaleString('ko-KR')}줄을 되살렸습니다(회원 ${(fin.users || 0).toLocaleString('ko-KR')}명, 별명 · 랭킹 색인 맞춤).`);
            status = await call('/status').catch(() => status);
            await loadMembers();
        } catch (err) {
            if (err.cancel && !sent) say('backup-status', '되살리기를 취소했습니다. 바뀐 것은 없습니다.');
            else say('backup-status', `${sent.toLocaleString('ko-KR')}줄까지 되살리고 멈췄습니다: ${err.message} — 같은 파일로 다시 하면 처음부터 덮어씁니다.`, true);
        } finally {
            backupBusy(false);
        }
    }

    /* ───── 공유 · 출력 집계 ───── */

    const TAPS = [['gen-share', '생성기 공유'], ['gen-print', '생성기 출력'], ['post-share', '글 공유'], ['post-sns', '글 SNS'], ['shop-share', '판매점 공유'], ['shop-open', '판매점 공유 열람']];
    const kstDay = ms => new Date(ms + 9 * 3600 * 1000).toISOString().slice(0, 10);

    async function loadTaps() {
        try {
            const r = await call('/taps');
            $('taps-card').hidden = false;
            $('pay-card').hidden = false;
            renderTaps(r.days || []);
            renderPay(r.days || []);
            say('taps-status', `${when(Date.now())} 기준`);
        } catch (err) {
            $('taps-card').hidden = err.status === 503;
            if (err.status !== 503) say('taps-status', '집계를 불러오지 못했습니다: ' + err.message, true);
        }
    }

    // 합계 표: 오늘 · 최근 7일 · 최근 30일 · 전체, 접어 둔 표: 최근 30일 하루씩(없는 날은 0)
    function renderTaps(days) {
        const byDay = new Map(days.map(d => [d.day, d]));
        const now = Date.now();
        const recent = Array.from({ length: 30 }, (_, i) => kstDay(now - i * 86400000));
        const sum = list => {
            const out = {};
            TAPS.forEach(([k]) => { out[k] = list.reduce((n, d) => n + ((d && d[k]) || 0), 0); });
            return out;
        };
        const rowOf = (label, c, strong) => {
            const cells = TAPS.map(([k]) => el('td', { text: (c[k] || 0).toLocaleString('ko-KR') }));
            const all = TAPS.reduce((n, [k]) => n + (c[k] || 0), 0);
            return el('tr', {}, [el(strong ? 'th' : 'td', { text: label })].concat(cells, [el('td', { text: all.toLocaleString('ko-KR') })]));
        };
        const fill = (id, rows) => {
            const t = $(id);
            t.textContent = '';
            t.appendChild(el('thead', {}, [el('tr', {}, ['', ...TAPS.map(x => x[1]), '합계'].map(h => el('th', { text: h })))]));
            t.appendChild(el('tbody', {}, rows));
        };
        const today = byDay.get(recent[0]) || {};
        fill('taps-table', [
            rowOf('오늘', today, true),
            rowOf('최근 7일', sum(recent.slice(0, 7).map(d => byDay.get(d))), true),
            rowOf('최근 30일', sum(recent.map(d => byDay.get(d))), true),
            rowOf('전체', sum(days), true),
        ]);
        fill('taps-days', recent.map(d => rowOf(d, byDay.get(d) || {})));
        $('taps-sum').textContent = `오늘 공유 ${((today['gen-share'] || 0) + (today['post-share'] || 0) + (today['post-sns'] || 0)).toLocaleString('ko-KR')} · 출력 ${(today['gen-print'] || 0).toLocaleString('ko-KR')}`;
    }

    // 로땅 블록 노출(2026-12-26): 날짜별 합계 · 최근 7일 블록별(블록 번호는 store-map-blocks.json 으로)
    let hexBlocks = null;
    async function loadHexViews() {
        try {
            const r = await call('/hexviews?days=30');
            $('hexviews-card').hidden = false;
            if (!hexBlocks) hexBlocks = await fetch('store-map-blocks.json').then(x => (x.ok ? x.json() : null)).catch(() => null);
            renderHexViews(r.days || []);
            say('hexviews-status', `${when(Date.now())} 기준`);
        } catch (err) {
            $('hexviews-card').hidden = err.status === 503;
            if (err.status !== 503) say('hexviews-status', '블록 노출을 불러오지 못했습니다: ' + err.message, true);
        }
    }
    function renderHexViews(days) {
        const n = x => (x || 0).toLocaleString('ko-KR');
        const tot = d => Object.values(d.cells).reduce((a, r) => [a[0] + r[0], a[1] + r[1], a[2] + 1], [0, 0, 0]);
        const head = (t, hs) => { t.textContent = ''; t.appendChild(el('thead', {}, [el('tr', {}, hs.map(h => el('th', { text: h })))])); };
        const td = $('hexviews-days');
        head(td, ['날짜', '가운데', '보임', '블록 수', '블록당 가운데']);
        td.appendChild(el('tbody', {}, days.map(d => { const [c, v, k] = tot(d); return el('tr', {}, [d.day, n(c), n(v), n(k), k ? (c / k).toFixed(1) : '0'].map(x => el('td', { text: x }))); })));
        const week = days.slice(0, 7), sum = new Map();
        week.forEach(d => Object.entries(d.cells).forEach(([k, r]) => { const s = sum.get(k) || [0, 0]; s[0] += r[0]; s[1] += r[1]; sum.set(k, s); }));
        const name = k => { const b = hexBlocks && hexBlocks.b && hexBlocks.b[k]; return b ? [b[0], b[1], b[2]].filter(Boolean).join(' ') : k; };
        const tt = $('hexviews-top');
        head(tt, ['블록', '가운데 (7일)', '보임 (7일)', '하루 가운데']);
        tt.appendChild(el('tbody', {}, [...sum.entries()].sort((a, b) => b[1][0] - a[1][0] || b[1][1] - a[1][1]).slice(0, 50)
            .map(([k, s]) => el('tr', {}, [name(k), n(s[0]), n(s[1]), (s[0] / Math.max(1, week.length)).toFixed(1)].map(x => el('td', { text: x }))))));
        const w = week.reduce((a, d) => { const t = tot(d); return [a[0] + t[0], a[1] + t[1]]; }, [0, 0]);
        $('hexviews-sum').textContent = `최근 7일 가운데 ${n(w[0])} · 보임 ${n(w[1])} · 블록 ${n(sum.size)}`;
    }

    // 결제 흐름: 같은 하루 집계(e:<날짜>)의 결제 종류. 단계별 수와 주문률 · 입금률
    const PAY = [['pay-view', '결제 페이지'], ['pay-pick', '고름'], ['pay-order', '주문'], ['pay-paid', '입금'], ['pay-point', '포인트']];
    function renderPay(days) {
        const byDay = new Map(days.map(d => [d.day, d]));
        const now = Date.now();
        const recent = Array.from({ length: 30 }, (_, i) => kstDay(now - i * 86400000));
        const sum = list => {
            const out = {};
            PAY.forEach(([k]) => { out[k] = list.reduce((n, d) => n + ((d && d[k]) || 0), 0); });
            return out;
        };
        const pct = (a, b) => (b ? Math.round(a / b * 1000) / 10 + '%' : '—');
        const rowOf = (label, c, strong) => el('tr', {}, [el(strong ? 'th' : 'td', { text: label })].concat(
            PAY.map(([k]) => el('td', { text: (c[k] || 0).toLocaleString('ko-KR') })),
            [el('td', { text: pct(c['pay-order'] || 0, c['pay-view'] || 0) }), el('td', { text: pct(c['pay-paid'] || 0, c['pay-order'] || 0) })]));
        const fill = (id, rows) => {
            const t = $(id);
            t.textContent = '';
            t.appendChild(el('thead', {}, [el('tr', {}, ['', ...PAY.map(x => x[1]), '주문률', '입금률'].map(h => el('th', { text: h })))]));
            t.appendChild(el('tbody', {}, rows));
        };
        const today = byDay.get(recent[0]) || {};
        const week = sum(recent.slice(0, 7).map(d => byDay.get(d)));
        fill('pay-table', [
            rowOf('오늘', today, true),
            rowOf('최근 7일', week, true),
            rowOf('최근 30일', sum(recent.map(d => byDay.get(d))), true),
            rowOf('전체', sum(days), true),
        ]);
        fill('pay-days', recent.map(d => rowOf(d, byDay.get(d) || {})));
        $('pay-sum').textContent = `최근 7일 결제 페이지 ${(week['pay-view'] || 0).toLocaleString('ko-KR')} · 주문 ${(week['pay-order'] || 0).toLocaleString('ko-KR')} · 입금 ${(week['pay-paid'] || 0).toLocaleString('ko-KR')}`;
    }

    /* ───── 광고 유입(utm) — 2026-11-11 ───── */
    // 서버: ad:<한국 날짜> { '매체|종류|캠페인': { l 들어옴, g 가입, h LottoHex 참여, v 첫 위치 인증 } }
    // 2026-11-18: 앱 안 브라우저(w — 구글 로그인이 막히는 곳) · 브라우저로 옮겨 옴(x) · 지도 써 봄(u) · 로그인 창 열어 봄(o)
    const INFLOW = [['l', '들어옴'], ['w', '앱 안 브라우저'], ['x', '브라우저로 옮김'], ['u', '지도 써 봄'], ['o', '로그인 창'], ['g', '가입'], ['h', '로땅 참여'], ['v', '첫 위치 인증']];
    let inflowDays = null;
    async function loadInflow() {
        try {
            const r = await call('/inflow');
            $('inflow-card').hidden = false;
            inflowDays = r.days || [];
            renderInflow(inflowDays);
            say('inflow-status', `${when(Date.now())} 기준`);
        } catch (err) {
            $('inflow-card').hidden = err.status === 503;
            if (err.status !== 503) say('inflow-status', '광고 유입을 불러오지 못했습니다: ' + err.message, true);
        }
    }
    function renderInflow(days) {
        const n = v => (v || 0).toLocaleString('ko-KR');
        const pct = (a, b) => (b ? Math.round(a / b * 1000) / 10 + '%' : '—');
        const label = key => key.split('|').join(' · ');
        const now = Date.now();
        const range = Number($('inflow-range').value) || 0;
        const recent = new Set(Array.from({ length: range }, (_, i) => kstDay(now - i * 86400000)));
        const pick = range ? days.filter(d => recent.has(d.day)) : days;
        const add = (to, c) => { INFLOW.forEach(([k]) => { to[k] = (to[k] || 0) + ((c && c[k]) || 0); }); return to; };
        const by = new Map();
        pick.forEach(d => Object.keys(d.rows || {}).forEach(key => by.set(key, add(by.get(key) || {}, d.rows[key]))));
        const total = add({}, null);
        by.forEach(c => add(total, c));
        const cells = c => INFLOW.map(([k]) => el('td', { text: n(c[k]) })).concat([el('td', { text: pct(c.g || 0, c.l || 0) })]);
        const head = first => el('thead', {}, [el('tr', {}, first.concat(INFLOW.map(x => x[1]), ['가입률']).map(h => el('th', { text: h })))]);
        const t = $('inflow-table');
        t.textContent = '';
        t.appendChild(head(['매체 · 종류 · 캠페인']));
        const body = el('tbody');
        const keys = [...by.keys()].sort((a, b) => (by.get(b).l || 0) - (by.get(a).l || 0) || (by.get(b).g || 0) - (by.get(a).g || 0) || a.localeCompare(b));
        if (!keys.length) body.appendChild(el('tr', {}, [el('td', { colspan: String(INFLOW.length + 2), text: '이 기간에 광고 링크로 들어온 기록이 없습니다.' })]));
        keys.forEach(key => body.appendChild(el('tr', {}, [el('td', { text: label(key) })].concat(cells(by.get(key))))));
        if (keys.length > 1) body.appendChild(el('tr', {}, [el('th', { text: '합계' })].concat(cells(total))));
        t.appendChild(body);
        // 하루씩(최근 30일, 기록이 있는 날 · 캠페인만)
        const last30 = new Set(Array.from({ length: 30 }, (_, i) => kstDay(now - i * 86400000)));
        const dt = $('inflow-days');
        dt.textContent = '';
        dt.appendChild(head(['날짜', '매체 · 종류 · 캠페인']));
        const db = el('tbody');
        days.filter(d => last30.has(d.day)).forEach(d => Object.keys(d.rows || {}).sort().forEach(key =>
            db.appendChild(el('tr', {}, [el('td', { text: d.day }), el('td', { text: label(key) })].concat(cells(d.rows[key]))))));
        if (!db.children.length) db.appendChild(el('tr', {}, [el('td', { colspan: String(INFLOW.length + 3), text: '최근 30일 기록이 없습니다.' })]));
        dt.appendChild(db);
        const week = add({}, null);
        days.filter(d => [...Array(7)].some((_, i) => d.day === kstDay(now - i * 86400000))).forEach(d => Object.values(d.rows || {}).forEach(c => add(week, c)));
        $('inflow-sum').textContent = `최근 7일 들어옴 ${n(week.l)} · 지도 써 봄 ${n(week.u)} · 로그인 창 ${n(week.o)} · 가입 ${n(week.g)} · 로땅 ${n(week.h)}`;
    }

    /* ───── 실시간 채팅 관리 ───── */

    async function loadChat() {
        try {
            const r = await call('/chat');
            $('chat-card').hidden = false;
            renderChat(r.messages || [], r.bans || []);
            say('chat-status', `메시지 ${(r.messages || []).length}개 · 채팅 금지 ${(r.bans || []).length}명 · ${when(Date.now())} 기준`);
        } catch (err) {
            $('chat-card').hidden = err.status === 503;
            if (err.status !== 503) say('chat-status', '채팅을 불러오지 못했습니다: ' + err.message, true);
        }
    }

    function renderChat(messages, bans) {
        const t = $('chat-table');
        t.textContent = '';
        t.appendChild(el('thead', {}, [el('tr', {}, ['시각', '별명', '내용', ''].map(h => el('th', { text: h })))]));
        const body = el('tbody');
        if (!messages.length) body.appendChild(el('tr', {}, [el('td', { colspan: '4', text: '24시간 안에 쓴 메시지가 없습니다.' })]));
        messages.slice().reverse().forEach(m => body.appendChild(el('tr', {}, [
            el('td', { text: when(m.at) }), el('td', { text: m.sys ? '(알림)' : m.nick }), el('td', { className: 'chat-adm-text', text: m.text }),
            el('td', { className: 'admin-row-tools' }, [
                el('button', { type: 'button', className: 'btn btn-secondary btn-mini', text: '지우기', on: { click: () => chatAct('delete', { id: m.id }, `"${m.text}" 을(를) 지웁니까?`) } }),
                m.sys ? null : el('button', { type: 'button', className: 'btn btn-secondary btn-mini danger', text: '채팅 금지', on: { click: () => chatAct('ban', { sub: m.sub, nick: m.nick }, `${m.nick} 님의 채팅을 막습니까? 이 사람이 쓴 메시지도 모두 지워집니다.`) } }),   // 알림(점령 소식)은 쓴 사람이 없다
            ]),
        ])));
        t.appendChild(body);
        const b = $('ban-table');
        b.textContent = '';
        b.appendChild(el('thead', {}, [el('tr', {}, ['별명', '막은 때', ''].map(h => el('th', { text: h })))]));
        const bb = el('tbody');
        if (!bans.length) bb.appendChild(el('tr', {}, [el('td', { colspan: '3', text: '없음' })]));
        bans.forEach(x => bb.appendChild(el('tr', {}, [
            el('td', { text: x.nick || x.sub }), el('td', { text: when(x.at) }),
            el('td', {}, [el('button', { type: 'button', className: 'btn btn-secondary btn-mini', text: '해제', on: { click: () => chatAct('unban', { sub: x.sub }, `${x.nick || '이 회원'} 의 채팅 금지를 풉니까?`) } })]),
        ])));
        b.appendChild(bb);
    }

    async function chatAct(action, body, ask) {
        if (!window.confirm(ask)) return;
        try {
            await call('/chat/' + action, { method: 'POST', body });
            await loadChat();
        } catch (err) {
            say('chat-status', '처리하지 못했습니다: ' + err.message, true);
        }
    }

    /* ───── LottoHex 소식 띠 공지(2026-11-10) ───── */

    async function loadHexNotice() {
        try {
            const r = await call('/hex-notice');
            const n = r.notice;
            say('hexn-now', n ? `지금 공지: "${n.text}" — ${when(n.until)} 까지` : `지금 공지 없음 · 최근 점령 소식 ${(r.feed || []).length}개(24시간)`);
        } catch (err) {
            $('hexn-card').hidden = err.status === 503;
            if (err.status !== 503) say('hexn-now', '불러오지 못했습니다: ' + err.message, true);
        }
    }
    async function saveHexNotice(text) {
        try {
            await call('/hex-notice', { method: 'POST', body: { text, hours: Number($('hexn-hours').value) } });
            if (text) $('hexn-text').value = '';
            await loadHexNotice();
        } catch (err) {
            say('hexn-now', '처리하지 못했습니다: ' + err.message, true);
        }
    }

    /* ───── 블로그 댓글 관리 ───── */

    async function loadComments() {
        try {
            const r = await call('/comments');
            $('comments-card').hidden = false;
            renderComments(r.comments || []);
            say('comments-status', `댓글 ${(r.total || 0).toLocaleString()}개 · ${when(Date.now())} 기준`);
        } catch (err) {
            $('comments-card').hidden = err.status === 503;
            if (err.status !== 503) say('comments-status', '댓글을 불러오지 못했습니다: ' + err.message, true);
        }
    }

    function renderComments(list) {
        const t = $('comments-table');
        t.textContent = '';
        t.appendChild(el('thead', {}, [el('tr', {}, ['시각', '글', '별명', '내용', ''].map(h => el('th', { text: h })))]));
        const body = el('tbody');
        if (!list.length) body.appendChild(el('tr', {}, [el('td', { colspan: '5', text: '아직 댓글이 없습니다.' })]));
        list.forEach(c => body.appendChild(el('tr', {}, [
            el('td', { text: when(c.at) }),
            // 판매점 댓글(shop-번호)은 지도에서 그 판매점 카드를 연다
            el('td', {}, [el('a', { href: /^shop-\d{8}$/.test(c.post) ? 'store-map.html?shop=' + c.post.slice(5) : 'blog/' + c.post + '.html#comments', target: '_blank', rel: 'noopener', text: c.post })]),
            el('td', { text: (c.nick || '(별명 없음)') + (c.staff ? ' · 운영자' : '') }),
            el('td', { className: 'chat-adm-text', text: c.text }),
            el('td', { className: 'admin-row-tools' }, [
                el('button', { type: 'button', className: 'btn btn-secondary btn-mini', text: '지우기', on: { click: () => commentDelete(c) } }),
                el('button', { type: 'button', className: 'btn btn-secondary btn-mini danger', text: '막기', on: { click: () => commentBan(c) } }),
            ]),
        ])));
        t.appendChild(body);
    }

    async function commentDelete(c) {
        if (!window.confirm(`"${c.text.slice(0, 60)}" 댓글을 지웁니까?`)) return;
        try {
            await call('/comments/delete', { method: 'POST', body: { post: c.post, id: c.id } });
            await loadComments();
        } catch (err) {
            say('comments-status', '처리하지 못했습니다: ' + err.message, true);
        }
    }

    // 막기 = 채팅 금지(댓글도 함께 막힌다). 이미 쓴 댓글은 따로 지운다
    async function commentBan(c) {
        if (!window.confirm(`${c.nick || '이 회원'} 님의 댓글·채팅을 막습니까? (이미 쓴 댓글은 "지우기"로 따로 지웁니다)`)) return;
        try {
            await call('/chat/ban', { method: 'POST', body: { sub: c.sub, nick: c.nick || '' } });
            say('comments-status', `${c.nick || '이 회원'} 님을 막았습니다. 해제는 "실시간 채팅 관리 → 채팅 금지 목록"에서 합니다.`);
            loadChat();
        } catch (err) {
            say('comments-status', '처리하지 못했습니다: ' + err.message, true);
        }
    }

    let lastOrders = null;

    // 주문을 낸 회원: 무료 체험은 키 번호로, 로그인한 채 산 주문은 회원 참조값(memberRef)으로 찾는다
    function orderMember(o) {
        const ref = o.r || (o.memberRef || '').slice(0, 12);
        const kid = String(o.k || o.keyId || '').toLowerCase();
        return members.find(m => (ref && m.ref && m.ref.slice(0, 12) === ref) || (o.m === 'trial' || o.method === 'trial') && kid && m.trial && String(m.trial.keyId).toLowerCase() === kid) || null;
    }
    const memberLine = m => el('p', { className: 'admin-line' }, ['회원: ', el('b', { text: m.nick || '(별명 없음)' }), ' · ' + m.email + (m.staff ? ' · 운영자' : '')]);

    async function loadOrders() {
        if (timer) clearTimeout(timer);
        say('admin-status', '불러오는 중…');
        try {
            const r = await call('/orders?status=' + tab);
            lastOrders = r.orders || [];
            renderOrders(lastOrders);
            say('admin-status', `${STATUS[tab] || '전체'} ${r.orders.length}건 · ${when(Date.now())} 기준`);
            if (tab === 'pending' && autoLeft > 0) {
                timer = setTimeout(() => { if (!document.hidden) { autoLeft--; loadOrders(); } }, 120000);
            }
        } catch (err) {
            say('admin-status', '목록을 불러오지 못했습니다: ' + err.message, true);
        }
    }

    function renderOrders(orders) {
        const box = $('order-list');
        box.textContent = '';
        if (!orders.length) {
            box.appendChild(el('p', { className: 'card-note', text: tab === 'pending' ? '입금을 기다리는 주문이 없습니다.' : '해당하는 주문이 없습니다.' }));
            return;
        }
        orders.forEach(o => box.appendChild(orderCard(o)));
        if (focusId) {
            const hit = document.getElementById('o-' + focusId);
            if (hit) { hit.classList.add('focus'); hit.scrollIntoView({ block: 'center' }); }
        }
    }

    function orderCard(o) {
        const detail = el('div', { className: 'admin-detail' });
        const actions = [];
        if (o.s === 'pending') {
            actions.push(el('button', { type: 'button', className: 'btn', text: '입금 확인 → 키 발급', on: { click: () => act(o, 'confirm', detail) } }));
            actions.push(el('button', { type: 'button', className: 'btn btn-secondary', text: '주문 취소', on: { click: () => act(o, 'cancel', detail) } }));
        }
        if (o.s === 'paid') {
            actions.push(el('button', { type: 'button', className: 'btn btn-secondary', text: '키 보기', on: { click: () => showDetail(o, detail) } }));
            actions.push(el('button', { type: 'button', className: 'btn btn-secondary', text: '환불 처리(키 정지)', on: { click: () => act(o, 'refund', detail) } }));
        }
        if (o.s === 'refund_requested') {
            actions.push(el('button', { type: 'button', className: 'btn', text: '송금 완료', on: { click: () => act(o, 'refund-done', detail) } }));
            setTimeout(() => showDetail(o, detail), 0);   // 돌려줄 계좌를 바로 보여 준다
        }
        if (o.s === 'cancelled') {
            actions.push(el('button', { type: 'button', className: 'btn btn-secondary', text: '늦은 입금 확인 → 키 발급', on: { click: () => act(o, 'confirm', detail) } }));
        }
        actions.push(el('button', { type: 'button', className: 'btn btn-secondary', text: '자세히', on: { click: () => showDetail(o, detail) } }));

        const late = o.s === 'pending' && o.m === 'bank' && Date.now() - (o.c || 0) > 72 * 3600 * 1000;
        return el('section', { className: 'card admin-order st-' + o.s, id: 'o-' + o.id }, [
            el('h3', { className: 'card-title' }, [
                el('span', { text: o.id }),
                el('small', { className: 'badge', text: (STATUS[o.s] || o.s) + (late ? ' · 기한 지남' : '') }),
            ]),
            el('div', { className: 'card-body' }, [
                el('p', { className: 'admin-line' }, [
                    el('b', { text: `${PLAN[o.p] || o.p} · ${o.m === 'manual' || o.m === 'trial' || o.m === 'points' ? '무료' : won(o.a)}` }),
                    ` · ${METHOD[o.m] || o.m} · ${when(o.c)}`,
                ]),
                o.n && o.m !== 'trial' && o.m !== 'points' ? el('p', { className: 'admin-line' }, ['입금자명/받는 사람: ', el('b', { text: o.n })]) : null,
                orderMember(o) ? memberLine(orderMember(o)) : null,
                o.k ? el('p', { className: 'admin-line', text: '키 번호 ' + o.k.toUpperCase() }) : null,
                el('p', { className: 'co-actions' }, actions),
                detail,
            ]),
        ]);
    }

    async function showDetail(o, box) {
        box.textContent = '불러오는 중…';
        try {
            const r = await call('/orders/' + o.id);
            const d = r.order;
            box.textContent = '';
            if (!orderMember(o) && orderMember(d)) box.appendChild(memberLine(orderMember(d)));   // 예전 주문은 목록에 참조값이 없다
            if (d.key && d.status === 'paid') box.appendChild(keyBox(d));
            if (d.key && d.status === 'paid' && d.contact && status && status.mail) {
                box.appendChild(el('p', { className: 'co-actions' }, [
                    el('button', { type: 'button', className: 'btn btn-secondary btn-mini', text: d.mailedAt ? '키 메일 다시 보내기' : '키 메일 보내기', on: { click: () => act(o, 'mail', box) } }),
                ]));
            }
            const lines = [
                ['돌려줄 계좌', d.refundAccount],
                ['정가', d.listPrice && d.listPrice !== d.amount ? `${won(d.listPrice)} (확인용 할인 ${won(d.listPrice - d.amount)})` : ''],
                ['이메일', d.contact],
                ['키 메일', d.mailedAt ? when(d.mailedAt) + ' 보냄' : ''],
                ['휴대폰 끝자리', d.phoneTail],
                ['메모', d.note],
                ['입금 기한', d.method === 'bank' ? when(d.deadline) : ''],
                ['기록', (d.log || []).map(l => `${when(l.at)} ${l.what}${l.by ? '(' + l.by + ')' : ''}`).join(' → ')],
            ].filter(x => x[1]);
            box.appendChild(el('dl', { className: 'ob-bank' }, lines.map(([k, v]) => el('div', { className: 'ob-row' }, [el('dt', { text: k }), el('dd', { text: v })]))));
        } catch (err) {
            box.textContent = '불러오지 못했습니다: ' + err.message;
        }
    }

    async function act(o, action, box) {
        const ask = {
            confirm: `${o.n || '입금자'} 님의 ${won(o.a)} 입금을 통장에서 확인했습니까?\n확인하면 바로 키가 발급되고 구매자 화면이 열립니다.`,
            cancel: `주문 ${o.id} 을 취소합니까? (입금이 없을 때만)`,
            refund: `주문 ${o.id} 을 환불 처리합니까?\n키가 정지됩니다. 돈은 구매자 계좌로 직접 돌려보내야 합니다.`,
            'refund-done': `${won(o.a)} 을 구매자 계좌로 보냈습니까?\n(키는 구매자가 요청할 때 이미 정지됐습니다)`,
            mail: `주문 ${o.id} 의 키를 구매자가 적은 이메일로 보냅니까?`,
        }[action];
        if (!window.confirm(ask)) return;
        say('admin-status', '처리하는 중…');
        try {
            const r = await call(`/orders/${o.id}/${action}`, { method: 'POST' });
            say('admin-status', action === 'confirm' ? `${o.id} 키를 발급했습니다. 구매자 화면이 곧 열립니다.` : action === 'mail' ? `${o.id} 키를 메일로 보냈습니다.` : `${o.id} 처리했습니다.`);
            if (action === 'confirm' && r.order.key) {
                box.textContent = '';
                box.appendChild(keyBox(r.order));
            }
            status = await call('/status');
            renderSetup();
            setTimeout(loadOrders, action === 'confirm' ? 4000 : 300);
        } catch (err) {
            say('admin-status', '실패: ' + err.message, true);
        }
    }

    /* ───── 입금 알림 연결 ───── */

    function ago(ms) {
        if (!ms) return '없음';
        const m = Math.floor((Date.now() - ms) / 60000);
        if (m < 1) return '방금';
        if (m < 60) return m + '분 전';
        const h = Math.floor(m / 60);
        return h < 48 ? h + '시간 전' : Math.floor(h / 24) + '일 전';
    }

    function renderHook() {
        const h = status.hooks || {};
        const st = h.state || {};
        $('hook-state').textContent = !st.lastAt
            ? '아직 휴대폰에서 신호가 온 적이 없습니다. 아래 순서대로 한 번 설정하면 됩니다.'
            : (h.alive ? '✔ 연결됨' : '✘ 끊김 (13시간 넘게 신호 없음)')
              + ` · 마지막 신호 ${ago(st.lastAt)} · 마지막 핑 ${ago(st.pingAt)} · 마지막 자동 확인 ${ago(st.matchAt)}`;
        $('hook-state').className = 'license-status' + (st.lastAt && !h.alive ? ' error' : '');
        $('hook-url').textContent = h.url || '';
    }

    async function hookSecret(reveal, btn) {
        try {
            const r = await call('/hook-secret', { method: 'POST' });
            if (reveal) {
                $('hook-secret').textContent = r.secret;
                $('hook-secret-row').hidden = false;
            } else {
                await copy(r.secret, btn);
            }
        } catch (err) {
            say('admin-status', '열쇠를 가져오지 못했습니다: ' + err.message, true);
        }
    }

    /* ───── 직접 발급 · 정지 ───── */

    async function issue(e) {
        e.preventDefault();
        const plan = $('issue-plan').value;
        const body = { plan, name: $('issue-name').value.trim(), note: $('issue-note').value.trim() };
        if (plan === 'custom') body.days = Number($('issue-days').value);
        const box = $('issue-result');
        box.hidden = false;
        box.textContent = '발급하는 중…';
        try {
            const r = await call('/issue', { method: 'POST', body });
            box.textContent = '';
            box.appendChild(keyBox(r.order));
            status = await call('/status');
            renderSetup();
            if (tab === 'paid' || tab === 'all') loadOrders();
        } catch (err) {
            box.textContent = '실패: ' + err.message;
        }
    }

    async function revoke(undo) {
        const v = $('revoke-key').value.trim();
        if (!v) return;
        if (!undo && !window.confirm('이 키를 정지합니까?')) return;
        try {
            const r = await call(undo ? '/unrevoke' : '/revoke', { method: 'POST', body: { key: v } });
            say('admin-status', undo ? `키 ${r.unrevoked.toUpperCase()} 정지를 풀었습니다.` : `키 ${r.revoked.toUpperCase()} 를 정지했습니다 (정지 목록 ${r.count}개).`);
            $('revoke-key').value = '';
        } catch (err) {
            say('admin-status', '실패: ' + err.message, true);
        }
    }

    function init() {
        if (!api) {
            say('login-status', 'js/premium-config.js 의 apiBase 가 비어 있습니다.', true);
            return;
        }
        $('login-form').addEventListener('submit', e => {
            e.preventDefault();
            const t = $('admin-token').value.trim();
            if (t) login(t);
        });
        $('admin-logout').addEventListener('click', logout);
        $('admin-reload').addEventListener('click', () => { loadOrders(); loadMembers(); loadTaps(); loadHexViews(); loadInflow(); });
        $('inflow-reload').addEventListener('click', loadInflow);
        $('inflow-range').addEventListener('change', () => { if (inflowDays) renderInflow(inflowDays); });
        $('taps-reload').addEventListener('click', loadTaps);
        $('hexviews-reload').addEventListener('click', loadHexViews);
        $('members-reload').addEventListener('click', loadMembers);
        $('chat-reload').addEventListener('click', loadChat);
        $('hexn-form').addEventListener('submit', e => { e.preventDefault(); const t = $('hexn-text').value.trim(); if (t) saveHexNotice(t); });
        $('hexn-clear').addEventListener('click', () => { if (window.confirm('로땅 띠 공지를 내립니까?')) saveHexNotice(''); });
        $('comments-reload').addEventListener('click', loadComments);
        $('members-q').addEventListener('input', renderMembers);
        $('backup-download').addEventListener('click', backupDownload);
        $('backup-pick').addEventListener('click', () => $('backup-file').click());
        $('backup-file').addEventListener('change', backupRestore);
        document.querySelectorAll('.admin-tabs [data-status]').forEach(b => b.addEventListener('click', () => {
            tab = b.dataset.status;
            document.querySelectorAll('.admin-tabs [data-status]').forEach(x => x.setAttribute('aria-selected', String(x === b)));
            loadOrders();
        }));
        $('issue-plan').addEventListener('change', () => { $('issue-days-wrap').hidden = $('issue-plan').value !== 'custom'; });
        $('issue-form').addEventListener('submit', issue);
        $('revoke-form').addEventListener('submit', e => { e.preventDefault(); revoke(false); });
        $('unrevoke-btn').addEventListener('click', () => revoke(true));
        $('copy-pubkey').addEventListener('click', e => status && status.publicJwk && copy(JSON.stringify(status.publicJwk), e.currentTarget));
        $('hook-copy-url').addEventListener('click', e => copy($('hook-url').textContent, e.currentTarget));
        $('hook-copy-secret').addEventListener('click', e => hookSecret(false, e.currentTarget));
        $('hook-show-secret').addEventListener('click', () => hookSecret(true));
        $('setup-key-btn').addEventListener('click', async e => {
            const btn = e.currentTarget;
            btn.disabled = true;
            try {
                await call('/setup-key', { method: 'POST' });
                status = await call('/status');
                renderSetup();
                say('admin-status', '서명 키를 만들었습니다. 이제 키를 발급할 수 있습니다.');
            } catch (err) {
                say('admin-status', '서명 키를 만들지 못했습니다: ' + err.message, true);
                status = await call('/status').catch(() => status);
                if (status) renderSetup();
            } finally {
                btn.disabled = false;
            }
        });
        $('key-backup-btn').addEventListener('click', async e => {
            if (!window.confirm('서명 키 백업을 복사합니다. 이 값이 새면 누구나 이용권 키를 만들 수 있습니다. 비밀번호 관리자나 GitHub Secret 에만 붙여 넣으세요.')) return;
            const btn = e.currentTarget;
            try {
                const r = await call('/key-backup', { method: 'POST' });
                const text = JSON.stringify(r.privateJwk);
                $('key-backup-text').value = text;
                $('key-backup-box').hidden = false;
                await copy(text, btn);
                $('key-backup-text').select();
            } catch (err) {
                say('admin-status', '백업을 가져오지 못했습니다: ' + err.message, true);
            }
        });
        $('key-backup-hide').addEventListener('click', () => {
            $('key-backup-text').value = '';
            $('key-backup-box').hidden = true;
        });
        document.addEventListener('visibilitychange', () => { if (!document.hidden && token && tab === 'pending') loadOrders(); });

        $('admin-remember').checked = store.remembered(TOKEN_STORE);
        const saved = store.get(TOKEN_STORE);
        if (saved) login(saved);
    }

    init();
}());
