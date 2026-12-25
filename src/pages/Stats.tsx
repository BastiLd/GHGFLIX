import { useQuery } from "@tanstack/react-query";
import { BarChart3, Clock, Film, HardDrive, PlayCircle, Star, Tv } from "lucide-react";
import { useMemo } from "react";
import { getStats, listMovies, listShows } from "../lib/api";
import { dedupeMovies, parseGenres, quality } from "../lib/format";
import { useStore } from "../lib/store";
import { Num, Spinner } from "../components/ui";
import { useCount } from "../lib/useMotion";

function fmtHours(sec: number): string {
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  if (d > 0) return `${d} Tg. ${h} Std.`;
  if (h > 0) return `${h} Std. ${m} Min.`;
  return `${m} Min.`;
}

/** Die Zeit läuft in Minuten hoch, nicht in Sekunden: Sonst flimmert die Anzeige nur. */
const Hours = ({ seconds }: { seconds: number }) => <>{fmtHours(useCount(Math.floor(seconds / 60)) * 60)}</>;

export default function Stats() {
  const profileId = useStore((s) => s.profileId);
  const { data, isLoading } = useQuery({ queryKey: ["stats", profileId], queryFn: () => getStats(profileId) });
  const movies = useQuery({ queryKey: ["movies"], queryFn: listMovies });
  const shows = useQuery({ queryKey: ["shows"], queryFn: listShows });

  const lib = useMemo(() => {
    const mm = dedupeMovies(movies.data ?? []);
    const ss = shows.data ?? [];
    const episodes = ss.reduce((n, s) => n + s.episodeCount, 0);
    const uhd =
      mm.filter((m) => (m.height ?? 0) >= 1600 || (m.width ?? 0) >= 3000).length +
      ss.filter((s) => (s.height ?? 0) >= 1600 || (s.width ?? 0) >= 3000).length;
    // top genres across the library
    const genreCount = new Map<string, number>();
    [...mm, ...ss].forEach((x) =>
      parseGenres(x.genres).forEach((g) => genreCount.set(g, (genreCount.get(g) ?? 0) + 1)),
    );
    const topGenres = [...genreCount.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
    const maxGenre = topGenres[0]?.[1] ?? 1;
    const bestRated = [...mm, ...ss].filter((x) => (x.rating ?? 0) > 0).sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0))[0];
    // quality distribution across the library
    const qualCount = new Map<string, number>();
    [...mm, ...ss].forEach((x) => {
      const q = quality(x) ?? "Unbekannt";
      qualCount.set(q, (qualCount.get(q) ?? 0) + 1);
    });
    const order = ["8K", "4K", "1440p", "1080p", "720p", "480p", "SD", "Unbekannt"];
    const qualDist = order.filter((q) => qualCount.has(q)).map((q) => [q, qualCount.get(q)!] as [string, number]);
    const maxQual = Math.max(1, ...qualDist.map(([, n]) => n));
    return { movies: mm.length, shows: ss.length, episodes, uhd, topGenres, maxGenre, bestRated, qualDist, maxQual };
  }, [movies.data, shows.data]);

  if (isLoading || movies.isLoading || shows.isLoading)
    return (
      <div className="flex items-center justify-center h-full">
        <Spinner className="w-8 h-8" />
      </div>
    );

  const s = data ?? { watchedSeconds: 0, moviesWatched: 0, episodesWatched: 0, inProgress: 0 };
  const cards = [
    { icon: <Clock className="w-7 h-7" />, label: "Gesamte Watchtime", value: <Hours seconds={s.watchedSeconds} /> },
    { icon: <Film className="w-7 h-7" />, label: "Filme gesehen", value: <Num value={s.moviesWatched} /> },
    { icon: <Tv className="w-7 h-7" />, label: "Folgen gesehen", value: <Num value={s.episodesWatched} /> },
    { icon: <PlayCircle className="w-7 h-7" />, label: "Angefangen", value: <Num value={s.inProgress} /> },
  ];
  const libCards = [
    { icon: <Film className="w-7 h-7" />, label: "Filme in der Bibliothek", value: <Num value={lib.movies} /> },
    { icon: <Tv className="w-7 h-7" />, label: "Serien / Folgen", value: <><Num value={lib.shows} /> / <Num value={lib.episodes} /></> },
    { icon: <HardDrive className="w-7 h-7" />, label: "In 4K verfügbar", value: <Num value={lib.uhd} /> },
    {
      icon: <Star className="w-7 h-7" />,
      label: "Bestbewertet",
      value: lib.bestRated ? `${lib.bestRated.title}` : "–",
      small: true,
    },
  ];

  return (
    <div className="px-8 py-6">
      <h1 className="text-3xl font-black mb-6 flex items-center gap-3">
        <BarChart3 className="w-7 h-7 text-ghg-red" /> Statistik
      </h1>

      <h2 className="text-lg font-bold mb-3">Dein Konsum</h2>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 max-w-4xl mb-8">
        {cards.map((c) => (
          <div key={c.label} data-fx="in" className="fx-light fx-tilt fx-press bg-ghg-surface border border-ghg-line rounded-2xl p-6">
            <div className="text-ghg-red mb-3">{c.icon}</div>
            <p className="text-2xl font-black">{c.value}</p>
            <p className="text-sm text-ghg-muted mt-1">{c.label}</p>
          </div>
        ))}
      </div>

      <h2 className="text-lg font-bold mb-3">Deine Bibliothek</h2>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 max-w-4xl mb-8">
        {libCards.map((c) => (
          <div key={c.label} data-fx="in" className="fx-light fx-tilt fx-press bg-ghg-surface border border-ghg-line rounded-2xl p-6">
            <div className="text-ghg-red mb-3">{c.icon}</div>
            <p className={c.small ? "text-base font-bold line-clamp-2" : "text-2xl font-black"}>{c.value}</p>
            <p className="text-sm text-ghg-muted mt-1">{c.label}</p>
          </div>
        ))}
      </div>

      {lib.qualDist.length > 0 && (
        <>
          <h2 className="text-lg font-bold mb-3">Qualitäts-Verteilung</h2>
          <div className="max-w-2xl space-y-2 mb-8">
            {lib.qualDist.map(([q, n]) => (
              <div key={q} data-fx="in" className="flex items-center gap-3">
                <span className="w-32 text-sm text-ghg-muted truncate">{q}</span>
                <div className="flex-1 h-2.5 rounded-full bg-ghg-surface2 overflow-hidden">
                  <div className="fx-grow h-full bg-ghg-red rounded-full" style={{ width: `${(n / lib.maxQual) * 100}%` }} />
                </div>
                <span className="w-8 text-sm text-ghg-muted text-right tabular-nums"><Num value={n} /></span>
              </div>
            ))}
          </div>
        </>
      )}

      {lib.topGenres.length > 0 && (
        <>
          <h2 className="text-lg font-bold mb-3">Top-Genres</h2>
          <div className="max-w-2xl space-y-2">
            {lib.topGenres.map(([g, n]) => (
              <div key={g} data-fx="in" className="flex items-center gap-3">
                <span className="w-32 text-sm text-ghg-muted truncate">{g}</span>
                <div className="flex-1 h-2.5 rounded-full bg-ghg-surface2 overflow-hidden">
                  <div className="fx-grow h-full bg-ghg-red rounded-full" style={{ width: `${(n / lib.maxGenre) * 100}%` }} />
                </div>
                <span className="w-8 text-sm text-ghg-muted text-right tabular-nums"><Num value={n} /></span>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
