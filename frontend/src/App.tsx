import { Link, Navigate, Route, Routes, useLocation, useParams } from "react-router-dom";
import { AlbumDetail } from "./components/AlbumDetail";
import { ArtistDetail } from "./components/ArtistDetail";
import { ArtistTrends } from "./components/ArtistTrends";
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

function Home() {
  const { search, hash } = useLocation();
  return <Navigate replace to={{ pathname: "/artists", search, hash }} />;
}

export default function App() {
  return (
    <Shell>
      <ScrollRestoration />
      <ErrorBoundary>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/artists" element={<ArtistTrends mode="artists" />} />
          <Route path="/albums" element={<ArtistTrends mode="albums" />} />
          <Route path="/history" element={<History />} />
          <Route path="/favorites" element={<Favorites />} />
          <Route path="/favorites/:category" element={<Favorites />} />
          <Route path="/artist/:name" element={<Detail kind="artist" />} />
          <Route path="/album/:id" element={<Detail kind="album" />} />
          <Route path="/track/:id" element={<Detail kind="track" />} />
          <Route path="*" element={
            <section className="surface space-y-4 p-6">
              <h1 className="page-title">Page not found</h1>
              <Link className="control" to="/artists">View artists</Link>
            </section>
          } />
        </Routes>
      </ErrorBoundary>
    </Shell>
  );
}
