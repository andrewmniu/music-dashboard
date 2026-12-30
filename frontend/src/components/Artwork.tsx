import { useState } from "react";

export type ArtworkKind = "artist" | "track" | "album";

interface ArtworkProps {
  kind: ArtworkKind;
  src?: string | null;
  name: string;
  className?: string;
  loading?: "eager" | "lazy";
}

/** Decorative artwork. The adjacent text identifies the artist or release. */
export function Artwork(props: ArtworkProps) {
  return <ArtworkImage key={props.src ?? ""} {...props} />;
}

function ArtworkImage({ kind, src, name, className = "", loading = "lazy" }: ArtworkProps) {
  const [failed, setFailed] = useState(false);
  const artist = kind === "artist";
  return (
    <span
      aria-hidden="true"
      className={`relative inline-flex aspect-square shrink-0 items-center justify-center overflow-hidden border border-[var(--line)] bg-[var(--soft)] ${artist ? "rounded-full" : "rounded-lg"} ${className}`}
    >
      {src && !failed ? (
        <img
          src={src}
          alt=""
          loading={loading}
          decoding="async"
          onError={() => setFailed(true)}
          className="h-full w-full object-cover"
        />
      ) : artist ? (
        <svg viewBox="0 0 48 48" className="h-4/5 w-4/5 text-[var(--muted)]" focusable="false">
          <circle cx="24" cy="16" r="8" fill="currentColor" opacity=".75" />
          <path d="M7 44c0-10 7-17 17-17s17 7 17 17" fill="currentColor" opacity=".75" />
        </svg>
      ) : (
        <svg viewBox="0 0 48 48" className="h-3/5 w-3/5 text-[var(--muted)]" focusable="false">
          <circle cx="24" cy="24" r="19" fill="none" stroke="currentColor" strokeWidth="2" opacity=".65" />
          <circle cx="24" cy="24" r="13" fill="none" stroke="currentColor" strokeWidth="2" opacity=".45" />
          <circle cx="24" cy="24" r="5" fill="currentColor" opacity=".65" />
        </svg>
      )}
      <span className="sr-only">{name}</span>
    </span>
  );
}
