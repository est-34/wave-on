import os
import socket
import subprocess
import sys
import time
from pathlib import Path

import httpx
import pytest
from sqlalchemy.orm import Session

from silent_orchestra.database import build_engine

ROOT = Path(__file__).resolve().parents[2]


@pytest.fixture(scope="session")
def server(tmp_path_factory, request):
    directory = tmp_path_factory.mktemp("next")
    database = directory / "test.db"
    # Keep tests off real devices, including when OS mode is under test.
    adapter = directory / "silent_orchestra/services"
    adapter.mkdir(parents=True)
    (directory / "silent_orchestra/__init__.py").touch()
    (adapter / "action_executor.py").write_text(
        'import json,sys\nprint(json.dumps(["OS","FAILED","대상 앱이 활성 상태가 아닙니다."] '
        'if json.load(sys.stdin) else "Spotify"))\n',
        encoding="utf8",
    )
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    env = dict(
        os.environ,
        SO_DATABASE_URL=f"sqlite:///{database}",
        SO_DEMO_MODE="true",
        SO_ENABLE_OS_ACTIONS="false",
        SO_ALLOWED_ORIGINS="https://ui.example",
        SO_PYTHON=sys.executable,
        PYTHONPATH=str(directory),
    )
    env.update(getattr(request, "param", {}))
    process = subprocess.Popen(
        ["node", "node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1", "-p", str(port)],
        cwd=ROOT / "frontend",
        env=env,
    )
    try:
        with httpx.Client(base_url=f"http://127.0.0.1:{port}", trust_env=False) as client:
            for _ in range(150):
                if process.poll() is not None:
                    pytest.fail("Next.js failed to start")
                try:
                    client.get("/health").raise_for_status()
                    break
                except httpx.ConnectError:
                    time.sleep(0.1)
            client.post("/api/v1/demo/bootstrap").raise_for_status()
            yield client, env["SO_DATABASE_URL"]
    finally:
        process.terminate()
        process.wait(timeout=10)


@pytest.fixture()
def db_engine(server):
    engine = build_engine(server[1])
    with engine.begin() as connection:
        connection.exec_driver_sql("DELETE FROM users")
    yield engine
    engine.dispose()


@pytest.fixture()
def db_session(db_engine):
    with Session(db_engine, autoflush=False, expire_on_commit=False) as db:
        yield db


@pytest.fixture()
def client(server, db_engine):
    client = server[0]
    client.post("/api/v1/demo/bootstrap").raise_for_status()
    return client
