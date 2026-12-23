type VersionFields = { id: number; height?: number | null };
export declare function dedupeMovies<T extends VersionFields>(list: T[] | null | undefined): (T & { versionIds?: number[] })[];
export declare function isMovieVersion(movie: { id: number; versionIds?: number[] }, id: number): boolean;
export declare function resolutionName(width?: number | null, height?: number | null): string | null;
export declare function partOf(path: string | null | undefined): number;
export declare function versionLabels(versions: { id: number; path?: string | null; width?: number | null; height?: number | null }[]): { id: number; label: string; part?: number }[];
export declare function similarTitles<T extends { id: number; rating?: number | null; versionIds?: number[] }>(
  me: { id: number; genres: string[] }, items: T[], genresOf: (item: T) => string[], limit?: number,
): T[];
export declare function addedMs(added?: number | null): number;
export declare function isRecentlyAdded(added?: number | null, now?: number, days?: number): boolean;
