#!/usr/bin/env node
// 상호작용 · 접근성 점검(웹 인터페이스 점검표 4b 절의 기계로 잴 수 있는 것): 누르는 자리 크기, 휴대폰 입력칸 글자,
// 키보드 초점이 보이는지, 이미지 alt · lazy, 문서 제목 · lang, 화면 오류, axe(WCAG 2.2 AA + best-practice).
//
// 쓰는 법
//   node a11y.cjs OUT_DIR [--serve DIR] [--widths 390,1440] [--tabs 10] URL [URL ...]
//   --serve DIR   http://local.test/… 를 DIR 의 파일로 내준다(라이브가 막힐 때)
//   --tabs N      Tab 을 N 번 눌러 초점이 가는 곳과 초점 표시(테두리 · 그림자)가 보이는지 본다(기본 10)
// axe-core 가 없으면 임시 폴더에 받아 쓴다(npm). 결과: OUT_DIR/a11y.json, 화면에 요약.
let chromium;
try { ({ chromium } = require('playwright')); } catch (e) { ({ chromium } = require('/opt/node22/lib/node_modules/playwright')); }
const fs = require('fs'), path = require('path'), os = require('os'), { execSync } = require('child_process');

const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(k); if (i < 0) return d; const v = argv[i + 1]; argv.splice(i, 2); return v; };
const SERVE = opt('--serve', null), WIDTHS = opt('--widths', '390,1440').split(',').map(Number), TABS = +opt('--tabs', '10');
const [OUT, ...URLS] = argv;
if (!OUT || !URLS.length) { console.error('쓰는 법: node a11y.cjs OUT_DIR [--serve DIR] [--widths 390,1440] [--tabs 10] URL …'); process.exit(1); }

function axeSource() {
  const tries = [() => require.resolve('axe-core/axe.min.js'), () => require.resolve('axe-core/axe.min.js', { paths: [process.cwd()] })];
  for (const t of tries) { try { return fs.readFileSync(t(), 'utf8'); } catch (e) {} }
  const dir = path.join(os.tmpdir(), 'ui-review-axe');
  const f = path.join(dir, 'node_modules/axe-core/axe.min.js');
  if (!fs.existsSync(f)) { fs.mkdirSync(dir, { recursive: true }); execSync('npm install --silent --no-audit --no-fund --prefix ' + JSON.stringify(dir) + ' axe-core', { stdio: 'ignore' }); }
  return fs.readFileSync(f, 'utf8');
}

const probe = () => {
  const vis = e => { const r = e.getBoundingClientRect(), c = getComputedStyle(e); return r.width > 0 && r.height > 0 && c.visibility !== 'hidden' && c.display !== 'none'; };
  const label = e => (e.getAttribute('aria-label') || e.textContent || e.name || e.placeholder || e.getAttribute('title') || '').replace(/\s+/g, ' ').trim().slice(0, 24);
  const tap = [...document.querySelectorAll('a[href], button, input:not([type=hidden]), select, textarea, [role=button], summary')].filter(vis)
    .map(e => { const r = e.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), t: label(e) }; });
  const inputs = [...document.querySelectorAll('input:not([type=hidden]):not([type=checkbox]):not([type=radio]), select, textarea')].filter(vis)
    .map(e => ({ n: e.name || e.id || e.type, fs: parseFloat(getComputedStyle(e).fontSize), label: !!(e.labels && e.labels.length) || !!e.getAttribute('aria-label') }));
  const imgs = [...document.querySelectorAll('img')];
  const below = imgs.filter(i => i.getBoundingClientRect().top > innerHeight * 1.5);
  return {
    title: document.title, lang: document.documentElement.lang,
    tap: tap.length, lt24: tap.filter(s => s.w < 24 || s.h < 24).length, lt44: tap.filter(s => s.w < 44 || s.h < 44).length,
    lt24ex: tap.filter(s => s.w < 24 || s.h < 24).slice(0, 6).map(s => `${s.t} ${s.w}×${s.h}`),
    inputs, inputLt16: inputs.filter(i => i.fs < 16).length, inputNoLabel: inputs.filter(i => !i.label).length,
    imgs: imgs.length, noAlt: imgs.filter(i => !i.hasAttribute('alt')).length, noSize: imgs.filter(i => !i.getAttribute('width') && !i.getAttribute('height') && !i.style.aspectRatio).length,
    belowFoldNotLazy: below.filter(i => i.loading !== 'lazy').length,
  };
};

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const AXE = axeSource();
  const b = await chromium.launch();
  const R = {};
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
    const p = await ctx.newPage(); const errs = [];
    p.on('pageerror', e => errs.push(String(e).slice(0, 120)));
    p.on('console', m => { if (m.type() === 'error') errs.push('console: ' + m.text().slice(0, 120)); });
    const key = url.replace(/^https?:\/\/[^/]+/, '') + ' @' + w;
    try { await p.goto(url, { waitUntil: 'load', timeout: 60000 }); } catch (e) { R[key] = { error: String(e.message || e).split('\n')[0] }; await ctx.close(); continue; }
    await p.waitForTimeout(1500);
    const m = await p.evaluate(probe);
    await p.addScriptTag({ content: AXE });
    m.axe = await p.evaluate(async () => {
      const r = await axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa', 'best-practice'] } });
      return r.violations.map(v => ({ id: v.id, impact: v.impact, n: v.nodes.length, ex: v.nodes[0] && v.nodes[0].target.join(' ').slice(0, 60), help: v.help }));
    });
    const focus = [];
    if (w >= 600) {
      for (let i = 0; i < TABS; i++) {
        await p.keyboard.press('Tab');
        focus.push(await p.evaluate(() => {
          const e = document.activeElement; if (!e || e === document.body) return { t: '(body)', shown: false };
          const c = getComputedStyle(e), r = e.getBoundingClientRect();
          const shown = (c.outlineStyle !== 'none' && parseFloat(c.outlineWidth) > 0) || (c.boxShadow && c.boxShadow !== 'none');
          return { t: (e.getAttribute('aria-label') || e.textContent || e.tagName).replace(/\s+/g, ' ').trim().slice(0, 20), shown, onScreen: r.bottom > 0 && r.top < innerHeight };
        }));
      }
    }
    m.focus = focus; m.focusHidden = focus.filter(f => !f.shown).length; m.errors = errs.slice(0, 5);
    R[key] = m;
    await ctx.close();
  }
  fs.writeFileSync(path.join(OUT, 'a11y.json'), JSON.stringify(R, null, 1));
  for (const [k, m] of Object.entries(R)) {
    if (m.error) { console.log(k, 'ERROR', m.error); continue; }
    console.log(`${k} · 제목 '${m.title.slice(0, 30)}' lang=${m.lang || '없음'} · 누르는 자리 ${m.tap}개 중 24px 미만 ${m.lt24} · 44px 미만 ${m.lt44} · 입력칸 16px 미만 ${m.inputLt16}/${m.inputs.length} · 이름 없는 입력칸 ${m.inputNoLabel} · 이미지 alt 없음 ${m.noAlt}/${m.imgs} · 화면 아래인데 lazy 아님 ${m.belowFoldNotLazy}` + (m.focus.length ? ` · Tab ${m.focus.length}번 중 초점 안 보임 ${m.focusHidden}` : '') + ` · 오류 ${m.errors.length}`);
    for (const v of m.axe) console.log(`   axe ${v.impact} ${v.id} ×${v.n} (${v.ex})`);
  }
  await b.close();
})();
