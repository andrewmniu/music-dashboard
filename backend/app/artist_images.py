from psycopg import Connection


def artist_image_urls(conn: Connection, names: list[str]) -> dict[str, str]:
    """Fetch portraits for the requested, unambiguous artist names in one query."""
    if not names:
        return {}

    rows = conn.execute(
        """
        SELECT ar.name, max(ar.image_url) AS image_url
        FROM v2.artists ar
        WHERE ar.name = ANY(%s)
        GROUP BY ar.name
        HAVING count(*) = 1
        """,
        [names],
    ).fetchall()
    return {name: url for name, url in rows if url}
