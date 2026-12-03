# Orca Task

Redmine 호환 API(`/api/v1`)의 프로젝트별 일감을 보여주는 Orca 사이드바 HTML 패널.

- 프로젝트 선택, 진행 중/완료 탭, 제목·#번호 필터 (최신 등록순, 최대 100건)
- 일감마다 **적용**(설명을 활성 터미널에 입력) / **실행**(입력 후 Enter)
- 더블클릭 → 상세 모달: 상태·진행률·시작일·완료기한 편집 후 저장, 설명(본문 이미지 포함)

## 사용
1. `orca plugin dev load . --json` → 출력된 권한 확인 후 `--approve <fingerprint>`로 재실행
2. 패널 "일감"에서 API 주소(기본 `http://localhost:3000/api`)와 API 키 입력 → 저장

API 키는 Orca 암호화 secrets, API 주소는 플러그인 설정, 선택한 프로젝트/탭은 플러그인 storage에 저장됩니다.

## 구조
- `src/worker.ts` — API 호출, 터미널 입력 (패널은 네트워크가 없음)
- `src/terminal.ts` — 활성 터미널 찾기/입력 (orca_sticky_notes와 같은 로직)
- `panel/index.html`, `panel/main.js` — 화면
- `panel/logic.js` — 필터, 편집 diff, 마크다운 렌더(escape 후 허용 서식만)

## 개발
`orca plugin test . --json` · `orca plugin validate . --json` · `npx tsc -p .`
