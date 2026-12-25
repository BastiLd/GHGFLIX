import {useAccount} from "../lib/accounts";
import { getVersion, listen } from "../lib/backend";
import clsx from "clsx";
import { Film, Heart, House, RefreshCw, Rss, ScrollText, Search, Settings as SettingsIcon, Tv, User } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { feedUnread, getSetting, listMovies, listShows, scanLibraries, setSetting } from "../lib/api";
import { Protokoll } from "./Protokoll";
import { dedupeMovies } from "../lib/format";
import { miniClipPath, usePlayback } from "../lib/playback";
import { useStore } from "../lib/store";
import { useUiPrefs } from "../lib/uiPrefs";
import type { ScanProgress } from "../lib/types";
import { Wordmark, ZigZag } from "./Brand";
import { Mascot } from "./Mascot";
import { Num, Spinner, Toasts } from "./ui";
import { useGlider, usePull } from "../lib/useMotion";
import { refreshActiveProfile } from "../lib/profiles";
import { MobileHeader, MobileNavigation } from "./MobileNavigation";

const NAV = [
  { to: "/", label: "Start", icon: House, end: true },
  { to: "/movies", label: "Filme", icon: Film, end: false },
  { to: "/shows", label: "Serien", icon: Tv, end: false },
  { to: "/list", label: "Meine Liste", icon: Heart, end: false },
  { to: "/kanaele", label: "Kanäle", icon: Rss, end: false },
  { to: "/settings", label: "Einstellungen", icon: SettingsIcon, end: false },
];

let autoScanned = false;

