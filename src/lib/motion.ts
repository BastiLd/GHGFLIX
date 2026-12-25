/**
 * Bewegung der Web- und Windows-Oberfläche: Drücken, Wackeln, Licht, Neigen, Auftritt.
 *
 * EINE Schicht für alles statt einer Animation je Knopf: Die Zuhörer hängen am Dokument
 * und finden den Knopf selbst. Neue Seiten reagieren dadurch von allein.
 *
 * REGELN, an denen sonst etwas kaputtgeht:
 * - Kein `transform` darf stehen bleiben. Ein Vorfahre mit transform verankert jedes
 *   `position: fixed` darunter an sich statt am Fenster (so hingen einmal alle Dialoge
 *   am Seitenende). Darum laufen Auftritte ohne „forwards" und enden bei „none".
 * - Tailwind 4 setzt scale/translate/rotate als EIGENE Eigenschaften. Hier wird nur
 *   `transform` animiert, damit sich beides nicht überschreibt.
 * - Nichts wartet unsichtbar: Was nie ins Bild kommt, ist einfach ohne Auftritt da.
 * - Aus bei „Weniger Bewegung" am Gerät und beim Schalter „Animationen" in den
 *   Einstellungen. Maßgeblich ist die Klasse `fx` an <html>; auch das CSS hängt daran.
 */

const canAnimate = typeof Element !== "undefined" && "animate" in Element.prototype;
const reduced = typeof window !== "undefined" && typeof window.matchMedia === "function" ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;
let wanted = true;

/** Federn. Eine Kurve mit Überschwingen versteht auch ein alter TV-Browser. */
export const SPRING = "cubic-bezier(.3,1.5,.5,1)";
export const SOFT = "cubic-bezier(.2,.9,.25,1)";

export const motionOn = () => canAnimate && wanted && !reduced?.matches;
const root = () => document.documentElement;
const tv = () => document.body.classList.contains("tv-mode");
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Vom Schalter „Animationen" und von der Geräteeinstellung aufgerufen. */
export function setMotion(on = wanted) {
  wanted = on;
  root().classList.toggle("fx", motionOn());
}

/** animate(), das auf alten Geräten still nichts tut statt zu werfen. */
export function play(el: Element, frames: Keyframe[], options: KeyframeAnimationOptions): Animation | null {
  if (!motionOn()) return null;
  try { return el.animate(frames, options); } catch { return null; }
}

/* ══ Drücken und Wackeln ═════════════════════════════════════════════════ */

const PRESS = "button,a[href],summary,[role=button],.fx-press";
const NO_PRESS = ".no-press,[data-no-press]";
const pointer = { x: 0, y: 0, at: 0, el: null as Element | null };

const pressable = (t: EventTarget | null): HTMLElement | null => {
  const el = t instanceof Element ? t.closest<HTMLElement>(PRESS) : null;
  return !el || el.closest(NO_PRESS) || (el as HTMLButtonElement).disabled ? null : el;
};

/** Lage unter dem Finger: kippt zur Druckstelle. Große Flächen kippen weniger, sonst
 *  verschwände bei einer Zeile über die ganze Breite der halbe Text. */
function pose(el: HTMLElement, x: number, y: number) {
  const r = el.getBoundingClientRect(), long = Math.max(r.width, r.height, 1);
  const px = clamp(((x - r.left) / (r.width || 1)) * 2 - 1, -1, 1), py = clamp(((y - r.top) / (r.height || 1)) * 2 - 1, -1, 1);
  const tilt = long > 420 ? 2.5 : long > 170 ? 7 : 13;
  return `perspective(700px) rotateX(${(-py * tilt).toFixed(2)}deg) rotateY(${(px * tilt).toFixed(2)}deg) scale(${(1 - Math.min(0.1, 6 / long)).toFixed(4)})`;
}
/** Wackelpudding: Ausschlag in Pixeln begrenzt, damit kleine und große Knöpfe gleich stark wackeln. */
export function wobble(el: HTMLElement, from = "none") {
  const r = el.getBoundingClientRect();
  const ax = Math.min(0.12, 7 / (r.width || 1)), ay = Math.min(0.12, 6 / (r.height || 1));
  const s = (k: number, turn: number) => `perspective(700px) rotateX(0deg) rotateY(0deg) scale(${(1 + ax * k).toFixed(4)},${(1 - ay * k).toFixed(4)}) rotate(${r.width > 260 ? 0 : turn}deg)`;
  return play(el, [
    { transform: from, easing: "ease-out" },
    { transform: s(1, -0.9), offset: 0.2, easing: "ease-in-out" },
    { transform: s(-0.7, 0.7), offset: 0.42, easing: "ease-in-out" },
    { transform: s(0.38, -0.3), offset: 0.64, easing: "ease-in-out" },
    { transform: s(-0.16, 0), offset: 0.84, easing: "ease-in-out" },
    { transform: "none" },
  ], { duration: 640 });
}

