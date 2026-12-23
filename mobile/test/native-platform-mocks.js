import { vi } from "vitest";
/* Leitung nie wirklich messen: Tests bestimmen selbst, was „gemessen" wird. */
export const leitung = { kbps: 100000, mobil: false };
globalThis.__leitung = leitung;
vi.mock("../src/leitung.js", () => ({
  leitungMessen: vi.fn(async () => globalThis.__leitung.kbps),
  mobileDaten: vi.fn(async () => globalThis.__leitung.mobil),
}));
vi.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));
vi.mock("expo-status-bar", () => ({ StatusBar: () => null }));
vi.mock("expo-constants", () => ({ default: { expoConfig: { extra: { eas: { projectId: "b14ed30d-3ecc-4465-ac79-7988b90ab0d8" } } } } }));
vi.mock("@react-native-async-storage/async-storage", () => ({ default: {
  getItem: vi.fn(async () => null), setItem: vi.fn(async () => {}), removeItem: vi.fn(async () => {}),
} }));
