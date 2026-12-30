import sqlite3
import unittest
from contextlib import nullcontext
from datetime import date
from unittest.mock import Mock, patch

with patch.dict(
    "os.environ",
    DATABASE_URL="postgresql://localhost/unused",
    SPOTIFY_CLIENT_ID="unused",
    SPOTIFY_CLIENT_SECRET="unused",
    SPOTIFY_REFRESH_TOKEN="unused",
):
    from app.artist_images import artist_image_urls
    from app.routers import artist, favorites, trends


PORTRAIT = "https://example.test/portrait.png"
DAY = date(2024, 1, 10)


class ArtistImageTests(unittest.TestCase):
    def setUp(self):
        self.catalog = sqlite3.connect(":memory:")
        self.addCleanup(self.catalog.close)
        self.catalog.execute("ATTACH DATABASE ':memory:' AS v2")
        self.catalog.execute("CREATE TABLE v2.artists (name TEXT, image_url TEXT)")
        self.catalog.executemany(
            "INSERT INTO v2.artists VALUES (?, ?)",
            [
                ("Picture", PORTRAIT),
                ("Missing", None),
                ("Shared", PORTRAIT),
                ("Shared", None),
            ],
        )

    def connection(self, *query_results):
        ranking_results = iter(query_results)
        conn = Mock()

        def execute(query, params):
            if "max(ar.image_url)" in query:
                names = params[0]
                placeholders = ", ".join("?" for _ in names)
                query = query.replace("= ANY(%s)", f"IN ({placeholders})")
                return self.catalog.execute(query, names)
            rows = next(ranking_results)
            return Mock(fetchone=Mock(return_value=next(iter(rows), None)), fetchall=Mock(return_value=rows))

        conn.execute.side_effect = execute
        conn.cursor.return_value = nullcontext(conn)
        return conn

    def test_portraits_are_batched_and_ambiguous_names_are_omitted(self):
        conn = self.connection()
        names = ["Shared", "Picture", "Missing", "picture", "Unknown"]

        self.assertEqual(artist_image_urls(conn, names), {"Picture": PORTRAIT})
        self.assertEqual(conn.execute.call_count, 1)
        self.assertEqual(artist_image_urls(conn, []), {})
        self.assertEqual(conn.execute.call_count, 1)

    def test_trends_preserve_rank_and_counts(self):
        conn = self.connection(
            [("Missing",), ("Picture",)],
            [(DAY, "Missing", 5), (DAY, "Picture", 2)],
        )
        with patch.object(trends.pool, "connection", return_value=nullcontext(conn)):
            result = trends.artist_trends(DAY, DAY, 5, None, "day")

        self.assertEqual(result.artists, ["Missing", "Picture"])
        self.assertEqual(result.image_urls, {"Picture": PORTRAIT})
        self.assertEqual(result.points, [{"date": DAY.isoformat(), "Missing": 5, "Picture": 2}])

    def test_suggestions_and_search_preserve_existing_arrays(self):
        for get_artists in (
            lambda: trends.top_artists(DAY, DAY, 5, "day"),
            lambda: trends.search_artists("i", 5),
        ):
            conn = self.connection([("Missing",), ("Picture",)])
            with patch.object(trends.pool, "connection", return_value=nullcontext(conn)):
                result = get_artists()

            self.assertEqual(result.artists, ["Missing", "Picture"])
            self.assertEqual(result.image_urls, {"Picture": PORTRAIT})

    def test_favorites_summary_and_page_return_the_same_artist_rows(self):
        ranking = [
            {"name": "Missing", "plays": 5, "total": 2},
            {"name": "Picture", "plays": 2, "total": 2},
        ]
        summary_conn = self.connection([row.copy() for row in ranking], [], [])
        page_conn = self.connection([row.copy() for row in ranking])
        with patch.object(favorites.pool, "connection", return_value=nullcontext(summary_conn)):
            summary = favorites.favorites(DAY, DAY, 2)
        with patch.object(favorites.pool, "connection", return_value=nullcontext(page_conn)):
            page = favorites.favorites_page("artists", DAY, DAY, 1, 2)

        expected = [
            {"name": "Missing", "plays": 5, "image_url": None},
            {"name": "Picture", "plays": 2, "image_url": PORTRAIT},
        ]
        self.assertEqual(summary.model_dump()["top_artists"], expected)
        self.assertEqual(page.model_dump()["items"], expected)
        self.assertEqual(page.total, 2)

    def test_detail_returns_portrait_or_null(self):
        for name, image_url in (("Picture", PORTRAIT), ("Missing", None), ("Shared", None)):
            with self.subTest(name=name):
                play = [(DAY, "Track", "Album")]
                conn = self.connection([(7,)], play, play, [(DAY, 7)], [], [(2,)], [])
                with patch.object(artist.pool, "connection", return_value=nullcontext(conn)):
                    result = artist.artist_detail(name)

                self.assertEqual(result.image_url, image_url)
                self.assertEqual(result.total_plays, 7)
