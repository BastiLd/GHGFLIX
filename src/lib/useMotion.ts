/** React-Seite der Bewegung (siehe motion.ts): gleitende Markierung, Nachrücken,
 *  Abschied und zählende Zahlen. */
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { SPRING, motionOn, play } from "./motion";

/** Markierung, die zum neu Gewählten gleitet. Die vordere Kante eilt voraus, die hintere
 *  zieht wie ein Gummiband nach. Im Kasten liegt dafür ein <span className="fx-glider">. */
export function useGlider(box: RefObject<HTMLElement | null>, active: string) {
  useLayoutEffect(() => {
    const el = box.current, bar = el?.querySelector<HTMLElement>(":scope > .fx-glider");
    if (!el || !bar) return;
    let last: { x: number; y: number; w: number; h: number } | null = null, target: Element | null = null;
    const place = () => {
      const on = el.querySelector<HTMLElement>(active);
      if (!on || !on.offsetWidth) { bar.style.opacity = "0"; last = null; target = null; return; }
      // offsetLeft statt Rechteck: Ein gerade wackelnder Knopf ist sonst falsch vermessen.
      let x = 0, y = 0, node: HTMLElement | null = on;
      while (node && node !== el) { x += node.offsetLeft; y += node.offsetTop; node = node.offsetParent as HTMLElement | null; }
      if (!node) { const b = el.getBoundingClientRect(), o = on.getBoundingClientRect(); x = o.left - b.left; y = o.top - b.top; }
      const to = { x, y, w: on.offsetWidth, h: on.offsetHeight };
      Object.assign(bar.style, { opacity: "1", width: `${to.w}px`, height: `${to.h}px`, transform: `translate(${to.x}px,${to.y}px)` });
      if (last && on !== target && (last.x !== to.x || last.y !== to.y)) {
        const f = last, x = Math.min(f.x, to.x), row = f.y === to.y;
        const at = (r: { x: number; y: number; w: number; h: number }) => ({ transform: `translate(${r.x}px,${r.y}px)`, width: `${r.w}px`, height: `${r.h}px` });
        play(bar, [
          { ...at(f), easing: "cubic-bezier(.3,0,.4,1)" },
          { ...(row ? at({ x, y: to.y + to.h * 0.06, w: Math.max(f.x + f.w, to.x + to.w) - x, h: to.h * 0.88 }) : at({ x: (f.x + to.x) / 2, y: (f.y + to.y) / 2, w: (f.w + to.w) / 2, h: (f.h + to.h) / 2 })), offset: 0.42, easing: SPRING },
          at(to),
        ], { duration: 420 });
      }
      last = to; target = on;
    };
    place();
    const resize = typeof ResizeObserver !== "undefined" ? new ResizeObserver(place) : null;
    resize?.observe(el);
    const change = new MutationObserver((list) => { if (list.some((m) => m.target !== bar)) place(); });
    change.observe(el, { subtree: true, childList: true, attributes: true, attributeFilter: ["class", "aria-pressed", "aria-selected", "aria-current"] });
    return () => { resize?.disconnect(); change.disconnect(); };
  }, [active, box]);
}

/** Kinder gleiten an ihren neuen Platz, Entferntes blendet an seiner alten Stelle aus.
 *  `key` ändert sich mit der Liste (z. B. das Ergebnis von useMemo). */
export function useFlip<T extends HTMLElement>(key: unknown) {
  const box = useRef<T>(null), old = useRef(new Map<HTMLElement, { x: number; y: number }>());
  useLayoutEffect(() => {
    const el = box.current, before = old.current, now = new Map<HTMLElement, { x: number; y: number }>();
    if (el) {
      const top = el.getBoundingClientRect().top, near = (y: number) => top + y > -260 && top + y < innerHeight + 80;
      for (const child of el.children) if (child instanceof HTMLElement && !child.dataset.ghost) now.set(child, { x: child.offsetLeft, y: child.offsetTop });
      if (motionOn() && before.size) {
        let i = 0;
        for (const [child, p] of now) {
          const f = before.get(child);
          if (!f || (f.x === p.x && f.y === p.y) || !(near(p.y) || near(f.y))) continue;
          play(child, [{ transform: `translate(${f.x - p.x}px,${f.y - p.y}px)` }, { transform: "none" }], { duration: 480, delay: Math.min(i++, 12) * 12, easing: SPRING, fill: "backwards" });
        }
        let gone = 0;
        for (const [child, f] of before) {
          if (now.has(child) || child.isConnected || !near(f.y) || gone++ > 11) continue;
          const ghost = child.cloneNode(true) as HTMLElement;
          ghost.dataset.ghost = "1"; ghost.setAttribute("aria-hidden", "true"); ghost.inert = true;
          Object.assign(ghost.style, { position: "absolute", left: `${f.x}px`, top: `${f.y}px`, pointerEvents: "none", margin: "0" });
          el.appendChild(ghost);
          const a = play(ghost, [{ opacity: 1, transform: "none" }, { opacity: 0, transform: "scale(.8)" }], { duration: 220, easing: "ease-in", fill: "forwards" });
          if (a) a.onfinish = a.oncancel = () => ghost.remove(); else ghost.remove();
        }
      }
    }
    old.current = now;
  }, [key]);
  return box;
}

