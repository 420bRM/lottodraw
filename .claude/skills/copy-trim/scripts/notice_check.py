#!/usr/bin/env python3
"""공지 덜어내기 점검 (copy-trim 스킬 1절).

쓰는 법: python3 -I notice_check.py <notices.json> [--days 14] [--all]
  TrueVolumes 형식({"notices": [{title, body[], date, ...}]})과
  lottodraw 형식({"items": [{date, ko: {title, body[]}, ...}]})을 함께 읽는다.
  기본은 최근 60일 공지만 본다(--all 이면 전부). 찾은 것은 후보이고, 읽고 판단한다.
종료 코드: 후보가 있으면 1, 없으면 0.
"""
import json
import re
import sys
from datetime import date

NO_NOTICE = ['띠', '배너', '로고', '링크', '색', '글자', '회색', '배치', '다듬', '고침', '고쳤', '버그', '속도',
             '캐시', '버전', '이름 표기', '함께 운영', '레이아웃', '디자인']
REPORT_TITLE = re.compile(r'(되었습니다|됐습니다|더했습니다|바꿨습니다|바뀌었습니다|생겼습니다|했습니다)\s*$')
SENT_END = re.compile(r'(니다|니까|요)[.!?]?(?=\s|$)')


def load(path):
    d = json.load(open(path, encoding='utf-8'))
    rows = []
    if isinstance(d, dict) and 'notices' in d:
        for n in d['notices']:
            if n.get('src') in ('changelog', 'listing'):
                continue
            rows.append((n.get('id'), n.get('date', ''), n.get('title', ''), n.get('body') or []))
    elif isinstance(d, dict) and 'items' in d:
        for n in d['items']:
            ko = n.get('ko') or {}
            rows.append((n.get('id'), n.get('date', ''), ko.get('title', ''), ko.get('body') or []))
    else:
        sys.exit('알 수 없는 공지 형식입니다: %s' % path)
    return rows


def sentences(body):
    text = ' '.join(body if isinstance(body, list) else [body])
    return len(SENT_END.findall(text)) or (1 if text.strip() else 0)


def keys(title):
    """같은 기능을 가리키는 표지: 그림 문자와 따옴표 속 이름."""
    emo = set(ch for ch in title if ord(ch) > 0x2600 and not ('가' <= ch <= '힣')
              and ch not in '️︎‍' and not ('㄰' <= ch <= '㆏'))
    quoted = set(re.findall(r"['‘“\"]([^'’”\"]{2,20})['’”\"]", title))
    return emo | quoted


def day(s):
    try:
        y, m, dd = (int(x) for x in s[:10].split('-'))
        return date(y, m, dd)
    except Exception:
        return None


def main():
    args = sys.argv[1:]
    if not args:
        sys.exit(__doc__)
    days = int(args[args.index('--days') + 1]) if '--days' in args else 14
    rows = load(args[0])
    today = max((day(r[1]) for r in rows if day(r[1])), default=date.today())
    if '--all' not in args:
        rows = [r for r in rows if day(r[1]) and (today - day(r[1])).days <= 60]
    found = []
    for i, (nid, dt, title, body) in enumerate(rows):
        n = sentences(body)
        if n > 2:
            found.append((nid, '본문 %d문장 — 두 문장 이내로' % n, title))
        hit = [w for w in NO_NOTICE if w in title]
        if hit:
            found.append((nid, '공지하지 않는 갈래일 수 있음(%s)' % ', '.join(hit), title))
        if REPORT_TITLE.search(title):
            found.append((nid, '작업 보고형 제목 — 할 수 있게 된 것을 명사형으로', title))
        for nid2, dt2, title2, _ in rows[i + 1:]:
            a, b = day(dt), day(dt2)
            if a and b and abs((a - b).days) <= days and keys(title) & keys(title2):
                found.append((nid, '%d일 안 같은 기능 공지(%s) — 한 건으로' % (days, nid2), title))
    for nid, why, title in found:
        print('%s\t%s\t%s' % (nid, why, title))
    print('후보 %d건' % len(found))
    sys.exit(1 if found else 0)


if __name__ == '__main__':
    main()
