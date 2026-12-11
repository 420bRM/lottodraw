/* 실시간 채팅 (오른쪽 아래 말풍선). js/account.js 가 서버에서 채팅이 켜져 있을 때만 불러온다.
 *
 * - PC(넓은 화면 + 마우스)는 펼친 채로 시작한다(2026-10-14). 닫으면 그 기기에서는 다음에도 닫힌 채로(다시 열면 다시 펼침).
 *   휴대폰 · 태블릿은 접어 둔 채로 시작하고(화면을 가리지 않게), 이 탭에서 열어 두었으면 다음 페이지에서도 열어 둔다.
 *   단추에는 지금 들어와 있는 사람 수.
 * - 열면 WebSocket 으로 붙고 최근 메시지 50개를 받는다. 메시지는 7일 남고(2026-12-11, 그 전 24시간), 맨 위 '이전 대화 더 보기'로 50개씩 더 받는다. 닫으면 연결도 끊는다.
 * - 읽기는 누구나, 쓰기는 로그인하고 별명을 정한 회원만. 링크·연락처·홍보 문구는 서버가 막는다.
 * - 글은 전부 textContent 로만 그린다(HTML 로 해석하지 않는다).
 */
(function () {
    'use strict';

    const A = window.LottoAccount;
    if (!A || document.getElementById('chat-fab')) return;

    const OPEN_STORE = 'lottodraw.chat.open';   // 이 탭에서 열어 두었는지 (휴대폰 · 태블릿)
    const PC_STORE = 'lottodraw.chat.pc';       // PC 에서 닫았는지('0') · 열었는지('1') — 기기에 남긴다
    const isPc = () => safe(() => matchMedia('(min-width: 900px) and (hover: hover) and (pointer: fine)').matches, false);
    // 휴대폰 지도(store-map · lottohex, 2026-11-13 사장님): 오른쪽 아래 창 대신 지도 아래쪽에 반투명으로 붙인다(css/store-map.css html.chat-docked).
    // 자리(--chat-dock)는 js/store-map.js 가 아래 도구 · 아래 판 높이로 정한다. 처음엔 펼친 채, 닫으면 그 기기에서는 다음에도 닫힌 채
    const DOCK_STORE = 'lottodraw.chat.dock';
    const isDock = () => !!document.getElementById('sm') && safe(() => matchMedia('(max-width: 899px)').matches, false);
    const VID_STORE = 'lottodraw.chat.vid';
    const api = () => String((window.PREMIUM_CONFIG && window.PREMIUM_CONFIG.apiBase) || 'https://api.lottodraw.kr').replace(/\/+$/, '');
    const wsUrl = () => api().replace(/^http/, 'ws') + '/api/chat?v=' + browserId();
    const tr = (key, ko, vars) => {
        let s = window.I18N ? window.I18N.t(key, ko) : ko;
        if (vars) s = String(s).replace(/\{(\w+)\}/g, (m, k) => (vars[k] !== undefined ? vars[k] : m));
        return s;
    };
    const safe = (fn, d) => { try { return fn(); } catch (e) { return d; } };

    // 같은 브라우저의 여러 탭을 접속 수에서 한 명으로 세게 하는 무작위 번호. 서버는 연결 동안만 들고 있다
    // (저장소가 막힌 브라우저는 탭마다 새 번호 — 예전처럼 탭마다 한 명)
    function browserId() {
        let v = safe(() => localStorage.getItem(VID_STORE), '') || '';
        if (!/^[A-Za-z0-9_-]{16,40}$/.test(v)) {
            v = safe(() => Array.from(crypto.getRandomValues(new Uint8Array(12)), b => b.toString(16).padStart(2, '0')).join(''), '')
                || (Date.now().toString(36) + Math.random().toString(36).slice(2)).slice(0, 24).padEnd(16, '0');
            safe(() => localStorage.setItem(VID_STORE, v));
        }
        return v;
    }

    function el(tag, props, kids) {
        const n = document.createElement(tag);
        Object.keys(props || {}).forEach(k => {
            if (k === 'text') n.textContent = props[k];
            else if (k === 'className') n.className = props[k];
            else if (k === 'on') Object.keys(props.on).forEach(ev => n.addEventListener(ev, props.on[ev]));
            else n.setAttribute(k, props[k]);
        });
        (kids || []).forEach(c => c && n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c));
        return n;
    }

    const ERR = {
        need_login: () => tr('chat.e.login', '로그인하면 쓸 수 있습니다.'),
        need_nick: () => tr('chat.e.nick', '별명을 정하면 쓸 수 있습니다.'),
        banned: () => tr('chat.e.banned', '운영 원칙 위반으로 채팅이 막혀 있습니다.'),
        slow: () => tr('chat.e.slow', '조금 천천히 써 주세요.'),   // 서버 GAP_MS 가 0 이면 오지 않는다(2026-12-11)
        empty: () => tr('chat.e.empty', '내용을 적어 주세요.'),
        too_long: () => tr('chat.e.long', '200자까지 쓸 수 있습니다.'),
        link: () => tr('chat.e.link', '링크·사이트 주소는 올릴 수 없습니다.'),
        contact: () => tr('chat.e.contact', '연락처·메신저 아이디는 올릴 수 없습니다.'),
        promo: () => tr('chat.e.promo', '홍보성 문구는 올릴 수 없습니다.'),
    };

    /* ───── 그리기 ───── */

    const count = el('span', { className: 'chat-count', hidden: '' });
    const fabOnline = el('span', { className: 'chat-fab-online' });   // 휴대폰 지도(접힌 긴 줄)에서만 보인다 — "N명 접속"
    const fab = el('button', { type: 'button', id: 'chat-fab', className: 'chat-fab', 'aria-expanded': 'false', 'aria-controls': 'chat-panel',
        title: tr('chat.title', '실시간 채팅'), on: { click: () => toggle() } }, [
        el('span', { className: 'chat-fab-ico', 'aria-hidden': 'true', text: '💬' }),
        el('span', { className: 'chat-fab-label', text: tr('chat.fab', '채팅') }),
        count,
        el('span', { className: 'chat-fab-title', text: tr('chat.title', '실시간 채팅') }),   // 휴대폰 지도: 접으면 같은 자리에 길게(2026-11-13 사장님)
        fabOnline,
        el('span', { className: 'chat-fab-up', 'aria-hidden': 'true', text: '▴' }),
    ]);
    const online = el('span', { className: 'chat-online' });
    const list = el('ol', { className: 'chat-list', 'aria-live': 'polite' });
    const status = el('p', { className: 'chat-status', role: 'status' });
    const input = el('input', { type: 'text', className: 'chat-input', maxlength: '200', autocomplete: 'off', placeholder: tr('chat.ph', '메시지 입력 (200자)'),
        'aria-label': tr('chat.ph', '메시지 입력 (200자)') });
    // 보내기는 화살표 단추(2026-11-13 사장님) — 글자는 화면 읽기 프로그램용으로만
    const sendBtn = el('button', { type: 'submit', className: 'btn chat-send', 'aria-label': tr('chat.send', '보내기'), title: tr('chat.send', '보내기') });
    sendBtn.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false"><path d="M12 19V5M5.5 11.5 12 5l6.5 6.5" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    const form = el('form', { className: 'chat-form', on: { submit: e => { e.preventDefault(); send(); } } }, [input, sendBtn]);
    const gate = el('div', { className: 'chat-gate' });
    const panel = el('section', { id: 'chat-panel', className: 'chat-panel', hidden: '', 'aria-label': tr('chat.title', '실시간 채팅') }, [
        el('header', { className: 'chat-head' }, [
            el('div', {}, [el('b', { text: tr('chat.title', '실시간 채팅') }), ' ', online]),
            el('button', { type: 'button', className: 'chat-x', 'aria-label': tr('acct.close', '닫기'), text: '×', on: { click: () => toggle(false) } }),
        ]),
        el('p', { className: 'chat-rule', text: tr('chat.rule', '메시지는 7일 뒤 사라집니다 · 링크·연락처·홍보 금지') }),
        list,
        status,
        gate,
        form,
    ]);
    document.body.appendChild(fab);
    document.body.appendChild(panel);

    // 오늘이 아니면 날짜도(지난 대화 · 비회원은 12시간 지난 대화를 본다)
    const fmt = ms => {
        const d = new Date(ms), hm = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
        return d.toDateString() === new Date().toDateString() ? hm : (d.getMonth() + 1) + '/' + d.getDate() + ' ' + hm;
    };

    function myNick() {
        const me = A.me && A.me();
        return me && me.user ? me.user.nick : null;
    }

    // 비회원(2026-11-23 사장님 — 로그인 유도): 서버가 12시간이 안 된 메시지의 내용을 빼고 보낸다(masked) — 내용 자리에 안내, 누르면 로그인
    const textOf = m => (m.masked
        ? el('button', { type: 'button', className: 'chat-text is-masked', text: tr('chat.masked', '비회원은 12시간 후 확인 가능합니다'),
            title: tr('chat.guestGo', '로그인하고 실시간으로 보기'), on: { click: () => A.openLogin(tr('chat.loginReason', '채팅은 로그인한 회원이 쓸 수 있습니다.')) } })
        : el('span', { className: 'chat-text', text: m.text }));
    function msgEl(m) {
        if (m.sys) {   // 알림(2026-11-10 — LottoHex 점령 소식): 별명 없이 다른 색 한 줄
            return el('li', { className: 'chat-msg is-sys is-sys-' + m.sys, 'data-id': m.id }, [
                textOf(m),
                el('time', { className: 'chat-time', text: fmt(m.at) }),
            ]);
        }
        const mine = m.nick && m.nick === myNick();
        return el('li', { className: 'chat-msg' + (mine ? ' is-mine' : ''), 'data-id': m.id }, [
            el('span', { className: 'chat-nick' + (m.staff ? ' is-staff' : ''), text: m.nick }),
            m.staff ? el('span', { className: 'chat-staff', text: tr('chat.staff', '운영자') }) : null,
            textOf(m),
            el('time', { className: 'chat-time', text: fmt(m.at) }),
        ]);
    }
    const LIST_MAX = 1000;   // 더 보기로 받은 것까지 화면에 두는 수
    function addMsg(m) {
        if (list.querySelector('[data-id="' + CSS.escape(m.id) + '"]')) return;
        list.appendChild(msgEl(m));
        while (list.children.length > LIST_MAX) list.removeChild(list.firstChild);
        list.scrollTop = list.scrollHeight;
    }
    // '이전 대화 더 보기'(2026-12-11): 맨 위 단추 → 서버가 그 앞 50개(7일 안)를 보낸다. 보던 자리는 그대로
    function moreEl() {
        return el('li', { className: 'chat-more' }, [el('button', { type: 'button', text: tr('chat.more', '이전 대화 더 보기'), on: { click: e => {
            const first = list.querySelector('.chat-msg[data-id]');
            if (!first || !ws || ws.readyState !== 1) return;
            e.currentTarget.disabled = true;
            ws.send(JSON.stringify({ t: 'more', before: first.getAttribute('data-id') }));
        } } })]);
    }
    function addOlder(m) {
        const old = list.querySelector('.chat-more');
        if (old) old.remove();
        const h = list.scrollHeight, top = list.scrollTop;
        const frag = document.createDocumentFragment();
        (m.history || []).forEach(x => { if (!list.querySelector('[data-id="' + CSS.escape(x.id) + '"]')) frag.appendChild(msgEl(x)); });
        if (m.more) frag.insertBefore(moreEl(), frag.firstChild);
        list.insertBefore(frag, list.firstChild);
        list.scrollTop = list.scrollHeight - h + top;
    }

    function setOnline(n) {
        online.textContent = n > 0 ? tr('chat.online', '{n}명 접속', { n }) : '';
        fabOnline.textContent = online.textContent;
        count.textContent = String(n);
        count.hidden = !(n > 1);
    }

    // 쓰기 자격: 로그인 → 별명 → 입력칸
    function renderGate() {
        gate.textContent = '';
        const me = A.me && A.me();
        let can = false;
        if (!me) {
            gate.appendChild(el('button', { type: 'button', className: 'btn btn-secondary', text: tr('chat.loginToTalk', '로그인하고 채팅하기'),
                on: { click: () => A.openLogin(tr('chat.loginReason', '채팅은 로그인한 회원이 쓸 수 있습니다.')) } }));
        } else if (!myNick()) {
            gate.appendChild(el('button', { type: 'button', className: 'btn btn-secondary', text: tr('chat.nickToTalk', '별명 정하고 채팅하기'),
                on: { click: () => A.openNick && A.openNick(false) } }));
        } else if (banned) {
            gate.appendChild(el('p', { className: 'chat-status', text: ERR.banned() }));
        } else {
            can = true;
        }
        gate.hidden = can;
        form.hidden = !can;
    }

    /* ───── 연결 ───── */

    let ws = null;
    let isOpen = false;
    let retry = 0;
    let banned = false;

    function connect() {
        if (ws || !isOpen) return;
        status.textContent = tr('chat.connecting', '연결하는 중…');
        try { ws = new WebSocket(wsUrl()); } catch (e) { ws = null; status.textContent = tr('chat.fail', '채팅에 연결하지 못했습니다.'); return; }
        ws.onopen = () => {
            retry = 0;
            status.textContent = '';
            const s = A.session && A.session();
            authWait = !!s;
            if (s) ws.send(JSON.stringify({ t: 'auth', session: s }));
        };
        ws.onmessage = e => {
            let m;
            try { m = JSON.parse(e.data); } catch (x) { return; }
            if (m.t === 'hello') {
                setOnline(m.online || 0);
                // 로그인한 브라우저는 들어올 때 받는 비회원 목록을 그리지 않고 로그인 확인 뒤 오는 실시간 목록을 기다린다(깜빡임 없이). 확인이 실패하면 그때 그린다
                if (m.delay && authWait) { heldHello = m; return; }
                renderHello(m);
            } else if (m.t === 'msg') {
                const empty = list.querySelector('.chat-empty');
                if (empty) empty.remove();
                addMsg(m.m);
            } else if (m.t === 'more') {
                addOlder(m);
            } else if (m.t === 'del') {
                const li = list.querySelector('[data-id="' + CSS.escape(m.id) + '"]');
                if (li) li.remove();
            } else if (m.t === 'count') {
                setOnline(m.online || 0);
            } else if (m.t === 'auth') {
                authWait = false;
                if (!m.ok && heldHello) renderHello(heldHello);
                heldHello = null;
                banned = !!m.banned;
                renderGate();
            } else if (m.t === 'err') {
                status.textContent = (ERR[m.code] || (() => tr('chat.fail2', '보내지 못했습니다.')))();
                if (m.code === 'banned') { banned = true; renderGate(); }
            }
        };
        ws.onclose = () => {
            ws = null;
            guestMode(0);
            if (!isOpen) return;
            retry = Math.min(retry + 1, 6);
            status.textContent = tr('chat.reconnect', '연결이 끊겼습니다. 다시 붙는 중…');
            setTimeout(connect, 1000 * Math.pow(2, retry - 1));
        };
    }

    // 비회원: 5분마다 목록을 다시 받아 12시간이 지난 메시지의 내용을 채운다(서버는 1분에 한 번까지). 회원이 되면(delay 0) 멈춘다
    let guestTimer = null, authWait = false, heldHello = null;
    function renderHello(m) {
        list.textContent = '';
        (m.history || []).forEach(addMsg);
        if (m.more) list.insertBefore(moreEl(), list.firstChild);
        if (!(m.history || []).length) list.appendChild(el('li', { className: 'chat-empty', text: tr('chat.empty', '아직 조용합니다. 첫 마디를 남겨 보세요.') }));
        guestMode(m.delay || 0);
    }
    function guestMode(h) {
        if (h && !guestTimer) guestTimer = setInterval(() => { if (ws && ws.readyState === 1) ws.send(JSON.stringify({ t: 'hist' })); }, 5 * 60 * 1000);
        if (!h && guestTimer) { clearInterval(guestTimer); guestTimer = null; }
    }

    function send() {
        const text = input.value.trim();
        if (!text || !ws || ws.readyState !== 1) return;
        status.textContent = '';
        ws.send(JSON.stringify({ t: 'say', text }));
        input.value = '';
        input.focus();
    }

    // auto: 페이지를 열 때 저절로 펼친 것 — 사람이 고른 것이 아니라 기억하지 않고, 입력칸으로 초점도 옮기지 않는다
    function toggle(force, auto) {
        isOpen = force === undefined ? panel.hidden : !!force;
        panel.hidden = !isOpen;
        fab.hidden = isOpen;
        fab.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
        if (!auto) {
            safe(() => sessionStorage.setItem(OPEN_STORE, isOpen ? '1' : ''));
            if (isPc()) safe(() => localStorage.setItem(PC_STORE, isOpen ? '1' : '0'));
            if (isDock()) safe(() => localStorage.setItem(DOCK_STORE, isOpen ? '1' : '0'));
        }
        if (isOpen) {
            renderGate();
            connect();
            if (!auto && !form.hidden) input.focus();
        } else if (ws) {
            const w = ws; ws = null; w.onclose = null; w.close();
        }
    }

    // 휴대폰 키보드(2026-11-28 사장님 — "채팅창이 키보드에 가려 글자를 쳐야 보인다"): 입력칸에 있는 동안 창을 키보드 바로 위로 올린다.
    // 키보드가 덮는 높이 = 화면(레이아웃) 높이 − 보이는 화면(visualViewport)의 아래 끝. 요즘 iOS · 안드로이드 모두 키보드는 보이는 화면만 줄이고
    // 바닥에 붙은 창(position: fixed)은 그대로 두어 키보드 밑에 깔린다. 올리는 만큼은 --chat-kb(css/site.css html.chat-kb)
    const vv = window.visualViewport;
    let kbLift = 0;
    function kbFit() {
        const html = document.documentElement;
        const on = !!vv && !panel.hidden && document.activeElement === input && (vv.scale || 1) < 1.05;   // 손가락으로 키운 화면은 키보드가 아니다
        const cover = on ? Math.max(0, window.innerHeight - vv.height - vv.offsetTop) : 0;
        let lift = 0;
        if (cover > 60) {   // 주소창이 줄고 느는 만큼은 키보드가 아니다
            lift = Math.max(0, Math.round(cover + 8 - (parseFloat(getComputedStyle(panel).bottom) || 0)));
            html.style.setProperty('--chat-vh', Math.round(vv.height) + 'px');
        }
        html.style.setProperty('--chat-kb', lift + 'px');
        html.classList.toggle('chat-kb', lift > 0);
        if (lift !== kbLift) { kbLift = lift; list.scrollTop = list.scrollHeight; }   // 올라가도 마지막 말이 보이게
    }
    if (vv) { vv.addEventListener('resize', kbFit); vv.addEventListener('scroll', kbFit); }
    input.addEventListener('focus', () => { kbFit(); setTimeout(kbFit, 350); });   // 키보드는 조금 늦게 다 올라온다
    input.addEventListener('blur', () => setTimeout(kbFit, 0));
    // 보내기 단추를 눌러도 입력칸에서 초점이 빠지지 않게 — 키보드가 내려가며 창이 내려앉아 단추가 손끝에서 비켜 가지 않고, 이어 쓸 수 있다
    sendBtn.addEventListener('mousedown', e => e.preventDefault());

    // 별명을 정하거나 바꾸면 서버에 다시 알린다
    window.addEventListener('lottodraw:account', () => {
        renderGate();
        const s = A.session && A.session();
        if (ws && ws.readyState === 1 && s) ws.send(JSON.stringify({ t: 'auth', session: s }));
    });

    // 접힌 단추의 접속 수 (한 번만)
    fetch(api() + '/api/chat/info').then(r => r.json()).then(d => setOnline(d.online || 0)).catch(() => {});
    const docked = () => document.documentElement.classList.toggle('chat-docked', isDock());
    docked();
    window.addEventListener('resize', docked);
    const startOpen = isDock() ? safe(() => localStorage.getItem(DOCK_STORE), '') !== '0'
        : isPc() ? safe(() => localStorage.getItem(PC_STORE), '') !== '0' : safe(() => sessionStorage.getItem(OPEN_STORE), '') === '1';
    if (startOpen) toggle(true, true);
})();
