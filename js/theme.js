/* 낮/밤 모드 단추 (2026-10-21). js/i18n.js 가 머리에서 저장된 모드를 먼저 붙이고(그리기 전이라 깜빡이지 않는다) 이 파일을 불러온다.
 *
 * - 단추는 오른쪽 아래, 채팅 말풍선(펼쳤으면 채팅창) 바로 위. 머리글은 이미 단추가 많아 여기에 둔다.
 *   채팅이 없는 페이지 · 채팅이 꺼진 때는 그 자리(오른쪽 아래)에 혼자 있다.
 * - 고른 모드는 이 브라우저에 저장한다(lottodraw.theme). 처음은 낮 모드. 다른 탭에서 바꾸면 따라 바뀐다.
 * - 색은 css/site.css 의 변수로만 바뀐다(:root[data-theme="dark"]).
 * - 판매점 지도 가는 길도 여기서 붙인다(2026-10-26 사장님): 휴대폰은 낮/밤 단추 바로 위 동그란 "MAP" 단추,
 *   모든 화면은 바닥글 아래 큰 띠(다른 사이트 광고 띠처럼). 지도 페이지(store-map.html) 자신에는 붙이지 않는다.
 *   그 아래에 LottoHex 띠도 하나 더(2026-11-09 사장님).
 */
