#!/usr/bin/env node
// 속도 재기: 첫 화면(첫 방문) · 화면 전환을 느린 망 · 느린 CPU 로 여러 번 재고 중앙값을 낸다.
//
// 쓰는 법
//   node perf.cjs OUT_DIR [옵션] URL [URL ...]
//   --root DIR        라이브 대신 DIR 을 이 스크립트가 띄운 시험 서버(gzip)로 연다. URL 은 '/경로' 로 준다.
//                     (Playwright route 로 내주면 망 늦추기가 먹지 않아서 진짜 서버를 띄운다)
//   --net slow|fast|none   slow = 1.6Mbps · 150ms (느린 4G), fast = 9Mbps · 60ms (빠른 4G). 기본 slow
//   --cpu 4           CPU 늦추기 배수(기본 4, 휴대폰 어림)
//   --width 390       화면 폭(기본 390, 600 보다 좁으면 휴대폰)
//   --runs 3          같은 측정을 몇 번 해 중앙값을 낼지(기본 3)
//   --wait SEL        첫 화면에서 '보였다'고 볼 요소(예: 첫 카드). 그 요소가 보인 시각을 잰다
//   --hash '#x'       첫 화면 뒤 한 페이지 안 화면 전환: location.hash 를 바꾸고 --after 가 보일 때까지
//   --click SEL       첫 화면 뒤 SEL 을 눌러 --after 가 보일 때까지(탭 · 단추)
//   --after SEL       전환이 끝났다고 볼 요소
//   --then URL        첫 화면 뒤 다른 페이지로 넘어가는 전환(캐시가 찬 상태로 그 페이지 첫 화면을 잼)
//
// 결과(중앙값, ms · KB): ttfb, fcp, lcp(+ 요소), wait(--wait 요소가 보인 때), cls, 긴 작업(50ms 넘는 작업 수 · 가장 긴 것 · 합),
//   받은 양(전체 · 종류별, 망에서 받은 압축 크기), 요청 수, 전환(ms · 그동안 긴 작업)
// 절대값은 실제 CDN(brotli · HTTP/2 · 가까운 서버)과 다르다. 고치기 전 · 뒤를 같은 조건으로 견주는 데 쓴다.
let chromium;
try { ({ chromium } = require('playwright')); } catch (e) { ({ chromium } = require('/opt/node22/lib/node_modules/playwright')); }
const fs = require('fs'), path = require('path'), http = require('http'), zlib = require('zlib');

const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(k); if (i < 0) return d; const v = argv[i + 1]; argv.splice(i, 2); return v; };
const ROOT = opt('--root', null), NET = opt('--net', 'slow'), CPU = +opt('--cpu', '4'), W = +opt('--width', '390'), RUNS = +opt('--runs', '3');
const WAIT = opt('--wait', null), HASH = opt('--hash', null), CLICK = opt('--click', null), AFTER = opt('--after', null), THEN = opt('--then', null);
const [OUT, ...URLS] = argv;
if (!OUT || !URLS.length) { console.error('쓰는 법: node perf.cjs OUT_DIR [--root DIR] [--net slow|fast|none] [--cpu 4] [--runs 3] [--wait SEL] [--hash #x|--click SEL --after SEL] [--then URL] URL …'); process.exit(1); }
const NETS = { slow: { latency: 150, downloadThroughput: 1.6e6 / 8, uploadThroughput: 750e3 / 8 }, fast: { latency: 60, downloadThroughput: 9e6 / 8, uploadThroughput: 1.5e6 / 8 } };

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.avif': 'image/avif', '.gif': 'image/gif', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.woff': 'font/woff', '.txt': 'text/plain', '.xml': 'application/xml' };
function serve(root) {
  const srv = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    let f = path.join(root, p);
    if (!f.startsWith(path.resolve(root))) { res.writeHead(403); return res.end(); }
    if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html');
    if (!fs.existsSync(f) && fs.existsSync(f + '.html')) f += '.html';
    if (!fs.existsSync(f)) { res.writeHead(404); return res.end('not found'); }
    const ext = path.extname(f).toLowerCase(), type = TYPES[ext] || 'application/octet-stream';
    const body = fs.readFileSync(f), zip = /text|javascript|json|svg|xml/.test(type) && /gzip/.test(req.headers['accept-encoding'] || '');
    res.writeHead(200, { 'content-type': type, 'cache-control': 'no-cache', ...(zip ? { 'content-encoding': 'gzip' } : {}) });
    res.end(zip ? zlib.gzipSync(body) : body);
  });
  return new Promise(r => srv.listen(0, '127.0.0.1', () => r(srv)));
}