/** Abschied: Beim Verschwinden bleibt kurz ein Abbild stehen und blendet aus. Das Original
 *  ist sofort weg — Tasten, Fokus und Tests sehen nur den echten Stand. */
export function useExitGhost(ref: RefObject<HTMLElement | null>, inner?: string) {
  useLayoutEffect(() => {
    const el = ref.current;
    return () => {
      if (!el || !motionOn()) return;
      const r = el.getBoundingClientRect(), ghost = el.cloneNode(true) as HTMLElement;
      const from = [...el.querySelectorAll("*")], scrolled = from.map((n, i) => [i, n.scrollTop] as const).filter(([, y]) => y > 0);
      ghost.setAttribute("aria-hidden", "true"); ghost.inert = true; ghost.dataset.ghost = "1";
      for (const n of [ghost, ...ghost.querySelectorAll("[role],[id]")]) { n.removeAttribute("role"); n.removeAttribute("id"); }
      queueMicrotask(() => {
        if (el.isConnected) return; // React prüft im Entwicklungsmodus nur; es bleibt stehen.
        Object.assign(ghost.style, { position: "fixed", left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px`, right: "auto", bottom: "auto", margin: "0", pointerEvents: "none" });
        ghost.classList.add("fx-ghost");
        document.body.appendChild(ghost);
        const all = ghost.querySelectorAll("*"); for (const [i, y] of scrolled) if (all[i]) all[i].scrollTop = y;
        const box = inner ? ghost.querySelector(inner) : null;
        if (box) play(box, [{ transform: "none" }, { transform: "translateY(18px) scale(.94)" }], { duration: 190, easing: "ease-in", fill: "forwards" });
        const a = play(ghost, [{ opacity: 1, transform: "none" }, { opacity: 0, transform: box ? "none" : "translateY(6px) scale(.94)" }], { duration: 190, easing: "ease-in", fill: "forwards" });
        if (a) a.onfinish = a.oncancel = () => ghost.remove(); else ghost.remove();
      });
    };
    // Nur beim echten Verschwinden.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}

/** Zahl zählt beim Auftritt von 0 und danach weich vom alten zum neuen Wert. */
export function useCount(value: number) {
  const [shown, setShown] = useState(() => (motionOn() ? 0 : value)), at = useRef(shown);
  useEffect(() => {
    const from = at.current;
    if (!motionOn() || from === value || !Number.isFinite(value)) { at.current = value; setShown(value); return; }
    const span = Math.min(1100, 420 + Math.abs(value - from) * 4), start = performance.now();
    let frame = requestAnimationFrame(function step(t) {
      const p = Math.min(1, Math.max(0, (t - start) / span)), e = 1 - (1 - p) ** 3;
      at.current = p < 1 ? Math.round(from + (value - from) * e) : value;
      setShown(at.current);
      if (p < 1) frame = requestAnimationFrame(step);
    });
    // Schläft der Tab, kommt kein Bild mehr: Der richtige Wert muss trotzdem dastehen.
    const safe = window.setTimeout(() => { at.current = value; setShown(value); }, span + 400);
    return () => { cancelAnimationFrame(frame); clearTimeout(safe); };
  }, [value]);
  return shown;
}

/** Nach unten ziehen lädt neu. Als App am iPhone-Startbildschirm gibt es dafür sonst nichts. */
export function usePull(scroller: RefObject<HTMLElement | null>, refresh: () => Promise<unknown>) {
  const run = useRef(refresh); run.current = refresh;
  useEffect(() => {
    const el = scroller.current;
    if (!el || !("ontouchstart" in window)) return;
    const chip = document.createElement("div");
    chip.className = "fx-pull"; chip.setAttribute("aria-hidden", "true");
    chip.innerHTML = '<svg viewBox="0 0 24 24"><path d="M20 12a8 8 0 1 1-2.3-5.6M20 3v4.4h-4.4"/></svg>';
    el.parentElement?.appendChild(chip);
    let from: { x: number; y: number } | null = null, pull = 0, busy = false;
    const show = (y: number, ready: boolean) => { chip.style.transform = `translate(-50%,${y}px) rotate(${Math.round(y * 3)}deg)`; chip.style.opacity = String(Math.min(1, y / 40)); chip.classList.toggle("ready", ready); };
    const rest = () => { chip.classList.remove("ready", "busy"); chip.style.transform = "translate(-50%,-8px)"; chip.style.opacity = "0"; };
    const start = (e: TouchEvent) => { from = !busy && el.scrollTop <= 0 && e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null; pull = 0; };
    const move = (e: TouchEvent) => {
      if (!from) return;
      const dy = e.touches[0].clientY - from.y, dx = Math.abs(e.touches[0].clientX - from.x);
      if (el.scrollTop > 0 || dy < 0 || (pull === 0 && dx > dy)) { if (pull) rest(); from = null; pull = 0; return; }
      if (dy < 14) return;
      pull = Math.min(96, (dy - 14) * 0.5);
      chip.classList.add("drag"); show(pull, pull > 62);
    };
    const end = () => {
      chip.classList.remove("drag");
      if (!from) return;
      from = null;
      if (pull <= 62) { rest(); return; }
      busy = true; chip.classList.add("busy"); chip.style.transform = "translate(-50%,54px)";
      const least = new Promise((r) => setTimeout(r, 650));
      void Promise.allSettled([run.current(), least]).then(() => { busy = false; rest(); });
    };
    el.addEventListener("touchstart", start, { passive: true }); el.addEventListener("touchmove", move, { passive: true });
    el.addEventListener("touchend", end); el.addEventListener("touchcancel", end);
    rest();
    return () => { chip.remove(); el.removeEventListener("touchstart", start); el.removeEventListener("touchmove", move); el.removeEventListener("touchend", end); el.removeEventListener("touchcancel", end); };
  }, [scroller]);
}

/** Blatt oder Meldung mit dem Finger wegwischen; zu kurz gezogen federt es zurück. */
export function useSwipeAway(ref: RefObject<HTMLElement | null>, axis: "x" | "y", away: () => void, grip?: string) {
  const run = useRef(away); run.current = away;
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let from: { x: number; y: number; t: number } | null = null, d = 0;
    const down = (e: TouchEvent) => { from = !grip || (e.target as Element).closest?.(grip) ? { x: e.touches[0].clientX, y: e.touches[0].clientY, t: performance.now() } : null; d = 0; };
    const move = (e: TouchEvent) => {
      if (!from) return;
      d = axis === "x" ? e.touches[0].clientX - from.x : e.touches[0].clientY - from.y;
      if (axis === "y" && d < 0) d *= 0.15; // nach oben wie am Gummiband
      el.style.transform = axis === "x" ? `translateX(${d}px)` : `translateY(${d}px)`;
      if (axis === "x") el.style.opacity = String(Math.max(0.2, 1 - Math.abs(d) / 260));
    };
    const up = () => {
      if (!from) return;
      const quick = Math.abs(d) / Math.max(1, performance.now() - from.t) > 0.55, far = axis === "x" ? Math.abs(d) > 90 : d > 110;
      from = null;
      if ((far || (quick && Math.abs(d) > 30)) && (axis === "x" || d > 0)) { run.current(); return; }
      const at = el.style.transform; el.style.transform = ""; el.style.opacity = "";
      if (at) play(el, [{ transform: at }, { transform: "none" }], { duration: 380, easing: SPRING });
    };
    el.addEventListener("touchstart", down, { passive: true }); el.addEventListener("touchmove", move, { passive: true });
    el.addEventListener("touchend", up); el.addEventListener("touchcancel", up);
    return () => { el.removeEventListener("touchstart", down); el.removeEventListener("touchmove", move); el.removeEventListener("touchend", up); el.removeEventListener("touchcancel", up); };
  }, [axis, grip, ref]);
}