(function () {
    'use strict';

    const me = document.currentScript;
    const base = me && me.src ? me.src.replace(/js\/theme\.js(\?.*)?$/, '') : '';   // 사이트 맨 위 주소(blog/ · round/ 에서도 맞게)

    // i18n.js 가 머리에서 이 파일을 붙이므로, 캐시에서 곧바로 오면 몸통(머리글 · 메뉴 · 바닥글)을 읽기 전에 돈다(2026-11-28 사장님 —
    // "다른 페이지에 갔다 돌아오면 판매점 지도 · 로땅 단추가 사라짐"). 그래서 붙이는 일은 몸통을 다 읽은 뒤에 한다.
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
    else boot();

    function boot() {
        try { bootInner(); } finally { document.documentElement.classList.remove('tab-early'); }   // 아래 메뉴를 만들었든 못 만들었든 그리기 전 표시는 지운다(js/i18n.js)
    }
    function bootInner() {
        if (document.getElementById('theme-btn')) return;
        const STORE = 'lottodraw.theme';
        const root = document.documentElement;
        const tr = (key, ko) => (window.I18N ? window.I18N.t(key, ko) : ko);
        const isDark = () => root.getAttribute('data-theme') === 'dark';
        // 본문 바로가기(2026-12-02 UX 점검): 키보드로 처음 Tab 을 누르면 보이는 링크 — 머리글 · 메뉴를 건너 <main> 으로. 쪽마다 넣지 않고 여기서 단다
        (function skipLink() {
            const main = document.querySelector('main');
            if (!main || document.querySelector('.skip-link')) return;
            if (!main.id) main.id = 'main';
            if (!main.hasAttribute('tabindex')) main.setAttribute('tabindex', '-1');
            const a = document.createElement('a');
            a.className = 'skip-link';
            a.href = '#' + main.id;
            a.textContent = tr('a11y.skip', '본문으로 건너뛰기');
            document.body.insertBefore(a, document.body.firstChild);
        })();

        const MOON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.5 14.2A8.5 8.5 0 0 1 9.8 3.5a8.5 8.5 0 1 0 10.7 10.7z" fill="currentColor"/></svg>';
        const SUN = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4.6" fill="currentColor"/>' +
            '<path d="M12 2.5v2.6M12 18.9v2.6M2.5 12h2.6M18.9 12h2.6M5.3 5.3l1.8 1.8M16.9 16.9l1.8 1.8M5.3 18.7l1.8-1.8M16.9 7.1l1.8-1.8" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.id = 'theme-btn';
        btn.className = 'theme-btn';

        function paint() {
            const dark = isDark();
            btn.innerHTML = dark ? SUN : MOON;
            const label = dark ? tr('theme.toLight', '낮 모드로 보기') : tr('theme.toDark', '밤 모드로 보기');
            btn.setAttribute('aria-label', label);
            btn.title = label;
        }
        function set(dark, save) {
            if (dark) root.setAttribute('data-theme', 'dark'); else root.removeAttribute('data-theme');
            const tc = document.querySelector('meta[name="theme-color"]');   // 휴대폰 주소창 색(js/i18n.js 가 단다)
            if (tc) tc.content = dark ? '#161c26' : '#ffffff';
            if (save) { try { localStorage.setItem(STORE, dark ? 'dark' : 'light'); } catch (e) { /* 프라이빗 모드: 이 페이지에서만 */ } }
            paint();
        }
        btn.addEventListener('click', () => set(!isDark(), true));
        window.addEventListener('storage', e => { if (e.key === STORE) set(e.newValue === 'dark', false); });
        document.body.appendChild(btn);
        // 배포 직후 옛 site.css 를 쥔 브라우저에서는 모양 없는 단추가 페이지 끝에 붙는다 — 그때는 빼 둔다(다음에 열 때 생긴다)
        if (getComputedStyle(btn).position !== 'fixed') { btn.remove(); return; }
        paint();

        // 판매점 지도 가는 길: 휴대폰 "MAP" 단추(낮/밤 단추 위) + 바닥글 아래 큰 띠
        const onMap = document.body.classList.contains('sm-full');
        let mapFab = null;
        if (!onMap && base) {
            mapFab = document.createElement('a');
            mapFab.id = 'map-fab';
            mapFab.className = 'map-fab';
            mapFab.href = base + 'store-map.html';
            mapFab.textContent = 'MAP';
            mapFab.setAttribute('aria-label', tr('mapLink.fab', '로또 판매점 지도'));
            mapFab.title = mapFab.getAttribute('aria-label');
            document.body.appendChild(mapFab);
            const foot = document.querySelector('footer.footer');
            if (foot) {
                const band = document.createElement('a');
                band.className = 'map-band';
                band.href = base + 'store-map.html';
                // 배경은 실제 지도 화면(서울 + 버블, img/map-banner*.jpg), 색은 지도 페이지와 같게(흰 패널 · 남색 글씨 · 1등 주황 · 2등 파랑) — css/site.css
                band.innerHTML = '<span class="map-band-txt"><span class="map-band-legend"><i class="d1"></i><span class="l1"></span><i class="d2"></i><span class="l2"></span></span><span class="map-band-legend map-band-legend-n"><i class="dn">✦</i><span class="ln"></span></span><b></b><small></small></span><span class="map-band-go"></span>';
                band.querySelector('.l1').textContent = tr('mapLink.l1', '1등 나온 곳');
                band.querySelector('.l2').textContent = tr('mapLink.l2', '2등만 나온 곳');
                band.querySelector('.ln').textContent = tr('mapLink.ln', 'TOP 50 판매점 · 1등이 가장 많이 나온 50곳');   // 밤 모드 띠는 TOP 50 별 화면
                band.querySelector('b').textContent = tr('mapLink.title', '로또 판매점 지도');
                band.querySelector('small').textContent = tr('mapLink.sub', '1등 · 2등이 나온 판매점 1만 곳을 지도에서 봅니다. 서울부터 백령도까지, 다녀온 곳도 표시할 수 있습니다.');
                band.querySelector('.map-band-go').textContent = tr('mapLink.go', '지도 열기 →');
                foot.insertAdjacentElement('afterend', band);
                // LottoHex 가는 띠(2026-11-09 사장님 — "로땅도 지도처럼 바로가기 배너"): 지도 띠 바로 아래. 배경은 실제 밤 지도 위 육각 칸(img/hex-banner*.jpg),
                // 낮 · 밤 모드 모두 LottoHex 화면처럼 어두운 색 — css/site.css
                const hex = document.createElement('a');
                hex.className = 'hex-band';
                hex.href = base + 'lottohex.html';
                hex.innerHTML = '<span class="hex-band-txt"><span class="hex-band-legend"><i>⬡</i><span></span></span><b><span class="hex-band-ico" aria-hidden="true"></span>' + tr('brand.hex', '로땅') + '</b><small></small></span><span class="hex-band-go"></span>';
                hex.querySelector('.hex-band-legend span').textContent = tr('hexLink.legend', '육각 블록 땅따먹기 · 칭호 도감 · 분기 랭킹');
                hex.querySelector('small').textContent = tr('hexLink.sub', '판매점에 다녀와 위치로 인증하면 육각 블록을 차지합니다. 칭호를 모으고 분기 랭킹에 도전해 보세요.');
                hex.querySelector('.hex-band-go').textContent = tr('hexLink.go', '로땅 열기 →');
                band.classList.add('has-next');
                band.insertAdjacentElement('afterend', hex);
                // TrueVolumes 홍보 띠(2026-12-06 사장님 — "사이트 하단에 truevolumes.com 홍보 배너"): 함께 운영하는 코인 거래량 분석 사이트.
                // 지도 · 로땅 띠와 같은 높이, 바탕은 TrueVolumes 구글 광고 그림(민스키 거품 곡선, img/tv-banner.jpg) · 글자 로고(#024ad8) — css/site.css .tv-band
                const tv = document.createElement('a');
                tv.className = 'tv-band';
                tv.href = 'https://truevolumes.com/?utm_source=lottodraw&utm_medium=banner&utm_campaign=footer';
                tv.target = '_blank';
                tv.rel = 'noopener';
                tv.innerHTML = '<span class="tv-band-txt"><span class="tv-band-legend"></span><b><span class="tv-band-logo" aria-hidden="true"><svg viewBox="0 0 24 24" width="16" height="16"><path d="M5 16l5-5 3 3 6-6" fill="none" stroke="#fff" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/></svg></span><span><span class="t1">true</span><span class="t2">volumes</span><span class="t3">.com</span></span></b><small></small></span><span class="tv-band-go"></span>';
                tv.querySelector('.tv-band-legend').textContent = tr('tvLink.legend', '함께 운영하는 사이트');
                tv.querySelector('small').textContent = tr('tvLink.sub', '코인 거래량 분석 보고서 — 원화 마켓 전 코인을 매일 아침 · 자정에 분석하고, 지난 결과를 모두 공개 채점합니다.');
                tv.querySelector('.tv-band-go').textContent = tr('tvLink.go', '보러 가기 ↗');
                hex.classList.add('has-next');
                hex.insertAdjacentElement('afterend', tv);
                // 띠 바탕 그림(지도 75KB · LottoHex 98KB)은 화면 가까이 올 때 받는다(2026-12-02 UX 점검 — 쪽을 열자마자 받던 것). css .is-far
                if ('IntersectionObserver' in window) {
                    band.classList.add('is-far'); hex.classList.add('is-far'); tv.classList.add('is-far');
                    const io = new IntersectionObserver(es => es.forEach(e => {
                        if (e.isIntersecting) { e.target.classList.remove('is-far'); io.unobserve(e.target); }
                    }), { rootMargin: '600px 0px' });
                    io.observe(band); io.observe(hex); io.observe(tv);
                }
            }
            // 휴대폰(600px 밑): "판매점 지도"는 메뉴 끝 대신 머리글 오른쪽 위(2026-11-09 사장님). 넓은 화면은 아래 메뉴 그대로 — css/site.css
            const bannerEl = document.querySelector('header.banner');
            if (bannerEl && !bannerEl.querySelector('.banner-map')) {
                const a = document.createElement('a');
                a.className = 'banner-map';
                a.href = base + 'store-map.html';
                a.textContent = tr('nav.map', '판매점 지도');
                a.dataset.i18n = 'nav.map';
                // 두 단추는 한 묶음(.banner-links, 격자 한 칸)에 넣어 좌우 폭을 똑같이 맞춘다(2026-11-11 사장님)
                const links = document.createElement('div');
                links.className = 'banner-links';
                links.appendChild(a);
                bannerEl.appendChild(links);
                // 그 바로 아래 LottoHex(2026-11-11 사장님 — "여기 로땅 버튼도 놓자"). 무엇인지 보이게 작은 "땅따먹기 게임"(지도 모드 단추와 같은 꼴)
                const h = document.createElement('a');
                h.className = 'banner-hex';
                h.href = base + 'lottohex.html';
                h.innerHTML = '<span class="banner-hex-ico" aria-hidden="true"></span><span class="banner-hex-txt">' + tr('brand.hex', '로땅') + '<small></small></span>';
                const sub = h.querySelector('small');
                sub.textContent = tr('nav.hexSub', '땅따먹기 게임');
                sub.dataset.i18n = 'nav.hexSub';
                links.appendChild(h);
            }
            // 메뉴 맨 오른쪽 "판매점 지도"(2026-10-27 사장님 — 생성기 제목 아래 단추를 옮김). 메뉴는 1,300쪽에 박혀 있어 여기서 붙인다
            const navUl = document.querySelector('nav.nav ul');
            if (navUl && !navUl.querySelector('.nav-map')) {
                const li = document.createElement('li');
                li.className = 'nav-map';
                li.innerHTML = '<a></a>';
                li.firstChild.href = base + 'store-map.html';
                li.firstChild.textContent = tr('nav.map', '판매점 지도');
                li.firstChild.dataset.i18n = 'nav.map';   // 언어를 바꾸면 i18n.js 가 다시 쓴다
                // 그 왼쪽에 LottoHex(2026-11-12 사장님 — PC 메뉴 줄 "판매점 지도" 옆). 휴대폰은 머리글 오른쪽 위 묶음(.banner-links)에 있어 여기 것은 감춘다
                const hx = document.createElement('a');
                hx.className = 'nav-hex';
                hx.href = base + 'lottohex.html';
                hx.innerHTML = '<span class="nav-hex-ico" aria-hidden="true"></span><b>' + tr('brand.hex', '로땅') + '</b><small></small>';
                const hs = hx.querySelector('small');
                hs.textContent = tr('nav.hexSub', '땅따먹기 게임');
                hs.dataset.i18n = 'nav.hexSub';
                li.insertBefore(hx, li.firstChild);
                navUl.appendChild(li);
            }
            tabbar(navUl);
            notices();
            fitHead();
        }

        // 휴대폰 머리글 둘째 줄(로그인 · 랭킹 · 5개월 통계 · KO/EN)이 한 줄에 들게(2026-11-30 사장님 — "한영 단추도 위로 올려 넣을 수 있을 것 같은데").
        // 넘치면 차례로 줄인다: ① 언어 단추 여백 ② 랭킹은 🏆 만 ③ 긴 별명은 …(css .banner-right.fit-1 ~ 3). 로그인 단추 · 별명은 나중에 붙어 지켜본다
        function fitHead() {
            const right = document.querySelector('header.banner .banner-right');
            if (!right || !window.matchMedia) return;
            const phone = matchMedia('(max-width: 599px)');
            const STEPS = ['fit-1', 'fit-2', 'fit-3'];
            const fit = () => {
                right.classList.remove(...STEPS);
                const lang = right.querySelector('.lang-switch'), st = right.querySelector('.sticker');
                if (!phone.matches || !lang || !st) return;
                for (const c of STEPS) { if (lang.offsetTop <= st.offsetTop) break; right.classList.add(c); }
            };
            fit();
            new MutationObserver(fit).observe(right, { childList: true, subtree: true, characterData: true });
            window.addEventListener('resize', fit);
            if (document.fonts && document.fonts.ready) document.fonts.ready.then(fit);
        }

        // 휴대폰 아래 메뉴(2026-11-30 사장님 — "메뉴를 아래로 내리기, truevolumes.com 방식"): 위 메뉴(nav.nav)의 링크로 화면 아래 고정 탭을 만든다.
        // 아이콘 + 짧은 이름. 휴대폰(599px 밑)에서만 보이고 그때 위 메뉴를 감춘다(css html.has-tabbar) — 이 파일이 못 돌면 위 메뉴가 그대로 남는다.
        // 메뉴는 1,300쪽에 박혀 있어 여기서 만든다. 판매점 지도 · LottoHex 는 머리글 오른쪽 위에 있어 넣지 않는다
        function tabbar(ul) {
            if (!ul || document.getElementById('tabbar')) return;
            const I = d => '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + d + '</svg>';
            const TAB = {
                'nav.index': ['tab.gen', '생성기', I('<rect x="4" y="4" width="16" height="16" rx="4"/><path d="M9 9h.01M15 9h.01M9 15h.01M15 15h.01M12 12h.01" stroke-width="2.6"/>')],
                'nav.draws': ['tab.draws', '당첨번호', I('<circle cx="6" cy="7" r="2"/><circle cx="6" cy="12" r="2"/><circle cx="6" cy="17" r="2"/><path d="M11 7h9M11 12h9M11 17h9"/>')],
                'nav.topPrize': ['tab.top', 'TOP 50', I('<path d="M8 4h8v5a4 4 0 0 1-8 0zM8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M8 20h8M10 17h4"/>')],
                'nav.tax': ['tab.tax', '실수령액', I('<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8 7h8"/><path d="M8.5 12h.01M12 12h.01M15.5 12h.01M8.5 16h.01M12 16h.01M15.5 16h.01" stroke-width="2.4"/>')],
                'nav.blog': ['tab.blog', '블로그', I('<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9 12h7M9 16h5"/>')],
                'nav.about': ['tab.about', '소개', I('<circle cx="12" cy="12" r="9"/><path d="M12 11v6"/><path d="M12 7.5h.01" stroke-width="2.6"/>')],
            };
            const bar = document.createElement('nav');
            bar.id = 'tabbar';
            bar.className = 'tabbar';
            bar.setAttribute('aria-label', tr('tab.aria', '아래 메뉴'));
            ul.querySelectorAll(':scope > li:not(.nav-map) > a').forEach(a => {
                const t = TAB[a.dataset.i18n];
                const x = document.createElement('a');
                x.href = a.getAttribute('href');
                if (a.getAttribute('aria-current')) x.setAttribute('aria-current', a.getAttribute('aria-current'));
                x.innerHTML = (t ? t[2] : I('<circle cx="12" cy="12" r="3"/>')) + '<span></span>';
                x.lastChild.textContent = t ? tr(t[0], t[1]) : a.textContent.trim();
                bar.appendChild(x);
            });
            if (!bar.children.length) return;
            bar.style.setProperty('--tabs', String(bar.children.length));
            document.body.appendChild(bar);
            // 배포 직후 옛 site.css 를 쥔 브라우저: 모양 없는 메뉴가 페이지 끝에 붙는다 — 그때는 빼고 위 메뉴를 그대로 둔다(다음에 열 때 생긴다)
            if (getComputedStyle(bar).display === 'block') { bar.remove(); return; }
            root.classList.add('has-tabbar');
            // 떠 있는 단추(MAP · 낮/밤 · 채팅)가 읽는 글을 가리지 않게(2026-12-02 UX 점검): 아래로 내려 읽는 동안은 오른쪽으로 비켜 두고,
            // 조금이라도 위로 올리거나 맨 위 근처로 오면 다시 보인다(휴대폰 브라우저 주소창과 같은 움직임). 단추를 없애지는 않는다
            let lastY = window.scrollY, acc = 0;
            window.addEventListener('scroll', () => {
                const y = window.scrollY, d = y - lastY;
                lastY = y;
                acc = (acc > 0) === (d > 0) ? acc + d : d;   // 같은 방향으로 움직인 거리만 모은다(손가락 떨림 무시)
                if (y < 160 || acc < -24) root.classList.remove('fab-away');
                else if (acc > 48) root.classList.add('fab-away');
            }, { passive: true });
        }

        // 공지사항(2026-11-30 사장님 — "메뉴 자리가 부족하니 푸터 등 적절한 자리"): 머리글 종 단추(새 공지가 있으면 빨간 점) · 바닥글 메뉴 끝 "공지사항" ·
        // 첫 화면 머리글 아래 한 줄(새 공지가 있을 때만, × 로 닫음). 목록은 notice.html(notices.json 에서 tools/build-static-stats.js 가 만든다).
        // 읽은 공지는 이 브라우저에 적는다(lottodraw.notice.seen = 가장 최근에 본 공지 번호). 14일이 지난 공지는 새 공지로 알리지 않는다
        function notices() {
            const SEEN = 'lottodraw.notice.seen';
            const page = base + 'notice.html';
            const foot = document.querySelector('footer.footer .footer-nav');
            if (foot && !foot.querySelector('a[href$="notice.html"]')) {
                const li = document.createElement('li');
                li.innerHTML = '<a></a>';
                li.firstChild.href = page;
                li.firstChild.textContent = tr('footer.notice', '공지사항');
                foot.appendChild(li);
            }
            const right = document.querySelector('header.banner .banner-right');
            let bell = null;
            if (right && !right.querySelector('.notice-btn')) {
                bell = document.createElement('a');
                bell.className = 'notice-btn';
                bell.href = page;
                bell.setAttribute('aria-label', tr('notice.title', '공지사항'));
                bell.title = bell.getAttribute('aria-label');
                bell.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 16v-5a6 6 0 0 1 12 0v5l2 2H4z"/><path d="M10 20.5a2 2 0 0 0 4 0"/></svg>';
                const lang = right.querySelector('.lang-switch');
                right.insertBefore(bell, lang || null);
            }
            const onPage = /(^|\/)notice\.html$/.test(location.pathname);
            fetch(base + 'notices.json', { cache: 'no-cache' }).then(r => (r.ok ? r.json() : null)).then(d => {
                const top = d && d.items && d.items[0];
                if (!top) return;
                let seen = '';
                try { seen = localStorage.getItem(SEEN) || ''; } catch (e) { /* 이 페이지에서만 */ }
                const mark = () => { try { localStorage.setItem(SEEN, top.id); } catch (e) { /* 이 페이지에서만 */ } if (bell) bell.classList.remove('is-new'); };
                if (onPage) { mark(); return; }
                const fresh = top.id > seen && Date.now() - Date.parse(top.date + 'T00:00:00+09:00') < 14 * 86400000;
                if (!fresh) return;
                if (bell) { bell.classList.add('is-new'); bell.setAttribute('aria-label', tr('notice.new', '공지사항 (새 공지)')); }
                // 첫 화면에만 한 줄 띠(머리글 바로 아래)
                const home = document.querySelector('main.home-main');
                const head = document.querySelector('header.banner');
                if (!home || !head) return;
                const en = window.I18N && window.I18N.lang === 'en' && top.en ? top.en : top.ko;
                const strip = document.createElement('div');
                strip.className = 'notice-strip';
                strip.innerHTML = '<a><b></b><span></span></a><button type="button">×</button>';
                strip.firstChild.href = page + '#n-' + top.id;
                strip.querySelector('b').textContent = tr('notice.tag', '공지');
                strip.querySelector('span').textContent = (en && en.title) || '';
                strip.lastChild.setAttribute('aria-label', tr('acct.close', '닫기'));
                strip.firstChild.addEventListener('click', mark);
                strip.lastChild.addEventListener('click', () => { mark(); strip.remove(); });
                const nav = document.querySelector('nav.nav');
                (nav || head).insertAdjacentElement('afterend', strip);
                if (getComputedStyle(strip).display !== 'flex') strip.remove();   // 옛 site.css — 다음에 열 때
            }).catch(() => { /* 공지를 못 받으면 단추만 */ });
        }

        // 채팅 말풍선 · 창 바로 위에 앉는다. 채팅은 나중에 붙고(js/account.js → js/chat.js) 열고 닫으면 높이가 바뀌어 지켜본다
        const GAP = 10;
        function place() {
            const box = ['chat-panel', 'chat-fab'].map(id => document.getElementById(id)).find(n => n && !n.hidden && n.offsetHeight);
            if (!box) { btn.style.bottom = ''; btn.style.right = ''; }
            else {
                const cs = getComputedStyle(box);
                btn.style.bottom = (parseFloat(cs.bottom) || 0) + box.offsetHeight + GAP + 'px';
                btn.style.right = cs.right;
            }
            // MAP 단추는 낮/밤 단추 바로 위(같은 줄)
            if (mapFab) {
                const cs = getComputedStyle(btn);
                mapFab.style.bottom = (parseFloat(cs.bottom) || 0) + btn.offsetHeight + GAP + 'px';
                mapFab.style.right = cs.right;
            }
        }
        const seen = new Set();
        const resized = window.ResizeObserver ? new ResizeObserver(place) : null;
        const toggled = new MutationObserver(() => { watch(); place(); });
        function watch() {
            ['chat-panel', 'chat-fab'].forEach(id => {
                const n = document.getElementById(id);
                if (!n || seen.has(n)) return;
                seen.add(n);
                if (resized) resized.observe(n);
                toggled.observe(n, { attributes: true, attributeFilter: ['hidden'] });
            });
        }
        toggled.observe(document.body, { childList: true });
        window.addEventListener('resize', place);
        watch();
        place();
    }
})();
