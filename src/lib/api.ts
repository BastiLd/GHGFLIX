import { invoke } from "./backend";
import { usesServer } from "./platform";
import type {
  ContinueItem,
  Episode,
  Extras,
  Favorite,
  Feed,
  FeedBeitrag,
  FeedFilter,
  FeedGruppe,
  FolderPreview,
  ImportSummary,
  Library,
  LibraryKind,
  EpisodeFile,
  Movie,
  Progress,
  Show,
  ShowDetail,
  Stats,
  TmdbImage,
  TmdbResult,
  TrailerVideo,
  Extra,
  ExtraArt,
  ExtraDetail,
  ZuordnungEintrag,
  ZuordnungZiel,
} from "./types";

// ===== settings =====
export const getSetting = (key: string) => invoke<string | null>("get_setting", { key });
export const setSetting = (key: string, value: string) => invoke<void>("set_setting", { key, value });

// ===== libraries =====
export const getLibraries = () => invoke<Library[]>("get_libraries");
export const addLibrary = (path: string, kind: LibraryKind) => invoke<number>("add_library", { path, kind });
export const detectLibraries = (root: string) => invoke<Library[]>("detect_libraries", { root });
export const removeLibrary = (id: number) => invoke<void>("remove_library", { id });

// ===== Auswahl-Fenster für Ordner (Punkt 1) =====
/** Ordner rekursiv nach Videos durchsuchen — verändert nichts. */
export const previewFolder = (path: string) => invoke<FolderPreview>("preview_folder", { path });
/** Auswahl übernehmen: `accept` in die Bibliothek, `reject` in die Ignorierliste. */
export const applyFolderSelection = (root: string, kind: LibraryKind, accept: string[], reject: string[]) =>
  invoke<ImportSummary>("apply_folder_selection", { root, kind, accept, reject });
/** Einen Film von Hand zur Serie zuordnen oder aus deren Filme-Reiter nehmen. */
export const linkMovieToShow = (showId: number, movieId: number, linked: boolean) =>
  invoke<void>("link_movie_to_show", { showId, movieId, linked });
/** Folgennummern einer Staffel wieder aus den Dateinamen (SxxEyy) übernehmen
 *  und die dauerhaften Platzierungen dieser Staffel löschen. Gibt
 *  [geändert, gesamt] zurück. */
export const resetEpisodeNumbersFromFiles = (showId: number, season: number) =>
  invoke<[number, number]>("reset_episode_numbers_from_files", { showId, season });
/** Eine Folge (typischerweise ein Special) ist eigentlich ein Film — in den
 *  Filme-Reiter der Serie verschieben. Gibt die neue Film-ID zurück. */
export const episodeToMovie = (episodeId: number) => invoke<number>("episode_to_movie", { episodeId });
export const listIgnoredFiles = () => invoke<string[]>("list_ignored_files");
export const unignoreFiles = (paths: string[]) => invoke<number>("unignore_files", { paths });

// ===== Kanäle & Feeds (Punkt 5) =====
export const feedsList = () => invoke<Feed[]>("feeds_list");
/** `art` entscheidet, wie die Eingabe gedeutet wird: YouTube-Kanal oder RSS/Atom. */
export const feedAdd = (url: string, art: "youtube" | "blog") => invoke<Feed>("feed_add", { url, art });
export const feedRemove = (id: string) => invoke<boolean>("feed_remove", { id });
/** `gruppeId`: undefined = nicht anfassen, "" = aus der Gruppe nehmen. */
export const feedUpdate = (id: string, teil: { benachrichtigen?: boolean; titel?: string; gruppeIds?: string[]; gruppeId?: string | null }) =>
  invoke<Feed>("feed_update", {
    id,
    benachrichtigen: teil.benachrichtigen ?? null,
    titel: teil.titel ?? null,
    gruppeIds: teil.gruppeIds,
    gruppeId: teil.gruppeId === undefined ? undefined : (teil.gruppeId ?? ""),
  });
/** Beiträge mit allen Filtern der Oberfläche. */
export const feedItems = (filter: FeedFilter = {}) => invoke<FeedBeitrag[]>("feed_items", { filter, ...filter });
/** Merkliste „Später ansehen" umschalten. */
export const feedSaved = (id: string, on: boolean) => invoke<boolean>("feed_saved", { id, on });
/** Gesehen-Markierung umschalten. */
export const feedFormat = (id: string, format: string | null) => invoke<boolean>("feed_format", { id, format });
export const feedWatched = (id: string, on: boolean) => invoke<boolean>("feed_watched", { id, on });

