// Echter Server für windows-mpv.test.ts: ein Film (10 Minuten, 720p) mit zwei Tonspuren,
// eingebetteten Untertiteln („Stelle 12" bei Sekunde 12) und einer Untertiteldatei daneben.
// Läuft als eigener Prozess, damit der Test ihn mitten im Film abschalten kann.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const dir = process.env.DATA_DIR, medien = join(dir, "medien"), film = join(medien, "Film.mkv");
Object.assign(process.env, { HOST: "127.0.0.1", GHGFLIX_PASSWORD: "test", AUTO_SCAN: "off", TRICKPLAY: "off", SUPABASE_URL: "", SUPABASE_SERVICE_KEY: "", FEED_INTERVAL_SEC: "99999" });
const { openDb } = await import("../../server/src/db.js");
if (!existsSync(film)) {
  mkdirSync(medien, { recursive: true });
  const srt = (wort) => Array.from({ length: 600 }, (_, i) => { const t = (s) => new Date(s * 1000).toISOString().slice(11, 19) + ",000"; return `${i + 1}\n${t(i)} --> ${t(i + 1)}\n${wort} ${i}\n`; }).join("\n");
  writeFileSync(join(dir, "stellen.srt"), srt("Stelle"));
  writeFileSync(join(medien, "Film.de.srt"), srt("Datei"));
  const r = spawnSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc2=size=1280x720:rate=5:duration=600", "-f", "lavfi", "-i", "sine=440:duration=600", "-f", "lavfi", "-i", "sine=880:duration=600",
    "-i", join(dir, "stellen.srt"), "-map", "0", "-map", "1", "-map", "2", "-map", "3", "-metadata:s:a:0", "language=ger", "-metadata:s:a:1", "language=eng", "-metadata:s:s:0", "language=ger",
    "-c:v", "libx264", "-preset", "ultrafast", "-g", "10", "-pix_fmt", "yuv420p", "-c:a", "aac", "-c:s", "srt", film], { encoding: "utf8" });
  if (r.status !== 0) throw new Error(r.stderr);
  openDb().prepare("INSERT INTO movies(id,title,path,added_at) VALUES(1,'Film',?,1)").run(film);
}
await import("../../server/src/index.js");
