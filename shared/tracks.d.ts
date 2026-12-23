export interface TrackLike { lang?: string | null; sprache?: string | null; name?: string | null; title?: string | null; forced?: boolean; erzwungen?: boolean }
export interface TrackChoice { lang: string | null; name: string | null; forced: boolean }
export interface RememberedTracks { audio?: TrackChoice | null; sub?: TrackChoice | null; at: number }
export function sameLanguage(a?: string | null, b?: string | null): boolean;
export function trackChoice(track: TrackLike | null | undefined): TrackChoice | null;
export function findTrack<T extends TrackLike>(tracks: T[] | null | undefined, choice: TrackChoice | null | undefined): T | null | undefined;
export function rememberTracks(store: unknown, key: string, patch: Partial<Omit<RememberedTracks, "at">>, at: number): Record<string, RememberedTracks>;
