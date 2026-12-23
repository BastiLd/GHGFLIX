export type QualityId = "auto" | "original" | "high" | "medium" | "low" | "mini" | "minimal";
export interface QualityLevel { id: string; height: number | null; width: number | null; kbps: number | null }
export interface QualityInfo { height?: number | null; width?: number | null; kbps?: number | null; stufen?: { id: string; height: number; kbps: number }[] | null }
export interface QualityChoice { id: string; label: string; detail: string }
export const QUALITY_IDS: string[];
export function normalizeQuality(v: unknown): QualityId;
export function resolutionLabel(height?: number | null, width?: number | null): string;
export function dataRateLabel(kbps?: number | null): string;
export function qualityLevels(info?: QualityInfo | null): QualityLevel[];
export function qualityChoices(info?: QualityInfo | null, opts?: { current?: string | null }): QualityChoice[];
export function qualityName(info: QualityInfo | null | undefined, id: string): string;
export function availableQuality(info: QualityInfo | null | undefined, wanted: string): string;
export interface AutoQuality {
  readonly level: QualityLevel;
  start(kbps: number | null, opts?: { cellular?: boolean }): QualityLevel;
  settle(now: number, ms?: number): void;
  tick(now: number, state: { wantsPlay: boolean; buffering: boolean; ahead?: number | null }): { type: "down" | "probe" } | null;
  down(now: number, kbps?: number | null): QualityLevel | null;
  up(now: number, kbps: number | null): QualityLevel | null;
}
export function createAutoQuality(levels: QualityLevel[]): AutoQuality;
export function measureBandwidth(request: (kb: number) => Promise<unknown>, now?: () => number): Promise<number | null>;