const INIT = () => {
  window.__pf = { lcp: 0, lcpEl: '', cls: 0, lt: [] };
  try { new PerformanceObserver(l => { for (const e of l.getEntries()) { __pf.lcp = e.startTime; const el = e.element; __pf.lcpEl = el ? el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (typeof el.className === 'string' && el.className ? '.' + el.className.trim().split(/\s+/)[0] : '') : ''; } }).observe({ type: 'largest-contentful-paint', buffered: true }); } catch (e) {}
  try { new PerformanceObserver(l => { for (const e of l.getEntries()) if (!e.hadRecentInput) __pf.cls += e.value; }).observe({ type: 'layout-shift', buffered: true }); } catch (e) {}
  try { new PerformanceObserver(l => { for (const e of l.getEntries()) __pf.lt.push([e.startTime, e.duration]); }).observe({ type: 'longtask', buffered: true }); } catch (e) {}
};
const seen = sel => new Promise(res => { const t = performance.now(); const chk = () => { const e = document.querySelector(sel); if (e && e.getBoundingClientRect().height > 0) return res(performance.now()); if (performance.now() - t > 60000) return res(-1); requestAnimationFrame(chk); }; chk(); });
const ltSum = (lt, from = 0, to = 1e12) => { const x = lt.filter(([s]) => s >= from && s <= to).map(([, d]) => d); return { n: x.length, max: Math.round(Math.max(0, ...x)), sum: Math.round(x.reduce((a, b) => a + b, 0)) }; };

