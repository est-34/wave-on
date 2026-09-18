"""OpenAPI docs and frontend API contract verification."""

from __future__ import annotations

import re
from pathlib import Path

from fastapi.testclient import TestClient

from silent_orchestra.main import app

PROJECT_ROOT = Path(__file__).resolve().parents[2]
FRONTEND_JS_DIR = PROJECT_ROOT / "frontend" / "js"

API_PREFIX_RE = re.compile(r"""const\s+API\s*=\s*["']([^"']+)["']""")
CALL_RE = re.compile(
    r"""\b(?P<fn>request|post)\(\s*(?P<quote>["'`])(?P<path>/[^"'`]+)(?P=quote)"""
)


def _normalize_path(path: str) -> str:
    clean = path.split("?", 1)[0]
    clean = re.sub(r"\$\{[^}]+\}", "{}", clean)
    clean = re.sub(r"\{[^}]+\}", "{}", clean)
    return clean.rstrip("/") or "/"


def _discover_frontend_calls() -> set[tuple[str, str]]:
    calls: set[tuple[str, str]] = set()
    for js_file in sorted(FRONTEND_JS_DIR.glob("*.js")):
        source = js_file.read_text(encoding="utf-8")
        prefix_match = API_PREFIX_RE.search(source)
        prefix = prefix_match.group(1) if prefix_match else "/api/v1"
        for match in CALL_RE.finditer(source):
            fn = match.group("fn")
            raw_path = match.group("path")
            method = "post" if fn == "post" else "get"
            calls.add((method, _normalize_path(f"{prefix}{raw_path}")))
    return calls


def test_fastapi_serves_openapi_docs():
    client = TestClient(app)
    docs = client.get("/docs")
    assert docs.status_code == 200
    assert "swagger-ui" in docs.text.lower()
    assert "/openapi.json" in docs.text
    assert client.get("/openapi.json").status_code == 200


def test_frontend_js_api_calls_exist_in_openapi_schema():
    schema = app.openapi()
    openapi_operations: dict[tuple[str, str], dict] = {}
    for raw_path, operations in schema["paths"].items():
        normalized = _normalize_path(raw_path)
        for method, operation in operations.items():
            openapi_operations[(method.lower(), normalized)] = operation

    frontend_calls = _discover_frontend_calls()
    assert frontend_calls, "Expected at least one API call in frontend/js/"

    expected_minimum = {
        ("post", "/api/v1/observations"),
        ("post", "/api/v1/teachings"),
        ("post", "/api/v1/suggestions/{}/responses"),
        ("post", "/api/v1/executions/{}/feedback"),
        ("get", "/api/v1/dashboard"),
        ("post", "/api/v1/demo/bootstrap"),
        ("post", "/api/v1/demo/reset"),
        ("get", "/api/v1/demo/privacy"),
    }
    assert expected_minimum <= frontend_calls

    missing = sorted(frontend_calls - set(openapi_operations))
    assert not missing, f"Frontend calls missing from OpenAPI schema: {missing}"

    deprecated = sorted(
        call for call in frontend_calls if openapi_operations[call].get("deprecated") is True
    )
    assert not deprecated, f"Frontend calls should not use deprecated routes: {deprecated}"
