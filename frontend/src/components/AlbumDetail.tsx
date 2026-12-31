import { useState } from "react";
import { Link } from "react-router-dom";
import { fetchAlbumDetail } from "../api";
import { countLabel } from "../lib/format";
import { detailDate } from "../lib/detailDate";
import { useDetailRequest } from "../lib/useDetailRequest";
import {
  DetailError, DetailFrame, DetailHero, DetailPanel,
  LoadingList, PlayHistoryChart, RankedRow, StatCard,
} from "./DetailPage";

function AlbumContent({ spotifyId }: { spotifyId: string }) {
  const request = useDetailRequest(`/api/album/${encodeURIComponent(spotifyId)}`, spotifyId, fetchAlbumDetail);
  const [mode, setMode] = useState<"listens" | "plays">("listens");
  const album = request.data;
  const hasListens = Boolean(album && album.album_listens > 0);
  const plotListens = hasListens && mode === "listens";
  const chartSeries = plotListens
    ? album?.listen_series.map(({ date, listens }) => ({ date, plays: listens })) ?? []
    : album?.series ?? [];

  if (!album && request.error) {
    return <DetailFrame fallback="/trends?by=album"><DetailError text={request.error} retry={request.retry} /></DetailFrame>;
  }

  const releaseYear = album?.release_date?.slice(0, 4);
  const trackCount = album && album.total_tracks > 0 ? countLabel(album.total_tracks, "track") : null;
  const stats = (
    <dl className="album-hero-stats">
      <StatCard
        compact
        label={hasListens ? "First full listen" : "First played"}
        loading={!album}
        value={detailDate(album?.first_listen ?? album?.first_play.played_at)}
        sub={hasListens ? `First track play ${detailDate(album?.first_play.played_at)}` : album?.first_play.track}
      />
      <StatCard
        compact
        label={hasListens ? "Last full listen" : "Last played"}
        loading={!album}
        value={detailDate(album?.last_listen ?? album?.last_play.played_at)}
        sub={hasListens ? `Last track play ${detailDate(album?.last_play.played_at)}` : album?.last_play.track}
      />
      <StatCard
        compact
        label="Peak month"
        loading={!album}
        value={detailDate(album?.listen_prime?.bucket_start ?? album?.prime.bucket_start, "month")}
        sub={
          album?.listen_prime
            ? `${countLabel(album.listen_prime.listens, "full listen")} · ${countLabel(album.listen_prime.plays, "track play")}`
            : album ? countLabel(album.prime.plays, "track play") : undefined
        }
      />
    </dl>
  );

  return (
    <DetailFrame fallback="/trends?by=album">
      {request.error && <DetailError inline text={request.error} retry={request.retry} />}
      <DetailHero kind="album" name={album?.name} src={album?.image_url} stats={stats} pending={request.pending}>
        {album && (
          <>
            <p className="break-words">
              <Link className="entity-link font-semibold text-[var(--ink)]" to={`/artist/${encodeURIComponent(album.artist)}`}>
                {album.artist}
              </Link>
              {releaseYear && <> · {releaseYear}</>}
              {trackCount && <> · {trackCount}</>}
            </p>
            <p>
              {hasListens && <>{countLabel(album.album_listens, "full listen")} · </>}
              {countLabel(album.total_plays, "track play")}
            </p>
          </>
        )}
      </DetailHero>

      <DetailPanel
        title="Listening history"
        actions={hasListens && (
          <div className="flex flex-wrap gap-2" role="group" aria-label="Count by">
            {(["listens", "plays"] as const).map((option) => (
              <button
                key={option}
                type="button"
                className="control text-xs"
                onClick={() => setMode(option)}
                aria-pressed={mode === option}
              >
                {option === "listens" ? "Full listens" : "Track plays"}
              </button>
            ))}
          </div>
        )}
      >
        {album ? (
          <PlayHistoryChart series={chartSeries} bucket={album.bucket} unit={plotListens ? "full listen" : "play"} />
        ) : (
          <div aria-hidden="true" className="skeleton mt-4 h-[232px] animate-pulse" />
        )}
      </DetailPanel>

      <DetailPanel title="Tracks">
        {!album ? <LoadingList rows={8} /> : album.tracks.length ? (
          <ol className="mt-3">
            {album.tracks.map((track, index) => (
              <RankedRow
                key={track.spotify_id}
                rank={index + 1}
                kind="track"
                src={album.image_url}
                name={track.name}
                plays={track.plays}
                href={`/track/${encodeURIComponent(track.spotify_id)}`}
              />
            ))}
          </ol>
        ) : <p className="quiet-text mt-3 text-sm">No tracks found.</p>}
      </DetailPanel>
    </DetailFrame>
  );
}

export function AlbumDetail({ spotifyId }: { spotifyId: string }) {
  return <AlbumContent key={spotifyId} spotifyId={spotifyId} />;
}