async function throttle(page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Network.enable');
  if (NETS[NET]) await cdp.send('Network.emulateNetworkConditions', { offline: false, ...NETS[NET] });
  if (CPU > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU });
  const net = { bytes: 0, byType: {}, req: 0 }, types = {};
  cdp.on('Network.responseReceived', e => { types[e.requestId] = (e.type || 'Other').toLowerCase(); });
  cdp.on('Network.loadingFinished', e => { const t = types[e.requestId] || 'other'; net.req++; net.bytes += e.encodedDataLength; net.byType[t] = (net.byType[t] || 0) + e.encodedDataLength; });
  return net;
}
async function firstView(page, url, net) {
  const b0 = net.bytes, r0 = net.req, t0 = { ...net.byType };
  await page.goto(url, { waitUntil: 'load', timeout: 180000 });
  const wait = WAIT ? await page.evaluate(seen, WAIT) : null;
  await page.waitForTimeout(3000);
  const m = await page.evaluate(() => { const n = performance.getEntriesByType('navigation')[0] || {}; const fcp = (performance.getEntriesByName('first-contentful-paint')[0] || {}).startTime; return { ttfb: Math.round(n.responseStart || 0), fcp: Math.round(fcp || 0), dcl: Math.round(n.domContentLoadedEventEnd || 0), load: Math.round(n.loadEventEnd || 0), lcp: Math.round(__pf.lcp), lcpEl: __pf.lcpEl, cls: Math.round(__pf.cls * 1000) / 1000, lt: __pf.lt }; });
  const byType = {}; for (const [k, v] of Object.entries(net.byType)) { const d = v - (t0[k] || 0); if (d > 0) byType[k] = Math.round(d / 1024); }
  return { ttfb: m.ttfb, fcp: m.fcp, lcp: m.lcp, lcpEl: m.lcpEl, wait: wait == null ? null : Math.round(wait), dcl: m.dcl, load: m.load, cls: m.cls, longtask: ltSum(m.lt), kb: Math.round((net.bytes - b0) / 1024), req: net.req - r0, kbByType: byType };
}
async function transition(page) {
  if (!AFTER) throw new Error('--hash · --click 에는 --after 가 필요합니다');
  await page.waitForTimeout(1000);
  const r = await page.evaluate(async ([HASH, CLICK, AFTER]) => {
    const pre = document.querySelector(AFTER), already = !!(pre && pre.getBoundingClientRect().height > 0);
    const t0 = performance.now();
    if (HASH) location.hash = HASH; else document.querySelector(CLICK).click();
    const t1 = await new Promise(res => { const chk = () => { const e = document.querySelector(AFTER); if (e && e.getBoundingClientRect().height > 0) return res(performance.now()); if (performance.now() - t0 > 60000) return res(-1); requestAnimationFrame(chk); }; requestAnimationFrame(chk); });
    await new Promise(res => setTimeout(res, 1500));
    return { t0, t1, lt: __pf.lt, already };
  }, [HASH, CLICK, AFTER]);
  if (r.already) console.warn('주의: --after 요소가 전환 전에 이미 보입니다. 새 화면에만 있는 요소로 바꿔야 전환 시간이 맞습니다:', AFTER);
  return { ms: r.t1 < 0 ? -1 : Math.round(r.t1 - r.t0), longtask: ltSum(r.lt, r.t0, r.t1 + 1500) };
}
const med = a => { const x = a.filter(v => typeof v === 'number' && v >= 0).sort((p, q) => p - q); return x.length ? x[Math.floor((x.length - 1) / 2)] : null; };
function summarize(runs) {
  const o = {};
  for (const k of Object.keys(runs[0])) {
    const v = runs[0][k];
    if (typeof v === 'number' || v === null) o[k] = med(runs.map(r => r[k]));
    else if (k === 'longtask') o[k] = { n: med(runs.map(r => r[k].n)), max: med(runs.map(r => r[k].max)), sum: med(runs.map(r => r[k].sum)) };
    else if (k === 'kbByType') { const ks = new Set(runs.flatMap(r => Object.keys(r[k]))); o[k] = Object.fromEntries([...ks].map(t => [t, med(runs.map(r => r[k][t] || 0))])); }
    else if (typeof v === 'object' && v) o[k] = summarize(runs.map(r => r[k]));
    else o[k] = v;
  }
  return o;
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const srv = ROOT ? await serve(ROOT) : null;
  const base = srv ? 'http://127.0.0.1:' + srv.address().port : '';
  const b = await chromium.launch();
  const res = { net: NET, cpu: CPU, width: W, runs: RUNS, pages: {} };
  for (const u of URLS) {
    const url = base + u, runs = [];
    for (let i = 0; i < RUNS; i++) {
      const ctx = await b.newContext({ viewport: { width: W, height: W < 600 ? 844 : 900 }, isMobile: W < 600, hasTouch: W < 600 });
      await ctx.addInitScript(INIT);
      const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(String(e).slice(0, 120)));
      const net = await throttle(page);
      try {
        const r = { first: await firstView(page, url, net) };
        if (HASH || CLICK) r.transition = await transition(page);
        if (THEN) { const p2 = await ctx.newPage(); const n2 = await throttle(p2); r.then = await firstView(p2, base + THEN, n2); }
        if (errs.length) r.errors = errs.slice(0, 3).join(' | ');
        runs.push(r);
      } catch (e) { runs.push({ error: String(e.message || e).split('\n')[0] }); }
      await ctx.close();
    }
    const ok = runs.filter(r => !r.error);
    res.pages[u] = { median: ok.length ? summarize(ok.map(({ errors, ...r }) => r)) : null, runs };
    const m = res.pages[u].median;
    if (!m) { console.log(u, 'ERROR', runs[0].error); continue; }
    const f = m.first;
    console.log(`${u} [${NET} · CPU ${CPU}배 · ${W}px · ${ok.length}회 중앙값] fcp ${f.fcp} · lcp ${f.lcp} (${f.lcpEl})${f.wait != null ? ' · wait ' + f.wait : ''} · 긴 작업 ${f.longtask.n}개 최장 ${f.longtask.max} 합 ${f.longtask.sum} · ${f.kb}KB ${f.req}건 · cls ${f.cls}`);
    if (m.transition) console.log(`  전환 ${m.transition.ms}ms · 그동안 긴 작업 ${m.transition.longtask.n}개 최장 ${m.transition.longtask.max}`);
    if (m.then) console.log(`  다음 페이지 fcp ${m.then.fcp} · lcp ${m.then.lcp} · ${m.then.kb}KB`);
  }
  fs.writeFileSync(path.join(OUT, 'perf.json'), JSON.stringify(res, null, 1));
  await b.close(); if (srv) srv.close();
})();
