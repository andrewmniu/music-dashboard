import { fetchArtistDetail, fetchArtistTrends } from "../api";
import { countLabel } from "../lib/format";
import { detailDate } from "../lib/detailDate";
import { useDetailRequest } from "../lib/useDetailRequest";
import {
  DetailError, DetailFrame, DetailHero, DetailPanel, detailStatsClass,
  LoadingList, PlayHistoryChart, RankedRow, StatCard,
} from "./DetailPage";

function fetchArtistSeries(name: string) {
  return fetchArtistTrends({ artists: [name] });
}

function ArtistContent({ name }: { name: string }) {
  const request = useDetailRequest(`/api/artist/${encodeURIComponent(name)}`, name, fetchArtistDetail);
  const chart = useDetailRequest(
    `/api/artists/trends?${new URLSearchParams({ artists: name })}`,
    name,
    fetchArtistSeries,
  );
  const artist = request.data;
  const series = chart.data;

  if (!artist && request.error) {
    return <DetailFrame fallback="/artists"><DetailError text={request.error} retry={request.retry} /></DetailFrame>;
  }

  return (
    <DetailFrame fallback="/artists">
      {request.error && <DetailError inline text={request.error} retry={request.retry} />}
      <DetailHero kind="artist" name={artist?.name} src={artist?.image_url} pending={request.pending}>
        {artist && (
          <p>
            {countLabel(artist.total_plays, "track play")}
            {artist.album_listens > 0 && <> · {countLabel(artist.album_listens, "album listen")}</>}
          </p>
        )}
      </DetailHero>

      <dl className={detailStatsClass}>
        <StatCard
          label="First played"
          loading={!artist}
          value={detailDate(artist?.first_play.played_at)}
          sub={artist?.first_play.track}
        />
        <StatCard
          label="Last played"
          loading={!artist}
          value={detailDate(artist?.last_play.played_at)}
          sub={artist?.last_play.track}
        />
        <StatCard
          label="Peak month"
          loading={!artist}
          value={detailDate(artist?.prime.bucket_start, "month")}
          sub={artist ? countLabel(artist.prime.plays, "play") : undefined}
        />
      </dl>

      <DetailPanel title="Play history">
        {chart.error && (
          <div className="mt-3">
            <DetailError inline text={chart.error} retry={chart.retry} />
          </div>
        )}
        {series ? (
          <PlayHistoryChart
            series={series.points.map((point) => ({
              date: String(point.date),
              plays: Number(point[name] ?? 0),
            }))}
            bucket={series.bucket}
          />
        ) : chart.pending && (
          <div aria-hidden="true" className="skeleton mt-4 h-[232px] animate-pulse" />
        )}
      </DetailPanel>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <DetailPanel title="Top tracks">
          {!artist ? <LoadingList rows={6} /> : artist.top_tracks.length ? (
            <ol className="mt-3">
              {artist.top_tracks.map((track, index) => (
                <RankedRow
                  key={track.spotify_id}
                  rank={index + 1}
                  kind="track"
                  name={track.name}
                  src={track.album_image_url}
                  plays={track.plays}
                  href={`/track/${encodeURIComponent(track.spotify_id)}`}
                />
              ))}
            </ol>
          ) : <p className="quiet-text mt-3 text-sm">No tracks found.</p>}
        </DetailPanel>

        <DetailPanel title="Top albums">
          <p className="quiet-text mt-1 text-sm">Ranked by album listens</p>
          {!artist ? <LoadingList rows={4} /> : artist.top_albums.length ? (
            <ol className="mt-3">
              {artist.top_albums.map((album, index) => (
                <RankedRow
                  key={album.spotify_id}
                  rank={index + 1}
                  kind="album"
                  name={album.name}
                  src={album.image_url}
                  plays={album.listens}
                  unit="listen"
                  secondary={countLabel(album.plays, "track play")}
                  href={`/album/${encodeURIComponent(album.spotify_id)}`}
                />
              ))}
            </ol>
          ) : <p className="quiet-text mt-3 text-sm">No albums found.</p>}
        </DetailPanel>
      </div>
    </DetailFrame>
  );
}

export function ArtistDetail({ name }: { name: string }) {
  return <ArtistContent key={name} name={name} />;
}