/** seconds → "1:05 Min" / "45 Sek" */
function formatEta(sec: number): string {
  if (!isFinite(sec) || sec < 0) return "";
  const s = Math.round(sec);
  if (s < 60) return `${s} Sek`;
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, "0")} Min`;
}

export function Layout() {
  const navigate = useNavigate();
  const account=useAccount(s=>s.session);
  const location = useLocation();
  const profileAvatar = useStore(s => s.profileAvatar);
  useEffect(() => {
    const refresh=()=>{void refreshActiveProfile().catch(()=>{});};
    refresh(); const timer=window.setInterval(refresh,30000);window.addEventListener("focus",refresh);
    return()=>{clearInterval(timer);window.removeEventListener("focus",refresh);};
  },[]);
  const profileName = useStore((s) => s.profileName);
  const toast = useStore((s) => s.toast);
  const [scan, setScan] = useState<ScanProgress | null>(null);
  const [search, setSearch] = useState("");
  const [version, setVersion] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);
  const navRef = useRef<HTMLElement>(null), mainRef = useRef<HTMLElement>(null);
  useGlider(navRef, "a.active");
  const pullClient = useQueryClient();
  usePull(mainRef, () => pullClient.invalidateQueries());
  const pageTransition = useUiPrefs((s) => s.pageTransition && s.animations);
  const mini = usePlayback((s) => s.mini);
  const miniSize = useUiPrefs((s) => s.miniSize);
  const compact = useUiPrefs((s) => s.sidebarCompact);
  const [, resizeTick] = useState(0);
  const moviesQ = useQuery({ queryKey: ["movies"], queryFn: listMovies });
  const showsQ = useQuery({ queryKey: ["shows"], queryFn: listShows });
  /* Punkt 5: ungelesene Beiträge aus abonnierten Kanälen. Alle 60 Sekunden
     nachfragen reicht — der Server holt die Feeds ohnehin nur alle 30 Minuten
     ab, und die Abfrage kostet nur eine Zeile aus den Einstellungen. */
  const ungelesenQ = useQuery({
    queryKey: ["feedUnread"],
    queryFn: () => feedUnread(),
    refetchInterval: 60_000,
    enabled: !account?.profile?.is_child,
  });
  const [protokollOffen, setProtokollOffen] = useState(false);
  /* Nur FEHLER zeigen einen Zaehler — bei jedem Hinweis zu blinken waere Lärm. */
  const fehlerZahl = useStore((s) => s.protokoll.filter((e) => e.kind === "error").length);

  const counts: Record<string, number | undefined> = {
    "/movies": moviesQ.data ? dedupeMovies(moviesQ.data).length : undefined,
    "/shows": showsQ.data?.length,
    "/kanaele": ungelesenQ.data || undefined,
  };

  // while the mini-player is active, cut a transparent hole into the opaque
  // Layout background so the shrunken mpv video shows through
  useEffect(() => {
    if (!mini) return;
    const onResize = () => resizeTick((n) => n + 1);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [mini]);

  useEffect(() => {
    getVersion().then(setVersion).catch(() => {});
  }, []);

  // Ctrl+F or "/" jumps into the library search box
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement)?.tagName === "INPUT" || (e.target as HTMLElement)?.tagName === "TEXTAREA";
      if ((e.ctrlKey && e.key.toLowerCase() === "f") || (!typing && e.key === "/")) {
        e.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  // anchor for ETA: when the current run started and at which count
  const startRef = useRef<{ t: number; current: number } | null>(null);
  const [, tick] = useState(0); // forces a re-render every second for a live ETA

  useEffect(() => {
    if (!autoScanned && (!account || account.account.isAdmin) && !account?.profile?.is_child) {
      autoScanned = true;
      // a one-time forced scan (set by the backend auto-repair) always runs,
      // even if the user turned auto-scan off — otherwise the freshly-wiped
      // library would stay empty after the regrouping repair
      void (async () => {
        const forced = await getSetting("force_scan_once").catch(() => null);
        if (forced === "1") {
          await setSetting("force_scan_once", "off").catch(() => {});
          scanLibraries().catch(() => {});
          toast("Bibliothek wird einmalig neu sortiert – Serien werden korrekt zusammengeführt …", "info");
          return;
        }
        const v = await getSetting("auto_scan").catch(() => null);
        if (v !== "off") scanLibraries().catch(() => {});
      })();
    }
  }, [toast]);

  useEffect(() => {
    const un = listen<ScanProgress>("scan://progress", (e) => {
      const p = e.payload;
      setScan(p);
      // (re)anchor the ETA clock at the start of a run
      if (p.stage === "start" || !startRef.current) {
        startRef.current = { t: Date.now(), current: p.current };
      }
      if (p.stage === "done" || p.stage === "error") {
        startRef.current = null;
        setTimeout(() => setScan(null), 2500);
      }
    });
    return () => {
      un.then((f) => f());
    };
  }, []);

  // tick once per second while a run is active so the remaining time counts down live
  useEffect(() => {
    if (!scan || scan.stage === "done" || scan.stage === "error") return;
    const id = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, [scan]);

  /* ── Benachrichtigung bei neuen Kanal-Beiträgen (Punkt 5) ────────────────
     Der Vergleich läuft über die zuletzt GESEHENE Zahl, nicht über ein
     Ereignis: so meldet sich die App auch dann, wenn der Server die Feeds
     abgeholt hat, während die Oberfläche zu war — und sie meldet sich NICHT
     erneut, wenn man nur die Seite neu lädt. */
  const ungelesen = ungelesenQ.data ?? 0;
  const zuletztGemeldet = useRef<number | null>(null);
  useEffect(() => {
    if (ungelesenQ.data == null) return; // noch nicht geladen — 0 wäre ein falscher Vergleichswert
    const vorher = zuletztGemeldet.current;
    zuletztGemeldet.current = ungelesen;
    // Erster Durchlauf: nur merken, nicht melden.
    if (vorher === null || ungelesen <= vorher) return;
    const neu = ungelesen - vorher;
    const text = neu === 1 ? "1 neuer Beitrag in deinen Kanälen" : `${neu} neue Beiträge in deinen Kanälen`;
    toast(text, "info");
    // Device notifications are delivered by the explicitly enabled push worker.

  }, [ungelesen, toast]);

  // Desktop: der Hintergrund-Abruf meldet sich direkt, statt auf den
  // 60-Sekunden-Takt zu warten.
  const qcFeeds = useQueryClient();
  useEffect(() => {
    const un = listen<number>("feeds://neu", () => {
      void qcFeeds.invalidateQueries({ queryKey: ["feedUnread"] });
      void qcFeeds.invalidateQueries({ queryKey: ["feedItems"] });
    });
    return () => {
      un.then((f) => f());
    };
  }, [qcFeeds]);

  const rescan = async () => {
    try {
      await scanLibraries();
      toast("Scan gestartet", "info");
    } catch (e) {
      toast(String(e), "error");
    }
  };

  const submitSearch = () => {
    if (search.trim()) navigate(`/search?q=${encodeURIComponent(search.trim())}`);
  };

  return (
    <div
      className="app-shell ghg-layout flex h-screen bg-ghg-bg text-ghg-text overflow-hidden"
      style={mini ? { clipPath: miniClipPath(miniSize) } : undefined}
    >
      {/* Sidebar (full or icon-only compact mode) */}
      <aside className={clsx("app-sidebar desktop-sidebar shrink-0 bg-ghg-bg2 border-r border-ghg-line flex flex-col", compact ? "w-16" : "w-60")}>
        <div className={compact ? "px-3 py-6 flex justify-center" : "px-5 py-6"}>
          {compact ? <ZigZag className="h-2 w-8" /> : <Wordmark />}
        </div>

        <nav ref={navRef} className={clsx("fx-glide flex-1 space-y-1", compact ? "px-2" : "px-3")}>
          <span className="fx-glider soft" aria-hidden style={{ marginTop: 0 }} />
          {NAV.filter(item=>!account?.profile?.is_child || !["/kanaele","/settings"].includes(item.to)).map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              title={item.label}
              className={({ isActive }) =>
                clsx(
                  "flex items-center gap-3 rounded-lg font-medium transition",
                  compact ? "justify-center px-0 py-2.5" : "px-3 py-2.5",
                  isActive
                    ? "active text-ghg-red border border-transparent"
                    : "text-ghg-muted hover:text-ghg-text hover:bg-ghg-surface2 border border-transparent",
                )
              }
            >
              <span className="relative">
                <item.icon className="w-5 h-5" />
                {/* In der schmalen Leiste ist kein Platz für eine Zahl — ein
                    roter Punkt zeigt trotzdem an, dass etwas Neues da ist. */}
                {compact && item.to === "/kanaele" && (counts["/kanaele"] ?? 0) > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-ghg-red" />
                )}
              </span>
              {!compact && (
                <>
                  <span className="flex-1">{item.label}</span>
                  {counts[item.to] != null && (
                    <span
                      key={item.to === "/kanaele" ? counts[item.to] : "zahl"}
                      className={clsx(
                        item.to === "/kanaele" && "fx-pop",
                        "text-[10px] tabular-nums rounded-full px-1.5 py-0.5",
                        // Ungelesene Beiträge sind eine Meldung, keine Statistik —
                        // deshalb rot statt grau wie die Bibliothekszahlen.
                        item.to === "/kanaele"
                          ? "bg-ghg-red text-white font-bold"
                          : "text-ghg-muted bg-ghg-surface2",
                      )}
                    >
                      <Num value={counts[item.to]!} />
                    </span>
                  )}
                </>
              )}
            </NavLink>
          ))}
        </nav>

        <button
          onClick={() => navigate("/profiles")}
          title="Account & Profile"
          aria-label="Account & Profile"
          className={clsx(
            "m-3 flex items-center gap-3 rounded-lg hover:bg-ghg-surface2 transition text-left",
            compact ? "justify-center px-0 py-2" : "px-3 py-2.5",
          )}
        >
          <div className={`w-9 h-9 rounded-full overflow-hidden flex items-center justify-center shrink-0 ${profileAvatar?'':'bg-ghg-red'}`}>
            {profileAvatar ? <img src={profileAvatar} alt="" className="w-full h-full object-cover"/> : <User className="w-5 h-5" />}
          </div>
          {!compact && (
            <div className="min-w-0">
              <p className="text-sm font-semibold truncate">{profileName}</p>
              <p className="text-xs text-ghg-muted">Account & Profile</p>
            </div>
          )}
        </button>

        {!compact && (
          <div className="px-5 pb-4 pt-1">
            <ZigZag className="h-1.5 w-16 opacity-60 mb-1.5" />
            <p className="text-[10px] text-ghg-muted/70 tracking-wide">GHGFlix{version ? ` · v${version}` : ""} · ZickZack Edition</p>
          </div>
        )}
      </aside>

      {/* Main */}
      <div className="app-content relative flex-1 flex flex-col min-w-0 min-h-0">
        <MobileHeader />
        <header className="desktop-header h-16 shrink-0 flex items-center gap-4 px-8 border-b border-ghg-line bg-ghg-bg/80 backdrop-blur">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-ghg-muted" />
            <input
              ref={searchRef}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && submitSearch()}
              placeholder="Suchen …  (Strg+F)"
              className="w-full bg-ghg-surface2 border border-ghg-line rounded-lg pl-9 pr-3 py-2 text-sm focus:outline-none focus:border-ghg-red transition"
            />
          </div>

          <div className="flex items-center gap-3">
            {scan && (() => {
              const active = scan.stage !== "done" && scan.stage !== "error";
              const hasBar = scan.total > 0;
              const pct = hasBar ? Math.min(100, Math.round((scan.current / scan.total) * 100)) : 0;
              let eta = "";
              const s = startRef.current;
              if (active && hasBar && s && scan.current > s.current) {
                const elapsed = (Date.now() - s.t) / 1000;
                const rate = (scan.current - s.current) / elapsed; // items / sec
                if (rate > 0) eta = formatEta((scan.total - scan.current) / rate);
              }
              return (
                <div className="flex items-center gap-3 w-72">
                  {active && <Spinner className="w-4 h-4 shrink-0" />}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2 text-xs text-ghg-muted">
                      <span className={scan.stage === "error" ? "truncate text-ghg-red" : "truncate"}>{scan.message}</span>
                      {hasBar && active && (
                        <span className="shrink-0 tabular-nums">
                          {pct}%{eta ? ` · noch ~${eta}` : ""}
                        </span>
                      )}
                    </div>
                    {hasBar && (
                      <div className="mt-1 h-1.5 w-full rounded-full bg-ghg-surface2 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-ghg-red transition-all duration-500"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    )}
                  </div>
                </div>
              );
            })()}
            {(!account || account.account.isAdmin) && !account?.profile?.is_child && <button
              onClick={rescan}
              className="p-2 rounded-lg bg-ghg-surface2 hover:bg-ghg-elevated text-ghg-text transition"
              title="Bibliothek scannen"
            >
              <RefreshCw className="w-4 h-4" />
            </button>}
            {/* Meldungs-Protokoll: die kurzen Meldungen unten rechts sind weg,
                bevor man sie lesen oder kopieren kann. Hier stehen sie alle. */}
            <button
              onClick={() => setProtokollOffen(true)}
              className="relative p-2 rounded-lg bg-ghg-surface2 hover:bg-ghg-elevated text-ghg-text transition"
              title="Meldungen (alles Gemeldete zum Nachlesen und Kopieren)"
            >
              <ScrollText className="w-4 h-4" />
              {fehlerZahl > 0 && (
                <span key={fehlerZahl} className="fx-pop absolute -top-1 -right-1 min-w-4 h-4 px-1 rounded-full bg-ghg-red text-white text-[10px] font-bold flex items-center justify-center">
                  {fehlerZahl > 9 ? "9+" : fehlerZahl}
                </span>
              )}
            </button>
          </div>
        </header>

        <Protokoll open={protokollOffen} onClose={() => setProtokollOffen(false)} />

        <main ref={mainRef} className="flex-1 overflow-y-auto">
          {/* re-mount on route change for a subtle page-transition fade (configurable) */}
          <div
            key={pageTransition ? location.pathname : "static"}
            className={pageTransition ? "fade-in min-h-full" : "min-h-full"}
          >
            <Outlet />
          </div>
        </main>
      </div>

      <Mascot />
      <MobileNavigation />
      <Toasts />
    </div>
  );
}
