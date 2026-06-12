import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableRow,
  Text,
} from "@tremor/react";
import type { Play } from "../api";

// played_at is stored in UTC; render in the user's current local zone (Pacific).
const fmt = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Los_Angeles",
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

export function HistoryTable({ plays }: { plays: Play[] }) {
  return (
    <Table>
      <TableHead>
        <TableRow>
          <TableHeaderCell>Played</TableHeaderCell>
          <TableHeaderCell>Track</TableHeaderCell>
          <TableHeaderCell>Artist</TableHeaderCell>
          <TableHeaderCell>Album</TableHeaderCell>
        </TableRow>
      </TableHead>
      <TableBody>
        {plays.map((p, i) => (
          <TableRow key={`${p.played_at}-${i}`}>
            <TableCell>
              <Text className="whitespace-nowrap tabular-nums">
                {fmt.format(new Date(p.played_at))}
              </Text>
            </TableCell>
            <TableCell>
              <Text className="font-medium text-tremor-content-strong">
                {p.track.name ?? "—"}
              </Text>
            </TableCell>
            <TableCell>
              <Text>{p.track.artist ?? "—"}</Text>
            </TableCell>
            <TableCell>
              <Text className="text-tremor-content-subtle">
                {p.track.album ?? "—"}
              </Text>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
