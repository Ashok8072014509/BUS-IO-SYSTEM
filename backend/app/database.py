from sqlalchemy import create_engine, event, text
from sqlalchemy.orm import DeclarativeBase, sessionmaker

from .config import settings


def _normalize_database_url(url: str) -> str:
    """Normalize PostgreSQL URLs to use psycopg2 driver when unspecified."""
    if url.startswith("postgres://"):
        return url.replace("postgres://", "postgresql+psycopg2://", 1)
    if url.startswith("postgresql://"):
        return url.replace("postgresql://", "postgresql+psycopg2://", 1)
    return url


DATABASE_URL = _normalize_database_url(settings.database_url)
IS_SQLITE = DATABASE_URL.startswith("sqlite")

engine_kwargs: dict = {"future": True}
if IS_SQLITE:
    engine_kwargs["connect_args"] = {"check_same_thread": False}
else:
    engine_kwargs["pool_pre_ping"] = True
    engine_kwargs["pool_recycle"] = 300
    if "sslmode=" not in DATABASE_URL and "localhost" not in DATABASE_URL and "127.0.0.1" not in DATABASE_URL:
        engine_kwargs["connect_args"] = {"sslmode": "require"}

engine = create_engine(DATABASE_URL, **engine_kwargs)


@event.listens_for(engine, "connect")
def _set_sqlite_pragma(dbapi_connection, _connection_record):
    """Ensure SQLite enforces foreign key constraints on every connection."""
    if IS_SQLITE:
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()


SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine, future=True)


class Base(DeclarativeBase):
    """Base declarative class for SQLAlchemy ORM models."""


def ensure_schema_columns(target_engine=engine) -> None:
    """Safely add cash_amount and gpay_amount columns to existing daily_income tables."""
    with target_engine.begin() as conn:
        dialect = target_engine.dialect.name
        if dialect == "sqlite":
            cols = {
                row[1]
                for row in conn.execute(text("PRAGMA table_info(daily_income)")).fetchall()
            }
        elif dialect == "postgresql":
            cols = {
                row[0]
                for row in conn.execute(
                    text(
                        "SELECT column_name FROM information_schema.columns "
                        "WHERE table_schema = current_schema() AND table_name = 'daily_income'"
                    )
                ).fetchall()
            }
        else:
            return

        if not cols:
            return

        added_cash = False
        if "cash_amount" not in cols:
            conn.execute(
                text("ALTER TABLE daily_income ADD COLUMN cash_amount NUMERIC(12, 2) NOT NULL DEFAULT 0.00")
            )
            added_cash = True
        if "gpay_amount" not in cols:
            conn.execute(
                text("ALTER TABLE daily_income ADD COLUMN gpay_amount NUMERIC(12, 2) NOT NULL DEFAULT 0.00")
            )
        if added_cash:
            conn.execute(
                text(
                    "UPDATE daily_income SET cash_amount = daily_income "
                    "WHERE cash_amount = 0 AND gpay_amount = 0 AND daily_income > 0"
                )
            )


def get_db():
    """FastAPI dependency yielding a scoped database session."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
