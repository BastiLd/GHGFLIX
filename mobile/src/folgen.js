/**
 * Vorherige und nächste Folge als Kette, damit der Player ohne neue Anfrage
 * weiterschalten kann. Die Reihenfolge bestimmt der Server, auch über Staffeln hinweg.
 */
import { neighbours } from "../../shared/seasons.js";
import { se } from "./bausteine.js";

const eintrag = (e, weiter) => ({ id: e.id, title: e.title, se: se(e.season, e.episode), ...weiter });

export const folgenNach = (episodes, currentId) =>
  neighbours(episodes, currentId).after.reduceRight((next, e) => eintrag(e, { next }), null);

export const folgenVor = (episodes, currentId) =>
  neighbours(episodes, currentId).before.reduce((prev, e) => eintrag(e, { prev }), null);
