#!/usr/bin/env python3
"""디자인 캔버스 .dc.html 을 정적 HTML 로 푼다 — 화면 배치 · 글자 · 간격을 재려는 것.

쓰는 법:
    python3 -I flatten_dc.py SRC.dc.html OUT.html [DATA.json]

- <helmet> 안을 <head> 로 옮긴다(Google Fonts 링크는 뺀다: 세션 프록시에 막혀 기다리기만 함).
- <sc-for list="{{목록}}" as="v"> … </sc-for> 를 DATA 의 목록으로 펼친다(한 겹만).
- {{값}} · {{v.키}} 를 DATA 로 채운다. 못 찾은 자리는 그대로 둔다.
- DATA.json 은 캔버스 스크립트의 renderVals() 가 돌려주는 객체를 JSON 으로 옮긴 것. 없으면 {}.
- <dc-import> 로 다른 캔버스를 품은 파일은 풀지 못한다. 품은 원본을 직접 풀어 원하는 폭으로 찍는다.
- 캔버스 전용 글꼴 주소(/_blob/…)는 밖에서 열리지 않아 대체 글꼴로 그려진다. 글자 폭에 달린 판단은 표시해 둔다.
"""
import html
import json
import re
import sys

if len(sys.argv) < 3:
    sys.exit(__doc__)
src, out = sys.argv[1], sys.argv[2]
data = json.load(open(sys.argv[3], encoding='utf-8')) if len(sys.argv) > 3 else {}
s = open(src, encoding='utf-8').read()

helmet = re.search(r'<helmet>(.*?)</helmet>', s, re.S)
head = helmet.group(1) if helmet else ''
head = re.sub(r'<link[^>]+fonts\.(googleapis|gstatic)[^>]*>', '', head)
m = re.search(r'</helmet>(.*?)</x-dc>', s, re.S) or re.search(r'<x-dc>(.*?)</x-dc>', s, re.S)
if not m:
    sys.exit('x-dc 본문을 찾지 못했습니다: ' + src)
body = m.group(1)


def fill(text, scope):
    def rep(mm):
        v = scope
        for k in mm.group(1).strip().split('.'):
            v = v.get(k) if isinstance(v, dict) else None
        return html.escape(str(v)) if v is not None else mm.group(0)
    return re.sub(r'\{\{\s*([\w.]+)\s*\}\}', rep, text)


def expand(text, scope):
    pat = re.compile(r'<sc-for list="\{\{(\w+)\}\}" as="(\w+)"[^>]*>(.*?)</sc-for>', re.S)

    def rep(mm):
        items, var, inner = scope.get(mm.group(1), []), mm.group(2), mm.group(3)
        return ''.join(fill(inner, dict(scope, **{var: it})) for it in items)
    return fill(pat.sub(rep, text), scope)


open(out, 'w', encoding='utf-8').write(
    '<!doctype html><html lang="ko"><head><meta charset="utf-8">'
    '<meta name="viewport" content="width=device-width,initial-scale=1">'
    + head + '</head><body>' + expand(body, data) + '</body></html>')
left = len(re.findall(r'\{\{\s*[\w.]+\s*\}\}', open(out, encoding='utf-8').read()))
print(out, '· 채우지 못한 {{값}}', left, '곳')
