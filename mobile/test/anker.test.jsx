// @vitest-environment jsdom
/* Der Anker hält am Fernseher den Android-Fokus. Verliert er ihn an einen Rahmen über der App,
   kommt keine Taste der Fernbedienung mehr an — gemessen im Android-TV-Emulator. */
import React, { useState } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { FFeld } from "../src/bausteine.js";
import { FKnopf, FokusProvider, FokusReihe, useFokusSystem } from "../src/fokus.js";
import { appState, remoteKey } from "./native-dom.jsx";

let weiter, kern, zeigeFeld;
function Seite() {
  const [text, setText] = useState(""), [feld, setFeld] = useState(true);
  kern = useFokusSystem().kern; zeigeFeld = setFeld;
  return <>
    {feld && <FokusReihe zeile={0}><FFeld spalte={0} accessibilityLabel="Name" wert={text} aufWert={setText} /></FokusReihe>}
    <FokusReihe zeile={1}><FKnopf spalte={0} onPress={weiter}><i>Weiter</i></FKnopf></FokusReihe>
  </>;
}
const feld = () => screen.getByLabelText("Name"), knopf = () => screen.getByRole("button");
const anker = () => [...document.querySelectorAll("input")].find((e) => e.getAttribute("aria-label") !== "Name");
const kurz = (ms = 20) => act(() => vi.advanceTimersByTime(ms));
const taste = (t) => { act(() => remoteKey(t)); kurz(); };
beforeEach(async () => {
  vi.useFakeTimers(); weiter = vi.fn();
  render(<FokusProvider><Seite /></FokusProvider>); kurz(400);
  expect(document.activeElement).toBe(anker());
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

it("holt sich den Fokus zurück, wenn Android ihn auf einen Knopf oder in ein Textfeld schiebt", () => {
  for (const ziel of [knopf, feld]) { act(() => ziel().focus()); kurz(); expect(document.activeElement).toBe(anker()); }
  act(() => anker().blur()); kurz(); expect(document.activeElement).toBe(anker());
  taste("down"); taste("select"); expect(weiter).toHaveBeenCalledTimes(1);
});

it("lässt ein mit OK geöffnetes Feld in Ruhe, bis man weitergeht", () => {
  expect(kern.aktivesElement.zeile).toBe(0);
  taste("select"); expect(document.activeElement).toBe(feld());
  fireEvent.change(feld(), { target: { value: "Alex" } }); taste("select");
  expect(document.activeElement).toBe(feld()); expect(feld().value).toBe("Alex");
  taste("down"); expect(document.activeElement).toBe(anker());
  taste("select"); expect(weiter).toHaveBeenCalledTimes(1);
});

it("verschwindet das offene Feld (nächste Seite), gehört die Fernbedienung wieder der App", () => {
  taste("select"); expect(document.activeElement).toBe(feld());
  act(() => zeigeFeld(false)); kurz(); expect(document.activeElement).toBe(anker());
  taste("select"); expect(weiter).toHaveBeenCalledTimes(1);
});

it("Rückkehr vom Startbildschirm: Der Anker übernimmt wieder", () => {
  act(() => { appState("background"); document.activeElement.blur(); }); act(() => appState("active")); kurz(400);
  expect(document.activeElement).toBe(anker());
});
