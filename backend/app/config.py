from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    # postgresql://andrew:<pw>@localhost:5432/listening_history
    # In local dev this points at an SSH tunnel to the VPS Postgres; in
    # production the backend runs on the VPS and talks to localhost directly.
    database_url: str

    # Frontend origin allowed by CORS (Vite dev server by default).
    frontend_origin: str = "http://localhost:5173"

    # The public process gets only a read-only database connection, no Spotify token.
    public_dashboard: bool = False
    spotify_client_id: str = ""
    spotify_client_secret: str = ""
    spotify_refresh_token: str = ""

    model_config = SettingsConfigDict(env_file=".env")


settings = Settings()
