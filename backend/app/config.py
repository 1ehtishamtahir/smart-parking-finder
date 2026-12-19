import os
import secrets
from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    APP_NAME: str = "Smart Parking Finder API"
    DATABASE_URL: str = "sqlite:///./smart_parking.db"
    JWT_SECRET: str = os.getenv("JWT_SECRET") or secrets.token_urlsafe(32)
    JWT_ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 15
    REFRESH_TOKEN_EXPIRE_DAYS: int = 7
    HOLD_TTL_SECONDS: int = 600  # 10 minutes
    STALE_THRESHOLD_SECONDS: int = 300  # 5 minutes
    SIMULATOR_INTERVAL_SECONDS: float = 3.0
    CORS_ORIGINS: list[str] = [
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        "http://localhost:3001",
        "http://127.0.0.1:3001",
    ]

    model_config = {"env_file": ".env", "extra": "ignore"}


settings = Settings()
