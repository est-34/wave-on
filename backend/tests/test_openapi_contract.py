"""OpenAPI docs and frontend API contract verification."""

from __future__ import annotations

import re
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parents[2]
FRONTEND_SRC = PROJECT_ROOT / "frontend" / "src"

API_PREFIX_RE = re.compile(r"""const\s+API\s*=\s*["']([^"']+)["']""")
CALL_RE = re.compile(
    r'(?P<name>\w+):\s*oc\.route\(\{\s*method: "(?P<method>GET|POST)",\s*path: "(?P<path>/[^"]+)"'
)


def _normalize_path(path: str) -> str:
    clean = path.split("?", 1)[0]
    clean = re.sub(r"\$\{[^}]+\}", "{}", clean)
    clean = re.sub(r"\{[^}]+\}", "{}", clean)
    return clean.rstrip("/") or "/"


def _discover_frontend_calls() -> set[tuple[str, str]]:
    calls: set[tuple[str, str]] = set()
    for ts_file in sorted(FRONTEND_SRC.glob("*.ts")):
        source = ts_file.read_text(encoding="utf-8")
        prefix_match = API_PREFIX_RE.search(source)
        prefix = prefix_match.group(1) if prefix_match else "/api/v1"
        for match in CALL_RE.finditer(source):
            if f"api.{match['name']}(" not in source:
                continue
            raw_path = match.group("path")
            method = match["method"].lower()
            calls.add((method, _normalize_path(f"{prefix}{raw_path}")))
    return calls


def test_serves_openapi_docs(client):
    docs = client.get("/docs")
    assert docs.status_code == 200
    assert "@scalar/api-reference@1.89.0" in docs.text
    assert "Scalar.createApiReference" in docs.text
    assert "/openapi.json" in docs.text
    assert client.get("/openapi.json").status_code == 200


def test_frontend_ts_api_calls_exist_in_openapi_schema(client):
    schema = client.get("/openapi.json").json()
    openapi_operations: dict[tuple[str, str], dict] = {}
    for raw_path, operations in schema["paths"].items():
        normalized = _normalize_path(raw_path)
        for method, operation in operations.items():
            openapi_operations[(method.lower(), normalized)] = operation

    frontend_calls = _discover_frontend_calls()
    assert frontend_calls, "Expected at least one API call in frontend/src/"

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
