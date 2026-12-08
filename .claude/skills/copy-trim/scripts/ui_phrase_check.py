#!/usr/bin/env python3
"""화면 글 덜어내기 점검 (copy-trim 스킬 2절).

쓰는 법: python3 -I ui_phrase_check.py <파일 또는 폴더 …>
  .html · .js · .md · .json 안의 한국어 화면 글에서 '보면 아는 것' 후보를 찾는다:
  조작법, 등급 나열, 저장 위치, 로드맵 · 앞날, '자세히' 단추.
  코드 주석 줄(//, /*, #, <!--)은 건너뛴다. 후보일 뿐이니 화면에서 확인하고 판단한다.
종료 코드: 늘 0 (경고만).
"""
import os
import re
import sys

PATTERNS = [
    ('조작법', re.compile(r'(끌면|끌어|드래그하면|두 손가락|핀치|스크롤하면|\+ ?단추로|누르면 [^.。"\']{0,30}(볼|바꿀|열|옮길) 수 있습니다)')),
    ('등급 나열', re.compile(r'누구나[^.。"\']{0,40}로그인하면[^.。"\']{0,80}(유료|구독|결제)')),
    ('저장 위치', re.compile(r'(이 기기에만|이 브라우저에만)')),
    ('로드맵 · 앞날', re.compile(r'(로드맵|앞으로 [^.。"\']{0,20}(예정|계획)|곧 [^.。"\']{0,10}(추가|열립니다)|추가될 예정)')),
    ("'자세히' 단추", re.compile(r'>\s*(자세히|자세히 보기|설명 보기)\s*<')),
]
EXT = ('.html', '.js', '.md', '.json')
SKIP_DIR = {'node_modules', '.git', 'archive', 'reports', 'vendor'}
COMMENT = re.compile(r'^\s*(//|/\*|\*|#|<!--)')


def files(paths):
    for p in paths:
        if os.path.isdir(p):
            for root, dirs, names in os.walk(p):
                dirs[:] = [d for d in dirs if d not in SKIP_DIR]
                for n in names:
                    if n.endswith(EXT):
                        yield os.path.join(root, n)
        elif p.endswith(EXT):
            yield p


def main():
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    total = 0
    for f in files(sys.argv[1:]):
        try:
            lines = open(f, encoding='utf-8').read().split('\n')
        except (UnicodeDecodeError, OSError):
            continue
        for i, line in enumerate(lines, 1):
            if COMMENT.match(line) or len(line) > 4000:
                continue
            for name, rx in PATTERNS:
                m = rx.search(line)
                if m:
                    s = max(0, m.start() - 30)
                    print('%s:%d\t%s\t…%s…' % (f, i, name, line[s:m.end() + 30].strip()))
                    total += 1
    print('후보 %d곳' % total)


if __name__ == '__main__':
    main()
