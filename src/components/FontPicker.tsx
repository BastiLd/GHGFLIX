import { useMemo, useState } from "react";
import { cssFontFamily, deviceFontName, fontLabel, type PlayerField } from "../../shared/player-settings.js";
import { listDeviceFonts } from "../lib/deviceFonts";

/** Drei Standardarten plus alles, was auf diesem Gerät installiert ist. */
export function FontPicker({ field, value, onChange }: { field: PlayerField; value: string; onChange: (v: string) => void }) {
  const [fonts, setFonts] = useState<string[] | null>(null), [open, setOpen] = useState(false), [busy, setBusy] = useState(false), [search, setSearch] = useState("");
  const shown = useMemo(() => (fonts ?? []).filter((f) => f.toLowerCase().includes(search.trim().toLowerCase())), [fonts, search]);
  const load = async () => {
    if (open) { setOpen(false); return; }
    setOpen(true);
    if (!fonts) { setBusy(true); setFonts(await listDeviceFonts()); setBusy(false); }
  };
  const entry = (v: string, name: string) => <button key={v} type="button" aria-pressed={value === v} style={{ fontFamily: cssFontFamily(v) }} onClick={() => onChange(v)}>{name}{value === v && <span aria-hidden>✓</span>}</button>;
  return <div className="font-picker">
    <div className="player-choice-field"><span>{field.label}</span>
      <div className="font-picker-generic" role="group" aria-label={field.label}>{field.choices!.map(([v, name]) => entry(v, name))}</div></div>
    <button type="button" className="touch-secondary" aria-expanded={open} onClick={() => void load()}>{deviceFontName(value) ? <>Schrift vom Gerät: <span style={{ fontFamily: cssFontFamily(value) }}>{fontLabel(value)}</span></> : "Schrift von diesem Gerät wählen"}</button>
    {open && <div className="font-picker-list" role="group" aria-label="Schriften auf diesem Gerät">
      {busy && <p role="status">Schriften werden gelesen …</p>}
      {!busy && (fonts?.length ?? 0) > 12 && <input type="search" aria-label="Schrift suchen" placeholder="Schrift suchen" value={search} onChange={(e) => setSearch(e.target.value)} onKeyDown={(e) => e.stopPropagation()} />}
      {!busy && <div className="font-picker-scroll">{shown.map((f) => entry(`font:${f}`, f))}</div>}
      {!busy && !shown.length && <p>{search ? "Keine passende Schrift gefunden." : "Dieser Browser verrät keine installierten Schriften."}</p>}
    </div>}
  </div>;
}
