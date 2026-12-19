# SteamPunk — Claude 작업 가이드

스팀펑크 테마의 웹 게임. **Phaser 4 + TypeScript + Vite**.

## 클라우드 전용 원칙 (필수)

- 모든 개발 작업(코드 작성, 빌드, 테스트, 실행, 미리보기)은 **클라우드 세션과 GitHub에서만** 한다.
- 사용자의 로컬 기기(폴더 접근, Remote Control)는 사용하지 않는다. 로컬에서 실행해 보라고 안내하지 않는다.
- 결과 확인은 헤드리스 브라우저 스크린샷, GitHub Actions 결과, GitHub Pages 배포본으로 한다.

## 기획 문서 (필수)

- 확정된 게임 규칙과 기획은 [`docs/design.md`](docs/design.md)에 있다. 작업 전에 읽는다.
- 기획이 바뀌거나 새로 추가되는 변경(새 캐릭터·행동·화면, 규칙·수치·UI 흐름·AI 변경)은 **같은 PR에서 `docs/design.md`도 함께 고친다.** 문서 끝의 변경 이력 표에 PR 번호와 내용을 한 줄 추가한다.
- 사용자가 정한 내용은 **[결정]**, 구현하면서 정한 내용은 **[구현]**으로 구분해서 적는다.
- 개념만 정하고 아직 구현하지 않은 기획은 9장 "기획 중 (미구현)"에 둔다. 확정 전 권장안은 **[제안]**으로 적고, 구현할 때 사용자에게 확인한다. 구현이 끝나면 1~8장으로 옮기고 9장에서 지운다.

## 명령어

| 목적 | 명령 |
| --- | --- |
| 의존성 설치 | `npm ci` (세션 시작 시 `.claude/settings.json` 훅이 자동 실행) |
| 타입 검사 | `npm run typecheck` |
| 단위 테스트 (Vitest) | `npm test` |
| 프로덕션 빌드 → `dist/` | `npm run build` |
| 브라우저 스모크 테스트 (Playwright) | `npm run test:e2e` (빌드 후, 미리보기 서버를 알아서 띄움) |
| 전체 검사 | `npm run check` |
| 미리보기 서버 | `npm run preview` → http://localhost:4173 |
| 스크린샷 | 미리보기 서버를 띄운 상태에서 `npm run screenshot -- http://localhost:4173 screenshots/game.png 2000` |

- 클라우드 세션에는 Chromium이 `/opt/pw-browsers/chromium`에 미리 설치되어 있고, 설정이 자동으로 이를 사용한다. `playwright install`을 실행하지 않는다.
- GPU가 없으므로 SwiftShader(소프트웨어 WebGL)로 렌더링한다. 설정에 이미 들어 있다.
- 미리보기 서버를 백그라운드로 띄웠다면 작업 후 종료한다.

## 변경 사항 확인 절차

1. `npm run typecheck && npm test`
2. `npm run build && npm run test:e2e`
3. 화면이 바뀌는 변경이면 스크린샷을 찍어 직접 확인하고, 사용자에게 보여 준다.

## 구조

```
src/main.ts          Phaser.Game 생성, window.__GAME__ 노출
src/scenes/          씬 (Phaser.Scene)
src/logic/           브라우저 없이 테스트 가능한 순수 게임 로직
public/              그대로 복사되는 정적 에셋 (이미지, 사운드)
docs/design.md       확정된 전투 규칙·기획서
docs/images/         PR 설명에 쓰는 스크린샷 (screenshots/는 .gitignore 대상)
tests/unit/          Vitest 단위 테스트 (src/logic 대상)
tests/e2e/           Playwright 브라우저 테스트
scripts/screenshot.mjs  헤드리스 스크린샷 도구
```

- 게임 규칙·계산은 `src/logic/`에 순수 함수로 두고 단위 테스트를 붙인다. 씬은 얇게 유지한다.
- 씬 준비가 끝나면 `window.__GAME_READY__ = true`를 설정한다. e2e 테스트와 스크린샷 도구가 이를 기다린다.
- 에셋은 직접 만든 것이나 라이선스가 명확한 것만 사용한다.

## CI / 배포

- `.github/workflows/ci.yml`: PR과 main 푸시마다 타입 검사, 단위 테스트, 빌드, 브라우저 테스트, 스크린샷. 결과물 `web-build`(플레이 가능한 빌드)와 `test-output`(스크린샷, 리포트)을 아티팩트로 올린다.
- `.github/workflows/pages.yml`: main 푸시 시 GitHub Pages로 배포 (`BASE_PATH=/SteamPunk/`). 저장소 Settings > Pages > Source를 "GitHub Actions"로 한 번 설정해야 한다. 비공개 저장소의 Pages는 유료 플랜이 필요하다.
