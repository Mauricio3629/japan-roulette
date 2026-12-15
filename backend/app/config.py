"""Application settings loaded from environment variables (or a local .env file)."""

import json
from functools import lru_cache
from typing import Annotated, Literal

from pydantic import Field, SecretStr, field_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    # --- Environment -------------------------------------------------------
    environment: str = Field(default="development", description="development | test | production")

    # --- Google Maps Platform (never exposed to the browser) ----------------
    gmaps_api_key: SecretStr = Field(
        default=SecretStr(""), description="Server-side key, Places API (New) only"
    )
    places_timeout_seconds: float = 8.0

    # --- Firebase -----------------------------------------------------------
    firebase_project_id: str = ""
    # "firestore" in production; "memory" to try the API locally without Google Cloud credentials.
    storage_backend: Literal["firestore", "memory"] = "firestore"
    # Revocation checks call the Firebase Admin API and need Google Cloud credentials
    # (Cloud Run has them; a laptop usually doesn't). Signature/expiry are always checked.
    check_token_revocation: bool = True
    legacy_app_id: str = "japan-daytrip-roulette"
    allow_anonymous_users: bool = True
    enforce_app_check: bool = False

    # --- HTTP ---------------------------------------------------------------
    # NoDecode: read "a,b" from .env/env vars as plain text and split it below, instead of
    # pydantic-settings trying (and failing) to parse it as JSON.
    allowed_origins: Annotated[list[str], NoDecode] = Field(default_factory=lambda: ["http://localhost:5173"])

    # --- Abuse protection ---------------------------------------------------
    rate_limit_places_per_minute: int = 10
    rate_limit_places_per_minute_anonymous: int = 3
    rate_limit_writes_per_minute: int = 60
    max_spots_per_user: int = 1000

    @field_validator("allowed_origins", mode="before")
    @classmethod
    def _split_origins(cls, v: object) -> object:
        """Accepts "https://a.com,https://b.com" or a JSON list '["https://a.com"]'."""
        if isinstance(v, str):
            text = v.strip()
            if text.startswith("["):
                return json.loads(text)
            return [o.strip() for o in text.split(",") if o.strip()]
        return v

    @property
    def is_production(self) -> bool:
        return self.environment == "production"


@lru_cache
def get_settings() -> Settings:
    return Settings()