// ── Gruppen (ein Film / eine Serie und die Abos dazu) ──
export const feedGroups = async () => {
  const groups = await invoke<FeedGruppe[]>("feed_groups");
  return Promise.all(groups.map(async (g) => ({ ...g, bild: g.id ? await getSetting(`feed_group_image_${g.id}`) : null })));
};
export const feedGroupAdd = (name: string, emoji?: string, farbe?: string | null) =>
  invoke<{ id: string }>("feed_group_add", { name, emoji: emoji ?? null, farbe: farbe ?? null });
export const feedGroupUpdate = async (
  id: string,
  teil: { bild?: string | null; name?: string; emoji?: string; farbe?: string | null; standardOffen?: boolean; sortierung?: number },
) => {
  if (teil.bild !== undefined) await setSetting(`feed_group_image_${id}`, teil.bild ?? "");
  return invoke<{ id: string }>("feed_group_update", {
    id,
    name: teil.name ?? null,
    emoji: teil.emoji ?? null,
    // "" bedeutet ausdrücklich „Farbe entfernen", null heißt „nicht anfassen".
    farbe: teil.farbe === undefined ? null : (teil.farbe ?? ""),
    standardOffen: teil.standardOffen ?? null,
    sortierung: teil.sortierung ?? null,
  });
};
export const feedGroupRemove = (id: string) => invoke<number>("feed_group_remove", { id });
export const feedRefresh = (id?: string | null) =>
  invoke<{ neu: number; beitraege: FeedBeitrag[] }>("feed_refresh", { id: id ?? null });
export const feedUnread = (art?: "youtube" | "blog" | null) => invoke<number>("feed_unread", { art: art ?? null });
/** Ohne `ids` gilt alles als gelesen. */
export const feedMarkRead = (ids?: string[] | null) => invoke<number>("feed_mark_read", { ids: ids ?? null });

// ===== scanning =====
export const scanLibraries = () => invoke<void>("scan_libraries");
export const refreshMetadata = () => invoke<void>("refresh_metadata");
export const detectIntros = (showId?: number) => invoke<void>("detect_intros", { showId: showId ?? null });
export const isScanning = () => invoke<boolean>("is_scanning");
export const resetLibrary = () => invoke<void>("reset_library");

// ===== library reads =====
export const listMovies = () => invoke<Movie[]>("list_movies");
export const getMovie = (id: number) => invoke<Movie | null>("get_movie", { id });
export const movieVersions = (id: number) => invoke<Movie[]>("movie_versions", { id });
export const listShows = () => invoke<Show[]>("list_shows");
export const getShowDetail = (id: number) => invoke<ShowDetail | null>("get_show_detail", { id });
export const getEpisode = (id: number) => invoke<Episode | null>("get_episode", { id });
export const episodeVersions = (id: number) => invoke<EpisodeFile[]>("episode_versions", { id });
export const listShowEpisodes = (showId: number) => invoke<Episode[]>("list_show_episodes", { showId });
export const pathExists = (path: string) => invoke<boolean>("path_exists", { path });
export const revealInExplorer = (path: string) => invoke<void>("reveal_in_explorer", { path });
export const openAppData = () => invoke<void>("open_app_data");

// ===== TMDb + identify =====
export const searchTmdb = (query: string, kind: "movie" | "tv" | "multi") =>
  invoke<TmdbResult[]>("search_tmdb", { query, kind });
export const identifyMovie = (movieId: number, tmdbId: number, remember = true) =>
  invoke<void>("identify_movie", { movieId, tmdbId, remember });
/** Returns the surviving show id (identifying can merge duplicate folders). */
export const identifyShow = (showId: number, tmdbId: number, remember = true) =>
  invoke<number>("identify_show", { showId, tmdbId, remember });
export const setEpisodeNumbers = (episodeId: number, season: number, episode: number) =>
  invoke<void>("set_episode_numbers", { episodeId, season, episode });
/** "This file is SxxEyy — and everything after it in order": returns assigned count. */
export const assignEpisodesSequential = (episodeId: number, season: number, episode: number) =>
  invoke<number>("assign_episodes_sequential", { episodeId, season, episode });
