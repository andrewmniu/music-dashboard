import { Link } from "react-router-dom";
import { fetchTrackDetail } from "../api";
import { countLabel, formatCount } from "../lib/format";
import { detailDate } from "../lib/detailDate";
import { useDetailRequest } from "../lib/useDetailRequest";
import {
  DetailError, DetailFrame, DetailHero, DetailPanel, detailStatsClass,
  PlayHistoryChart, StatCard,
} from "./DetailPage";

function TrackContent({ spotifyId }: { spotifyId: string }) {
  const request = useDetailRequest(`/api/track/${encodeURIComponent(spotifyId)}`, spotifyId, fetchTrackDetail);
  const track = request.data;

  if (!track && request.error) {
    return <DetailFrame fallback="/history"><DetailError text={request.error} retry={request.retry} /></DetailFrame>;
  }

  return (
    <DetailFrame fallback="/history">
      {request.error && <DetailError inline text={request.error} retry={request.retry} />}
      <DetailHero kind="track" name={track?.name} src={track?.album_image_url} pending={request.pending}>
        {track && (
          <>
            <p className="break-words">
              <Link className="entity-link font-semibold text-[var(--ink)]" to={`/artist/${encodeURIComponent(track.artist)}`}>
                {track.artist}
              </Link>
              {" · "}
              <Link className="entity-link" to={`/album/${encodeURIComponent(track.album_spotify_id)}`}>
                {track.album}
              </Link>
            </p>
            <p>
              {countLabel(track.total_plays, "track play")}
              {track.album_total_listens > 0 && (
                <> · In {formatCount(track.album_listens)} of {countLabel(track.album_total_listens, "album listen")}</>
              )}
            </p>
          </>
        )}
      </DetailHero>

      <dl className={detailStatsClass}>
        <StatCard label="First played" loading={!track} value={detailDate(track?.first_play)} />
        <StatCard label="Last played" loading={!track} value={detailDate(track?.last_play)} />
        <StatCard
          label="Peak month"
          loading={!track}
          value={detailDate(track?.prime.bucket_start, "month")}
          sub={track ? countLabel(track.prime.plays, "play") : undefined}
        />
      </dl>

      <DetailPanel title="Play history">
        {track ? (
          <PlayHistoryChart series={track.series} bucket={track.bucket} />
        ) : (
          <div aria-hidden="true" className="skeleton mt-4 h-[232px] animate-pulse" />
        )}
      </DetailPanel>
    </DetailFrame>
  );
}

export function TrackDetail({ spotifyId }: { spotifyId: string }) {
  return <TrackContent key={spotifyId} spotifyId={spotifyId} />;
}
