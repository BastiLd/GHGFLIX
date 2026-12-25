import { Film, House, MoreHorizontal, Search, Tv, User } from "lucide-react";
import { useRef } from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import { useGlider } from "../lib/useMotion";
import { Wordmark } from "./Brand";
import { useStore } from "../lib/store";

const links = [["/", "Start", House], ["/movies", "Filme", Film], ["/shows", "Serien", Tv], ["/search", "Suche", Search], ["/more", "Mehr", MoreHorizontal]] as const;
export function MobileHeader() {
  const navigate = useNavigate();
  const avatar = useStore(s => s.profileAvatar);
  const name = useStore(s => s.profileName);
  return <header className="mobile-header"><Wordmark /><button aria-label={`Account & Profile: ${name}`} style={{borderRadius:'50%',...(avatar?{background:'transparent'}:{})}} onClick={() => navigate("/profiles")}>{avatar?<img src={avatar} alt="" style={{width:30,height:30,borderRadius:15,objectFit:"cover"}}/>:<User size={21} />}</button></header>;
}
export function MobileNavigation() {
  const ref = useRef<HTMLElement>(null), { pathname } = useLocation();
  useGlider(ref, "a.active");
  return <nav ref={ref} className="mobile-navigation fx-glide" aria-label="Hauptnavigation"><span className="fx-glider" aria-hidden />{links.map(([to,label,Icon]) => <NavLink key={to} to={to} end={to === "/"}
    // Noch einmal auf den Platz, auf dem man schon ist: nach oben gleiten, wie in anderen iPhone-Apps.
    onClick={() => { if (pathname === to) document.querySelector("main")?.scrollTo({ top: 0, behavior: "smooth" }); }} className={({isActive}) => isActive ? "active" : ""}><Icon size={23} strokeWidth={1.8}/><span>{label}</span></NavLink>)}</nav>;
}
