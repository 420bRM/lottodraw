#!/usr/bin/env node
// 화면 재기: 페이지마다 여러 폭으로 전체 화면을 찍고, 규칙 점검에 쓰는 값을 잰다.
//
// 쓰는 법
//   node audit.cjs OUT_DIR [--serve DIR] [--widths 1440,390,320] [--buttons '다운로드|상담'] URL [URL ...]
//   --serve DIR   라이브가 막힐 때 http://local.test/… 주소를 DIR 의 파일로 내준다(다른 주소는 막음).
//                 file:// 주소도 그대로 받는다.
//   --widths      찍을 폭(기본 1440,390,320). 600 보다 좁으면 휴대폰(터치 · 844 높이)으로 띄운다.
//   --buttons     위치를 잴 링크 · 단추 글의 정규식(기본 다운로드|상담|문의|신청|결제|카카오).
//
// 결과: OUT_DIR/<페이지>-<폭>.png, OUT_DIR/info.json
//   ov       페이지 가로 넘침(px, 0 이어야 함)
//   fsz      그려진 글자 크기별 요소 수
//   color    글자색별로 쓰인 크기 — 회색이 어느 크기에 쓰였는지 본다
//   lh       글자 크기별로 쓰인 행간 비율
//   off4     4의 배수가 아닌 여백 · 사이(최대 15곳)
//   clipped  가로로 밀어야 하는 상자: 넘친 px 와 앞 글
//   h1       높이 · 글자 크기 · 줄 수
//   head     header 높이
//   btn      행동 링크 · 단추의 글 · 위치(y) · 높이
//   H        페이지 높이
// 값이 맞는지는 그 프로젝트 규칙 문서로 판단한다. 이 스크립트는 재기만 한다.
let chromium;
try { ({ chromium } = require('playwright')); } catch (e) { ({ chromium } = require('/opt/node22/lib/node_modules/playwright')); }
const fs = require('fs'), path = require('path');

const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(k); if (i < 0) return d; const v = argv[i + 1]; argv.splice(i, 2); return v; };
const SERVE = opt('--serve', null);
const WIDTHS = opt('--widths', '1440,390,320').split(',').map(Number);
const BTN = opt('--buttons', '다운로드|상담|문의|신청|결제|카카오');
const [OUT, ...URLS] = argv;
if (!OUT || !URLS.length) { console.error('쓰는 법: node audit.cjs OUT_DIR [--serve DIR] [--widths …] [--buttons …] URL …'); process.exit(1); }

(async () => {
  const b = await chromium.launch(); fs.mkdirSync(OUT, { recursive: true });
  const info = {};
  for (const url of URLS) for (const w of WIDTHS) {
    const ctx = await b.newContext({ viewport: { width: w, height: w < 600 ? 844 : 900 }, isMobile: w < 600, hasTouch: w < 600 });
    if (SERVE) await ctx.route('**/*', r => {
      const u = new URL(r.request().url());
      if (u.protocol === 'file:') return r.continue();
      if (u.hostname !== 'local.test') return r.abort();
      let f = path.join(SERVE, decodeURIComponent(u.pathname));
      if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html');
      if (!fs.existsSync(f)) return r.fulfill({ status: 404, body: 'not found' });
      return r.fulfill({ path: f });
    });
    const p = await ctx.newPage();
    try { await p.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 }); }
    catch (e) { info[url + ' @' + w] = { error: String(e.message || e).split('\n')[0] }; await ctx.close(); continue; }
    await p.waitForTimeout(1500);
    const u = new URL(url);
    const n = (((u.protocol === 'file:' ? path.basename(u.pathname) : u.pathname.replace(/^\/|\/$/g, '')) + u.hash).replace(/\W+/g, '_') || 'index') + '-' + w;
    await p.screenshot({ path: path.join(OUT, n + '.png'), fullPage: true });
    info[n] = await p.evaluate((BTN) => {
      const txt = e => [...e.childNodes].filter(x => x.nodeType === 3).map(x => x.textContent).join('').trim();
      const fsz = {}, color = {}, lh = {}, off4 = new Set();
      const SP = ['marginTop', 'marginBottom', 'marginLeft', 'marginRight', 'paddingTop', 'paddingBottom', 'paddingLeft', 'paddingRight', 'rowGap', 'columnGap'];
      [...document.querySelectorAll('body *')].forEach(e => {
        const c = getComputedStyle(e); if (c.display === 'none' || c.visibility === 'hidden') return;
        const who = e.tagName.toLowerCase() + (typeof e.className === 'string' && e.className ? '.' + e.className.trim().split(/\s+/)[0] : '');
        SP.forEach(k => { const v = parseFloat(c[k]); if (v && Math.abs(v % 4) > 0.01) off4.add(k + ' ' + v + ' ' + who + ' "' + txt(e).slice(0, 12) + '"'); });
        const t = txt(e); if (!t) return;
        fsz[c.fontSize] = (fsz[c.fontSize] || 0) + 1;
        (color[c.color] = color[c.color] || new Set()).add(c.fontSize);
        const r = c.lineHeight === 'normal' ? 'normal' : (parseFloat(c.lineHeight) / parseFloat(c.fontSize)).toFixed(2);
        (lh[c.fontSize] = lh[c.fontSize] || new Set()).add(r);
      });
      const clipped = [...document.querySelectorAll('body *')].filter(e => e.scrollWidth > e.clientWidth + 1 && /auto|scroll|hidden/.test(getComputedStyle(e).overflowX))
        .map(e => e.tagName.toLowerCase() + ' ' + (e.scrollWidth - e.clientWidth) + 'px "' + (e.innerText || '').slice(0, 24).replace(/\s+/g, ' ') + '"').slice(0, 8);
      const h1 = document.querySelector('h1'), hd = document.querySelector('header');
      const h1i = h1 ? (() => { const r = h1.getBoundingClientRect(), c = getComputedStyle(h1); const l = parseFloat(c.lineHeight) || parseFloat(c.fontSize) * 1.2; return Math.round(r.height) + 'px ' + c.fontSize + ' ' + Math.round(r.height / l) + '줄'; })() : null;
      const re = new RegExp(BTN);
      const btn = [...document.querySelectorAll('a, button')].filter(a => re.test(a.textContent) && a.getBoundingClientRect().height > 0)
        .map(a => { const r = a.getBoundingClientRect(); return a.textContent.replace(/\s+/g, ' ').trim().slice(0, 30) + ' @y' + Math.round(r.top + scrollY) + ' h' + Math.round(r.height); }).slice(0, 12);
      const S = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, [...v].join(' ')]));
      return { ov: document.documentElement.scrollWidth - innerWidth, fsz, color: S(color), lh: S(lh), off4: [...off4].slice(0, 15), clipped, h1: h1i, head: hd ? Math.round(hd.getBoundingClientRect().height) : null, btn, H: document.documentElement.scrollHeight };
    }, BTN);
    await ctx.close();
  }
  fs.writeFileSync(path.join(OUT, 'info.json'), JSON.stringify(info, null, 1));
  for (const [k, v] of Object.entries(info)) console.log(k, v.error ? 'ERROR ' + v.error : `ov ${v.ov} · head ${v.head} · h1 ${v.h1} · 밀리는 상자 ${v.clipped.length} · 배수 밖 간격 ${v.off4.length} · H ${v.H}`);
  await b.close();
})();