export interface TmdbEpisodeInfo {
  episode: number;
  title?: string | null;
  overview?: string | null;
  stillPath?: string | null;
  airDate?: string | null;
}
export const tmdbSeasonList = (tmdbId: number, season: number) =>
  invoke<TmdbEpisodeInfo[]>("tmdb_season_list", { tmdbId, season });
export const tmdbSeasonNumbers = (tmdbId: number) =>
  invoke<number[]>("tmdb_season_numbers", { tmdbId });
/** Move a whole season onto another TMDb show (survives rebuilds). Returns the target show id. */
export const reassignSeason = (showId: number, season: number, targetTmdb: number) =>
  invoke<number>("reassign_season", { showId, season, targetTmdb });
/** Move one episode onto another TMDb show as SxxEyy. Returns the target show id. */
export const reassignEpisode = (episodeId: number, targetTmdb: number, season: number, episode: number) =>
  invoke<number>("reassign_episode", { episodeId, targetTmdb, season, episode });
/** Renumber a season by matching filename titles against TMDb episode names. Returns [matched, total]. */
export const repairSeasonTitles = (showId: number, season: number) =>
  invoke<[number, number]>("repair_season_titles", { showId, season });

// ===== progress =====
export const setProgress = (
  profileId: string,
  mediaType: "movie" | "episode",
  refId: number,
  positionSec: number,
  durationSec: number,
  watched: boolean,
) => invoke<void>("set_progress", { profileId, mediaType, refId, positionSec, durationSec, watched });

export const getProgress = (profileId: string, mediaType: "movie" | "episode", refId: number) =>
  invoke<Progress | null>("get_progress", { profileId, mediaType, refId });

export const listProgress = (profileId: string) => invoke<Progress[]>("list_progress", { profileId });
export const continueWatching = (profileId: string) =>
  invoke<ContinueItem[]>("continue_watching", { profileId });
export const recentlyWatched = (profileId: string, limit = 20) =>
  invoke<ContinueItem[]>("recently_watched", { profileId, limit });

export interface FileInfoResult {
  sizeBytes: number;
  modifiedSecs?: number | null;
  exists: boolean;
}
export const fileInfo = (path: string) => invoke<FileInfoResult>("file_info", { path });

export interface RemoteProgressRow {
  mediaType: "movie" | "episode";
  tmdbId: number;
  season?: number | null;
  episode?: number | null;
  positionSec: number;
  durationSec: number;
  watched: boolean;
  updatedAt: number;
}
export const applyRemoteProgress = (profileId: string, rows: RemoteProgressRow[]) =>
  invoke<void>("apply_remote_progress", { profileId, rows });

// ===== favorites / watched / stats / extras =====
export const toggleFavorite = async (profileId: string, mediaType: "movie" | "show", refId: number) => {
  const active = await invoke<boolean>("toggle_favorite", { profileId, mediaType, refId });
  // Der Server führt das Änderungsprotokoll selbst. Es von hier zu schreiben darf nur der
  // Besitzer: Bei allen anderen Accounts schlug das fehl, und das Herz blieb leer,
  // obwohl der Titel längst vorgemerkt war.
  if (usesServer()) return active;
  const media = (mediaType === "movie" ? await listMovies() : await listShows()).find(m => m.id === refId);
  if (media?.tmdbId) {
    const key = "favorite_sync_" + profileId, stamp = Date.now();
    const journal = JSON.parse((await getSetting(key)) || "{}");
    journal[mediaType + ":" + media.tmdbId] = { media_type: mediaType, tmdb_id: media.tmdbId, added_at: stamp, updated_at: stamp, removed: !active };
    await setSetting(key,JSON.stringify(journal));
  }
  return active;
};
export const listFavorites = (profileId: string) => invoke<Favorite[]>("list_favorites", { profileId });
export const setWatched = (profileId: string, mediaType: "movie" | "episode", refId: number, watched: boolean) =>
  invoke<void>("set_watched", { profileId, mediaType, refId, watched });
export const setShowWatched = (profileId: string, showId: number, watched: boolean) =>
  invoke<void>("set_show_watched", { profileId, showId, watched });
export const setSeasonWatched = (profileId: string, showId: number, season: number, watched: boolean) =>
  invoke<void>("set_season_watched", { profileId, showId, season, watched });
export const getStats = (profileId: string) => invoke<Stats>("get_stats", { profileId });
export const tmdbExtras = (mediaType: "movie" | "tv", tmdbId: number) =>
  invoke<Extras>("tmdb_extras", { mediaType, tmdbId });
