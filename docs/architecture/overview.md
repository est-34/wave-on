# 기술 구조 — SilentOrchestra 2.0

[요구사항](../features/requirements.md) · [디자인 기준](../features/design.md) · [검증 기준](../development/verification.md) · [README](../../README.md)

## 아키텍처와 경계

흐름 그림은 [아키텍처](../../README.md#아키텍처)를 기준으로 한다.

- 단일 프로세스·단일 DB FastAPI 애플리케이션으로 HTTP 라우터(`routers/`)가 서비스(`services/`)와 SQLAlchemy ORM 모델(`models.py`)을 직접 호출한다.
- 도메인 규칙(제스처 인코딩·맥락 판별·최근성 가중 학습·추론·피드백)은 `services/`에 배치하고 SQLAlchemy `Session`과 `config.settings`를 사용한다.
- OS 제어·활성 창 확인·키 관측은 `services/action_executor.py`·`services/input_observer.py`에 두며 `DRY_RUN`을 기본값으로 사용한다.

## 소스 구조

### 저장소 구성

- `backend/`: 패키지(`src/silent_orchestra/`), 테스트(`tests/`), 스크립트(`scripts/`), SQL(`sql/`).
- `frontend/`: `index.html`, `js/`, `css/`, `assets/`, `tests/` (`/static`으로 제공).
- `docs/`: [문서 목차](../README.md). `data/`: 로컬 DB(Git 제외). 루트: 로컬 실행(`run_demo.py`)·Vercel 배포 진입점(`main.py`, `requirements.txt`).

### 코드 위치·구현 세부사항

백엔드 경로는 `backend/src/silent_orchestra/` 기준이다.

- 진입점·설정·스키마: `main.py`, `config.py`, `database.py`, `models.py`, `schemas.py`.
- 라우터: `routers/{agent,demo,health,users}.py`.
- 서비스: `services/{action_catalog,action_executor,confirmation,context_resolver,demo_service,feedback_service,gesture_encoder,input_observer,intent_reasoner,pattern_learning}.py`.
- OS·카메라: `services/{action_executor,input_observer}.py`, `backend/scripts/webcam_gesture_client.py`, `frontend/js/app.js`.
- 프론트엔드: `frontend/js/navigation.js`(hash·`hidden` 단일 페이지 전환, DOM·세션 유지, [플로팅 필 탭 바](../features/design.md#플로팅-필-탭-바)), `frontend/js/app.js`(활동 동기화·반복 입력·입력 잠금), `frontend/css/workbench.css`(반응형·터치 영역).
- 데이터 제약([schema.sql](../../backend/sql/schema.sql)): `activity`가 학습 단위(`space`·`device`는 메타데이터)이며 `speed`·`amplitude`는 동시 NULL 또는 동시 값이어야 한다.
- 실행·환경 설정: [시작하기](../../README.md#시작하기) · [환경 설정](../development/setup.md#환경-설정) · [웹캠](../development/setup.md#웹캠) · [OS 실행](../development/setup.md#os-실행) · [설계 결정](../decisions/README.md)

## 보안 경계

- [Dependabot](../../.github/dependabot.yml)은 보안 업데이트 PR만 생성한다. [Security 워크플로](../../.github/workflows/security.yml)는 CodeQL과 Gitleaks로 코드와 비밀키를 점검한다.

## REST API 계약

요청과 응답 규칙은 [REST API 계약](../api/README.md)에서 확인한다. [계약 테스트](../../backend/tests/test_openapi_contract.py)로 메모리 내 `app.openapi()`와 `frontend/js/` 호출 정합성을 검증한다.

## 남은 작업과 리스크

| 항목 | 대기 이유 | 재개 조건·작업 |
| --- | --- | --- |
| 카메라·개인정보 실측 | 실제 장비 인식률·자원 해제·네트워크 비전송 확인 필요 | 장비 준비 후 [실제 장비 검증](../development/verification.md#실제-장비-검증) 수행 |
| Windows 관측·OS 실행 | 대상 PC 권한·활성 창·키 매핑 E2E 확인 필요 | 대상 PC에서 [실제 장비 검증](../development/verification.md#실제-장비-검증) 수행 |

자동 검사 통과만으로 위 항목을 완료 처리하지 않는다.
