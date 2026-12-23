interface Ep { id: number; season?: number }
interface SeasonOf<E extends Ep> { season: number; episodes: E[] }
interface Prog { watched?: boolean | number; position?: number; positionSec?: number; updatedAt?: number }
type ProgressOf = (episodeId: number) => Prog | null | undefined;
export interface RememberedSeason { season: number; at: number }
export function latestEpisode<E extends Ep>(seasons: SeasonOf<E>[], progressOf: ProgressOf): { episode: E; progress: Prog; at: number } | null;
export function nextEpisode<E extends Ep>(seasons: SeasonOf<E>[], progressOf: ProgressOf): E | null;
export function neighbours<E extends Ep>(episodes: E[] | null | undefined, id: number): { before: E[]; after: E[] };
export function initialSeason<E extends Ep>(o: { seasons: SeasonOf<E>[]; progressOf: ProgressOf; remembered?: RememberedSeason | null; explicit?: number | null }): number | null;
export function rememberSeason(store: unknown, show: number | string, season: number, at: number): Record<string, RememberedSeason>;
