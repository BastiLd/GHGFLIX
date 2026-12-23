export interface Hsv { h: number; s: number; v: number }
export function isHex(v: unknown): v is string;
export function hexToHsv(hex: string): Hsv;
export function hsvToHex(hsv: Hsv): string;
export function parseHex(text: unknown): string | null;
export function textOn(hex: string): "#000000" | "#ffffff";
export const SWATCHES: string[];
