from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    ollama_base_url: str = "http://ollama:11434"
    ollama_model: str = ""
    ollama_embed_model: str = ""
    ollama_request_timeout_seconds: int = 60
    database_url: str = "postgresql+asyncpg://air:air@localhost:5432/air"
    air_backend_base_url: str = "http://air-backend:8080"
    air_internal_api_key: str = ""

    model_config = {"env_file": ".env", "case_sensitive": False}


settings = Settings()