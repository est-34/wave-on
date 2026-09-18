# 실행 설정과 장비 연결 — SilentOrchestra 2.0

저장소 루트에서 [기본 실행](../../README.md#설치-및-실행)을 마친 뒤 필요한 기능만 설정합니다.

Next.js 앱은 [package.json](../../frontend/package.json)과 pnpm 잠금 파일로 관리합니다. [Python 패키지](../../backend/pyproject.toml)는 장비 연동과 검증 도구에 사용합니다.

Vercel에서는 프로젝트 루트를 `frontend/`, 프레임워크를 Next.js, Node.js를 24로 지정하고 기존 빌드 명령 재정의를 해제합니다. `SO_DATABASE_URL`에 외부 PostgreSQL을 지정합니다. Vercel에서는 로컬 장비 실행을 차단합니다. 인증 없는 데모이므로 외부 공개 시 배포 접근을 제한합니다.

## 환경 설정

기본값으로 바로 실행되며, 변경 시 루트 `.env`([.env.example](../../.env.example), [서버 설정](../../frontend/src/server/config.ts))를 수정한 뒤 재시작합니다.

- `SO_DATABASE_URL`: 기본 `sqlite:///data/silent_orchestra.db`는 저장소 루트 기준으로 기존 DB를 사용합니다. PostgreSQL은 `postgresql://` 연결 문자열을 사용합니다.
- `SO_DEMO_MODE`: `demo-user` 초기화 API 허용 여부(비데모 환경은 `false`)
- `SO_ENABLE_OS_ACTIONS`: 실제 OS 실행 여부(기본 `false`)
- `SO_REQUIRE_ACTIVE_WINDOW`: 실행 대상 활성 창 검사 여부(기본 `true`)

### 웹캠

```bash
uv run --project backend --locked --extra camera python backend/scripts/webcam_gesture_client.py --learn                                      # Windows 키 관측(서버 실행 후)
uv run --project backend --locked --extra camera python backend/scripts/webcam_gesture_client.py --check-camera --camera 0                    # 첫 프레임 점검
uv run --project backend --locked --extra camera python backend/scripts/webcam_gesture_client.py --input-mode labels --activity presentation --learn  # 비관측 라벨 입력
```

- 기본(`--input-mode observe --activity auto`): 원래 키 입력을 통과시키며 수정키 조합은 제외합니다.
- PowerPoint Slide Show(편집 화면 제외): Right/PageDown/N/Space=다음, Left/PageUp/P=이전, Escape=종료.
- Spotify/VLC/iTunes/Music: Media Next/Previous/PlayPause만 관측(일반 Space 제외).
- 라벨 모드: N/B=다음·이전, music의 Space=재생·일시정지(실제 앱 미조작). 진단: `--camera INDEX`, `--camera-backend dshow|msmf|default`.

### OS 실행

```bash
export SO_ENABLE_OS_ACTIONS=true   # PowerShell: $env:SO_ENABLE_OS_ACTIONS="true"
uv sync --project backend --locked --extra os-actions
mise run dev
```

기본 `SO_REQUIRE_ACTIVE_WINDOW=true`로 동작합니다(macOS: 접근성 권한 필요, Windows: 활성 창 제목 판정, Linux: 미지원). 해제 시 `false`로 바꾸고 재시작합니다.

## 데이터베이스 검사

Python 가상 환경과 Node.js 필요(루트 실행, CI: [.github/workflows/ci.yml](../../.github/workflows/ci.yml)).

```sh
uv run --project backend --locked python backend/scripts/export_schema.py
uv run --project backend --locked python backend/scripts/validate_sqlite.py --schema frontend/src/server/sqlite.sql --seed backend/sql/seed.sql --queries backend/sql/queries.sql --tests backend/sql/tests.sql --report /tmp/sqlite-validation.json
```
