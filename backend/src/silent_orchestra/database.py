from sqlalchemy import create_engine, event
from sqlalchemy.orm import DeclarativeBase
from sqlalchemy.pool import StaticPool


class Base(DeclarativeBase):
    pass


def build_engine(database_url: str):
    if not database_url.startswith("sqlite"):
        return create_engine(database_url)

    in_memory = database_url in {"sqlite://", "sqlite:///:memory:"}
    engine = create_engine(
        database_url,
        connect_args={"check_same_thread": False},
        **({"poolclass": StaticPool} if in_memory else {}),
    )

    @event.listens_for(engine, "connect")
    def _enable_foreign_keys(dbapi_connection, _connection_record):  # type: ignore[no-untyped-def]
        dbapi_connection.execute("PRAGMA foreign_keys=ON")

    return engine


def init_db(database_engine) -> None:
    from pathlib import Path

    Base.metadata.create_all(bind=database_engine)
    guards = Path(__file__).resolve().parents[3] / "frontend/src/server/guards.sql"
    with database_engine.begin() as connection:
        connection.connection.driver_connection.executescript(guards.read_text())
