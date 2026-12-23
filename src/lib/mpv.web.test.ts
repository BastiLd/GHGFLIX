// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({invoke:vi.fn()}));
vi.mock("./platform",()=>({IS_TAURI:false,withToken:(s:string)=>s}));
vi.mock("./backend",()=>({invoke:mocks.invoke}));
vi.mock("tauri-plugin-mpv-api",()=>({}));
import {command,destroy,init,getProperty,setProperty,observeProperties,cancelPendingLoad} from "./mpv";
import {bandwidth} from "./streamQuality";
import {NETWORK_WAITS,OFFLINE,OFFLINE_WAITING} from "../../shared/offline.js";
const info=(id:number,direct=true)=>({id,mediaType:"episode",duration:id*100,direct,directUrl:`/video${id}`,transcodeUrl:`/transcode?id=${id}`,audioStreams:[],subtitleStreams:[],chapters:[]});
beforeEach(()=>{
  mocks.invoke.mockReset();
  vi.spyOn(HTMLMediaElement.prototype,"play").mockResolvedValue();
  vi.spyOn(HTMLMediaElement.prototype,"pause").mockImplementation(()=>{});
  vi.spyOn(HTMLMediaElement.prototype,"load").mockImplementation(()=>{});
});
afterEach(async()=>{await destroy();vi.restoreAllMocks();});
it("latest requested media wins when probe responses arrive backwards",async()=>{
  const pending=new Map<string,(v:unknown)=>void>();
  mocks.invoke.mockImplementation((_cmd,{path})=>new Promise(r=>pending.set(path,r)));
  const old=command("loadfile",["old"]);const next=command("loadfile",["new"]);
  pending.get("new")!(info(2));await next;
  pending.get("old")!(info(1));await old;
  expect(document.querySelector("video")?.getAttribute("src")).toBe("/video2");
  expect(await getProperty("duration")).toBe(200);
});
it("closing during a probe cannot resurrect playback",async()=>{
  let resolve!:(v:unknown)=>void;
  mocks.invoke.mockImplementation(()=>new Promise(r=>resolve=r));
  const loading=command("loadfile",["old"]);await destroy();resolve(info(1));await loading;
  expect(document.querySelector("video")).toBeNull();
});
it("explicitly starting another title plays even if previous title was paused",async()=>{
  mocks.invoke.mockResolvedValue(info(1));await init();
  const v=document.querySelector("video")!;v.currentTime=40;
  await command("loadfile",["new"]);
  expect(v.play).toHaveBeenCalled();
});
it("seeking a paused transcode at zero never briefly starts playback",async()=>{
  mocks.invoke.mockResolvedValue(info(1,false));await command("loadfile",["one"]);
  const v=document.querySelector("video")!;
  await setProperty("pause",true);vi.mocked(v.play).mockClear();
  v.currentTime=0;await command("seek",[20,"absolute"]);
  expect(v.play).not.toHaveBeenCalled();
});

it("late completion of an earlier transcode seek cannot publish an obsolete position",async()=>{
  mocks.invoke.mockResolvedValue(info(1,false));await command("loadfile",["one"]);
  const v=document.querySelector("video")!;
  Object.defineProperty(v,"paused",{configurable:true,value:false});
  let finish! :()=>void;
  vi.mocked(v.play).mockImplementationOnce(()=>new Promise<void>(r=>finish=r));
  const events:number[]=[];
  const un=await observeProperties(["time-pos"],e=>events.push(Number(e.data)));
  const old=command("seek",[20,"absolute"]);
  await command("seek",[40,"absolute"]);
  finish();await old;
  expect(events[events.length - 1]).toBe(40);
  un();
});

it("canceling a pending probe preserves the currently playing source",async()=>{
  mocks.invoke.mockResolvedValue(info(1));await command("loadfile",["current"]);
  let resolve!:(v:unknown)=>void;
  mocks.invoke.mockImplementation(()=>new Promise(r=>resolve=r));
  const loading=command("loadfile",["next"]);
  cancelPendingLoad();resolve(info(2));await loading;
  expect(document.querySelector("video")?.getAttribute("src")).toBe("/video1");
});
it("publishes the real pause state after a seek replaces the source",async()=>{
  mocks.invoke.mockResolvedValue(info(1,false));await command("loadfile",["one"]);
  const events:boolean[]=[];
  const un=await observeProperties(["pause"],e=>{if(e.name==="pause") events.push(Boolean(e.data));});
  events.length=0;
  await command("seek",[20,"absolute"]);
  expect(events[events.length-1]).toBe(true);
  un();
});

it("playback and quality changes work when browser storage is blocked", async()=>{
  vi.stubGlobal("localStorage", { getItem(){ throw new DOMException("Blocked", "SecurityError"); }, setItem(){ throw new DOMException("Blocked", "SecurityError"); } });
  try {
    mocks.invoke.mockResolvedValue({...info(1), height:2160});
    await command("loadfile",["blocked-storage"]);
    const {setProperty, webStreamQuality}=await import("./mpv");
    await setProperty("ghg-quality","low");
    expect(webStreamQuality()).toBe("low");
    expect(document.querySelector("video")?.src).toContain("q=low");
    await setProperty("ghg-quality","original");
    expect(document.querySelector("video")?.getAttribute("src")).toBe("/video1");
    await setProperty("ghg-quality","high");
  } finally { vi.unstubAllGlobals(); }
});

