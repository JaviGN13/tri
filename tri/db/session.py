from __future__ import annotations

import logging
import os
import time
from pathlib import Path

from sqlalchemy import create_engine, event, inspect, text
from sqlalchemy.exc import DBAPIError, InterfaceError, OperationalError
from sqlalchemy.orm import sessionmaker

from tri.config import ROOT, settings
from tri.db.models import Base

log = logging.getLogger(__name__)

_engine = None
_Session = None
_initialised: set[str] = set()  # engine URLs already set up by init_db in this process


def _connect_args(url: str) -> dict:
    """pg8000 (pure Python) does not encrypt unless told to. Used where Windows Smart App Control blocks the
    unsigned DLLs of psycopg. With TRI_PG_CA_FILE the server certificate is verified too."""
    if not url.startswith("postgresql+pg8000"):
        from sqlalchemy.engine import make_url
        if not url.startswith("postgresql"):
            return {}
        parsed = make_url(url)
        if not (parsed.host or "").endswith((".supabase.com", ".supabase.co")) or "sslmode" in parsed.query:
            return {}
        # psycopg would accept any certificate, or no encryption at all, by default.
        return {"sslmode": "verify-full", "sslrootcert": str(ROOT / "config" / "supabase-root-ca.crt")}
    import ssl
    ca = os.environ.get("TRI_PG_CA_FILE")
    if not ca:
        raise RuntimeError("TRI_PG_CA_FILE is required with TRI_PG_DRIVER=pg8000")
    # timeout: a PC that wakes up without network must not leave the job waiting forever.
    return {"ssl_context": ssl.create_default_context(cafile=str(ROOT / ca)), "timeout": 120}


def get_engine(url: str | None = None):
    global _engine, _Session
    if _engine is None or url:
        url = url or settings.database_url
        if url.startswith("sqlite:///"):
            Path(url.replace("sqlite:///", "")).parent.mkdir(parents=True, exist_ok=True)
        _engine = create_engine(url, future=True, connect_args=_connect_args(url),
                                hide_parameters=True,      # errors reach public logs: never print the values
                                pool_pre_ping=not url.startswith("sqlite"))
        if url.startswith("sqlite"):
            @event.listens_for(_engine, "connect")
            def _fk(dbapi_conn, _):
                dbapi_conn.execute("PRAGMA foreign_keys=ON")
        _Session = sessionmaker(_engine, expire_on_commit=False)
    return _engine


# Additive, non-destructive column migrations for databases created by earlier versions.
_ADDED_COLUMNS = {"products": {"canonical_product_id": "INTEGER REFERENCES products(id)"},
                  "retailer_listings": {"source_note": "TEXT"}}


# Columns widened to TEXT (PostgreSQL enforces VARCHAR lengths; SQLite does not). Widening keeps all data.
_WIDENED_TO_TEXT = {"retailer_listings": ["retailer_product_id"]}


def _migrate(eng) -> None:
    with eng.begin() as conn:
        insp = inspect(conn)  # same connection as the ALTERs, so it never waits on their locks
        if eng.dialect.name == "postgresql":
            for table, cols in _WIDENED_TO_TEXT.items():
                if insp.has_table(table):
                    types = {c["name"]: str(c["type"]).upper() for c in insp.get_columns(table)}
                    for name in cols:
                        if types.get(name, "TEXT").startswith("VARCHAR"):
                            conn.execute(text(f"ALTER TABLE {table} ALTER COLUMN {name} TYPE TEXT"))
        for table, cols in _ADDED_COLUMNS.items():
            if not insp.has_table(table):
                continue
            existing = {c["name"] for c in insp.get_columns(table)}
            for name, ddl in cols.items():
                if name not in existing:
                    conn.execute(text(f"ALTER TABLE {table} ADD COLUMN {name} {ddl}"))


RETRY_WAITS = (5, 10, 20, 40, 60, 60, 60)      # about 4 minutes: Wi-Fi back after sleep, router restart...


