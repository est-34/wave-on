# SilentOrchestra 2.0

## 소개

SilentOrchestra는 발표나 음악 감상 중 반복하는 손짓과 행동을 연결합니다. 사용자가 승인한 연결만 실행합니다.

[시작하기](#시작하기) · [사용 방법](#사용-방법) · [테스트](#테스트) · [관련 문서](#관련-문서)

### 핵심 기능

- 카메라 영상을 기기에서 처리하고 활동별로 반복되는 몸짓과 후속 행동을 학습합니다.
- 사용자는 제안을 수정하거나 거절할 수 있습니다. 승인한 동작만 해당 활동에서 실행할 수 있습니다.
- 실행 결과를 정답, 오답, 우발적 몸짓으로 구분해 다음 제안에 반영합니다.

[상세 요구사항](docs/features/requirements.md)

### 주요 화면

| 제스처 워크벤치 | 몸짓과 행동 연결 | 활동 맥락 | 학습 제안·승인 | 실행 결과·피드백 | 학습한 기억 |
| :-: | :-: | :-: | :-: | :-: | :-: |
| [![제스처 워크벤치](docs/features/assets/screenshots/01_workbench.png)](docs/features/assets/screenshots/01_workbench.png) | [![몸짓과 행동 연결](docs/features/assets/screenshots/02_teaching.png)](docs/features/assets/screenshots/02_teaching.png) | [![활동 맥락](docs/features/assets/screenshots/03_context.png)](docs/features/assets/screenshots/03_context.png) | [![학습 제안·승인](docs/features/assets/screenshots/04_suggestion.png)](docs/features/assets/screenshots/04_suggestion.png) | [![실행 결과·피드백](docs/features/assets/screenshots/05_execution-feedback.png)](docs/features/assets/screenshots/05_execution-feedback.png) | [![학습한 기억](docs/features/assets/screenshots/06_memory-audit.png)](docs/features/assets/screenshots/06_memory-audit.png) |
| 활동·몸짓 선택 | 의도한 행동 연결 | 활동별 맥락 확인 | 제안 승인·수정·거절 | 실행 결과 보정 | 승인된 연결·신뢰도 확인 |

## 기술 스택

| 영역 | 구성 | 기준 파일 |
| --- | --- | --- |
| 백엔드 | Next.js Route Handlers · Node.js · SQLite(기본) / PostgreSQL | [서버](frontend/src/server) |
| 프론트엔드 | Next.js App Router · TypeScript · React | [frontend](frontend) |
| 선택 입력·실행 | OpenCV · NumPy · PyAutoGUI | [웹캠](docs/development/setup.md#웹캠) · [OS 실행](docs/development/setup.md#os-실행) |

### 아키텍처

하나의 Next.js 서버에서 사용자 관리, 행동 학습, 데모를 분리합니다. [기술 구조](docs/architecture/overview.md)

## 시작하기

저장소 루트에서 `mise install`과 `mise run setup`을 순서대로 실행합니다. [작업 목록](mise.toml)은 `mise tasks`로 확인하고 기본 검사는 `mise run check`로 실행합니다.

### 사전 요구사항

Node.js 24와 pnpm 12를 준비합니다. 장비 연동과 전체 검사에는 Python 3.13.18과 uv도 필요합니다. 기본 데모는 웹캠과 OS 제어 권한 없이 실행할 수 있습니다.

### 설치 및 실행

저장소 루트에서 데모 서버를 시작합니다. `mise run dev`는 화면과 API를 함께 시작합니다. 프로덕션 모드는 `mise run build` 후 `mise run start`로 실행합니다. Python 없이 기본 데모만 실행하려면 `pnpm --dir frontend install --frozen-lockfile` 후 `pnpm --dir frontend run dev`를 사용합니다.

```bash
mise run dev                 # http://127.0.0.1:8000
```

[작업 화면](http://127.0.0.1:8000)을 엽니다. 기본 모드 `DRY_RUN`에서는 실제 앱을 조작하지 않습니다.

## 사용 방법

1. `presentation` 또는 `music`을 선택하고 좌우 손짓에 행동을 연결합니다.
2. 같은 몸짓을 세 번 입력한 뒤 제안을 승인합니다.
3. 같은 활동에서 다시 몸짓을 입력해 실행 결과를 확인합니다. `open_palm:none`은 승인, `circle:clockwise`는 거절에 사용합니다.

[웹캠 입력](docs/development/setup.md#웹캠) · [OS 실행](docs/development/setup.md#os-실행) · [실제 장비 검증](docs/development/verification.md#실제-장비-검증)

## 테스트

`mise run test`는 임시 SQLite와 실제 Next.js 서버를 사용하는 API 테스트, 장비 모의 테스트와 웹·SQLite 검사를 실행합니다. 실물 웹캠은 필요 없습니다.

[SQLite 검사](docs/development/setup.md#데이터베이스-검사) · [검증 기준](docs/development/verification.md)

## 관련 문서

<!-- doc-standard:start — check_docs.py --sync로 동기화한다. 이 구간은 직접 고치지 않는다. -->
[프로젝트 문서 목차](docs/README.md)에서 설계, 개발과 검증, 기능, API, 설계 결정, 운영 자료를 찾을 수 있다.
<!-- doc-standard:end -->

[작업 지침](AGENTS.md) · [환경 설정](docs/development/setup.md) · [API 계약](docs/api/README.md) · [남은 작업](docs/architecture/overview.md#남은-작업과-리스크)
