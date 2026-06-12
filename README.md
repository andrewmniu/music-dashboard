# music-dashboard

A web dashboard for exploring my Spotify listening history.

Reads the Postgres database maintained by the [`playlists`](https://github.com/andrewmniu/playlists)
pipeline (hourly ingestion of recently-played tracks) and visualizes it: listening
history, activity over time, top tracks/artists/albums, artist trends, and more.

## Stack (planned)

- **Backend:** FastAPI + Postgres (same database the pipeline writes to)
- **Frontend:** Vite + React + TypeScript

## Status

Early build. The data pipeline that feeds this dashboard already runs on the VPS;
this repo is the application layer on top of it.