def _connection_lost(exc: Exception) -> bool:
    return (isinstance(exc, (InterfaceError, OperationalError, OSError))
            or isinstance(exc, DBAPIError) and exc.connection_invalidated)


def save(db, work, waits=RETRY_WAITS):
    """Run ``work()`` (writes and commit). When the connection is lost, roll back, wait and run it again from the
    start, so ``work`` must be safe to repeat. Any other error is raised as usual."""
    for wait in (*waits, None):
        try:
            return work()
        except Exception as exc:
            if wait is None or not _connection_lost(exc):
                raise
            try:
                db.rollback()
            except Exception:
                db.invalidate()
            log.warning("Sin conexión con la base de datos (%s): nuevo intento en %d s", type(exc).__name__, wait)
            time.sleep(wait)


def wait_for_database(eng, waits=RETRY_WAITS) -> None:
    for wait in (*waits, None):
        try:
            with eng.connect() as conn:
                conn.execute(text("SELECT 1"))
            return
        except Exception as exc:
            if wait is None or not _connection_lost(exc):
                raise
            log.warning("La base de datos todavía no responde: nuevo intento en %d s", wait)
            time.sleep(wait)


def init_db(url: str | None = None):
    """Create/migrate tables, views and Supabase access rules. A long job calls this from many steps; the setup
    runs once per database per process, so later steps never wait for locks held by the job's own connections."""
    eng = get_engine(url)
    if os.environ.get("TRI_SKIP_SCHEMA_SETUP") == "1":
        # A reader PC only adds rows: an older clone must never replace tables, views or access rules.
        wait_for_database(eng)      # a PC that has just woken up may not have network yet
        return eng
    key = eng.url.render_as_string(hide_password=True)
    if key in _initialised:
        return eng
    Base.metadata.create_all(eng)
    _migrate(eng)
    from tri.db.views import create_views
    create_views(eng)
    _apply_supabase_access(eng)
    _initialised.add(key)
    return eng


_ACCESS_ATTEMPTS = 3


def _apply_supabase_access(eng) -> None:
    """On Supabase (PostgreSQL with the `authenticated` role), apply supabase/web_access.sql: read-only for
    signed-in users, nothing for the anonymous key. Runs on every init-db so new tables are never exposed.

    If the script cannot get its locks (lock_timeout/statement_timeout, e.g. a long read holds the table), it is
    retried. If it still fails, the job carries on only when every public table already has RLS enabled (the
    rules were applied by an earlier run); an unprotected table is never left behind silently."""
    if eng.dialect.name != "postgresql":
        return
    with eng.connect() as conn:
        if not conn.execute(text("SELECT 1 FROM pg_roles WHERE rolname = 'authenticated'")).first():
            return
    from psycopg.errors import LockNotAvailable, QueryCanceled

    from tri.config import ROOT
    from tri.db.copy import apply_sql_file
    for attempt in range(1, _ACCESS_ATTEMPTS + 1):
        try:
            apply_sql_file(eng, ROOT / "supabase" / "web_access.sql")
            return
        except (LockNotAvailable, QueryCanceled) as exc:
            log.warning("web_access.sql attempt %d/%d could not get its locks: %s",
                        attempt, _ACCESS_ATTEMPTS, str(exc).splitlines()[0])
            if attempt < _ACCESS_ATTEMPTS:
                time.sleep(10 * attempt)
    unprotected = _tables_without_rls(eng)
    if unprotected:
        raise RuntimeError("Supabase access rules could not be applied and these tables have no Row Level "
                           f"Security yet: {', '.join(unprotected)}. Re-run init-db when the database is idle.")
    log.warning("web_access.sql skipped this run (database busy); all tables already have RLS from earlier runs")


def _tables_without_rls(eng) -> list[str]:
    with eng.connect() as conn:
        return [r[0] for r in conn.execute(text(
            "SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace "
            "WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND NOT c.relrowsecurity ORDER BY 1"))]


def get_session():
    get_engine()
    return _Session()
