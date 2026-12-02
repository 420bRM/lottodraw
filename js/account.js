/* 로그인(구글) · 가입 무료 체험 · 좋아요(♥ 하트 / $ 대박 기원).
 *
 * 모든 공개 페이지가 읽는 js/i18n.js 가 이 파일을 붙인다 — 페이지 1,300여 개의 HTML 을 고치지 않으려고.
 * 서버(/api/config)가 로그인을 켜 두지 않았으면 아무것도 그리지 않는다.
 *
 *   머리글   "로그인" 단추 → 구글 로그인 창. 체험 이야기는 머리글에 쓰지 않는다("3일만 무료"로 읽힌다) — 로그인 창 안에서만. 로그인하면 "내 계정" 메뉴(체험 기간, 로그아웃, 탈퇴)
 *   카드     오른쪽 아래 "+" → ♥(좋아요)·$(대박 기원) 중 고르기. 수는 아이콘+숫자로 누구나 보고, 누르려면 로그인.
 *            카드가 없는 페이지는 본문 끝에 하나(약관·개인정보·문의·소개 페이지는 빼고).
 *   별명     처음 가입하면 정하라고 묻고(건너뛸 수 있음), "내 계정"에서 바꾼다. 머리글 단추에 보인다.
 *   체험 키  서버가 가입 체험을 켰을 때(SIGNUP_TRIAL_DAYS — 2026-10-11부터 끔) 처음 가입하면 무료 체험 키를 준다.
 *            이미 받은 키는 기간까지 쓴다 — 이 브라우저에 더 긴 이용권이 없으면 그 키를 넣는다.
 */
