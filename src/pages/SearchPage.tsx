import { useQuery } from "@tanstack/react-query";
import { Play, Search } from "lucide-react";
import { useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { listMovies, listShows, searchEpisodes } from "../lib/api";
import { certAllowed, dedupeMovies, parseGenres, seasonEpisodeLabel } from "../lib/format";
import { useUiPrefs } from "../lib/uiPrefs";
import { stillUrl } from "../lib/img";
import { MovieCardItem, ShowCardItem } from "../components/cards";
import { IdentifyDialog, type IdentifyTarget } from "../components/IdentifyDialog";
import { EmptyState, Grid, Num, SkeletonGrid } from "../components/ui";

export default function SearchPage() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const q = (params.get("q") || "").toLowerCase();
  const [identify, setIdentify] = useState<IdentifyTarget | null>(null);
  const kidsMaxCert = useUiPrefs((s) => s.kidsMaxCert);

  const movies = useQuery({ queryKey: ["movies"], queryFn: listMovies });
  const shows = useQuery({ queryKey: ["shows"], queryFn: listShows });
  const eps = useQuery({
    queryKey: ["searchEps", q],
    queryFn: () => searchEpisodes(q),
    enabled: q.length >= 2,
  });

  if (movies.isLoading || shows.isLoading)
    return (
      <div className="px-8 py-6">
        <div className="skeleton h-8 w-72 rounded mb-6" />
        <SkeletonGrid />
      </div>
    );

  // ranked: title starts with the query first, then title contains, then genre matches
  const rank = (title: string, genres?: string | null) =>
    title.toLowerCase().startsWith(q) ? 0 : title.toLowerCase().includes(q) ? 1 : genreHit(genres) ? 2 : 3;
  const genreHit = (genres?: string | null) =>
    q.length >= 3 && parseGenres(genres).some((g) => g.toLowerCase().includes(q));
  // Die Alterssperre gilt „überall" — bisher zeigte die Suche gesperrte Titel trotzdem.
  const allowed = (x: { cert?: string | null }) => certAllowed(x.cert, kidsMaxCert);
  const mm = dedupeMovies(movies.data ?? [])
    .filter(allowed)
    .filter((m) => m.title.toLowerCase().includes(q) || genreHit(m.genres))
    .sort((a, b) => rank(a.title, a.genres) - rank(b.title, b.genres) || a.title.localeCompare(b.title));
  const ss = (shows.data ?? [])
    .filter(allowed)
    .filter((s) => s.title.toLowerCase().includes(q) || genreHit(s.genres))
    .sort((a, b) => rank(a.title, a.genres) - rank(b.title, b.genres) || a.title.localeCompare(b.title));
  const openShows = new Set((shows.data ?? []).filter(allowed).map((s) => s.id));
  const ee = (eps.data ?? []).filter((e) => openShows.has(e.showId));
  const empty = mm.length === 0 && ss.length === 0 && ee.length === 0;

  return (
    <div className="px-8 py-6">
      <label className="mobile-search-field">
        <Search size={21} aria-hidden="true" />
        <input aria-label="Filme, Serien und Folgen suchen" type="search" placeholder="Filme, Serien und Folgen" value={params.get("q") || ""} onChange={e => setParams(e.target.value ? { q: e.target.value } : {}, { replace: true })} />
      </label>
      <h1 className="text-2xl font-black mb-6 flex items-center gap-3">
        <Search className="w-6 h-6 text-ghg-red" /> {q ? `Ergebnisse für „${params.get("q")}“` : "Entdecken"}
        <span className="text-base font-normal text-ghg-muted">(<Num value={mm.length + ss.length + ee.length} />)</span>
      </h1>

      {empty ? (
        <EmptyState title="Nichts gefunden" hint="Versuche einen anderen Suchbegriff – gesucht wird in Filmen, Serien und Folgentiteln." />
      ) : (
        <div className="space-y-8">
          {ss.length > 0 && (
            <div>
              <h2 className="text-lg font-bold mb-3">Serien <span className="text-sm font-normal text-ghg-muted">({ss.length})</span></h2>
              <Grid items={ss.map((x) => x.id).join()}>
                {ss.map((s) => (
                  <ShowCardItem key={s.id} show={s} onIdentify={setIdentify} />
                ))}
              </Grid>
            </div>
          )}
          {mm.length > 0 && (
            <div>
              <h2 className="text-lg font-bold mb-3">Filme <span className="text-sm font-normal text-ghg-muted">({mm.length})</span></h2>
              <Grid items={mm.map((x) => x.id).join()}>
                {mm.map((m) => (
                  <MovieCardItem key={m.id} movie={m} onIdentify={setIdentify} />
                ))}
              </Grid>
            </div>
          )}
          {ee.length > 0 && (
            <div>
              <h2 className="text-lg font-bold mb-3">Folgen <span className="text-sm font-normal text-ghg-muted">({ee.length})</span></h2>
              <div className="space-y-1.5 max-w-3xl">
                {ee.map((ep) => (
                  <button
                    key={ep.id}
                    onClick={() => navigate(`/play/episode/${ep.id}`)}
                    data-fx="in"
                    className="fx-light w-full flex items-center gap-3 p-2 rounded-lg hover:bg-ghg-surface2 border border-transparent hover:border-ghg-line transition text-left group"
                  >
                    <div className="w-24 aspect-video rounded-md overflow-hidden bg-ghg-bg2 shrink-0 relative">
                      {stillUrl(ep.stillPath) && (
                        <img src={stillUrl(ep.stillPath)!} alt="" className="w-full h-full object-cover" loading="lazy" draggable={false} />
                      )}
                      <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 bg-black/40 transition">
                        <Play className="w-5 h-5 fill-white" />
                      </div>
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold truncate">
                        {ep.title || "Folge"}
                        <span className="text-ghg-muted font-normal"> · {seasonEpisodeLabel(ep.season, ep.episode)}</span>
                      </p>
                      <p className="text-xs text-ghg-muted truncate">{ep.showTitle}</p>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {identify && <IdentifyDialog open onClose={() => setIdentify(null)} target={identify} onDone={() => {}} />}
    </div>
  );
}
