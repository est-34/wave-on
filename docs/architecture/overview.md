# 기술 구조 — SilentOrchestra 2.0

[요구사항](../features/requirements.md) · [디자인 기준](../features/design.md) · [검증 기준](../development/verification.md) · [README](../../README.md)

## 아키텍처와 경계

```mermaid
flowchart LR
    C[웹캠] --> L[로컬 특징 추출]
    L -->|몸짓 · 맥락| S[Next.js 학습 및 추론]
    S -->|제안| U[사용자]
    U -->|승인 · 교정 · 피드백| S
    S --> DB[(SQLite 또는 PostgreSQL)]
    S -.->|승인 및 실행 설정 확인| OS[로컬 OS 어댑터]
```

- Next.js App Router가 화면과 API를 함께 제공한다. Node.js Route Handler의 oRPC 프로시저가 요청을 검증하고 TypeScript 서비스에서 학습·추론·승인·피드백을 처리한다.
- SQLite는 Node 내장 드라이버로 기존 파일을 사용한다. PostgreSQL은 postgres.js로 연결한다. 쓰기 요청은 트랜잭션으로 처리한다.
- OS 제어·활성 창 확인·키 관측은 `services/action_executor.py`·`services/input_observer.py`에 두며 `DRY_RUN`을 기본값으로 사용한다.

## 소스 구조

### 저장소 구성

- `backend/`: 패키지(`src/silent_orchestra/`), 테스트(`tests/`), 스크립트(`scripts/`), SQL(`sql/`).
- `frontend/`: Next.js 앱, 서버, 공개 API 계약과 웹 테스트.
- `data/`: 로컬 DB(Git 제외).

### 코드 위치·구현 세부사항

- API 경로는 `frontend/src/app/api/v1/`, 서비스와 DB 연결은 `frontend/src/server/`에 둔다.
- OS·카메라: `services/{action_executor,input_observer}.py`, `backend/scripts/webcam_gesture_client.py`, `frontend/src/workspace.ts`.
- 프론트엔드: `frontend/src/navigation.ts`(hash·`hidden` 단일 페이지 전환, DOM·세션 유지, [플로팅 필 탭 바](../features/design.md#플로팅-필-탭-바)), `frontend/src/workspace.ts`(활동 동기화·반복 입력·입력 잠금), `frontend/css/workbench.css`(반응형·터치 영역).
- 데이터 제약([ORM 모델](../../backend/src/silent_orchestra/models.py)에서 [sqlite.sql](../../frontend/src/server/sqlite.sql) 생성): `activity`가 학습 단위(`space`·`device`는 메타데이터)이며 `speed`·`amplitude`는 동시 NULL 또는 동시 값이어야 한다.
- 실행·환경 설정: [시작하기](../../README.md#시작하기) · [환경 설정](../development/setup.md#환경-설정) · [웹캠](../development/setup.md#웹캠) · [OS 실행](../development/setup.md#os-실행) · [설계 결정](../decisions/README.md)

## 보안 경계

- [Dependabot](../../.github/dependabot.yml)은 보안 업데이트 PR만 생성한다. [Security 워크플로](../../.github/workflows/security.yml)는 CodeQL과 Gitleaks로 코드와 비밀키를 점검한다.

## REST API 계약

요청과 응답 규칙은 [REST API 계약](../api/README.md)에서 확인한다. [계약 테스트](../../backend/tests/test_openapi_contract.py)로 서버의 `/openapi.json`와 `frontend/src/` 호출 정합성을 검증한다.

## 남은 작업과 리스크

| 항목 | 대기 이유 | 재개 조건·작업 |
| --- | --- | --- |
| 카메라·개인정보 실측 | 실제 장비 인식률·자원 해제·네트워크 비전송 확인 필요 | 장비 준비 후 [실제 장비 검증](../development/verification.md#실제-장비-검증) 수행 |
| Windows 관측·OS 실행 | 대상 PC 권한·활성 창·키 매핑 E2E 확인 필요 | 대상 PC에서 [실제 장비 검증](../development/verification.md#실제-장비-검증) 수행 |

자동 검사 통과만으로 위 항목을 완료 처리하지 않는다.
