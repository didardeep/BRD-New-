"""Runtime settings, read from environment variables or backend/.env."""
from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parent.parent
STUDIO_DIR = BACKEND_DIR.parent


def _csv(v: str) -> list[str]:
    return [p.strip() for p in v.split(",") if p.strip()]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=BACKEND_DIR / ".env", env_file_encoding="utf-8", extra="ignore")

    # Comma-separated so several free-tier keys share the load.
    gemini_api_keys: str = ""
    gemini_model: str = "gemini-2.5-flash"
    # Comma-separated; tried in order when the primary model is missing or every key is rate-limited on it.
    gemini_fallback_models: str = "gemini-2.5-flash-lite"
    gemini_base_url: str = "https://generativelanguage.googleapis.com/v1beta"
    gemini_timeout_s: float = 180.0
    # Longest the client will sleep waiting for a rate-limited key to free up before giving up.
    gemini_max_wait_s: float = 65.0

    database_url: str = f"sqlite:///{(BACKEND_DIR / 'data' / 'bmad.db').as_posix()}"
    # The Flask studio writes generated BRDs here; projects can be imported from it.
    brd_outputs_dir: Path = STUDIO_DIR / "outputs"
    # The studio's prototype page (templates/prototype.html + static/) is served at / when present.
    studio_dir: Path = STUDIO_DIR

    cors_origins: str = ("http://127.0.0.1:5000,http://localhost:5000,http://127.0.0.1:5050,"
                         "http://localhost:5050,http://127.0.0.1:5173,http://localhost:5173")
    max_brd_chars: int = 120_000
    max_upload_bytes: int = 15 * 1024 * 1024

    @property
    def api_keys(self) -> list[str]:
        return _csv(self.gemini_api_keys)

    @property
    def fallback_models(self) -> list[str]:
        return _csv(self.gemini_fallback_models)

    @property
    def cors_origin_list(self) -> list[str]:
        return _csv(self.cors_origins)


@lru_cache
def get_settings() -> Settings:
    return Settings()
