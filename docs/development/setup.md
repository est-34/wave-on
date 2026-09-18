# 실행 설정과 장비 연결 — SilentOrchestra 2.0

저장소 루트에서 [기본 실행](../../README.md#설치-및-실행)을 마친 뒤 필요한 기능만 설정합니다.

의존성은 [pyproject.toml](../../backend/pyproject.toml)에서 변경합니다. `uv lock --project backend` 후 `mise run export:requirements`로 Vercel용 [requirements.txt](../../requirements.txt)를 갱신합니다. `mise run check`와 CI가 잠금 파일과의 일치 여부를 검사합니다.

## 환경 설정

기본값으로 바로 실행되며, 변경 시 루트 `.env`([.env.example](../../.env.example), [config.py](../../backend/src/silent_orchestra/config.py))를 수정한 뒤 재시작합니다.

- `SO_DATABASE_URL`: DB 연결 주소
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
uv run --project backend --locked --extra os-actions python run_demo.py
```

기본 `SO_REQUIRE_ACTIVE_WINDOW=true`로 동작합니다(macOS: 접근성 권한 필요, Windows: 활성 창 제목 판정, Linux: 미지원). 해제 시 `false`로 바꾸고 재시작합니다.

## 데이터베이스 검사

Python 가상 환경과 Node.js 필요(루트 실행, CI: [.github/workflows/ci.yml](../../.github/workflows/ci.yml)).

```sh
uv run --project backend --locked python backend/scripts/validate_sqlite.py --schema backend/sql/schema.sql --seed backend/sql/seed.sql --queries backend/sql/queries.sql --tests backend/sql/tests.sql --report /tmp/sqlite-validation.json
```