(function () {
    'use strict';

    const SESSION_STORE = 'lottodraw.account';          // { session, email }
    const ME_STORE = 'lottodraw.account.me';            // sessionStorage { at, user, reactions }
    const CONFIG_STORE = 'lottodraw.account.config';    // sessionStorage { at, login }
    const NOTE_STORE = 'lottodraw.account.note';        // sessionStorage: 새로 고친 뒤 띄울 안내
    const KEY_STORE = 'lottodraw.premium.key';          // js/license.js 와 같은 자리
    const AUTO_NICK_STORE = 'lottodraw.account.autoNick'; // 자동 별명을 알린 별명(한 번만 알린다)
    const NICK_ASK_STORE = 'lottodraw.account.nickAsk';   // 별명을 정하라고 물은 때의 자동 별명 날짜(nickDue) — 한 번만 묻는다
    const CACHE_MS = 10 * 60 * 1000;
    const NO_BAR = ['privacy', 'terms', 'contact', 'about', 'admin', 'ranking', 'mypage'];

    const script = document.currentScript;
    const root = script && script.src ? new URL('..', script.src).href : '/';
    const api = () => String((window.PREMIUM_CONFIG && window.PREMIUM_CONFIG.apiBase) || 'https://api.lottodraw.kr').replace(/\/+$/, '');

    const tr = (key, ko, vars) => {
        let s = window.I18N ? window.I18N.t(key, ko) : ko;
        if (vars) s = String(s).replace(/\{(\w+)\}/g, (m, k) => (vars[k] !== undefined ? vars[k] : m));
        return s;
    };
    const lang = () => (window.I18N && window.I18N.lang) || 'ko';

    const safe = (fn, fallback) => { try { return fn(); } catch (e) { return fallback; } };
    const local = {
        get: k => safe(() => JSON.parse(localStorage.getItem(k) || 'null'), null),
        set: (k, v) => safe(() => localStorage.setItem(k, JSON.stringify(v))),
        del: k => safe(() => localStorage.removeItem(k)),
    };
    const temp = {
        get: k => safe(() => JSON.parse(sessionStorage.getItem(k) || 'null'), null),
        set: (k, v) => safe(() => sessionStorage.setItem(k, JSON.stringify(v))),
        del: k => safe(() => sessionStorage.removeItem(k)),
    };

    /* 광고 유입(utm) 집계(2026-11-11 사장님 — 관리자 페이지 "광고 유입").
     * 주소에 utm_source(구글 광고면 gclid 만 있어도)가 붙어 들어오면 매체 · 종류 · 캠페인 이름만 이 브라우저에 30일 기억하고,
     * 같은 캠페인은 하루 한 번 "들어옴"을 센다(/api/arrive — 이름 셋 말고는 보내지 않는다). 가입할 때 기억한 캠페인을 같이 보내
     * 서버가 그 캠페인의 가입 · LottoHex 참여 · 첫 위치 인증을 센다. 주소의 utm 값은 지워 둔다(그 주소를 복사해 퍼뜨려도 광고로 세지 않게) */
    const AD_STORE = 'lottodraw.inflow';        // { s, m, c, at }
    const AD_SEEN = 'lottodraw.inflow.seen';    // { day, k: ['l|매체|종류|캠페인', …] } — 오늘 센 캠페인 · 종류(adSend)
    const AD_DAYS = 30;
    const AD_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'gclid', 'gbraid', 'wbraid'];
    const adName = v => { v = String(v || '').trim().toLowerCase().replace(/\s+/g, '_').slice(0, 40); return /^[a-z0-9][a-z0-9_.-]*$/.test(v) ? v : ''; };
    // 앱 안 브라우저(2026-11-18 사장님 — 광고로 400명이 들어왔는데 가입 0): 구글은 앱 안에 든 브라우저(웹뷰)에서 구글 로그인을 막는다(403 disallowed_useragent, 2021-09~).
    // 카톡 · 네이버 · 다음 · 디시 · 인스타 · 페이스북 · 라인 · 밴드 · 에브리타임 앱 등. 안드로이드 웹뷰는 '; wv)', 아이폰은 Safari 표시가 없는 것으로 가른다(크롬 · 파이어폭스 · 엣지 앱은 제외)
    const UA = (navigator && navigator.userAgent) || '';
    const IS_ANDROID = /Android/i.test(UA), IS_KAKAO = /KAKAOTALK/i.test(UA);
    const IN_APP = /KAKAOTALK|NAVER\(inapp|DaumApps|FBAN|FBAV|FB_IAB|Instagram|Line\/|BAND\/|everytimeApp|dcinside|; wv\)/i.test(UA)
        || (/iPhone|iPad|iPod/.test(UA) && !/Safari\//.test(UA) && !/CriOS|FxiOS|EdgiOS/.test(UA));
    // 광고 유입 한 칸 보내기. e: l 들어옴 · w 앱 안 브라우저로 들어옴 · x 앱에서 브라우저로 옮겨 옴 · u 지도 써 봄 · o 로그인 창 열어 봄(가입 · 참여 · 인증은 서버가 센다).
    // 같은 브라우저 · 캠페인 · 종류는 하루 한 번
    const kstToday = () => new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
    function adSend(ad, e) {
        const day = kstToday(), key = e + '|' + [ad.s, ad.m, ad.c].join('|');
        const seen = local.get(AD_SEEN);
        const list = seen && seen.day === day && Array.isArray(seen.k) ? seen.k : [];
        if (list.indexOf(key) !== -1) return;
        local.set(AD_SEEN, { day: day, k: list.concat(key).slice(-40) });
        safe(() => navigator.sendBeacon && navigator.sendBeacon(api() + '/api/arrive', JSON.stringify({ s: ad.s, m: ad.m, c: ad.c, e: e })));
    }
    const adNow = () => {   // 30일 안에 광고 링크로 들어온 캠페인
        const ad = local.get(AD_STORE);
        return ad && ad.s && Date.now() - (ad.at || 0) < AD_DAYS * 86400000 ? ad : null;
    };
    const adEvent = e => { const ad = adNow(); if (ad && /^[uo]$/.test(e)) adSend(ad, e); };
    (function adArrive() {
        const q = safe(() => new URL(location.href), null);
        if (!q || !AD_KEYS.some(k => q.searchParams.has(k))) return;
        const p = q.searchParams;
        let s = adName(p.get('utm_source'));
        const m = adName(p.get('utm_medium')), c = adName(p.get('utm_campaign'));
        if (!s && (p.has('gclid') || p.has('gbraid') || p.has('wbraid'))) s = 'google';
        if (s) {
            const ad = { s: s, m: m || (s === 'google' && !p.get('utm_source') ? 'cpc' : '-'), c: c || '-', at: Date.now() };
            local.set(AD_STORE, ad);
            if (p.get('utm_content') === 'outside') adSend(ad, 'x');   // 앱 안 브라우저에서 "브라우저로 열기"로 넘어온 것 — 들어옴은 이미 셌다
            else { adSend(ad, 'l'); if (IN_APP) adSend(ad, 'w'); }
        }
        AD_KEYS.forEach(k => p.delete(k));
        safe(() => history.replaceState(history.state, '', q.pathname + (p.toString() ? '?' + p.toString() : '') + q.hash));
    })();
    // 앱 안 브라우저에서 "브라우저로 열기"할 주소 — 광고로 들어왔으면 캠페인 이름을 붙여 새 브라우저에서도 이어 센다
    function outsideUrl() {
        const u = new URL(location.href), ad = adNow();
        if (ad) { u.searchParams.set('utm_source', ad.s); u.searchParams.set('utm_medium', ad.m); u.searchParams.set('utm_campaign', ad.c); u.searchParams.set('utm_content', 'outside'); }
        return u.toString();
    }
    function outsideHref() {
        const url = outsideUrl();
        if (IS_KAKAO) return 'kakaotalk://web/openExternal?url=' + encodeURIComponent(url);   // 카톡: 기본 브라우저로
        if (IS_ANDROID) return 'intent://' + url.replace(/^https?:\/\//, '') + '#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=' + encodeURIComponent(url) + ';end';   // 크롬으로
        return null;   // 아이폰 앱은 Safari 로 바로 여는 길이 없다 — 메뉴 안내 + 주소 복사
    }
    // 가입할 때 같이 보낼 캠페인(30일 안에 들어온 것만)
    const adForSignup = () => {
        const ad = local.get(AD_STORE);
        if (!ad || !ad.s || !(Date.now() - (ad.at || 0) < AD_DAYS * 86400000)) return undefined;
        return { s: ad.s, m: ad.m, c: ad.c };
    };

    function el(tag, props, kids) {
        const n = document.createElement(tag);
        Object.keys(props || {}).forEach(k => {
            if (k === 'text') n.textContent = props[k];
            else if (k === 'on') Object.keys(props.on).forEach(ev => n.addEventListener(ev, props.on[ev]));
            else if (k === 'className') n.className = props[k];
            else n.setAttribute(k, props[k]);
        });
        (kids || []).forEach(c => c && n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c));
        return n;
    }

    async function request(path, opts) {
        const o = Object.assign({ headers: {} }, opts || {});
        const s = local.get(SESSION_STORE);
        if (o.auth && s && s.session) o.headers.Authorization = 'Bearer ' + s.session;
        if (o.body !== undefined) { o.headers['Content-Type'] = 'application/json'; o.body = JSON.stringify(o.body); }
        o.method = o.method || 'GET';
        delete o.auth;
        const res = await fetch(api() + path, o);
        const data = await res.json().catch(() => ({}));
        if (!res.ok) { const e = new Error(data.message || ('HTTP ' + res.status)); e.status = res.status; e.code = data.error; throw e; }
        return data;
    }

    const monthDay = ms => new Date(ms).toLocaleDateString(lang() === 'en' ? 'en-US' : 'ko-KR', { month: 'long', day: 'numeric' });
    const fmtDate = ms => {
        const d = new Date(ms);
        const p = n => String(n).padStart(2, '0');
        return `${d.getMonth() + 1}/${d.getDate()} ${p(d.getHours())}:${p(d.getMinutes())}`;
    };

    /* ───── 상태 ───── */

    let login = null;      // { google, trialDays }
    let me = null;         // { user, reactions }

    let chatOn = false;   // 서버가 실시간 채팅을 켜 두었는지

    async function loadConfig() {
        const c = temp.get(CONFIG_STORE);
        if (c && Date.now() - c.at < CACHE_MS) { chatOn = !!c.chat; return c.login; }
        const got = await request('/api/config');
        chatOn = !!got.chat;
        temp.set(CONFIG_STORE, { at: Date.now(), login: got.login || null, chat: chatOn });
        return got.login || null;
    }

    async function loadMe(force) {
        const s = local.get(SESSION_STORE);
        if (!s || !s.session) return null;
        const c = temp.get(ME_STORE);
        if (!force && c && Date.now() - c.at < CACHE_MS) return c;
        try {
            const got = await request('/api/me', { auth: true });
            const v = { at: Date.now(), user: got.user, reactions: got.reactions || {}, points: got.points || null };
            temp.set(ME_STORE, v);
            if (got.attended) attendedToday = (got.points && got.points.attend) || 10;
            return v;
        } catch (e) {
            if (e.status === 401) signOutLocal();
            return c || null;
        }
    }

    let attendedToday = 0;   // 오늘 처음 들어와 출석 점수를 받았으면 그 점수

    function signOutLocal() {
        local.del(SESSION_STORE);
        temp.del(ME_STORE);
        me = null;
    }

    // 키 본문에서 만료 시각만 읽는다(서명 확인은 js/license.js 가 한다). 0 이면 기간 제한 없음.
    function expiryOf(key) {
        return safe(() => {
            const b64 = key.slice(4).replace(/-/g, '+').replace(/_/g, '/');
            const bin = atob(b64 + '==='.slice((b64.length + 3) % 4));
            if (bin.length !== 78) return null;
            return ((bin.charCodeAt(10) << 24) >>> 0) + (bin.charCodeAt(11) << 16) + (bin.charCodeAt(12) << 8) + bin.charCodeAt(13);
        }, null);
    }

    // 체험 키를 이 브라우저에 넣는다. 더 오래 가는 이용권(산 키)이 이미 있으면 그대로 둔다.
    function applyTrial(trial) {
        if (!trial || !trial.key || !(trial.expiresAt > Date.now())) return false;
        const saved = safe(() => localStorage.getItem(KEY_STORE), null);
        if (saved === trial.key) return false;
        if (saved) {
            const exp = expiryOf(saved);
            if (exp === 0) return false;                                 // 평생 이용권
            if (exp && exp * 1000 >= trial.expiresAt) return false;      // 더 긴 이용권
        }
        safe(() => localStorage.setItem(KEY_STORE, trial.key));
        safe(() => localStorage.removeItem('lottodraw.premium.check'));
        return true;
    }

    /* ───── 안내 ───── */

    let toastTimer = null;
    function toast(message, link) {
        let box = document.getElementById('acct-toast');
        if (!box) { box = el('div', { id: 'acct-toast', className: 'acct-toast', role: 'status' }); document.body.appendChild(box); }
        box.textContent = message;
        if (link) { box.appendChild(document.createTextNode(' ')); box.appendChild(link.on ? el('button', { type: 'button', className: 'acct-toast-btn', text: link.text, on: { click: () => { box.hidden = true; link.on(); } } }) : el('a', { href: link.href, text: link.text })); }
        box.hidden = false;
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => { box.hidden = true; }, link ? 9000 : 4000);
    }

    function reloadWith(note) {
        temp.set(NOTE_STORE, note);
        location.reload();
    }

    /* ───── 로그인 창 ───── */

    let gisPromise = null;
    function loadGis() {
        if (!gisPromise) {
            gisPromise = new Promise((resolve, reject) => {
                if (window.google && window.google.accounts && window.google.accounts.id) return resolve();
                const s = el('script', { src: 'https://accounts.google.com/gsi/client', async: '' });
                s.onload = () => resolve();
                s.onerror = () => { gisPromise = null; reject(new Error('gis')); };
                document.head.appendChild(s);
            });
        }
        return gisPromise;
    }

    function closeModal() {
        const m = document.getElementById('acct-modal');
        if (m) m.remove();
        document.removeEventListener('keydown', escClose);
    }
    function escClose(e) { if (e.key === 'Escape') closeModal(); }

    // 앱 안 브라우저 안내(로그인 창 위). 구글 단추는 그 아래 그대로 둔다 — 앱에 따라 되는 곳도 있다
    function inAppBox() {
        const href = outsideHref();
        const note = el('span', { className: 'acct-inapp-done', role: 'status' });
        const copy = el('button', { type: 'button', className: 'btn btn-secondary btn-mini', text: tr('acct.inappCopy', '주소 복사'), on: { click: async () => {
            const url = outsideUrl();
            let ok = false;
            try { await navigator.clipboard.writeText(url); ok = true; } catch (e) { ok = !!window.prompt(tr('acct.inappCopyAsk', '아래 주소를 길게 눌러 복사해 주세요.'), url); }
            note.textContent = ok ? tr('acct.inappCopied', '복사했습니다. 크롬이나 Safari 주소창에 붙여 넣어 주세요.') : '';
        } } });
        return el('div', { className: 'acct-inapp' }, [
            el('p', { className: 'acct-inapp-t', text: tr('acct.inapp', '앱 안에서 열린 화면에서는 구글이 로그인을 막습니다.') }),
            el('p', { text: href ? tr('acct.inappGo', '아래 단추로 브라우저에서 연 뒤 로그인해 주세요.') : tr('acct.inappIos', '화면의 ⋯ 메뉴에서 "Safari로 열기"(또는 "다른 브라우저로 열기")를 누르거나, 주소를 복사해 Safari에 붙여 넣어 주세요.') }),
            el('p', { className: 'acct-inapp-btns' }, [
                href ? el('a', { className: 'btn btn-primary btn-mini', href: href, text: IS_KAKAO ? tr('acct.inappOpen', '브라우저로 열기') : tr('acct.inappChrome', '크롬으로 열기') }) : null,
                copy, note,
            ]),
        ]);
    }

    // 앱 안 브라우저 띠(2026-12-01 UI 점검 1번 — 광고 유입 가입 0): 안내가 로그인 창 안에만 있어, 둘러보다 로그인에서 막혀 나갔다.
    // 로그인 전이면 들어오자마자 화면 맨 위에 띄운다(× 로 닫으면 이 탭에서는 다시 안 띄움). 카카오톡은 이 탭에서 처음 한 번 바로 바깥 브라우저로 옮긴다
    // (카톡이 공식으로 여는 길 kakaotalk://web/openExternal — 다른 앱은 누름 없이 옮기면 막히는 곳이 많아 단추로)
    const INAPP_SEEN = 'lottodraw.inapp.strip';
    function inAppStrip() {
        if (!IN_APP || (local.get(SESSION_STORE) || {}).session || document.getElementById('inapp-strip')) return;
        // 카톡은 i18n.js 가 머리에서 한 번 기본 브라우저로 넘긴다. 넘어가지 못했거나 카톡으로 돌아와 계속 보면 이 띠가 남는다
        if (safe(() => sessionStorage.getItem(INAPP_SEEN), '')) return;
        const box = inAppBox();
        box.classList.add('inapp-strip');
        box.id = 'inapp-strip';
        box.setAttribute('role', 'region');
        box.setAttribute('aria-label', tr('acct.inappAria', '브라우저로 열기 안내'));
        box.firstChild.textContent = tr('acct.inappStrip', '앱 안 화면에서는 구글 로그인이 막혀 가입 · LottoHex 참여를 할 수 없습니다.');
        box.appendChild(el('button', { type: 'button', className: 'inapp-strip-x', 'aria-label': tr('acct.close', '닫기'), text: '×', on: { click: () => {
            safe(() => sessionStorage.setItem(INAPP_SEEN, '1'));
            box.remove();
        } } }));
        document.body.insertBefore(box, document.body.firstChild);
    }

    // opts(2026-11-28 사장님 — LottoHex 를 로그인 한 번으로 시작): { extra(setLock) → 창에 넣을 동의 묶음, after(got) → 로그인 직후 · 새로 고치기 전에 할 일(돌려준 값은 새로 고친 뒤 알림에) }.
    // setLock(true) 이면 구글 단추를 잠근다(동의를 다 해야 열림)
    async function openLogin(reason, opts) {
        closeModal();
        adEvent('o');   // 광고로 들어온 사람이 로그인 창을 열어 봄
        opts = opts || {};
        const slot = el('div', { className: 'acct-gbtn' }, [el('span', { className: 'acct-wait', text: tr('acct.loading', '구글 로그인 단추를 불러오는 중…') })]);
        const err = el('p', { className: 'acct-err', role: 'alert', hidden: '' });
        const lockHint = el('p', { className: 'acct-lock-hint', hidden: '', text: tr('acct.lockHint', '위 항목에 모두 동의하면 구글 로그인 단추가 열립니다.') });
        const gwrap = el('div', { className: 'acct-gwrap' }, [slot]);
        const setLock = on => { gwrap.classList.toggle('is-locked', !!on); gwrap.setAttribute('aria-disabled', on ? 'true' : 'false'); lockHint.hidden = !on; };
        const extra = opts.extra ? opts.extra(setLock) : null;
        const days = (login && login.trialDays) || 0;   // 가입 체험 일수 — 서버가 끄면(2026-10-11~ 기본) 0, 체험 이야기를 빼고 가입하면 되는 일만
        const box = el('div', { className: 'acct-dialog', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'acct-title' }, [
            el('button', { type: 'button', className: 'acct-x', 'aria-label': tr('acct.close', '닫기'), text: '×', on: { click: closeModal } }),
            el('h2', { id: 'acct-title', text: tr('acct.title', '로그인 · 가입') }),
            reason ? el('p', { className: 'acct-reason', text: reason }) : null,
            extra ? null : el('p', { className: days ? 'acct-lead' : 'acct-lead is-short', text: days
                ? tr('acct.lead', '가입과 로그인은 무료이고, 구글 계정으로 바로 가입됩니다. 처음 가입하면 이용권 기능(5개월 통계 · 상세 분석 4종 · TOP 50 그래프 도구)을 {days}일 동안 열어 드립니다. {days}일이 지나도 무료 기능은 그대로 씁니다.', { days })
                : tr('acct.leadFree', '로그인하면 이런 기능을 쓸 수 있습니다') }),
            extra ? extra : el('ul', { className: 'acct-perks' }, days ? [
                el('li', { text: tr('acct.perk1', '{days}일 무료 체험 (계정당 한 번)', { days }) }),
                el('li', { text: tr('acct.perk2', '♥ 좋아요 · $ 대박 기원 남기기') }),
                el('li', { text: tr('acct.perk3', '다른 기기에서 로그인해도 체험 이어 쓰기') }),
            ] : [
                // LottoHex(2026-11-30 사장님 — "로그인 창에 로또헥스 내용 추가"): 맨 위에, 육각 표시와 함께
                el('li', { className: 'acct-perk-hex' }, [el('b', { text: 'LottoHex' }), ' ', tr('acct.perkHex', '땅따먹기 게임 — 판매점에 다녀와 육각 블록 차지 · 칭호 · 분기 랭킹')]),
                el('li', { text: tr('acct.perkChart', 'TOP 50 회차별 당첨금 그래프 보기') }),
                el('li', { text: tr('acct.perkGen', '5게임 동시 생성 · 당첨 조합 제외 · 직전 회차 번호 넣기 · 설정 저장') }),
                el('li', { text: tr('acct.perk2', '♥ 좋아요 · $ 대박 기원 남기기') }),
                el('li', { text: tr('acct.perkTalk', '실시간 채팅 · 블로그 댓글 · 랭킹') }),
            ]),
            IN_APP ? inAppBox() : null,
            gwrap,
            lockHint,
            err,
            extra ? null : el('p', { className: 'acct-fine' }, [
                tr('acct.fine1', '만 14세 이상만 가입할 수 있습니다. 구글에서는 이메일 주소만 받습니다. 가입하면 '),
                el('a', { href: root + 'terms.html#members', text: tr('acct.terms', '이용약관') }),
                tr('acct.and', '과 '),
                el('a', { href: root + 'privacy.html#members', text: tr('acct.privacy', '개인정보 처리방침') }),
                tr('acct.fine2', '에 동의하는 것으로 봅니다.'),
            ]),
        ]);
        const modal = el('div', { id: 'acct-modal', className: 'acct-modal', on: { click: e => { if (e.target === modal) closeModal(); } } }, [box]);
        document.body.appendChild(modal);
        document.addEventListener('keydown', escClose);
        box.querySelector('.acct-x').focus();

        try {
            await loadGis();
            window.google.accounts.id.initialize({
                client_id: login.google,
                callback: resp => onCredential(resp, err, opts.after),
                auto_select: false,
                cancel_on_tap_outside: true,
                use_fedcm_for_button: true,
            });
            slot.textContent = '';
            window.google.accounts.id.renderButton(slot, { type: 'standard', theme: 'outline', size: 'large', text: 'continue_with', shape: 'pill', locale: lang(), width: 260 });
        } catch (e) {
            slot.textContent = tr('acct.gisFail', '구글 로그인을 불러오지 못했습니다. 광고 차단 등 확장 프로그램을 끄거나 잠시 뒤 다시 시도해 주세요.');
        }
    }

    async function onCredential(resp, errBox, after) {
        try {
            const got = await request('/api/auth/google', { method: 'POST', body: { credential: resp && resp.credential, ad: adForSignup() } });
            local.set(SESSION_STORE, { session: got.session, email: got.user.email });
            temp.del(ME_STORE);   // 새로 고친 뒤 내 정보와 내가 누른 좋아요를 다시 받는다
            const added = applyTrial(got.user.trial);
            // 로그인 창이 맡긴 일(LottoHex 참여 등). 실패해도 로그인은 그대로 — 새로 고친 뒤 알림으로 알린다
            let more = null;
            if (after) { try { more = await after(got); } catch (e) { more = { fail: (e && e.message) || 'x' }; } }
            const nickDone = !!(more && more.nick);
            if (got.trialNew) {
                reloadWith({ kind: 'trial', until: got.user.trial && got.user.trial.expiresAt, askNick: !got.user.nick && !nickDone, more });
            } else {
                reloadWith({ kind: added ? 'trialBack' : 'login', until: got.user.trial && got.user.trial.expiresAt, askNick: got.isNew && !got.user.nick && !nickDone, more });
            }
        } catch (e) {
            errBox.textContent = e.code === 'too_many' ? tr('acct.tooMany', '잠시 뒤 다시 시도해 주세요.') : tr('acct.fail', '로그인하지 못했습니다. 다시 시도해 주세요.');
            errBox.hidden = false;
        }
    }

    // LottoHex 참여 알림(로그인과 함께 · 참여 창). 자동 별명이 붙었으면 바로 바꿀 수 있게
    function hexToast(m) {
        if (m.auto && m.nick) local.set(AUTO_NICK_STORE, m.nick);   // "자동 별명이 붙었습니다" 알림을 따로 또 띄우지 않게
        toast(m.auto ? tr('acct.hexInAuto', 'LottoHex에 참여했습니다. 별명은 "{nick}"입니다 — 한 번은 포인트 없이 바꿀 수 있습니다.', { nick: m.nick })
            : tr('acct.hexIn', 'LottoHex에 참여했습니다. 다녀온 판매점에서 "다녀왔어요"를 누르면 블록을 차지합니다.'),
            m.auto && me ? { text: tr('acct.nickChange', '별명 바꾸기'), on: () => openNick(false) } : null);
    }

    function showNote() {
        const n = temp.get(NOTE_STORE);
        if (!n) return;
        temp.del(NOTE_STORE);
        const go = { href: root + 'statistics.html', text: tr('acct.goStats', '5개월 통계 보기 →') };
        if (n.kind === 'trial') toast(tr('acct.welcome', '가입을 환영합니다! 5개월 통계와 상세 분석 4종이 {until}까지 열립니다.', { until: fmtDate(n.until) }), go);
        else if (n.kind === 'trialBack') toast(tr('acct.trialBack', '로그인했습니다. 무료 체험이 {until}까지 이어집니다.', { until: fmtDate(n.until) }), go);
        else if (n.more && n.more.hex) hexToast(n.more);   // LottoHex 를 로그인과 함께 시작했다
        else if (n.more && n.more.fail) toast(tr('acct.hexFail', '로그인했습니다. LottoHex 참여는 마치지 못했습니다 — 아래 판의 "참여하기"를 눌러 주세요.'));
        else if (n.kind === 'login') toast(tr('acct.loggedIn', '로그인했습니다.'));
        else if (n.kind === 'logout') toast(tr('acct.loggedOut', '로그아웃했습니다.'));
        else if (n.kind === 'deleted') toast(tr('acct.deleted', '탈퇴했습니다. 계정과 관련 기록을 모두 지웠습니다.'));
        if (n.askNick && me && !document.querySelector('#sm[data-hex]')) openNick(true);   // LottoHex 화면은 참여 창이 별명까지 함께 받는다
    }

    /* ───── 별명 ───── */

    const nickCost = () => (me && me.points && me.points.nickChange) || 500;

    function openNick(first) {
        closeModal();
        // 이미 별명이 있으면 바꾸는 데 포인트를 쓴다(운영자 · 자동으로 붙은 별명은 무료)
        const u = me && me.user;
        const paid = !!(u && u.nick && !u.staff && !u.nickAuto);
        if (first && u && !u.nick && u.nickDue) local.set(NICK_ASK_STORE, u.nickDue);
        const avail = u && u.score ? u.score.avail : 0;
        const input = el('input', { type: 'text', id: 'acct-nick', className: 'acct-input', maxlength: '12', autocomplete: 'nickname',
            value: (me && me.user && me.user.nick) || '', placeholder: tr('acct.nickPh', '예: 행운의곰') });
        const err = el('p', { className: 'acct-err', role: 'alert', hidden: '' });
        const save = el('button', { type: 'submit', className: 'btn', text: tr('acct.nickSave', '저장') });
        const form = el('form', { className: 'acct-nick-form', on: { submit: async e => {
            e.preventDefault();
            const nickname = input.value.trim();
            err.hidden = true;
            save.disabled = true;
            try {
                const got = await request('/api/me/nickname', { method: 'POST', auth: true, body: { nickname } });
                me.user = got.user;
                temp.set(ME_STORE, Object.assign({ at: Date.now() }, me));
                const s = local.get(SESSION_STORE);
                if (s) local.set(SESSION_STORE, Object.assign(s, { nick: got.user.nick }));
                closeModal();
                renderHeader();
                window.dispatchEvent(new Event('lottodraw:account'));
                toast(got.cost ? tr('acct.nickDonePaid', '별명을 "{nick}"(으)로 바꿨습니다. {cost}P를 썼습니다.', { nick: got.user.nick, cost: got.cost })
                    : tr('acct.nickDone', '별명을 "{nick}"(으)로 정했습니다.', { nick: got.user.nick }));
            } catch (x) {
                err.textContent = x.code === 'need_points' ? tr('acct.nickNeedPts', '포인트가 모자랍니다. 별명을 바꾸려면 {cost}P가 필요합니다.', { cost: nickCost() })
                    : x.code === 'taken_nick' ? tr('acct.nickTaken', '이미 쓰고 있는 별명입니다. 다른 별명을 골라 주세요.')
                    : x.code === 'reserved_nick' ? tr('acct.nickReserved', '쓸 수 없는 별명입니다. 다른 별명을 골라 주세요.')
                    : x.code === 'bad_nick' ? tr('acct.nickRule', '한글·영문·숫자·밑줄(_)로 2~12자, 띄어쓰기 없이 적어 주세요.')
                    : x.status === 401 ? tr('acct.expired', '로그인 시간이 지났습니다. 다시 로그인해 주세요.')
                    : tr('acct.tooMany', '잠시 뒤 다시 시도해 주세요.');
                err.hidden = false;
            } finally {
                save.disabled = false;
            }
        } } }, [
            el('label', { for: 'acct-nick', className: 'sr-only', text: tr('acct.nickTitle', '별명') }),
            input,
            el('p', { className: 'acct-hint', text: tr('acct.nickRule', '한글·영문·숫자·밑줄(_)로 2~12자, 띄어쓰기 없이 적어 주세요.') }),
            err,
            el('div', { className: 'acct-actions' }, [
                save,
                el('button', { type: 'button', className: 'btn btn-secondary', text: first ? tr('acct.later', '나중에') : tr('acct.cancel', '취소'), on: { click: closeModal } }),
            ]),
        ]);
        const box = el('div', { className: 'acct-dialog', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'acct-title' }, [
            el('button', { type: 'button', className: 'acct-x', 'aria-label': tr('acct.close', '닫기'), text: '×', on: { click: closeModal } }),
            el('h2', { id: 'acct-title', text: first ? tr('acct.nickFirst', '별명을 정해 주세요') : tr('acct.nickTitle', '별명') }),
            el('p', { className: 'acct-lead', text: first
                ? tr('acct.nickLeadFirst', '사이트에서 쓸 별명입니다. 나중에 "내 계정"에서 바꿀 수 있습니다.')
                : tr('acct.nickLead', '사이트에서 쓸 별명입니다. 다른 사람과 겹치지 않아야 합니다.') }),
            paid ? el('p', { className: 'acct-reason', text: tr('acct.nickCost', '별명을 바꾸면 {cost}P를 씁니다. 지금 쓸 수 있는 포인트: {avail}P', { cost: nickCost(), avail: avail }) }) : null,
            u && u.nickAuto ? el('p', { className: 'acct-reason', text: tr('acct.nickAutoFree', '자동으로 붙은 별명입니다. 한 번은 포인트 없이 바꿀 수 있습니다.') }) : null,
            u && !u.nick && u.nickDue ? el('p', { className: 'acct-reason', text: tr('acct.nickDue', '{date}까지 정하지 않으면 별명이 자동으로 붙습니다. 자동 별명은 한 번 무료로 바꿀 수 있습니다.', { date: monthDay(u.nickDue) }) }) : null,
            form,
        ]);
        const modal = el('div', { id: 'acct-modal', className: 'acct-modal', on: { click: e => { if (e.target === modal) closeModal(); } } }, [box]);
        document.body.appendChild(modal);
        document.addEventListener('keydown', escClose);
        input.focus();
    }

    /* ───── 머리글 단추 ───── */

    function renderHeader() {
        const host = document.querySelector('.banner-right');
        if (!host) return;
        const old = document.getElementById('acct-head');
        if (old) old.remove();
        const wrap = el('div', { id: 'acct-head', className: 'acct-head' });
        if (!me) {
            wrap.appendChild(el('button', { type: 'button', className: 'acct-btn', on: { click: () => openLogin() } }, [tr('acct.login', '로그인')]));
        } else {
            const menu = el('div', { className: 'acct-menu', hidden: '' });
            const btn = el('button', { type: 'button', className: 'acct-btn is-in', 'aria-expanded': 'false', on: { click: () => {
                const open = menu.hidden;
                menu.hidden = !open;
                btn.setAttribute('aria-expanded', open ? 'true' : 'false');
                if (open) placeMenu(menu, wrap);
            } } }, [el('span', { className: 'acct-nick-t', text: (me.user && me.user.nick) || tr('acct.mine', '내 계정') })]);   // 휴대폰에서 자리가 모자라면 …(js/theme.js fitHead)
            const trial = me.user && me.user.trial;
            if (me.user && me.user.nick) menu.appendChild(el('p', { className: 'acct-nick', text: me.user.nick }));
            menu.appendChild(el('p', { className: 'acct-email', text: me.user ? me.user.email : '' }));
            const notes = (me.user && me.user.notes) || 0;   // 내 댓글에 달린 새 답글(마이페이지에서 읽으면 0)
            const myLink = el('a', { className: 'acct-my', href: root + 'mypage.html' + (notes ? '#my-notes' : ''), text: notes
                ? tr('acct.mypageNew', '마이페이지 → (새 답글 {n})', { n: notes }) : tr('acct.mypage', '마이페이지 →') });
            if (/(^|\/)mypage\.html$/.test(location.pathname)) myLink.setAttribute('aria-current', 'page');
            menu.appendChild(myLink);
            // 체험 줄: 받은 체험이 있거나 가입 체험이 켜져 있을 때만(꺼진 뒤 가입한 회원에게는 없다)
            if (trial || (login && login.trialDays)) menu.appendChild(el('p', { className: 'acct-trial', text: trial
                ? (trial.expiresAt > Date.now() ? tr('acct.trialUntil', '무료 체험: {until}까지', { until: fmtDate(trial.expiresAt) }) : tr('acct.trialOver', '무료 체험이 끝났습니다'))
                : tr('acct.trialNone', '무료 체험은 계정당 한 번입니다') }));
            const sc = me.user && me.user.score;
            if (me.user && me.user.staff) menu.appendChild(el('p', { className: 'acct-staff', text: tr('acct.staff', '운영자 계정') }));
            if (sc) menu.appendChild(el('a', { className: 'acct-score', href: root + 'ranking.html', text: tr('acct.score2', '모은 포인트 {n}P · 쓸 수 있는 포인트 {avail}P · 랭킹 보기 →', { n: sc.total, avail: sc.avail != null ? sc.avail : sc.total }) }));
            menu.appendChild(el('a', { href: root + 'statistics.html', text: tr('acct.goStats', '5개월 통계 보기 →') }));
            menu.appendChild(el('button', { type: 'button', text: me.user && me.user.nick
                ? (me.user.staff ? tr('acct.nickChange', '별명 바꾸기') : me.user.nickAuto ? tr('acct.nickChangeFree', '별명 바꾸기 (한 번 무료)') : tr('acct.nickChangePaid', '별명 바꾸기 ({cost}P)', { cost: nickCost() }))
                : tr('acct.nickSet', '별명 정하기'),
                on: { click: () => { menu.hidden = true; openNick(false); } } }));
            menu.appendChild(el('button', { type: 'button', text: tr('acct.logout', '로그아웃'), on: { click: logout } }));
            menu.appendChild(el('button', { type: 'button', className: 'acct-danger', text: tr('acct.delete', '회원 탈퇴'), on: { click: withdraw } }));
            if (notes) btn.classList.add('has-new');
            wrap.appendChild(btn);
            wrap.appendChild(menu);
            document.addEventListener('click', e => {
                if (!menu.hidden && !wrap.contains(e.target)) { menu.hidden = true; btn.setAttribute('aria-expanded', 'false'); }
            });
        }
        // 랭킹은 메뉴가 아니라 계정 단추 옆에 묶어 둔다
        const rank = el('a', { className: 'acct-rank', href: root + 'ranking.html', title: tr('nav.ranking', '랭킹'), 'aria-label': tr('nav.ranking', '랭킹') }, [
            el('span', { 'aria-hidden': 'true', text: '🏆' }), ' ', el('span', { className: 'acct-rank-t', text: tr('nav.ranking', '랭킹') }),   // 휴대폰에서 자리가 모자라면 🏆 만(js/theme.js fitHead)
        ]);
        if (/(^|\/)ranking\.html$/.test(location.pathname)) rank.setAttribute('aria-current', 'page');
        wrap.appendChild(rank);
        const langSwitch = host.querySelector('.lang-switch');
        host.insertBefore(wrap, langSwitch || null);
    }

    // 메뉴가 화면 밖으로 나가지 않게 둔다. 휴대폰에서는 "내 계정" 단추가 왼쪽 끝에 오기도 한다.
    function placeMenu(menu, wrap) {
        const gap = 8;
        const vw = document.documentElement.clientWidth || window.innerWidth;
        const box = wrap.getBoundingClientRect();
        const w = Math.min(menu.offsetWidth, vw - gap * 2);
        // 단추 왼쪽 끝에 맞춰 열고, 오른쪽이 넘치면 그만큼 왼쪽으로, 왼쪽도 화면 안에서 멈춘다
        let left = 0;
        if (box.left + w > vw - gap) left = vw - gap - w - box.left;
        if (box.left + left < gap) left = gap - box.left;
        menu.style.left = left + 'px';
        menu.style.right = 'auto';
    }

    async function logout() {
        try { await request('/api/auth/logout', { method: 'POST', auth: true }); } catch (e) { /* 이미 끝난 세션 */ }
        signOutLocal();
        reloadWith({ kind: 'logout' });
    }

    async function withdraw() {
        const hadTrial = !!(me && me.user && me.user.trial);
        const ok = window.confirm(hadTrial
            ? tr('acct.deleteConfirm', '탈퇴하면 계정과 별명, 포인트, 누른 좋아요, 저장한 내 번호, 메일 구독, 쓴 댓글, 다녀온 곳 · LottoHex 기록이 모두 지워집니다.\n받은 무료 체험은 기간까지 이 브라우저에서 그대로 쓸 수 있지만, 다시 가입해도 체험은 다시 받을 수 없습니다.\n\n탈퇴할까요?')
            : tr('acct.deleteConfirmPlain', '탈퇴하면 계정과 별명, 포인트, 누른 좋아요, 저장한 내 번호, 메일 구독, 쓴 댓글, 다녀온 곳 · LottoHex 기록이 모두 지워집니다.\n\n탈퇴할까요?'));
        if (!ok) return;
        try {
            await request('/api/me/delete', { method: 'POST', auth: true, body: { confirm: true } });
            signOutLocal();
            reloadWith({ kind: 'deleted' });
        } catch (e) {
            if (e.status === 401) { signOutLocal(); renderHeader(); }
            toast(tr('acct.deleteFail', '탈퇴하지 못했습니다. 다시 로그인한 뒤 시도해 주세요.'));
        }
    }

    /* ───── 좋아요 ─────
     * 카드마다 오른쪽 아래에 "+" 단추. 누르면 ♥(좋아요)와 $(대박 기원) 중에 고른다. 누른 수는 아이콘 옆 숫자로만.
     * 카드가 없는 페이지(통계 12쪽, 블로그, 회차 …)는 본문 끝에 같은 단추 하나.
     * 카드는 스크립트가 나중에 그리기도 해서(홈 통계·상세 분석) 새로 생기는 카드를 지켜보다가 붙인다.
     */

    const SVG_NS = 'http://www.w3.org/2000/svg';
    const ICONS = {   // Material Icons (Apache 2.0): favorite, attach_money
        h: 'M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z',
        d: 'M11.8 10.9c-2.27-.59-3-1.2-3-2.15 0-1.09 1.01-1.85 2.7-1.85 1.78 0 2.44.85 2.5 2.1h2.21c-.07-1.72-1.12-3.3-3.21-3.81V3h-3v2.16c-1.94.42-3.5 1.68-3.5 3.61 0 2.31 1.91 3.46 4.7 4.13 2.5.6 3 1.48 3 2.41 0 .69-.49 1.79-2.7 1.79-2.06 0-2.87-.92-2.98-2.1h-2.2c.12 2.19 1.76 3.42 3.68 3.83V21h3v-2.15c1.95-.37 3.5-1.5 3.5-3.55 0-2.84-2.43-3.81-4.7-4.4z',
    };
    function icon(type) {
        if (type === 'w') return el('span', { className: 'rx-ico rx-won', 'aria-hidden': 'true', text: '₩' });
        const svg = document.createElementNS(SVG_NS, 'svg');
        svg.setAttribute('viewBox', '0 0 24 24');
        svg.setAttribute('aria-hidden', 'true');
        svg.setAttribute('class', 'rx-ico');
        const path = document.createElementNS(SVG_NS, 'path');
        path.setAttribute('d', ICONS[type]);
        svg.appendChild(path);
        return svg;
    }
    const LABEL = { h: () => tr('react.h', '좋아요'), d: () => tr('react.d', '대박 기원'), w: () => tr('react.w', '원화') };
    const TYPES = ['h', 'd', 'w'];

    const ID_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;
    const NO_CARD = /^(plan-|order|checkout|unlock|reveal|license|ob-|admin)/;   // 결제·주문 칸에는 달지 않는다
    const counts = {};    // 항목 → { h, d }
    const widgets = {};   // 항목 → [위젯 …]

    function pageId() {
        let p = location.pathname.replace(/^\/+/, '').replace(/\.html$/, '').replace(/(^|\/)index$/, '').replace(/\/+$/, '');
        if (!p) p = 'index';
        return p.toLowerCase().replace(/\//g, '-').replace(/[^a-z0-9-]/g, '').replace(/^-+/, '').slice(0, 64) || 'index';
    }
    const clean = s => String(s || '').toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '');

    // 카드 이름: data-react > 카드 id > 제목 id(-t, -title 뗌). 페이지 이름을 앞에 붙여 페이지끼리 섞이지 않게.
    function cardId(card) {
        if (card.dataset.react) return clean(card.dataset.react).slice(0, 64);
        const title = card.querySelector('.card-title[id]');
        const raw = card.id || (title ? title.id.replace(/-(t|title)$/, '') : '') || card.getAttribute('aria-labelledby') || '';
        const base = clean(raw.replace(/-(t|title)$/, ''));
        if (!base || NO_CARD.test(base)) return '';
        return (pageId() + '-' + base).slice(0, 64).replace(/-+$/, '');
    }

    function makeWidget(id, extraClass) {
        const box = el('div', { className: 'rx' + (extraClass ? ' ' + extraClass : ''), 'data-rx': id });
        const pick = el('div', { className: 'rx-pick', hidden: '' });
        TYPES.forEach(type => {
            pick.appendChild(el('button', { type: 'button', className: 'rx-opt rx-' + type, title: LABEL[type](), 'aria-label': LABEL[type](),
                on: { click: () => { pick.hidden = true; add.setAttribute('aria-expanded', 'false'); press(id, type); } } }, [icon(type)]));
        });
        const add = el('button', { type: 'button', className: 'rx-add', text: '+', title: tr('react.add', '반응 남기기'), 'aria-label': tr('react.add', '반응 남기기'), 'aria-expanded': 'false',
            on: { click: e => {
                e.stopPropagation();
                if (!me) { openLogin(tr('react.needLogin', '좋아요는 로그인하면 누를 수 있습니다.')); return; }
                closePickers(pick);
                pick.hidden = !pick.hidden;
                add.setAttribute('aria-expanded', pick.hidden ? 'false' : 'true');
            } } });
        box.appendChild(el('span', { className: 'rx-chips' }));
        box.appendChild(pick);
        box.appendChild(add);
        (widgets[id] = widgets[id] || []).push(box);
        paint(box);
        return box;
    }

    function closePickers(except) {
        document.querySelectorAll('.rx-pick').forEach(p => {
            if (p === except) return;
            p.hidden = true;
            const b = p.parentNode && p.parentNode.querySelector('.rx-add');
            if (b) b.setAttribute('aria-expanded', 'false');
        });
    }

    // 숫자가 있는 것만 아이콘+숫자로 보인다. 내가 누른 것은 색이 찬다. 눌러서 바로 취소할 수도 있다.
    function paint(box) {
        const id = box.dataset.rx;
        const c = counts[id] || { h: 0, d: 0, w: 0 };
        const mine = (me && me.reactions && me.reactions[id]) || '';
        const chips = box.querySelector('.rx-chips');
        chips.textContent = '';
        TYPES.forEach(type => {
            const on = mine.indexOf(type) !== -1;
            if (!c[type] && !on) return;
            chips.appendChild(el('button', { type: 'button', className: 'rx-chip rx-' + type, 'aria-pressed': on ? 'true' : 'false',
                title: LABEL[type](), 'aria-label': LABEL[type]() + ' ' + (c[type] || 0),
                on: { click: () => press(id, type) } }, [icon(type), el('span', { className: 'rx-n', text: String(c[type] || 0) })]));
        });
        box.querySelectorAll('.rx-opt').forEach(b => {
            const type = TYPES.find(t => b.classList.contains('rx-' + t)) || 'h';
            b.setAttribute('aria-pressed', mine.indexOf(type) !== -1 ? 'true' : 'false');
        });
    }
    const repaint = id => (widgets[id] || []).forEach(w => document.body.contains(w) && paint(w));

    async function press(id, type) {
        if (!me) { openLogin(tr('react.needLogin', '좋아요는 로그인하면 누를 수 있습니다.')); return; }
        const boxes = widgets[id] || [];
        boxes.forEach(b => b.classList.add('is-busy'));
        try {
            const got = await request('/api/reactions', { method: 'POST', auth: true, body: { id, type } });
            me.reactions = me.reactions || {};
            if (got.mine) me.reactions[id] = got.mine; else delete me.reactions[id];
            temp.set(ME_STORE, Object.assign({ at: Date.now() }, me));
            counts[id] = got.counts;
            repaint(id);
        } catch (e) {
            if (e.status === 401) { signOutLocal(); renderHeader(); openLogin(tr('acct.expired', '로그인 시간이 지났습니다. 다시 로그인해 주세요.')); }
            else toast(e.code === 'too_many' ? tr('acct.tooMany', '잠시 뒤 다시 시도해 주세요.') : tr('react.fail', '좋아요를 저장하지 못했습니다. 잠시 뒤 다시 눌러 주세요.'));
        } finally {
            boxes.forEach(b => b.classList.remove('is-busy'));
        }
    }

    // 아직 단추가 없는 카드에 붙이고, 처음 보는 항목의 수를 한 번에 받는다
    let pending = new Set();
    let timer = null;
    function attachCards() {
        document.querySelectorAll('.card').forEach(card => {
            if (card.querySelector(':scope > .rx') || card.closest('.rx')) return;
            const id = cardId(card);
            if (!ID_RE.test(id)) return;
            card.classList.add('has-rx');
            card.appendChild(makeWidget(id, 'rx-card'));
            if (!counts[id]) pending.add(id);
        });
        flush();
    }
    function flush() {
        clearTimeout(timer);
        timer = setTimeout(async () => {
            const ids = Array.from(pending).slice(0, 30);
            ids.forEach(i => pending.delete(i));
            if (!ids.length) return;
            try {
                // 방금 누른 수가 브라우저에 남은 옛 응답으로 보이지 않게 늘 서버에 다시 묻는다
                const got = (await request('/api/reactions?ids=' + encodeURIComponent(ids.join(',')), { cache: 'no-cache' })).counts || {};
                ids.forEach(i => { counts[i] = got[i] || { h: 0, d: 0, w: 0 }; repaint(i); });
            } catch (e) { /* 수를 못 받아도 단추는 쓸 수 있다 */ }
            if (pending.size) flush();
        }, 150);
    }

    function renderReactions() {
        document.addEventListener('click', e => { if (!e.target.closest || !e.target.closest('.rx')) closePickers(null); });
        const main = document.querySelector('main');
        const id = pageId();
        if (!document.querySelector('.card') && main && NO_BAR.indexOf(id) === -1) {
            main.appendChild(makeWidget(id, 'rx-page'));
            pending.add(id);
            flush();
            return;
        }
        attachCards();
        // 홈 통계·상세 분석처럼 나중에 그려지는 카드
        if (window.MutationObserver) {
            let queued = false;
            new MutationObserver(() => {
                if (queued) return;
                queued = true;
                requestAnimationFrame(() => { queued = false; attachCards(); });
            }).observe(document.body, { childList: true, subtree: true });
        }
    }

    /* ───── 시작 ───── */

    async function start() {
        inAppStrip();   // 로그인 설정을 받기 전에 — 서버가 늦어도 바로 보이게
        try { login = await loadConfig(); } catch (e) { return; }
        if (!login || !login.google) return;
        me = await loadMe(false);
        if (me && me.user) { applyTrial(me.user.trial); applyTrial(me.user.pointPass); }   // 포인트로 연 1일 이용권도 다른 기기에서 그대로
        renderHeader();
        showNote();
        const u = me && me.user;
        // 별명이 없으면 자동 별명이 붙기 전에 한 번 직접 정할 기회를 준다. 가입할 때 물었으면(openNick 이 적어 둔다) 다시 묻지 않는다 —
        // 이 기능 전에 가입한 회원 · 관리자가 별명을 지운 회원이 여기서 한 번 받는다
        if (u && !u.nick && u.nickDue && !u.staff && local.get(NICK_ASK_STORE) !== u.nickDue && !document.getElementById('acct-modal')
            && !document.querySelector('#sm[data-hex]')) openNick(true);   // LottoHex 화면은 참여 창이 별명까지 함께 받는다
        // 가입 3일 뒤 자동 별명이 붙은 뒤 처음 들르면 한 번 알린다
        if (u && u.nickAuto && local.get(AUTO_NICK_STORE) !== u.nick) {
            local.set(AUTO_NICK_STORE, u.nick);
            toast(tr('acct.nickAutoGiven', '별명이 "{nick}"(으)로 자동으로 붙었습니다. 한 번은 무료로 바꿀 수 있습니다.', { nick: u.nick }),
                { href: root + 'mypage.html', text: tr('acct.nickAutoGo', '마이페이지에서 바꾸기 →') });
        }
        if (attendedToday && !document.getElementById('acct-toast')) toast(tr('acct.attended', '오늘 출석 +{n}P', { n: attendedToday }), { href: root + 'ranking.html', text: tr('acct.goRanking', '랭킹 보기 →') });
        renderReactions();
        // 이 파일이 붙이는 스크립트의 내용 지문(tools/asset-version.js 가 적는다 — 배포 직후 옛 파일을 쥐지 않게)
        const LOAD_V = { 'chat.js': '654569c4', 'comments.js': '9fb9fe81' };
        const vq = name => (LOAD_V[name] ? '?v=' + LOAD_V[name] : '');
        // 실시간 채팅(js/chat.js) — 서버가 켜 두었을 때만, 관리자 페이지는 빼고
        if (chatOn && !/admin\.html$/.test(location.pathname)) document.head.appendChild(el('script', { src: root + 'js/chat.js' + vq('chat.js'), defer: '' }));
        // 블로그 글 댓글(js/comments.js) — 글 목록(blog/index.html)은 빼고
        if (/\/blog\/(?!index\.html$)[a-z0-9-]+\.html$/.test(location.pathname)) document.head.appendChild(el('script', { src: root + 'js/comments.js' + vq('comments.js'), defer: '' }));
    }


    // 로그인 설정과 내 정보 확인이 끝나면 풀린다 (실패해도 풀린다). 페이지는 이걸 기다린 뒤 loginOn()·session() 을 본다
    let markReady;
    const ready = new Promise(r => { markReady = r; });
    const boot = () => start().catch(() => {}).then(() => {
        markReady();
        document.dispatchEvent(new CustomEvent('lotto:account-ready'));
    });

    // js/chat.js · js/comments.js · TOP 50 그래프가 쓰는 길
    // 생성 이력 계정 보관(2026-11-23): 홈 생성기가 만든 번호를 몇 초 모아 한 번에 보낸다(로그인한 경우만). 페이지를 떠날 때도 보낸다(keepalive)
    let glQueue = [], glTimer = 0;
    function glFlush() {
        clearTimeout(glTimer);
        const sets = glQueue;
        glQueue = [];
        if (!sets.length || !local.get(SESSION_STORE)) return;
        request('/api/me/genlog', { method: 'POST', auth: true, body: { sets: sets }, keepalive: true }).catch(() => {});
    }
    window.addEventListener('pagehide', glFlush);
    const genLog = {
        add: sets => { if (!local.get(SESSION_STORE)) return; glQueue = glQueue.concat(sets).slice(-100); clearTimeout(glTimer); glTimer = setTimeout(glFlush, 2500); },
        list: () => { glFlush(); return request('/api/me/genlog', { auth: true }); },
        clear: day => request('/api/me/genlog/clear', { method: 'POST', auth: true, body: day ? { day: day } : {} }),
    };

    window.LottoAccount = {
        openLogin: (r, o) => (login ? openLogin(r, o) : null),
        genLog: genLog,   // 홈 생성기 — 계정에 보관한 번호
        adEvent: e => adEvent(e),   // 광고 유입 집계: 'u' 지도 써 봄(js/store-map.js)
        inApp: () => IN_APP,
        openNick: first => (me ? openNick(!!first) : null),
        session: () => { const s = local.get(SESSION_STORE); return s && s.session; },
        me: () => me,
        loginOn: () => !!(login && login.google),   // 서버에 구글 로그인이 켜져 있는가
        // 위치 인증(2026-11-09): 서버 스위치(GPS_VERIFY)가 켜져 있으면 { geoV: 위치 동의 판, terrV: LottoHex 동의 판 }, 꺼져 있으면 null
        gps: () => (login && login.gps ? { geoV: login.geoV || 1, terrV: login.terrV || 1 } : null),
        terrV: () => (login && login.terrV) || 1,
        ready: ready,
        // 마이페이지(js/mypage.js)가 쓰는 길: 내 정보 새로 받기, 로그아웃, 탈퇴
        refresh: async () => { if (!login) return me; me = await loadMe(true); return me; },
        // 홈 번호 생성기 설정 저장(gen = { inc, exc, pat, recent }, null 이면 지움). 저장한 뒤 내 정보를 새로 받는다
        // 서버가 돌려준 내 정보로 바로 바꾼다(다시 받지 않는다). 로그인이 끝났으면 이 브라우저에서도 로그아웃하고 머리글을 다시 그린다
        // 내 정보의 일부만 바꿔 이 탭에 저장해 둔다(서버가 일부만 돌려줄 때 — 예: 판매점 지도 다녀온 곳). 다음에 열 때 옛 정보로 그리지 않게
        // 서버가 돌려준 내 정보 전체로 바꾸고 머리글 · 채팅도 따라오게(LottoHex 참여 창이 별명까지 정할 때)
        applyUser: user => {
            if (!me || !user) return;
            me = Object.assign({}, me, { at: Date.now(), user });
            temp.set(ME_STORE, me);
            const s = local.get(SESSION_STORE);
            if (s && user.nick) local.set(SESSION_STORE, Object.assign(s, { nick: user.nick }));
            renderHeader();
            window.dispatchEvent(new Event('lottodraw:account'));
        },
        hexToast: m => hexToast(m),
        patchUser: fields => {
            if (!me || !me.user) return;
            me = Object.assign({}, me, { user: Object.assign({}, me.user, fields) });
            temp.set(ME_STORE, me);
        },
        saveGen: async gen => {
            let got;
            try { got = await request('/api/me/generator', { method: 'POST', auth: true, body: { gen } }); }
            catch (e) { if (e.status === 401) { signOutLocal(); renderHeader(); } throw e; }
            me = Object.assign({}, me || {}, { at: Date.now(), user: got.user });
            temp.set(ME_STORE, me);
            return got.user;
        },
        logout: () => logout(),
        withdraw: () => withdraw(),
        // 로그인이 필요한 회원 API(내 번호 · 추첨 결과 메일 — 마이페이지 · 홈 생성기). 로그인이 끝났으면 이 브라우저에서도 로그아웃한다
        call: async (path, opts) => {
            try { return await request(path, Object.assign({ auth: true }, opts || {})); }
            catch (e) { if (e.status === 401) { signOutLocal(); renderHeader(); } throw e; }
        },
    };

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
    else boot();
})();
