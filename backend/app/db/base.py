"""Database engine and session factory (SQLAlchemy 2).

PostgreSQL in Docker (TACTIVISION_DATABASE_URL=postgresql+psycopg://...), a SQLite file
inside the data directory otherwise — so local development and tests need no setup.
Tables are created on startup (`create_all`); there is no migration tool yet.
"""

from __future__ import annotations

import time
import logging

from sqlalchemy import create_engine, event, text
from sqlalchemy.engine import Engine
from sqlalchemy.orm import DeclarativeBase, sessionmaker

log = logging.getLogger(__name__)


class Base(DeclarativeBase):
    pass


class Database:
    def __init__(self, url: str) -> None:
        self.url = url
        is_sqlite = url.startswith("sqlite")
        kwargs: dict = {"pool_pre_ping": True}
        if is_sqlite:
            kwargs["connect_args"] = {"check_same_thread": False}  # used from the worker thread too
        self.engine: Engine = create_engine(url, **kwargs)
        if is_sqlite:

            @event.listens_for(self.engine, "connect")
            def _sqlite_pragmas(dbapi_conn, _record) -> None:  # noqa: ANN001
                cur = dbapi_conn.cursor()
                cur.execute("PRAGMA foreign_keys=ON")  # enforce ON DELETE CASCADE
                cur.execute("PRAGMA journal_mode=WAL")
                cur.close()

        self.Session = sessionmaker(self.engine, expire_on_commit=False)

    def create_all(self, retries: int = 10, delay: float = 2.0) -> None:
        """Create tables, waiting for the server (Postgres container may still be starting)."""
        from . import models  # noqa: F401  (registers the tables)

        for attempt in range(1, retries + 1):
            try:
                with self.engine.connect() as conn:
                    conn.execute(text("SELECT 1"))
                break
            except Exception:
                if attempt == retries:
                    raise
                log.warning("database not reachable yet (attempt %d/%d), retrying in %.0fs", attempt, retries, delay)
                time.sleep(delay)
        Base.metadata.create_all(self.engine)

    def dispose(self) -> None:
        self.engine.dispose()
