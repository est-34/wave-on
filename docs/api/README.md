# REST API 계약 — SilentOrchestra 2.0

- **진입점·원본**: 기본 경로는 `/api/v1`, API 문서(Scalar 1.89.0)는 `/docs`, OpenAPI는 `/openapi.json`, 헬스체크는 `/health`(접두사 밖)다. [서버](../../frontend/src/server)가 [OpenAPI 계약](../../frontend/public/openapi.json)으로 입력을 검증한다.
- 웹 클라이언트는 oRPC `OpenAPILink`를 사용한다. Next.js의 `OpenAPIHandler`가 각 메서드와 경로를 oRPC 프로시저에 연결하므로 기존 HTTP 클라이언트도 같은 검증과 업무 로직을 거친다.
- **HTTP 경로·헤더**: 정식 생성 경로는 `POST /observations`, `/teachings`, `/suggestions/{id}/responses`(201 반환, API 접두사 생략)이며, 구 `/observe`, `/teach`, `/suggestions/{id}/respond`는 폐기 예정 호환 경로로 유지한다. 공백만 있는 사용자 이름은 422로 거부한다. 사용자 생성 응답의 `Location` 헤더는 생성된 사용자 조회 경로를 가리킨다.
- **입력·응답 경계**: 미정의 요청 필드를 거부하고 이미지 필드를 두지 않는다([개인정보 요구사항](../features/requirements.md#입력개인정보-fr-01-03-14-17)). 성공 응답은 별도 `data` 포장 없는 모델 객체·목록이며, 업무 오류는 `{detail: ...}`, 검증·HTTP 오류는 `detail` 오류 형식을 따른다. 사용자 ID를 입력받는 데모 API로 별도 JWT·세션 인증은 없으며, OS 실행·승인·데모 초기화 제한은 [기능 요구사항](../features/requirements.md)을 따른다.
- **브라우저 요청**: 쓰기 요청에 `Origin`이 있으면 동일 출처 또는 `SO_ALLOWED_ORIGINS`에 명시한 출처만 허용하고 나머지는 처리 전에 403으로 거부한다. 로컬 클라이언트를 위해 출처 헤더가 없는 요청은 허용한다. API 응답에는 `Cache-Control: no-store`를 적용하고 웹 화면은 외부 사이트의 프레임에 삽입할 수 없다.
- **계약 검증**: [계약 테스트](../../backend/tests/test_openapi_contract.py)가 실행 중인 앱의 OpenAPI 스키마(`/openapi.json`)와 `frontend/src/` 호출 정합성을 검증한다.

## 로컬 API 확인

API 문서 조회와 수동 호출은 [Scalar 1.89.0](http://127.0.0.1:8000/docs)에서 한다. 로컬 서버를 시작한 뒤 `GET /health`로 서버 상태를 확인한다. `GET /api/v1/demo/privacy`와 `GET /api/v1/users`도 같은 화면에서 호출할 수 있다.

[기술 구조](../architecture/overview.md) · [검증 기준](../development/verification.md)