let held: { el: HTMLElement; pose: string; anim: Animation | null; timer: number; x: number; y: number; id: number } | null = null;

function release(quiet: boolean) {
  if (!held) return;
  const { el, pose: at, anim, timer } = held;
  held = null;
  window.clearTimeout(timer);
  const down = !!anim;
  anim?.cancel();
  if (quiet) { if (down) play(el, [{ transform: at }, { transform: "none" }], { duration: 180, easing: "ease-out" }); }
  else wobble(el, at);
}

function onDown(e: PointerEvent) {
  pointer.x = e.clientX; pointer.y = e.clientY; pointer.at = performance.now(); pointer.el = e.target as Element;
  if (e.button !== 0 || !motionOn()) return;
  lightTouch(e);
  const el = pressable(e.target);
  if (!el) return;
  release(true);
  const at = pose(el, e.clientX, e.clientY);
  const press = () => { if (held?.el === el) held.anim = play(el, [{ transform: "none" }, { transform: at }], { duration: 90, easing: "ease-out", fill: "forwards" }); };
  // Mit dem Finger erst nach einem Moment: Wer zum Scrollen ansetzt, soll keine Karte eindrücken.
  held = { el, pose: at, anim: null, timer: 0, x: e.clientX, y: e.clientY, id: e.pointerId };
  if (e.pointerType === "touch") held.timer = window.setTimeout(press, 60); else press();
}
function onUp(e: PointerEvent) {
  lightOff();
  const el = held?.el;
  if (held && e.pointerId === held.id) release(!(e.target instanceof Node && el!.contains(e.target)) || Math.hypot(e.clientX - held.x, e.clientY - held.y) > 24);
  else if (e.button === 0 && performance.now() - pointer.at < 400 && Math.hypot(e.clientX - pointer.x, e.clientY - pointer.y) < 8) tapVoid(e);
}

/* ══ Tippen ins Leere: ein Ring aus Zacken, wie die ZickZack-Linie im Logo ═ */

const HANDLED = `${PRESS},input,select,textarea,label,video,canvas,[role=slider],[role=dialog],[data-testid=player-gesture-surface],.touch-sheet-backdrop,.no-ring`;
const SVG = "http://www.w3.org/2000/svg";
const zack = (spikes: number, outer: number, inner: number) => Array.from({ length: spikes * 2 }, (_, i) => {
  const a = (i / (spikes * 2)) * Math.PI * 2, r = i % 2 ? inner : outer;
  return `${(50 + Math.cos(a) * r).toFixed(1)},${(50 + Math.sin(a) * r).toFixed(1)}`;
}).join(" ");

function overlay(size: number, x: number, y: number) {
  const el = document.createElement("span");
  el.className = "fx-spark"; el.setAttribute("aria-hidden", "true");
  Object.assign(el.style, { left: `${x - size / 2}px`, top: `${y - size / 2}px`, width: `${size}px`, height: `${size}px` });
  document.body.appendChild(el);
  return el;
}
/** Zeigt etwas kurz an und räumt es sicher weg, auch wenn der Tab dabei schläft. */
function flash(el: HTMLElement, frames: Keyframe[], options: KeyframeAnimationOptions) {
  const anim = play(el, frames, options);
  if (!anim) { el.remove(); return; }
  anim.onfinish = anim.oncancel = () => el.remove();
}
function tapVoid(e: PointerEvent) {
  if (!motionOn() || tv() || !(e.target instanceof Element) || e.target.closest(HANDLED) || location.hash.startsWith("#/play/")) return;
  const el = overlay(72, e.clientX, e.clientY), svg = document.createElementNS(SVG, "svg"), line = document.createElementNS(SVG, "polygon");
  svg.setAttribute("viewBox", "0 0 100 100"); line.setAttribute("points", zack(11, 46, 37));
  svg.appendChild(line); el.appendChild(svg);
  flash(el, [{ transform: "scale(.15) rotate(-16deg)", opacity: 0.95 }, { transform: "scale(1) rotate(8deg)", opacity: 0 }], { duration: 480, easing: SOFT });
}

