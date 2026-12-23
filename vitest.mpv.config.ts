import { defineConfig } from "vitest/config";
/** Windows-Wiedergabe mit echtem mpv und echtem Server: `npm run test:mpv` (mpv muss installiert
 *  sein, sonst MPV_PATH setzen). Getrennt von `npm test`, weil es rund eine Minute dauert. */
export default defineConfig({ test: { include: ["tests/integration/windows-mpv.test.ts"], environment: "jsdom", testTimeout: 60000, hookTimeout: 60000 } });
