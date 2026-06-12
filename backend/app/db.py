from psycopg_pool import ConnectionPool

from .config import settings

# Opened/closed by the FastAPI lifespan handler in main.py.
pool = ConnectionPool(settings.database_url, min_size=1, max_size=5, open=False)