/** Funken, die aus einem Knopf fliegen: gemerkt, gesehen, geschafft. */
export function burst(at?: Element | { x: number; y: number } | null, count = 12) {
  if (!motionOn()) return;
  const r = at instanceof Element ? at.getBoundingClientRect() : null;
  const x = r ? r.left + r.width / 2 : at && "x" in at ? at.x : pointer.x, y = r ? r.top + r.height / 2 : at && "y" in at ? at.y : pointer.y;
  if (!x && !y) return;
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2 + Math.random() * 0.5, far = 34 + Math.random() * 44, size = 7 + Math.random() * 9;
    const el = overlay(size, x, y); el.classList.add(["fx-spark-a", "fx-spark-b", "fx-spark-c"][i % 3]);
    const dx = Math.cos(a) * far, dy = Math.sin(a) * far - 14, turn = (Math.random() - 0.5) * 540;
    flash(el, [
      { transform: "translate(0,0) scale(.3)", opacity: 1, easing: "cubic-bezier(.1,.8,.3,1)" },
      { transform: `translate(${dx}px,${dy}px) rotate(${turn}deg) scale(1)`, opacity: 1, offset: 0.45, easing: "ease-in" },
      { transform: `translate(${dx * 1.15}px,${dy + 46}px) rotate(${turn * 1.6}deg) scale(.4)`, opacity: 0 },
    ], { duration: 720 + Math.random() * 260 });
  }
}
/** Hat gerade jemand hier getippt? Dann feiern. Kommt der Wert nur frisch vom Server, nicht. */
export const justPressed = (el: Element | null) => !!el && !!pointer.el && el.contains(pointer.el) && performance.now() - pointer.at < 2500;

/* ══ Licht unter Maus und Finger, Kacheln neigen sich ════════════════════ */

let lit: HTMLElement | null = null, tilted: HTMLElement | null = null, frame = 0, move: PointerEvent | null = null;
function light(el: HTMLElement, x: number, y: number) {
  const r = el.getBoundingClientRect();
  el.style.setProperty("--lx", `${Math.round(x - r.left)}px`); el.style.setProperty("--ly", `${Math.round(y - r.top)}px`);
}
function lightTouch(e: PointerEvent) {
  const el = (e.target as Element | null)?.closest?.<HTMLElement>(".fx-light");
  if (!el || e.pointerType === "mouse") return;
  light(el, e.clientX, e.clientY); el.classList.add("fx-lit"); lit = el;
}
const lightOff = () => { lit?.classList.remove("fx-lit"); lit = null; };
function untilt() {
  if (!tilted) return;
  const el = tilted; tilted = null;
  el.style.transition = `transform .5s ${SPRING}`; el.style.transform = "perspective(800px) rotateX(0deg) rotateY(0deg)";
  // Danach ganz weg: Hunderte Karten mit 3D-Ebene kosten sonst spürbar Speicher.
  window.setTimeout(() => { if (tilted !== el) { el.style.transform = ""; el.style.transition = ""; } }, 520);
}
function onMove(e: PointerEvent) {
  if (e.pointerType !== "mouse" || !motionOn() || tv()) return;
  move = e;
  if (!frame) frame = requestAnimationFrame(() => {
    frame = 0;
    const t = move?.target instanceof Element ? move.target : null;
    const spot = t?.closest<HTMLElement>(".fx-light");
    if (spot && move) light(spot, move.clientX, move.clientY);
    const card = t?.closest<HTMLElement>(".fx-tilt") ?? null;
    if (card !== tilted) untilt();
    if (card && move) {
      const r = card.getBoundingClientRect(), x = (move.clientX - r.left) / r.width - 0.5, y = (move.clientY - r.top) / r.height - 0.5;
      tilted = card;
      card.style.transition = "transform .12s linear";
      card.style.transform = `perspective(800px) rotateX(${(-y * 11).toFixed(2)}deg) rotateY(${(x * 13).toFixed(2)}deg)`;
    }
  });
}

/* ══ Auftritt: von oben nach unten, rechts einen Hauch später ════════════ */

const REVEAL = [".media-card", ".ghg-media-row h2", ".ghg-hero-content > *", ".ghg-detail-heading > * > *", ".ghg-episode-row", ".ghg-season-heading > *", ".mobile-link-list > a", ".mobile-profile", ".mobile-install", ".mobile-more > h1", "[data-fx=in]"].join(",");
const seen = new WeakSet<Element>();

function enter(list: Element[], scrolling: boolean) {
  const at = list.map((el) => ({ el, r: el.getBoundingClientRect() })).sort((a, b) => Math.round((a.r.top - b.r.top) / 24) || a.r.left - b.r.left);
  at.forEach(({ el }, i) => {
    const card = el.matches(".media-card,.fx-light");
    play(el, card
      ? [{ opacity: 0, transform: "translateY(26px) scale(.92)" }, { opacity: 1, offset: 0.5 }, { opacity: 1, transform: "none" }]
      : [{ opacity: 0, transform: "translateY(16px)" }, { opacity: 1, offset: 0.55 }, { opacity: 1, transform: "none" }],
    { duration: card ? 560 : 460, delay: Math.min(i, 16) * (scrolling ? 26 : 34), easing: SPRING, fill: "backwards" });
  });
}
let io: IntersectionObserver | null = null;
function collect(nodes: Element[]) {
  if (!motionOn() || location.hash.startsWith("#/play/")) return;
  const now: Element[] = [];
  for (const node of nodes) for (const el of [...(node.matches(REVEAL) ? [node] : []), ...node.querySelectorAll(REVEAL)]) {
    if (seen.has(el)) continue;
    seen.add(el);
    const r = el.getBoundingClientRect();
    if (r.width && r.top < innerHeight && r.bottom > 0 && r.left < innerWidth && r.right > 0) now.push(el); else io?.observe(el);
  }
  if (now.length) enter(now, false);
}

