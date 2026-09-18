# SilentOrchestra 2.0 작업 지침

## 프로젝트 범위

사용자의 몸짓과 행동을 연결하는 로컬 서비스다. `frontend/`는 Next.js 화면과 API·학습·실행을, `backend/`는 선택 장비 연동과 검증 도구를 담당한다.

## 작업별 참고 문서

<!-- doc-standard:start — check_docs.py --sync로 동기화한다. 이 구간은 직접 고치지 않는다. -->
작업 전 [요구사항](docs/features/requirements.md)과 [기술 구조](docs/architecture/overview.md)를 순서대로 읽는다. 두 문서가 충돌하면 요구사항을 우선한다.

[문서 목차](docs/README.md)에서 작업에 필요한 자료를 찾고, 문서를 수정할 때는 [작성·관리 기준](docs/development/documentation.md)을 따른다.
<!-- doc-standard:end -->

화면·접근성·자산은 [디자인 기준](docs/features/design.md), 관찰 데이터는 [API 계약](docs/api/README.md), 카메라와 OS 연결은 [장비 설정](docs/development/setup.md)을 확인한다.

## 변경 규칙

- 동작을 바꿀 때는 관련 명세를 먼저 갱신하고 테스트를 함께 수정한다.
- 사용자가 승인한 연결만 실행한다. 카메라 원본 프레임을 전송하거나 저장하지 않는다.

## 실행과 검증

루트에서 `mise tasks`로 [작업 목록](mise.toml)을 확인하고 `mise run check`로 기본 검사를 실행한다.

[시작하기](README.md#시작하기)와 [테스트](README.md#테스트)를 기준으로 변경 범위에 맞게 검증한다.

루트에서 `mise run test:backend`와 `mise run test:web` 중 변경한 영역의 검사를 실행한다.

문서 변경 후 루트에서 `mise run docs`로 링크·제목·등록 여부를 확인한다.

## 완료 기준

시뮬레이션과 [실제 장비 검증](docs/development/verification.md#실제-장비-검증)을 구분한다. 실행한 검사와 결과, 확인하지 못한 항목을 보고한다.
