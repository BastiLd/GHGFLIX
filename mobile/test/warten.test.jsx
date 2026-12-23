// @vitest-environment jsdom
import React from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { FokusProvider } from "../src/fokus.js";
import { OfflineScreen } from "../src/OfflineScreen.js";

const conn = { serverId: "s1", manualUrl: "http://192.168.7.2:8484", list: [] };
let abgefragt;
beforeEach(() => {
  vi.useFakeTimers(); abgefragt = [];
  // Ein Netz ohne Server: Jede Adresse antwortet erst nach der vollen Frist nicht.
  vi.stubGlobal("fetch", vi.fn((url, { signal }) => { abgefragt.push(url); return new Promise((_, nein) => signal.addEventListener("abort", () => nein(new Error("aus")))); }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });
const warte = (ms) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const zeige = (aufVersuch) => render(<FokusProvider><OfflineScreen conn={conn} aufVersuch={aufVersuch} aufGefunden={async () => true} aufAdresse={() => {}} /></FokusProvider>);

it("durchsucht beim Warten nur das bisherige Netz und versucht es bald wieder", async () => {
  const versuch = vi.fn(async () => false);
  zeige(versuch);
  await warte(14000); expect(versuch).toHaveBeenCalledTimes(3);      // jetzt läuft die Suche
  await warte(11000);
  expect(new Set(abgefragt.map((u) => u.split(".").slice(0, 3).join(".")))).toEqual(new Set(["http://192.168.7"]));
  await warte(12000); expect(versuch.mock.calls.length).toBeGreaterThan(3);
});

it("„Jetzt versuchen“ bricht eine laufende Suche ab", async () => {
  let da = false; const versuch = vi.fn(async () => da);
  zeige(versuch);
  await warte(17000); expect(versuch).toHaveBeenCalledTimes(3); expect(screen.getByText(/Durchsuche|Prüfe/)).toBeTruthy();
  da = true; fireEvent.click(screen.getByRole("button", { name: /Jetzt versuchen/ }));
  await warte(2600);
  expect(versuch).toHaveBeenCalledTimes(4);
});