/** Alle Trailer/Teaser/Clips — mit `season` die einer einzelnen Staffel. */
export const tmdbVideos = (mediaType: "movie" | "tv", tmdbId: number, season?: number | null) =>
  invoke<TrailerVideo[]>("tmdb_videos", { mediaType, tmdbId, season: season ?? null });

// ===== artwork (Plex-style) + quality =====
export const tmdbImages = (
  mediaType: "movie" | "tv" | "season" | "episode",
  tmdbId: number,
  season?: number | null,
  episode?: number | null,
) => invoke<TmdbImage[]>("tmdb_images", { mediaType, tmdbId, season: season ?? null, episode: episode ?? null });

export const setArtwork = (
  target: "movie" | "show" | "episode" | "season",
  id: number,
  path: string,
  opts?: { field?: "poster" | "backdrop"; season?: number },
) => invoke<void>("set_artwork", { target, id, path, field: opts?.field ?? null, season: opts?.season ?? null });

export const getSeasonArt = (showId: number) => invoke<[number, string][]>("get_season_art", { showId });

/**
 * Einzelnes Vorschaubild für die Zeitleiste.
 * `width` kommt aus der Einstellung "Vorschaubild-Größe" — vorher wurde immer
 * mit 320 px erzeugt, große Kacheln waren dadurch unscharf hochskaliert.
 */
export const mediaThumbnail = (path: string, timeSec: number, width?: number) =>
  invoke<string>("media_thumbnail", { path, timeSec, ...(width ? { width } : {}) });

/** Vorgeneriertes Sprite-Blatt (Trickplay) — nur der Server liefert das. */
export interface TrickplayInfo {
  url: string;
  interval: number;
  tileWidth: number;
  tileHeight: number;
  cols: number;
  rows: number;
  count: number;
}
export const trickplayInfo = (path: string) => invoke<TrickplayInfo | null>("trickplay_info", { path });

export const probeQualities = (force = false) => invoke<void>("probe_qualities", { force });

// ===== tools / maintenance =====
export interface ToolStatus {
  path?: string | null;
  ok: boolean;
  version?: string | null;
}
export interface ToolsReport {
  mpv: ToolStatus;
  ffmpeg: ToolStatus;
  ffprobe: ToolStatus;
}
export const checkTools = () => invoke<ToolsReport>("check_tools");
export const thumbCacheSize = () => invoke<number>("thumb_cache_size");
export const clearThumbCache = () => invoke<number>("clear_thumb_cache");
export const dbOptimize = () => invoke<void>("db_optimize");
export const exportData = (path: string) => invoke<number>("export_data", { path });
export const importData = (path: string) => invoke<number>("import_data", { path });

// ===== playback-derived metadata =====
export const setMediaDims = (
  mediaType: "movie" | "episode",
  id: number,
  path: string,
  width: number,
  height: number,
) => invoke<void>("set_media_dims", { mediaType, id, path, width, height });

// ===== intro windows =====
export const setEpisodeIntro = (episodeId: number, start: number, end: number) =>
  invoke<void>("set_episode_intro", { episodeId, start, end });
export const setShowIntro = (showId: number, start: number | null, end: number | null) =>
  invoke<void>("set_show_intro", { showId, start, end });

// ===== search =====
export const searchEpisodes = (query: string) => invoke<Episode[]>("search_episodes", { query });

// ===== Zusatzmaterial, Notizen, Handzuordnung =====
export const showExtras = (showId: number) => invoke<Extra[]>("show_extras", { showId });
export const getExtra = (id: number) => invoke<ExtraDetail | null>("get_extra", { id });
export const setExtraArt = (id: number, art: ExtraArt, staffel: number | null) =>
  invoke<void>("set_extra_art", { id, art, staffel });
export const setNote = (path: string, text: string) => invoke<void>("set_note", { path, text });
export const allNotes = () => invoke<[string, string][]>("all_notes");
export const assignmentList = (onlyUncertain: boolean) =>
  invoke<ZuordnungEintrag[]>("assignment_list", { onlyUncertain });
export const assignFile = (path: string, ziel: ZuordnungZiel) =>
  invoke<void>("assign_file", { path, ziel });
export const clearAssignment = (path: string) => invoke<void>("clear_assignment", { path });
/** Bonusmaterial direkt mit mpv abspielen (kein Bibliothekseintrag nötig). */
export const playFile = (path: string) => invoke<void>("play_file", { path });