/* ── Verbindungsabriss ── */
function fehler(code:number){const v=document.querySelector("video")!;Object.defineProperty(v,"error",{configurable:true,value:{code}});v.dispatchEvent(new Event("error"));return v;}
async function warten(ms:number){await vi.advanceTimersByTimeAsync(ms);}
it("a network gap keeps the direct file instead of converting the whole film",async()=>{
  vi.useFakeTimers();
  try {
    await setProperty("ghg-quality","original");
    let online=false;vi.stubGlobal("fetch",vi.fn(async(u:string)=>{if(!online)throw TypeError("offline");return {ok:true,json:async()=>({}),u};}));
    mocks.invoke.mockResolvedValue(info(1));await command("loadfile",["one"]);
    const notices:string[]=[];const un=await observeProperties([],e=>{if((e.name as string)==="ghg-notice")notices.push(String(e.data));});
    const v=document.querySelector("video")!;Object.defineProperty(v,"currentTime",{configurable:true,writable:true,value:33});
    for(const ms of [0,1500,3000]){fehler(4);await warten(ms+10);expect(v.getAttribute("src")).toBe("/video1");}
    expect(notices).toEqual(["Verbindung unterbrochen – neuer Versuch …"]);
    // Wieder da, aber das Format geht wirklich nicht: Erst jetzt wird umgewandelt.
    online=true;fehler(4);await warten(10);
    expect(v.getAttribute("src")).toContain("/transcode?id=1");
    un();
  } finally { await setProperty("ghg-quality","auto");vi.useRealTimers();vi.unstubAllGlobals(); }
});
it("a long outage ends with a screen that continues by itself, but not if the film was paused",async()=>{
  vi.useFakeTimers();
  try {
    vi.stubGlobal("fetch",vi.fn(async()=>{throw TypeError("offline");}));
    const errors:string[]=[];const un=await observeProperties([],e=>{if((e.name as string)==="ghg-error")errors.push(String(e.data));});
    for(const pausiert of [false,true]){
      mocks.invoke.mockResolvedValue(info(1));await command("loadfile",["one"]);await setProperty("pause",pausiert);
      for(const ms of NETWORK_WAITS){fehler(2);await warten(ms+10);}
      expect(errors).toEqual([]);
      fehler(2);await warten(10);
      expect(errors.splice(0)).toEqual([pausiert?OFFLINE:OFFLINE_WAITING]);
    }
    un();
  } finally { vi.useRealTimers();vi.unstubAllGlobals(); }
});
it("a dead spot is not remembered as a slow connection",async()=>{
  vi.useFakeTimers();
  try {
    vi.setSystemTime(Date.now()+3_600_000);   // frühere Tests haben die Uhr vorgestellt
    let dead=true;
    vi.stubGlobal("fetch",vi.fn((_:string,{signal}:{signal:AbortSignal})=>dead?new Promise((_,no)=>signal.addEventListener("abort",()=>no(Error("aborted")))):new Promise(yes=>setTimeout(()=>yes({ok:true,arrayBuffer:async()=>new ArrayBuffer(0)}),60))));
    const measure=async(age?:number)=>{const p=bandwidth(age);await warten(3000);return p;};
    expect(await measure(0)).toBe(200);
    dead=false;expect(await measure()).toBeGreaterThan(5000);
  } finally { vi.useRealTimers();vi.unstubAllGlobals(); }
});
it("a refused conversion shows the server's reason after three tries",async()=>{
  vi.useFakeTimers();
  try {
    vi.stubGlobal("fetch",vi.fn(async(u:string)=>u.includes("/api/ping")?{ok:true}:{ok:false,json:async()=>({error:"Zu viele gleichzeitige Video-Umwandlungen (max. 3)."})}));
    mocks.invoke.mockResolvedValue(info(1,false));await command("loadfile",["one"]);
    const errors:string[]=[];const un=await observeProperties([],e=>{if((e.name as string)==="ghg-error")errors.push(String(e.data));});
    for(const ms of [0,1500,4000]){fehler(4);await warten(ms+10);}
    expect(errors).toEqual([]);
    fehler(4);await warten(10);
    expect(errors).toEqual(["Zu viele gleichzeitige Video-Umwandlungen (max. 3)."]);
    un();
  } finally { vi.useRealTimers();vi.unstubAllGlobals(); }
});
it("pausing during the jump to the resume point keeps that point (Chrome reports 0:00)",async()=>{
  await setProperty("ghg-quality","original");
  mocks.invoke.mockResolvedValue(info(1));
  await command("loadfile",["one",{start:40}]);
  const v=document.querySelector("video")!,set:number[]=[];let shown=0,seeking=false,ready=0;
  Object.defineProperty(v,"currentTime",{configurable:true,get:()=>shown,set:(t:number)=>{set.push(t);shown=t;seeking=true;}});
  Object.defineProperty(v,"seeking",{configurable:true,get:()=>seeking});
  Object.defineProperty(v,"readyState",{configurable:true,get:()=>ready});
  Object.defineProperty(v,"paused",{configurable:true,value:true});
  const seen:number[]=[];const un=await observeProperties(["time-pos"],e=>{if(e.name==="time-pos")seen.push(Number(e.data));});
  ready=1;v.dispatchEvent(new Event("loadedmetadata"));
  shown=0;seeking=false;v.dispatchEvent(new Event("seeked"));v.dispatchEvent(new Event("timeupdate"));
  expect(set).toEqual([40,40]);expect(seen).toEqual([40,40]);
  // Danach zählt wieder allein der Player.
  shown=41;seeking=false;v.dispatchEvent(new Event("timeupdate"));expect(seen[seen.length-1]).toBe(41);
  un();await setProperty("ghg-quality","auto");
});
