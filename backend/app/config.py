from __future__ import annotations

from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    APP_NAME: str = "ParkTwin API"
    DATABASE_URL: str = "sqlite:///./parktwin.db"
    CORS_ORIGINS: list[str] = [
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        "http://localhost:3001",
        "http://127.0.0.1:3001",
        "http://localhost:3010",
        "http://127.0.0.1:3010",
    ]

    model_config = {"env_file": ".env", "extra": "ignore"}


settings = Settings()
