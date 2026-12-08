# lottodraw.kr — Claude 작업 안내

- 작업 인수인계 · 할 일은 **README.md** 가 기준이다. 시작 전에 읽고, 끝나면 "진행 기록" · "할 일"을 갱신한다.
- 진행 기록은 `docs/log/YYYY-MM.md`(달마다 한 파일, 새 작업은 맨 위에 한 줄)에 쓴다. 지난 기록은 시작할 때 읽지 않고, 값이 언제 · 왜 바뀌었는지 찾을 때만 연다.
- README 에는 **지금 값만** 둔다. 값이 바뀌면 덧붙이지 말고 그 자리를 고치고, 옛 값 · 바꾼 까닭은 진행 기록에 적는다.
- `html` 브랜치가 실제 사이트다. Claude 는 `claude/…` 브랜치에서 고치고 PR 을 만든 뒤 **사장님 확인(Merge)을 기다린다**.
- PR 본문에 `## 인스타 소식` 칸을 둔다: 이용자가 읽을 한두 줄(화면에서 달라진 것만, 파일 이름 · 절차 없이). 매주 LottoHex 인스타그램 업데이트 소식의 재료다. 보이는 변화가 없으면 칸을 지운다(README '📣 LottoHex 인스타그램').
- 화면에서 보이는 변화가 있는 PR 은 `notices.json` 맨 위에 공지 한 건(한 · 영, 인스타 소식과 같은 말)도 더하고 `node tools/build-static-stats.js` 로 `notice.html` 을 다시 만든다. 머리글 종 단추 · 첫 화면 한 줄이 이 파일을 읽는다(README '공지사항').
- 공지 · 화면 글은 세 사이트 공통 스킬 `copy-trim`(`.claude/skills/copy-trim/`, 12/08 사용자 결정)을 따른다: 공지는 새로 할 수 있게 된 것 · 이용 조건 · 중단만(링크 · 띠 · 로고 · 색 · 배치 · 고침은 공지하지 않음), 한 기능은 한 건(14일 안이면 처음 공지를 고침), 제목은 할 수 있게 된 것, 본문 두 문장 이내. 화면에는 보면 아는 것 · 조작법을 쓰지 않는다. 공지를 더하기 전 `python3 -I .claude/skills/copy-trim/scripts/notice_check.py notices.json`. 화면 · 문구 점검은 스킬 `ui-copy-review`(`.claude/skills/ui-copy-review/`)의 절차와 도구로 한다.
- 화면(CSS · 화면을 그리는 JS · 생성 도구의 `<style>`)을 고치면 아래 규칙을 따르고 `node tools/ui_check.cjs` 가 0곳인지 확인한다.
  css · js 를 고친 뒤에는 `node tools/asset-version.js`(지도 · LottoHex 쪽의 store-map.css 지문은 `tools/build-static-stats.js` 가 넣는다).

@docs/design.md
