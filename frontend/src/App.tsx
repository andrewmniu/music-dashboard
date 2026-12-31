import { Link, Navigate, Route, Routes, useLocation, useParams } from "react-router-dom";
import { AlbumDetail } from "./components/AlbumDetail";
import { ArtistDetail } from "./components/ArtistDetail";
import { Trends } from "./components/ArtistTrends";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { Favorites } from "./components/Favorites";
import { History } from "./components/History";
import { Shell } from "./components/Shell";
import { TrackDetail } from "./components/TrackDetail";
import { ScrollRestoration } from "./lib/viewState";

function Detail({ kind }: { kind: "artist" | "album" | "track" }) {
  // React Router already decodes path segments, including escaped percent signs.
  const { name = "", id = "" } = useParams();
  if (kind === "artist") return <ArtistDetail key={name} name={name} />;
  if (kind === "album") return <AlbumDetail key={id} spotifyId={id} />;
  return <TrackDetail key={id} spotifyId={id} />;
}

function TrendsRedirect({ by }: { by?: "artist" | "album" }) {
  const { search, hash } = useLocation();
  const params = new URLSearchParams(search);
  if (by === "album") params.set("by", "album");
  if (by === "artist") params.delete("by");
  return <Navigate replace to={{ pathname: "/trends", search: params.toString(), hash }} />;
}

export default function App() {
  return (
    <Shell>
      <ScrollRestoration />
      <ErrorBoundary>
        <Routes>
          <Route path="/" element={<TrendsRedirect />} />
          <Route path="/artists" element={<TrendsRedirect by="artist" />} />
          <Route path="/albums" element={<TrendsRedirect by="album" />} />
          <Route path="/trends" element={<Trends />} />
          <Route path="/history" element={<History />} />
          <Route path="/favorites" element={<Favorites />} />
          <Route path="/favorites/:category" element={<Favorites />} />
          <Route path="/artist/:name" element={<Detail kind="artist" />} />
          <Route path="/album/:id" element={<Detail kind="album" />} />
          <Route path="/track/:id" element={<Detail kind="track" />} />
          <Route path="*" element={
            <section className="surface space-y-4 p-6">
              <h1 className="page-title">Page not found</h1>
              <Link className="control" to="/trends">View trends</Link>
            </section>
          } />
        </Routes>
      </ErrorBoundary>
    </Shell>
  );
}