/* ══ Scrollen: Kopfzeile hebt sich, Titelbild bleibt etwas zurück ════════ */

function onScroll(e: Event) {
  const el = e.target;
  if (!(el instanceof HTMLElement) || el.tagName !== "MAIN") return;
  const y = Math.max(0, el.scrollTop), lift = clamp(y / 90, 0, 1).toFixed(2);
  document.querySelectorAll<HTMLElement>(".mobile-header,.desktop-header").forEach((h) => h.style.setProperty("--lift", lift));
  if (!motionOn() || tv()) return;
  const art = el.querySelector<HTMLElement>(".ghg-hero > img,.ghg-detail-banner > img");
  if (art && y < 700) art.style.translate = `0 ${Math.round(y * 0.28)}px`;
}

/* ══ Wechsel des Aussehens als wachsender Kreis ══════════════════════════ */

export function circleSwitch(apply: () => void) {
  const doc = document as Document & { startViewTransition?: (fn: () => void) => { ready: Promise<void> } };
  if (!motionOn() || !doc.startViewTransition || root().classList.contains("mpv-mini")) { apply(); return; }
  const recent = performance.now() - pointer.at < 1500, x = recent ? pointer.x : innerWidth / 2, y = recent ? pointer.y : innerHeight / 2;
  const far = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  root().classList.add("fx-circle");
  const t = doc.startViewTransition(apply);
  t.ready.then(() => {
    const a = root().animate({ clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${far}px at ${x}px ${y}px)`] }, { duration: 560, easing: "cubic-bezier(.4,0,.2,1)", pseudoElement: "::view-transition-new(root)" });
    a.onfinish = a.oncancel = () => root().classList.remove("fx-circle");
  }).catch(() => root().classList.remove("fx-circle"));
}

/* ══ Start ═══════════════════════════════════════════════════════════════ */

let started = false;
/** Einmal beim App-Start (main.tsx). */
export function initMotion() {
  if (started || typeof window === "undefined") return;
  started = true;
  setMotion();
  reduced?.addEventListener?.("change", () => setMotion());
  const passive = { passive: true, capture: true } as const;
  window.addEventListener("pointerdown", onDown, passive);
  window.addEventListener("pointerup", onUp, passive);
  // Aus dem Tippen wurde Scrollen: ruhig zurück, kein Wackeln.
  window.addEventListener("pointercancel", () => { lightOff(); release(true); }, passive);
  window.addEventListener("pointermove", onMove, passive);
  document.addEventListener("pointerleave", untilt);
  window.addEventListener("scroll", onScroll, passive);
  window.addEventListener("keydown", (e) => {
    if ((e.key === "Enter" || e.key === " ") && !e.repeat) { const el = pressable(document.activeElement); if (el) wobble(el); }
  }, passive);
  // Fernbedienung und Tabulator: Das neu Gewählte macht einen kleinen Satz.
  window.addEventListener("focusin", (e) => {
    const el = pressable(e.target);
    if (!el || (!tv() && !el.matches(":focus-visible")) || performance.now() - pointer.at < 400) return;
    play(el, [{ transform: "scale(.96)" }, { transform: "scale(1.05)", offset: 0.45 }, { transform: "none" }], { duration: 300, easing: "ease-out" });
  }, passive);
  if (typeof IntersectionObserver !== "undefined") io = new IntersectionObserver((entries) => {
    const now = entries.filter((x) => x.isIntersecting).map((x) => x.target);
    now.forEach((el) => io!.unobserve(el));
    if (now.length) enter(now, true);
  });
  if (typeof MutationObserver !== "undefined") {
    // Läuft vor dem nächsten Bild — nichts blitzt erst fertig auf und verschwindet dann.
    new MutationObserver((list) => {
      const added = list.flatMap((m) => [...m.addedNodes]).filter((n): n is Element => n instanceof Element && n.isConnected);
      if (added.length) collect(added);
    }).observe(document.getElementById("root") ?? document.body, { childList: true, subtree: true });
  }
}
