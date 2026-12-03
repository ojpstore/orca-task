# Orca Task

Redmine 호환 API(`/api/v1`)에서 프로젝트별 일감을 최신 등록순으로 보여주는 Orca 사이드바 패널.

## 사용
1. `orca plugin dev load . --json` → 출력된 권한(settings:own, secrets:own, trusted-worker) 확인 후 `--approve <fingerprint>`로 재실행
2. 패널 "일감"에서 API 주소(기본 `http://localhost:3000/api`)와 API 키 입력 → 저장
3. 프로젝트 선택 → 일감 목록 (`created_on:desc`, 최대 100건)

API 키는 Orca 암호화 secrets에, API 주소는 플러그인 설정(Settings에서도 수정 가능)에 저장됩니다.

## 개발
`orca plugin test . --json` · `orca plugin check . --json` · `npx -p typescript tsc -p .`
