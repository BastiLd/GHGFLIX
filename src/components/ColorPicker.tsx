import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { SWATCHES, hexToHsv, hsvToHex, parseHex, textOn, type Hsv } from "../../shared/colors.js";

/** Echter Farbwähler: Fläche für Sättigung/Helligkeit, Farbton-Regler,
 *  Schnellwahl und Eingabe von Hand. Bewusst nicht <input type="color">: Das sieht
 *  auf jedem Gerät anders aus und fehlt in manchen TV-Browsern ganz. */
export function ColorPicker({ label, value, onChange, align = "end" }: { label: string; value: string; onChange: (hex: string) => void; align?: "start" | "end" }) {
  const [open, setOpen] = useState(false);
  // Eigener HSV-Stand: Bei Grau und Schwarz geht der Farbton in #rrggbb verloren,
  // der Regler spränge sonst beim Ziehen auf Rot zurück.
  const [hsv, setHsv] = useState<Hsv>(() => hexToHsv(value));
  const [draft, setDraft] = useState(value);
  const [invalid, setInvalid] = useState(false);
  const area = useRef<HTMLDivElement>(null), dragging = useRef(false), id = useId();
  useEffect(() => {
    setDraft(value); setInvalid(false);
    setHsv((old) => (hsvToHex(old) === value.toLowerCase() ? old : { ...hexToHsv(value), ...(hexToHsv(value).s === 0 ? { h: old.h } : {}) }));
  }, [value]);
  const set = (next: Hsv) => { setHsv(next); onChange(hsvToHex(next)); };
  const fromPointer = (e: PointerEvent<HTMLDivElement>) => {
    const r = area.current!.getBoundingClientRect();
    set({ h: hsv.h, s: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), v: 1 - Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) });
  };
  const keys = (e: KeyboardEvent) => {
    const step = e.shiftKey ? 0.1 : 0.02;
    const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }[e.key];
    if (!d) return;
    e.preventDefault(); e.stopPropagation();
    set({ h: hsv.h, s: Math.min(1, Math.max(0, hsv.s + d[0])), v: Math.min(1, Math.max(0, hsv.v + d[1])) });
  };
  const commit = () => { const hex = parseHex(draft); if (hex) { setInvalid(false); onChange(hex); } else { setInvalid(true); } };
  return <div className={`color-picker ${align === "start" ? "start" : ""}`}>
    <button type="button" className="color-picker-toggle" aria-expanded={open} aria-controls={id} aria-label={`${label}: ${value} – Farbe wählen`} onClick={() => setOpen((o) => !o)}>
      <span className="color-picker-chip" style={{ background: value }} />
      <span className="tabular-nums">{value.toUpperCase()}</span>
    </button>
    {open && <div id={id} className="color-picker-panel" role="group" aria-label={`${label} wählen`}>
      <div ref={area} className="color-picker-area no-press" role="slider" tabIndex={0} aria-label={`${label}: Sättigung und Helligkeit`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(hsv.s * 100)}
        aria-valuetext={`Sättigung ${Math.round(hsv.s * 100)} %, Helligkeit ${Math.round(hsv.v * 100)} %`}
        style={{ backgroundColor: hsvToHex({ h: hsv.h, s: 1, v: 1 }) }} onKeyDown={keys}
        onPointerDown={(e) => { dragging.current = true; e.currentTarget.setPointerCapture(e.pointerId); fromPointer(e); }}
        onPointerMove={(e) => { if (dragging.current) fromPointer(e); }}
        onPointerUp={() => { dragging.current = false; }} onPointerCancel={() => { dragging.current = false; }}>
        <span className="color-picker-thumb" style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%`, background: value }} />
      </div>
      <input type="range" className="color-picker-hue" aria-label={`${label}: Farbton`} min={0} max={359} step={1} value={Math.round(hsv.h)} onChange={(e) => set({ ...hsv, h: Number(e.target.value), ...(hsv.s < 0.02 ? { s: 1 } : {}), ...(hsv.v < 0.02 ? { v: 1 } : {}) })} />
      <div className="color-picker-swatches">{SWATCHES.map((c) => <button key={c} type="button" aria-label={`Farbe ${c}`} aria-pressed={c === value.toLowerCase()} style={{ background: c, color: textOn(c) }} onClick={() => onChange(c)}>{c === value.toLowerCase() ? <span className="fx-pop">✓</span> : ""}</button>)}</div>
      <label className="color-picker-hex">Farbcode
        <input aria-label={label} aria-invalid={invalid} type="text" value={draft} maxLength={7} spellCheck={false} onChange={(e) => { setDraft(e.target.value); setInvalid(false); }} onBlur={commit}
          onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Enter") { e.preventDefault(); commit(); } if (e.key === "Escape") { setDraft(value); setInvalid(false); } }} />
      </label>
      {invalid && <p role="alert" className="text-sm text-red-300">Bitte einen Farbcode wie #FF0000 eingeben.</p>}
    </div>}
  </div>;
}
