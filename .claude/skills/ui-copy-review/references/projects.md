# 프로젝트별 규칙이 사는 곳

값은 여기 베끼지 않는다. 아래 파일을 **최신 main 에서** 다시 읽고 그 값으로 점검한다. 표에 적힌 날짜 뒤에 바뀌었을 수 있다.
점검 전담 세션: '점검 전담 (UI · 문구)' (12/08 만듦). 다른 세션이 점검을 맡길 때 보내는 곳.
무엇을 쓰지 않을지(공지 · 화면 설명 덜어내기)는 모든 프로젝트 공통으로 스킬 `copy-trim` 을 따른다(12/08).

## TrueVolumes (코인 거래량 분석 보고서)

| 무엇 | 곳 |
|---|---|
| 저장소 · 라이브 | `420bRM/daily-report-upbit` · https://truevolumes.com (세션 프록시에 막히면 `audit.cjs --serve <저장소>/site`) |
| 작업 규칙 | `CLAUDE.md` |
| 문체 · 쓰는 말 / 쓰지 않는 말 · 표기 · 영어 | `docs/style.md` |
| 글자 다섯 단계 · 행간 두 가지 · 회색 자리 · 4px 간격 | `docs/design.md` |
| 색 · 모서리 · 그림자 · 숫자 고정폭 | `site/assets/app.css` 머리 주석 |
| 고치는 절차(문장이 사는 곳 · 빌드 · 확인 · PR · 공지 칸) | `.claude/skills/tv-polish/SKILL.md` |

- 점검 도구:
  - `node tools/ui_check.cjs`: CSS 점검. '모두 규칙 안입니다'가 나와야 함.
  - `node tools/i18n_check.cjs http://localhost:8788`: 영어 화면에 남은 한국어. 로컬 서버가 있어야 함.
  - tv-polish 의 `scripts/type_audit.cjs` · `word_scan.py` · `phrase_check.cjs`.
- 화면 상태:
  - localStorage `dr-theme`(light/dark), `dr.lang`(ko/en)
  - 화면은 해시로 바뀜(`#report`, `#home`, `#c-티커` …)
- 화면은 PC 1440 · 휴대폰 390 · 320, 어두운 화면, 영어까지 본다.
- 고친 뒤 PR 을 만들고 바로 병합한다(CLAUDE.md). 문구 다듬기 · 화면 모양 고침이면 PR 의 `## 공지` 칸을 지운다.

## 빅아트 홈페이지 (bigart.gallery)

| 무엇 | 곳 |
|---|---|
| 저장소 · 라이브 | `420bRM/big-art-homepage` · https://www.bigart.gallery |
| 작업 규칙 · 화면 말투 · 쓰지 않는 문구 | `.claude/CLAUDE.md` |
| 글자 · 행간 · 회색 · 간격 | `docs/design.md` (값은 `tokens.css` 한 곳) |
| 대외 문구 규율 | `DESIGN-bigart.md` §5 (저장소에 없음 — Dropbox `101. 빅아트/0.클로드/CLAUDE.md/DESIGN-bigart.md`, 없으면 사용자에게 물음) |

- 점검 도구: `node tools/ui_check.cjs` 가 0곳이어야 한다. `-v` 를 붙이면 모든 자리를 보인다.
- 화면 말투: 사용자가 다듬은 안내 말투('~을 기준으로 합니다' 식)를 따른다.
- 쓰지 않는 문구: 후면 서명 · 보증서(COA) · 연간 수량 · 에디션 번호. 그 밖의 것은 `.claude/CLAUDE.md` 를 다시 본다.
- 보안: 금지 문구 · 공급가 · 원가 · 고객 정보는 저장소에 적지 않는다. 점검 목록에도 공급가 · 원가는 옮기지 않는다.
- 페이지 틀(12/08):
  - `index.html`: 스크롤형. 위쪽 메뉴가 있음.
  - `works.html` · `works/*.html`: 왼쪽 사이드바 틀(`works/shell.js` · `shell.css`).
  - `size.html` · `consult.html` · `lineup.html`: 위쪽 메뉴.
  - 틀이 다른 쪽끼리 메뉴 이름 · 순서가 같은지 본다.
- 작품 이미지 속 글자 · 서명 · 캡션은 스킬 `bigart-image-text-check` 로 본다. 화면 점검 범위가 아니면 사용자에게 함께 볼지 묻는다.

## lottodraw (lottodraw.kr · 로땅)

| 무엇 | 곳 |
|---|---|
| 저장소 · 라이브 | `420bRM/lottodraw`(기본 브랜치 `html`) · https://lottodraw.kr |
| 작업 규칙 | `CLAUDE.md` · `README.md` |
| 글자 · 행간 · 회색 · 간격 | `docs/design.md` |
| 공지 | `notices.json` → `node tools/build-static-stats.js` 가 `notice.html` |

- 점검 도구: `node tools/ui_check.cjs` 0곳.
- PR 은 사장님 병합을 기다린다(CLAUDE.md).

## Sheetdock (설계 사무실 납품용 Windows 프로그램 · 웹사이트)

12/08 점검 요청에서 받은 요약이다. 요청에 붙은 원문 규칙이 있으면 그것이 먼저다.
Sheetdock 규칙은 TrueVolumes 기준보다 먼저다.

- **시안**: 디자인 캔버스 'Sheetdock 웹사이트 개선안 시안'.
  - 파일: `project/Main.dc.html`(PC), `Phone.dc.html`(Main 을 390 으로 품음), `Pricing.dc.html`, `Type.dc.html`(글꼴 견본)
  - 원본 글꼴: SUIT Variable(캔버스 `/_blob/` 주소) · IBM Plex Mono. 밖에서 풀면 대체 글꼴로 그려진다.
- **글**:
  - 합니다체. 권유 자리(맺음 제목 · 버튼 · 링크)는 '~하세요'(12/09 사용자). 제품 이름은 Plotkit(옛 이름 Sheetdock).
  - 한 · 영 짝은 `docs/ui-review.md` L 절과 `node tools/i18n_pairs.js`(12/09).
  - 꾸밈 · 번역투 · 광고형 제목 · 느낌표 · 대시를 쓰지 않는다(G1–G5).
  - 용어집 말은 하나로 부른다: 시트별 PDF, 묶음 PDF, 도곽, 바인딩, 결과 폴더(G6 · G8).
  - 한국어 쪽에 영어 낱말을 두지 않는다(G11).
  - 프로그램 글은 P1–P10.
- **화면**:
  - V1: 바탕 빛은 한 곳
  - V2: 같은 카드 격자 대신 줄 목록
  - V3: 그림은 실제 화면 값으로
  - V4: 구리색은 화면마다 한 번
  - V5: 안 쓰는 꾸밈은 없앰
- **글자**:
  - 크기: `--fs-1` 32~44, `--fs-2` 20~24, 18, 16, 14 가 최소
  - 행간: 1.3(제목 · 라벨 · 단추) · 1.65(읽는 글)
  - 회색은 14px 에서만, 간격은 4의 배수
  - 위젯 · 탐색기 그림은 규칙 밖
- **사용자 결정(고칠 것에 넣지 않음)**: 모든 기능 5회 무료 · 무료 횟수 · 금액, 요금의 `[ ]` 자리표시, 어두운 사틴 유리 화면 하나, 실제 위젯 그림.
