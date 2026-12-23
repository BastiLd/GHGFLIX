import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
process.env.DATA_DIR=mkdtempSync(join(tmpdir(),'ghgflix-cloud-'));
process.env.SUPABASE_URL='https://cloud.invalid';
process.env.SUPABASE_SERVICE_KEY='test-only';
process.env.SUPABASE_USER_ID='owner';
const {openDb,resolveProfile}=await import('../src/db.js');
const {recordFavorite,saveServerProfile}=await import('../src/profile.js');
const {syncNow,supabaseStatus}=await import('../src/supabase.js');
const d=openDb();
d.prepare('UPDATE profiles SET name=?,supabase_id=? WHERE id=1').run('Alt','cloud-profile');
d.prepare('INSERT INTO movies(title,path,tmdb_id,added_at) VALUES(?,?,?,?)').run('Film','/test.mkv',123,1);
const cloud={profiles:[{id:'cloud-profile',user_id:'owner',name:'Basti',avatar:null,updated_at:10}],watch_progress:[],watch_favorites:[]};
const GESTERN=Date.now()-86_400_000;
let requests=0,gesendet=0,abgeholt=0;
global.fetch=async(url,opt={})=>{
  requests++;const u=new URL(url),table=u.pathname.split('/').pop();
  if(opt.method==='POST')gesendet+=JSON.parse(opt.body).length;
  if(table==='profiles')assert.equal(u.searchParams.get('user_id'),'eq.owner');
  if(opt.method==='PATCH'){
    Object.assign(cloud.profiles[0],JSON.parse(opt.body));return Response.json(cloud.profiles);
  }
  if(opt.method==='POST'){
    for(const r of JSON.parse(opt.body)){
      const old=cloud[table].find(x=>x.profile_id===r.profile_id&&x.tmdb_id===r.tmdb_id&&x.media_type===r.media_type);
      if(!old)cloud[table].push(r);else if(r.updated_at>=old.updated_at)Object.assign(old,r);
    }return Response.json([]);
  }
  const offset=+(u.searchParams.get('offset')||0),limit=+(u.searchParams.get('limit')||500);
  // Wie PostgREST: Filter auf updated_at und ausgewählte Spalten gelten wirklich.
  const ab=Number(u.searchParams.get('updated_at')?.match(/^gt\.(-?\d+)$/)?.[1]??-Infinity),spalten=u.searchParams.get('select');
  const rows=cloud[table].filter(r=>(r.updated_at??0)>ab).slice(offset,offset+limit);
  abgeholt+=rows.length;
  return Response.json(spalten==='*'?rows:rows.map(r=>Object.fromEntries(spalten.split(',').map(k=>[k,r[k]]))));
};
await syncNow();
assert.equal(d.prepare('SELECT name FROM profiles WHERE id=1').get().name,'Basti');
assert.equal(resolveProfile('cloud-profile'),'1');
saveServerProfile(1,{name:'Basti Neu',avatar:null});
await syncNow();assert.equal(cloud.profiles[0].name,'Basti Neu');
assert.throws(()=>saveServerProfile(1,{name:'X',avatar:'javascript:bad'}));
saveServerProfile(1,{name:'Basti Neu',avatar:'data:image/png;base64,aGVsbG8='});
saveServerProfile(1,{name:'Basti'});
assert.equal(d.prepare('SELECT avatar FROM profiles WHERE id=1').get().avatar,'data:image/png;base64,aGVsbG8=');
d.prepare('INSERT INTO favorites VALUES(1,?,?,?)').run('movie',1,11);
recordFavorite(d,1,'movie',1,false);await syncNow();assert.equal(cloud.watch_favorites[0].removed,false);
recordFavorite(d,1,'movie',1,true);d.prepare('DELETE FROM favorites').run();await syncNow();
assert.equal(cloud.watch_favorites[0].removed,true);assert.equal(d.prepare('SELECT count(*) n FROM favorites').get().n,0);
// Änderung von anderem Gerät muss ebenfalls ankommen.
cloud.watch_favorites[0].removed=false;cloud.watch_favorites[0].updated_at+=1000;
await syncNow();assert.equal(d.prepare('SELECT count(*) n FROM favorites').get().n,1);
cloud.watch_progress=Array.from({length:505},(_,i)=>({profile_id:'cloud-profile',media_type:'movie',tmdb_id:i+1000,season:-1,episode:-1,position_sec:0,duration_sec:10,watched:true,updated_at:GESTERN}));
await syncNow();assert.equal(d.prepare('SELECT count(*) n FROM pending_progress').get().n,505);
// Desktop-Titel ohne NAS-Datei müssen bis in die Cloud gelangen.
d.prepare('INSERT INTO pending_progress VALUES(1,?,?,?,?,?,?,?,?)').run('movie',99999,-1,-1,0,120,true?1:0,Date.now()-60_000);
await syncNow();assert.equal(cloud.watch_progress.find(r=>r.tmdb_id===99999)?.watched,true);
assert.equal(supabaseStatus().lastError,null);
// Ohne Änderung wandern keine Zeilen mehr: Vorher waren es bei jedem Lauf alle 506, hin und zurück.
await syncNow(); // holt den eben selbst geschickten Eintrag noch einmal ab
gesendet=0;abgeholt=0;await syncNow();
// Profil, Merkliste und der eine Titel aus den letzten zehn Minuten — mehr nicht.
assert.equal(gesendet,0);assert(abgeholt<=3,`${abgeholt} Zeilen abgeholt`);
// Eine einzelne Änderung überträgt genau eine Zeile — in beide Richtungen.
d.prepare('UPDATE pending_progress SET position=55,updated_at=? WHERE tmdb_id=99999').run(Date.now());
await syncNow();assert.equal(gesendet,1);assert.equal(cloud.watch_progress.find(r=>r.tmdb_id===99999).position_sec,55);
Object.assign(cloud.watch_progress.find(r=>r.tmdb_id===1001),{position_sec:7,updated_at:Date.now()+5});
await syncNow();assert.equal(d.prepare('SELECT position FROM pending_progress WHERE tmdb_id=1001').get().position,7);
// Ein neues Profilbild kommt weiterhin sofort an, obwohl Bilder sonst nicht mitgeladen werden.
Object.assign(cloud.profiles[0],{avatar:'data:image/png;base64,bmV1',updated_at:Date.now()+60_000});
await syncNow();assert.equal(d.prepare('SELECT avatar FROM profiles WHERE id=1').get().avatar,'data:image/png;base64,bmV1');
// Parallele Aufrufe teilen einen Durchgang und können sich nicht überholen.
const a=syncNow(),b=syncNow();assert.equal(a,b);await a;
// Once claimed, only the legacy owner's profiles participate in the old cloud.
d.prepare("INSERT INTO accounts(id,email,password_hash,created_at) VALUES(1,'owner@example.test','fixture',1),(2,'friend@example.test','fixture',1)").run();
d.prepare("INSERT INTO settings VALUES('legacy_owner_account','1')").run();
d.prepare('UPDATE profiles SET account_id=1 WHERE id=1').run();
d.prepare("INSERT INTO profiles(name,created_at,account_id) VALUES('Friend private',1,2)").run();
await syncNow();
assert.equal(d.prepare("SELECT supabase_id FROM profiles WHERE account_id=2").get().supabase_id,null);
assert(!cloud.profiles.some(p=>p.name==='Friend private'));
d.prepare("INSERT INTO deleted_cloud_profiles VALUES('cloud-deleted')").run();
cloud.profiles.push({id:'cloud-deleted',user_id:'owner',name:'Deleted',updated_at:1});
await syncNow();assert(!d.prepare("SELECT 1 FROM profiles WHERE supabase_id='cloud-deleted'").get());
console.log('Cloud-Regressionsprüfung bestanden: Profile in beide Richtungen, UUID-Zuordnung, private Bilder, Entfernen/Wiederaufnahme, 505 Zeilen, kein paralleler Sync.',requests);
