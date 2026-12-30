import os
from pathlib import Path

from pydantic_settings import BaseSettings


def _default_data_dir() -> Path:
    """%LOCALAPPDATA%/career-seeker on Windows, so the data does not depend on the project folder."""
    local_app_data = os.getenv("LOCALAPPDATA")
    return Path(local_app_data) / "career-seeker" if local_app_data else Path("data")


class Settings(BaseSettings):
    data_dir: Path = Path(os.getenv("DATA_DIR") or _default_data_dir())
    mcp_base_url: str = os.getenv("MCP_BASE_URL", "http://127.0.0.1:3001/mcp")
    mock_mcp: bool = os.getenv("MOCK_MCP", "false").lower() in ("1", "true", "yes")
    cors_origins: list[str] = [
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:8080",
    ]
    log_level: str = os.getenv("LOG_LEVEL", "info")
    # Env FAST_GROWING_THRESHOLD_PCT: 2-year company growth at or above this is "fast growing".
    fast_growing_threshold_pct: float = 30.0


settings = Settings()
