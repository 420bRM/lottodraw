// 백서 HTML → PDF: node build.cjs <html> <pdf> <글꼴 폴더>
// 글꼴 폴더에 둘 것: google/fonts(ofl)의 NanumMyeongjo-Regular · Bold, NanumGothic-Regular, NanumGothicCoding-Regular, STIXTwoMath-Regular (.ttf)
//                  + 우분투 fonts-urw-base35 의 C059-Bold.otf. HTML 안의 FONTS/ 를 이 폴더로 바꿔 인쇄한다.
const { chromium } = require('playwright'); const fs = require('fs'), path = require('path');
(async () => { const [src, out, fonts] = process.argv.slice(2);
  const html = fs.readFileSync(src, 'utf8').replaceAll('FONTS/', 'file://' + path.resolve(fonts) + '/');
  const tmp = path.resolve(out) + '.tmp.html'; fs.writeFileSync(tmp, html);
  const b = await chromium.launch(); const p = await b.newPage(); await p.goto('file://' + tmp); await p.evaluate(() => document.fonts.ready);
  await p.pdf({ path: out, preferCSSPageSize: true, displayHeaderFooter: true, headerTemplate: '<span></span>', tagged: true, outline: true,
    footerTemplate: '<div style="width:100%;text-align:center;font:10pt \'Liberation Serif\',serif;padding-bottom:10mm;color:#000"><span class="pageNumber"></span></div>' });
  await b.close(); fs.unlinkSync(tmp); })();
