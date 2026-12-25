import { useState } from "react";
import { THEMES, currentAccent, currentThemeId, setCustomAccent, setTheme, shownAccent } from "../lib/themes";
import { circleSwitch } from "../lib/motion";
import { ColorPicker } from "./ColorPicker";
import { Modal } from "./ui";
import { Check } from "lucide-react";

export function ThemeStore({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [sel, setSel] = useState(() => (currentAccent() ? "" : currentThemeId()));
  const [accent, setAccent] = useState(shownAccent);

  return (
    <Modal open={open} onClose={onClose} title="Theme-Store" wide>
      <div className="grid grid-cols-3 sm:grid-cols-4 gap-3">
        {THEMES.map((t) => (
          <button
            key={t.id}
            onClick={() => {
              circleSwitch(() => setTheme(t.id));
              setSel(t.id);
              setAccent(t.accent);
            }}
            aria-pressed={sel === t.id}
            className={`relative rounded-xl p-3 border text-left transition ${
              sel === t.id ? "border-ghg-red ring-2 ring-ghg-red/40" : "border-ghg-line hover:border-ghg-muted"
            }`}
            style={{ background: t.bg || "#101014" }}
          >
            <div className="flex gap-1.5 mb-2">
              <span className="w-7 h-7 rounded-full" style={{ background: t.accent }} />
              <span className="w-7 h-7 rounded-md border border-white/10" style={{ background: t.surface || "#16161c" }} />
            </div>
            {sel === t.id && <span className="fx-pop absolute top-2 right-2 grid place-items-center w-5 h-5 rounded-full bg-white text-black"><Check className="w-3.5 h-3.5" /></span>}
            <span className="text-xs font-semibold" style={{ color: t.text || "#f5f5f7" }}>
              {t.name}
            </span>
          </button>
        ))}
      </div>

      <div className="mt-6 flex items-start gap-3 flex-wrap border-t border-ghg-line pt-4">
        <span className="text-sm text-ghg-muted pt-3">Eigene Akzentfarbe:</span>
        <ColorPicker label="Eigene Akzentfarbe" align="start" value={accent} onChange={(c) => { setAccent(c); setSel(""); setCustomAccent(c); }} />
        <span className="text-xs text-ghg-muted">überschreibt die Theme-Farbe (Theme erneut wählen zum Zurücksetzen)</span>
      </div>
    </Modal>
  );
}
