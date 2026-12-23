import {useAccount} from "../lib/accounts";
import { BarChart3, ChevronRight, Heart, Rss, Settings, Share, Smartphone, User } from "lucide-react";
import { Link } from "react-router-dom";
import { serverBase } from "../lib/platform";
import { useStore } from "../lib/store";
export default function More() {
  const child=useAccount(s=>!!s.session?.profile?.is_child);
  const name = useStore(s => s.profileName);
  const installed = matchMedia("(display-mode: standalone)").matches;
  const android = /Android/i.test(navigator.userAgent);
  return <div className="mobile-more">
    <p className="mobile-eyebrow">DEIN GHGFLIX</p><h1>Mehr</h1>
    <Link className="mobile-profile" to="/profiles"><User size={28}/><div><strong>{name}</strong><small>Account & Profile</small></div><ChevronRight size={20}/></Link>
    <div className="mobile-link-list">{[["/list","Meine Liste",Heart],["/settings","Einstellungen",Settings],["/stats","Statistik",BarChart3],["/kanaele","Kanäle",Rss]].filter(([to])=>!child||to==='/list').map(([to,label,Icon]: any) => <Link to={to} key={to}><Icon size={21}/><span>{label}</span><ChevronRight size={18}/></Link>)}</div>
    {!installed && <section className="mobile-install"><Smartphone size={25}/>{android ? <><h2>GHGFlix als App</h2><p>Für Android gibt es eine eigene App mit Vollbild, Geräteschriften und Update-Hinweis.</p><p><a className="touch-secondary inline-block text-center" href={`${serverBase() || ""}/api/apk/download`}>App herunterladen</a></p><p>Ohne Installation: im Browser-Menü (⋮) auf <strong>Zum Startbildschirm hinzufügen</strong> tippen.</p></>
      : <><h2>GHGFlix auf deinem Home-Bildschirm</h2><p>Öffne diese Adresse in Safari. Tippe auf <Share size={16} className="inline"/> <strong>Teilen</strong> und dann auf <strong>Zum Home-Bildschirm</strong>. Falls angezeigt, lasse „Als Web-App öffnen“ eingeschaltet.</p></>}<p>Im Heimnetz direkt erreichbar. Unterwegs brauchst du die Tailscale-Verbindung zu deinem Server.</p></section>}
  </div>;
}
