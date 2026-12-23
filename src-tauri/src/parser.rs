use regex::Regex;
use std::sync::LazyLock;

const VIDEO_EXTS: &[&str] = &[
    "mkv", "mp4", "avi", "mov", "m4v", "wmv", "flv", "webm", "ts", "m2ts", "mts", "mpg", "mpeg",
    "vob", "ogv", "3gp", "divx",
];

pub fn is_video(name: &str) -> bool {
    name.rsplit('.')
        .next()
        .map(|e| VIDEO_EXTS.contains(&e.to_lowercase().as_str()))
        .unwrap_or(false)
}

static RE_CLIP: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^(sample|trailer|proof)(-|$)|-(sample|trailer|proof)$").unwrap());
static RE_CLIP_WORD: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(^|[^a-z0-9])(sample|trailer|proof)([^a-z0-9]|$)").unwrap());
static RE_CLIP_END: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"[^a-z0-9](sample|trailer|proof)[)\]]?$").unwrap());
static RE_CLIP_EPISODE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"s\d{1,2}[ ._-]?e\d|\b\d{1,2}x\d{2}\b").unwrap());
static RE_TITLE_END: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"s\d{1,2}[ ._-]?e\d|\b\d{1,2}x\d{2}\b|\b(19|20)\d{2}\b|\b(480|576|720|1080|2160)p\b").unwrap()
});

/// Szene-Releases legen winzige „sample"/„trailer"-Schnipsel neben die echte Datei —
/// sie würden als Geister-Duplikate auftauchen. Das Wort allein genügt nicht: „Trailer
/// Park Boys", „Living Proof" und eine Folge namens „The Trailer" sind echte Titel und
/// fehlten sonst ganz. Ohne Folgennummer genügt es dagegen bei kleinen Dateien an jeder
/// Stelle („Dune Trailer Deutsch (2021)"): Einen ganzen Film unter 150 MB gibt es praktisch
/// nicht. Identisch zu isJunkClip() in server/src/parser.js.
pub fn is_junk_clip(stem: &str, bytes: u64) -> bool {
    let s = stem.to_lowercase();
    if RE_CLIP.is_match(&s) {
        return true;
    }
    let small = bytes < 150 * 1024 * 1024;
    if small && bytes > 0 && !RE_CLIP_EPISODE.is_match(&s) && RE_CLIP_WORD.is_match(&s) {
        return true;
    }
    let tail = RE_TITLE_END.find(&s).map(|m| &s[m.start()..]).unwrap_or("");
    (RE_CLIP_WORD.is_match(tail) || RE_CLIP_END.is_match(&s)) && small
}

/* "S01E02", aber auch "S6 E1", "S6-Ep-1", "S06.Ep.19", "s6 ep 20".
   Die Schreibweise mit "Ep" und mit Bindestrichen als Trenner benutzen
   Streaming-Mitschnitte durchgaengig; ohne sie landeten 24 Miraculous-Folgen
   (gemessen am 19.08.2026) als eigenstaendige "Filme" in der Bibliothek und
   bekamen dort zufaellige TMDb-Treffer wie "Penny On M.A.R.S.".
   Das fuehrende \b verhindert Treffer mitten im Wort ("Atmos 5 1"). */
/* KEINE Wortgrenze hinter der Folgennummer: Doppelfolgen heißen
   „S07E12x13" oder „S01E01E02" — dort folgt auf die Nummer direkt ein
   Buchstabe. Mit `\b` am Ende griff dieses Muster nicht, und RE_NXNN machte
   aus „12x13" die Staffel 12, Folge 13 (gemessen 23.09.2026 an
   The.Mentalist.S07E12x13…). Die Grenze VORNE bleibt — sie ist es, die Treffer
   mitten im Wort („Atmos 5 1") verhindert. */
static RE_SXXEXX: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)\bs\s*[._\- ]?\s*(\d{1,2})\s*[._\- ]?\s*e(?:p(?:isode)?)?\s*[._\- ]?\s*(\d{1,3})")
        .unwrap()
});
static RE_NXNN: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?i)(?:^|[^\d])(\d{1,2})\s*x\s*(\d{1,3})(?:[^\d]|$)").unwrap());
/// "Season 6 Episode 22", "season-6-episode-22", "Staffel 2 Folge 3".
/// Trenner zwischen Wort und Zahl duerfen Bindestriche/Punkte sein — genau so
/// benennen Download-Seiten ihre Dateien.
static RE_SEASON_EP_WORDS: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
        r"(?i)\b(?:season|staffel|saison)\s*[._\- ]?\s*(\d{1,2}).*?\b(?:episode|folge|ep)\s*[._\- ]?\s*(\d{1,3})\b",
    )
    .unwrap()
});
static RE_YEAR: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?:^|[^\d])((?:19|20)\d{2})(?:[^\d]|$)").unwrap());
static RE_SEASON_DIR: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?i)(?:season|staffel|s)\s*0*(\d{1,3})").unwrap());
static RE_EP_ONLY: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?i)\b(?:episode|folge|ep|e)\s*\.?\s*0*(\d{1,3})").unwrap());
static RE_STANDALONE_NUM: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?:^|[ ._\-])0*(\d{1,3})(?:[ ._\-]|$)").unwrap());
static RE_JUNK_CUT: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
        r"(?i)\b(1080p|720p|2160p|480p|4k|uhd|x264|x265|h\.?264|h\.?265|hevc|xvid|divx|bluray|blu-ray|brrip|bdrip|web-?rip|web-?dl|hdrip|dvdrip|hdtv|aac|ac3|dts(?:-hd)?|truehd|atmos|ddp?5|remux|proper|repack|extended|unrated|imax|hdr10?|10bit|multi|dual|complete|hd|sd|fhd)\b",
    )
    .unwrap()
});
// "Season 2", "Staffel 02", "S03" — used to cut a season suffix off a show folder.
// The word form REQUIRES digits: with \d{0,3} a bare "Series" matched too and
// truncated titles like "A Series of Unfortunate Events" down to "A".
static RE_SEASON_CUT: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?i)\b(?:season|staffel|saison|series)\b\s*\d{1,3}|\bs\d{1,2}(?:e\d{1,3})?\b").unwrap());
// Leading scene/URL prefixes like "www.UIndex.org - " (dots already turned to
// spaces by `normalize`, so this is space-tolerant: "www UIndex org - ").
static RE_URL_PREFIX: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
        r"(?i)^\s*www\b.*?\b(?:org|com|net|info|me|cc|tv|io|to|se|nu|tube|site|ws|xyz|in|one|sbs|lol|click|art|buzz)\b[\s\-_.:|]*",
    )
    .unwrap()
});
// Stray site/scene tokens anywhere in the name. "ggflix"/"mhub"/"hdhub"/"tamilmv"
// kommen von Streaming-Mitschnitten ("Watch … - GGFlix.mp4") und verhinderten
// jede TMDb-Zuordnung, weil sie als echte Titelwoerter mitgesucht wurden.
static RE_SITE_TOKEN: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
        r"(?i)\b(?:www|uindex|rarbg|yts|yify|eztv|ettv|phdteam|psa|galaxytv|ethel|mkvcage|sparks|ntb|ggflix|gflix|mhub|hdhub|tamilmv|torrenting)\b",
    )
    .unwrap()
});
/// Ein fuehrendes "Watch" stammt von Streaming-Seiten ("Watch <Titel> - GGFlix")
/// und ist kein Titelbestandteil. (Rusts Regex kann kein Lookahead — dass
/// danach noch etwas uebrig bleibt, prueft der Aufrufer.)
static RE_WATCH_PREFIX: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?i)^\s*watch\b[\s\-_.:|]+").unwrap());

fn collapse_ws(s: &str) -> String {
    s.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn strip_brackets(s: &str) -> String {
    // remove [...] and {...} (release-group tags), keep (...) so we can read the year
    let mut out = String::with_capacity(s.len());
    let mut depth = 0i32;
    for c in s.chars() {
        match c {
            '[' | '{' => depth += 1,
            ']' | '}' => {
                if depth > 0 {
                    depth -= 1
                }
            }
            _ if depth == 0 => out.push(c),
            _ => {}
        }
    }
    out
}

fn normalize(raw: &str) -> String {
    let replaced: String = raw
        .chars()
        .map(|c| if c == '.' || c == '_' { ' ' } else { c })
        .collect();
    collapse_ws(&strip_brackets(&replaced))
}

fn snap_boundary(s: &str, mut idx: usize) -> usize {
    if idx > s.len() {
        idx = s.len();
    }
    while idx > 0 && !s.is_char_boundary(idx) {
        idx -= 1;
    }
    idx
}

fn clean_piece(s: &str) -> String {
    let t = collapse_ws(s);
    t.trim_matches(|c: char| c == '-' || c == ' ' || c == '(' || c == ')' || c == ',')
        .to_string()
}

fn cap_i64(c: &regex::Captures, i: usize) -> i64 {
    c.get(i).and_then(|m| m.as_str().parse().ok()).unwrap_or(0)
}

/// Extract a clean title + optional year from a movie filename stem or a show folder name.
pub fn parse_title_year(raw: &str) -> (String, Option<i64>) {
    let norm = normalize(raw);
    // Seiten-Praefixe zuerst weg ("www.1TamilMV.tube - Ballerina", "Watch … - GGFlix"),
    // sonst suchen wir spaeter mit dem Seitennamen statt mit dem Filmtitel.
    let norm = RE_URL_PREFIX.replace(&norm, "").into_owned();
    let norm = if RE_SITE_TOKEN.is_match(&norm) {
        let ohne = RE_WATCH_PREFIX.replace(&norm, "").into_owned();
        if ohne.trim().is_empty() { norm } else { ohne }
    } else {
        norm
    };
    let mut cut = norm.len();
    let mut year = None;

    if let Some(c) = RE_YEAR.captures(&norm) {
        if let Some(m) = c.get(1) {
            year = m.as_str().parse::<i64>().ok();
            // cut right before the leading delimiter of the year group
            cut = cut.min(c.get(0).map(|g| g.start()).unwrap_or(cut));
        }
    }
    if let Some(m) = RE_JUNK_CUT.find(&norm) {
        cut = cut.min(m.start());
    }
    if let Some(m) = RE_SXXEXX.find(&norm) {
        cut = cut.min(m.start());
    }

    let cut = snap_boundary(&norm, cut);
    let mut title = clean_piece(&norm[..cut]);
    if title.is_empty() {
        title = clean_piece(&norm);
    }
    if title.is_empty() {
        title = raw.to_string();
    }
    (title, year)
}

/// Wie `letters_only`, aber ZIFFERN BLEIBEN ERHALTEN — für die Frage „ist das
/// wirklich derselbe Titel?". Satzzeichen fallen weg, damit „Shazam!" und
/// „Shazam" bzw. „What If...?" und „What If" als gleich gelten; die Ziffern
/// bleiben, damit „Miraculous 5" und „Iron Man 2" NICHT mit dem Grundtitel
/// verschmelzen.
pub fn letters_and_digits(s: &str) -> String {
    let cleaned = RE_SITE_TOKEN.replace_all(s, " ");
    cleaned
        .chars()
        .map(|c| if c.is_alphanumeric() || c == ' ' || c == '\'' { c } else { ' ' })
        .collect::<String>()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

/// A title cleaned down to letters + spaces (plus apostrophes) for TMDb search —
/// no digits, no punctuation, no scene/site tokens. Empty result falls back to
/// the original (callers handle that).
pub fn letters_only(s: &str) -> String {
    let cleaned = RE_SITE_TOKEN.replace_all(s, " ");
    cleaned
        .chars()
        .map(|c| if c.is_alphabetic() || c == ' ' || c == '\'' { c } else { ' ' })
        .collect::<String>()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

/// Title used to *group* all seasons of a show into one entry: strips the season
/// suffix ("Season 2"), year, scene/site junk and release tags from a folder/file
/// name. e.g. "Marvel's Daredevil Season 2 1080p" → "Marvel's Daredevil".
pub fn clean_show_title(raw: &str) -> String {
    let norm = normalize(raw);
    let norm = RE_URL_PREFIX.replace(&norm, "").into_owned();
    let mut cut = norm.len();
    for m in [
        RE_YEAR.find(&norm),
        RE_JUNK_CUT.find(&norm),
        RE_SXXEXX.find(&norm),
        RE_NXNN.find(&norm),
        RE_SEASON_CUT.find(&norm),
    ]
    .into_iter()
    .flatten()
    {
        cut = cut.min(m.start());
    }
    let cut = snap_boundary(&norm, cut);
    let mut t = clean_piece(&norm[..cut]);
    if t.is_empty() {
        t = clean_piece(&RE_SITE_TOKEN.replace_all(&norm, " "));
    }
    if t.is_empty() {
        t = clean_piece(&norm);
    }
    t
}

/// Stable lower-cased grouping key for a show folder. Used to re-find the same
/// show on every rescan even after the user renames it via "Identifizieren".
pub fn show_key(raw: &str) -> String {
    clean_show_title(raw).to_lowercase()
}

/// Stable identity key for a movie FILE, derived from its name (not its DB row,
/// whose title changes on identify). Used by the persistent identity map so a
/// manual match is re-applied automatically even after "Bibliothek neu aufbauen".
pub fn movie_key(stem: &str) -> String {
    let (title, year) = parse_title_year(stem);
    let base = letters_only(&title).to_lowercase();
    let base = if base.is_empty() { title.to_lowercase() } else { base };
    match year {
        Some(y) => format!("{base}|{y}"),
        None => base,
    }
}

/// A forgiving query for TMDb search: turns separators (`. _ -`) into spaces,
/// drops bracket tags, site/scene prefixes and quality/codec junk. Keeps letters,
/// digits and apostrophes so e.g. "Spider-Man" → "Spider Man", "9-1-1" → "9 1 1".
pub fn clean_search_query(raw: &str) -> String {
    let replaced: String = raw
        .chars()
        .map(|c| if c == '.' || c == '_' || c == '-' { ' ' } else { c })
        .collect();
    let base = collapse_ws(&strip_brackets(&replaced));
    let base = RE_URL_PREFIX.replace(&base, "").into_owned();
    let base = RE_SITE_TOKEN.replace_all(&base, " ").into_owned();
    let mut cut = base.len();
    if let Some(m) = RE_JUNK_CUT.find(&base) {
        cut = cut.min(m.start());
    }
    let cut = snap_boundary(&base, cut);
    let t = clean_piece(&base[..cut]);
    if t.is_empty() {
        collapse_ws(&base)
    } else {
        t
    }
}

pub fn parse_season_from_dir(dir: &str) -> Option<i64> {
    let d = dir.to_lowercase();
    if d.contains("special") {
        return Some(0);
    }
    RE_SEASON_DIR
        .captures(dir)
        .and_then(|c| c.get(1))
        .and_then(|m| m.as_str().parse().ok())
}

/// Detect (season, episode) from a filename stem, using the parent dir as a hint.
pub fn parse_episode(stem: &str, parent_dir: &str) -> Option<(i64, i64)> {
    let norm = normalize(stem);
    /* Technik-Kuerzel wie "x264"/"x265" stehen in fast jedem Release-Namen
       direkt hinter einer Ziffer (Aufloesung, HDR-Stufe, Tonspur) - "HDR10
       x265" oder "DDP5.1.x265" sahen fuer RE_NXNN dadurch wie eine Folge
       "10x265" bzw. "1x265" aus. Deshalb ERST die bekannten Technik-Woerter
       raus, DANACH nach Serien-Mustern suchen.

       Gemessen am 18.08.2026: "Shazam ... HDR10 x265-SM737.mkv" (movie-only
       Ordner) wurde dadurch faelschlich zur Serie "S10E265", "The LEGO
       Batman Movie ... DDP5.1.x265..." zur Serie "S01E265". */
    let clean = RE_JUNK_CUT.replace_all(&norm, " ");
    let clean = collapse_ws(&clean);

    if let Some(c) = RE_SXXEXX.captures(&clean) {
        return Some((cap_i64(&c, 1), cap_i64(&c, 2)));
    }
    if let Some(c) = RE_NXNN.captures(&clean) {
        return Some((cap_i64(&c, 1), cap_i64(&c, 2)));
    }
    if let Some(c) = RE_SEASON_EP_WORDS.captures(&clean) {
        return Some((cap_i64(&c, 1), cap_i64(&c, 2)));
    }

    if let Some(season) = parse_season_from_dir(parent_dir) {
        if let Some(c) = RE_EP_ONLY.captures(&clean) {
            return Some((season, cap_i64(&c, 1)));
        }
        if let Some(c) = RE_STANDALONE_NUM.captures(&clean) {
            let zahl = cap_i64(&c, 1);
            /* Zusammengezogene Nummer wie "101" in "Staffel 1" = 1x01, also
               Folge 1. Diese Schreibweise benutzen Download-Seiten und alte
               Rips.

               Gemessen am 01.08.2026 an
                 ...\miraculous to\Downloads\Staffel 1\101 - Stormy Weather.mp4
               Vorher wurde daraus S01E101 — die Bibliothek zeigte dadurch
               wilde Folgennummern und TMDb fand zu "Folge 101" nie einen Titel.

               Bewusst nur, wenn die FUEHRENDE Ziffernfolge exakt die Staffel
               aus dem Ordnernamen ist. Sonst wuerde aus "Staffel 1\250"
               faelschlich S02E50, obwohl dort schlicht Folge 250 stehen kann. */
            let rest = zahl % 100;
            if zahl >= 100 && zahl / 100 == season && rest >= 1 {
                return Some((season, rest));
            }
            return Some((season, zahl));
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn junk_clips_but_not_real_titles() {
        for s in ["sample-film.2019.1080p", "Film (2019)-trailer", "Serie.S01E01.720p-sample", "sample"] {
            assert!(is_junk_clip(s, 200_000_000), "{s}");
        }
        assert!(is_junk_clip("film.2019.1080p.sample-GRP", 40_000_000));
        assert!(is_junk_clip("House S04E05 Trailer", 40_000_000));
        for s in ["The Sample Room S01E01", "Trailer Park Boys S01E01", "Living Proof (2008)", "Proof.S01E02.720p", "Movie 2019"] {
            assert!(!is_junk_clip(s, 0), "{s}");
        }
        assert!(!is_junk_clip("House S04E05 The Trailer", 400_000_000));
        assert!(is_junk_clip("Dune Trailer German Deutsch (2021)", 40_000_000));
        assert!(!is_junk_clip("Living Proof (2008)", 900_000_000));
        assert!(!is_junk_clip("Trailer Park Boys S01E01", 110_000_000));
    }

    #[test]
    fn movie_titles() {
        assert_eq!(parse_title_year("The.Matrix.1999.1080p.BluRay.x264"), ("The Matrix".into(), Some(1999)));
        assert_eq!(parse_title_year("Inception (2010)"), ("Inception".into(), Some(2010)));
    }

    #[test]
    fn streaming_site_names_are_stripped_from_movie_titles() {
        // echte Dateinamen von der Platte, die vorher gar keinen Treffer bekamen
        assert_eq!(
            parse_title_year("www.1TamilMV.tube - Ballerina (2025) WEB-DL - 4K SDR - HEVC").0,
            "Ballerina"
        );
        assert_eq!(
            parse_title_year("Watch Five Nights at Freddy's 2 - GGFlix").0,
            "Five Nights at Freddy's 2 - GGFlix"
        );
        assert_eq!(parse_title_year("Miraculous-movie-hd").0, "Miraculous-movie");
        // "Watch" am Anfang eines ECHTEN Titels darf nicht verschwinden
        assert_eq!(parse_title_year("Watch.Dogs.2020.1080p").0, "Watch Dogs");
    }

    #[test]
    fn episodes() {
        assert_eq!(parse_episode("Show.S01E02.1080p", ""), Some((1, 2)));
        assert_eq!(parse_episode("Show 1x05", ""), Some((1, 5)));
        assert_eq!(parse_episode("Folge 7", "Staffel 3"), Some((3, 7)));
    }

    #[test]
    fn movie_release_tags_dont_look_like_episodes() {
        // "HDR10 x265" sah wie Folge "10x265" aus, "DDP5.1.x265" wie "1x265" -
        // beides Technik-Kuerzel aus reinen Film-Dateinamen, keine Serien.
        assert_eq!(
            parse_episode("Shazam 2019 UHD BluRay 1080p DD Atmos 5.1 DoVi HDR10 x265-SM737", ""),
            None
        );
        assert_eq!(
            parse_episode("The.LEGO.Batman.Movie.2017.1080p.BluRay.DDP5.1.x265.10bit-GalaxyRG265", ""),
            None
        );
        // echte S01E02-Angaben muessen trotz Technik-Kuerzeln daneben weiter erkannt werden
        assert_eq!(
            parse_episode("Transformers.Prime.S03E11.Beast.Hunters.1080p.WEB-DL.DD5.1.AAC2.0.H.264-YFN", ""),
            Some((3, 11))
        );
    }

    #[test]
    fn streaming_rip_episode_spellings() {
        // Schreibweisen von Mitschnitt-Seiten (gemessen an 24 Miraculous-Dateien)
        assert_eq!(parse_episode("M-S6-Ep-1-Climatiqueen-", ""), Some((6, 1)));
        assert_eq!(parse_episode("Miraculous-S6-EP-19-Riginarazione-English-Dub", ""), Some((6, 19)));
        assert_eq!(parse_episode("Miraculous-s6-ep-20-Heartfixer-English-Dub", ""), Some((6, 20)));
        assert_eq!(parse_episode("Miraculous S6 EP16 Noe-Original", ""), Some((6, 16)));
        assert_eq!(parse_episode("m-season-6-episode-22-lady-chaos_Ydu6Hdnj", ""), Some((6, 22)));
        assert_eq!(
            parse_episode("miraculous-ladybug-vampigami-season-6-episode-8-online-free_fLFmVvsz", ""),
            Some((6, 8))
        );
        assert_eq!(parse_episode("Miraculous-Ladybug-Mr.-Agreste-Season-6-Episode-9", ""), Some((6, 9)));
        // Doppelfolgen: die ERSTE Nummer zählt, nicht „Staffel 12, Folge 13"
        assert_eq!(
            parse_episode("The.Mentalist.S07E12x13.Brown.Shag.Carpet-White.Orchids.1080p.WEB-DL.DD5.1.H.264-ECI", ""),
            Some((7, 12))
        );
        assert_eq!(parse_episode("Show.S01E01E02.1080p", ""), Some((1, 1)));
        // ... und Filmnamen duerfen davon NICHT betroffen sein
        for film in [
            "Avengers.Infinity.War.2018.Bluray.2160p.AV1.HDR10.AC3.5.1-UH",
            "Spider-Man.No.Way.Home.2022.2160p.UHD.BluRay.TrueHD.7.1.Atmos.HDR.x265-EVO",
            "Shazam 2019 UHD BluRay 1080p DD Atmos 5 1 DoVi HDR10 x265-SM737",
            "The.Incredibles.2004.RERIP.2160p.BluRay.x265.10bit.SDR.TrueHD.7.1.Atmos-SWTYBLZ",
            "Zack.Snyders.Justice.League.2021.2160p.4K.WEB.x265.10bit.AAC5.1-[YTS.MX]",
        ] {
            assert_eq!(parse_episode(film, ""), None, "Film faelschlich als Folge erkannt: {film}");
        }
    }

    #[test]
    fn show_grouping_titles() {
        // all of these must collapse to the same group title
        assert_eq!(clean_show_title("Marvel's Daredevil Season 1"), "Marvel's Daredevil");
        assert_eq!(clean_show_title("Marvel's Daredevil Season 2 1080p BluRay"), "Marvel's Daredevil");
        assert_eq!(clean_show_title("Daredevil S03"), "Daredevil");
        assert_eq!(clean_show_title("Daredevil.Born.Again.2025.S01.2160p"), "Daredevil Born Again");
        assert_eq!(clean_show_title("www.UIndex.org - Daredevil Born Again"), "Daredevil Born Again");
        // titles CONTAINING season-ish words must survive intact
        assert_eq!(clean_show_title("A Series of Unfortunate Events"), "A Series of Unfortunate Events");
        assert_eq!(clean_show_title("Series of Unfortunate Events Series 2"), "Series of Unfortunate Events");
    }

    #[test]
    fn letters_only_search() {
        // applied to an already-parsed title in practice
        assert_eq!(letters_only("Daredevil Born Again"), "Daredevil Born Again");
        assert_eq!(letters_only("Marvel's Daredevil (2015)"), "Marvel's Daredevil");
        assert_eq!(letters_only("Loki"), "Loki");
    }

    #[test]
    fn search_query_handles_separators() {
        // hyphens/dots/underscores become spaces (TMDb finds these), digits kept
        assert_eq!(clean_search_query("Spider-Man"), "Spider Man");
        assert_eq!(clean_search_query("Miraculous - Tales of Ladybug"), "Miraculous Tales of Ladybug");
        assert_eq!(clean_search_query("9-1-1"), "9 1 1");
        assert_eq!(clean_search_query("The.Matrix.1999.1080p.BluRay"), "The Matrix 1999");
        assert_eq!(clean_search_query("www.UIndex.org - Daredevil"), "Daredevil");
    }

    #[test]
    fn movie_key_is_stable() {
        // must be identical for every rip of the same movie file name family
        assert_eq!(movie_key("The.Matrix.1999.1080p.BluRay.x264"), "the matrix|1999");
        assert_eq!(movie_key("The Matrix (1999) 2160p REMUX"), "the matrix|1999");
        assert_eq!(movie_key("Inception"), "inception");
    }

    #[test]
    fn show_key_is_stable_and_lowercased() {
        // the grouping key must be identical across season/quality variants so a
        // rescan re-finds the same (possibly renamed) show
        assert_eq!(show_key("Miraculouse"), "miraculouse");
        assert_eq!(show_key("Marvel's Daredevil Season 2 1080p"), show_key("Marvel's Daredevil Season 3"));
        assert_eq!(show_key("Daredevil S03"), "daredevil");
    }
}

/// Ordnernamen, die NICHTS ueber den Inhalt aussagen.
///
/// Echtes Beispiel (gemessen am 01.08.2026):
///   Websites Download\miraculous to\Downloads\Staffel 1\101 - Stormy Weather.mp4
/// Der Serienordner heisst „Downloads" — daraus wurde in der Bibliothek eine
/// Serie namens „Downloads" mit 90 Folgen, die TMDb natuerlich nicht kennt.
/// Der bedeutungsvolle Name steht eine Ebene HOEHER („miraculous to").
///
/// Solche Namen kommen von Download-Programmen, Browsern und Aufraeumaktionen.
/// Trifft einer zu, geht show_source_name eine Ebene nach oben.
const GENERISCHE_ORDNER: &[&str] = &[
    "downloads", "download", "downloaded", "dl",
    "video", "videos", "media", "medien", "movie", "movies", "film", "filme",
    "serie", "serien", "series", "show", "shows", "tv", "tvshows", "anime",
    "neuer ordner", "new folder", "ordner", "folder", "temp", "tmp",
    "complete", "completed", "fertig", "sonstiges", "misc", "diverses",
    "web ui", "output", "ausgabe", "export", "unsortiert", "unsorted",
];

pub fn is_generic_dir(name: &str) -> bool {
    let t: String = name
        .trim()
        .to_lowercase()
        .chars()
        .map(|c| if c == '.' || c == '_' || c == '-' { ' ' } else { c })
        .collect();
    let t = t.split_whitespace().collect::<Vec<_>>().join(" ");
    if t.is_empty() {
        return true;
    }
    if GENERISCHE_ORDNER.contains(&t.as_str()) {
        return true;
    }
    // „Downloads (2)", „Neuer Ordner 3", „Video 1" — dieselbe Sorte mit Zusatz
    let ohne_zahl = t
        .trim_end_matches(|c: char| c.is_ascii_digit() || c == '(' || c == ')' || c == ' ')
        .trim();
    ohne_zahl != t && GENERISCHE_ORDNER.contains(&ohne_zahl)
}

/// Ein als Ordnername gespeicherter Domainname: „miraculous to" kommt von
/// „miraculous.to" (Windows mag keinen Punkt am Ordnerende, bzw. das
/// Kopierprogramm hat ihn ersetzt). Das angehaengte Laenderkuerzel gehoert
/// NICHT zum Serientitel — ohne das sucht TMDb nach „miraculous to".
const TLDS: &[&str] = &[
    "to", "com", "net", "org", "tv", "cc", "me", "io", "co", "de", "at", "ch",
    "ru", "se", "sx", "is", "li", "la", "ws", "info", "biz", "xyz", "site",
    "online", "stream", "watch", "pw", "cx", "gs", "nu",
];

pub fn strip_domain_suffix(name: &str) -> String {
    let roh = name.trim();
    let teile: Vec<&str> = roh.split_whitespace().collect();
    if teile.len() < 2 {
        return roh.to_string();
    }
    let letztes: String = teile[teile.len() - 1]
        .to_lowercase()
        .chars()
        .filter(|c| c.is_ascii_alphabetic())
        .collect();
    if !TLDS.contains(&letztes.as_str()) {
        return roh.to_string();
    }
    let rest = teile[..teile.len() - 1].join(" ");
    let rest = rest.trim();
    // Nur kuerzen, wenn wirklich noch ein Titel uebrig bleibt.
    if rest.len() >= 3 { rest.to_string() } else { roh.to_string() }
}

#[cfg(test)]
mod ordner_tests {
    use super::*;

    #[test]
    fn generische_ordner_erkannt() {
        for n in ["Downloads", "downloads", "Videos", "Neuer Ordner", "New Folder", "temp", "Downloads (2)", "Neuer Ordner 3"] {
            assert!(is_generic_dir(n), "{n} sollte generisch sein");
        }
    }

    #[test]
    fn echte_titel_bleiben_erhalten() {
        // Ohne diese Gegenprobe wuerde die Regel echte Serien schlucken.
        for n in ["Miraculous", "Breaking Bad", "Downton Abbey", "Film Noir Collection", "The Movies of 1999", "Serienstar"] {
            assert!(!is_generic_dir(n), "{n} darf NICHT generisch sein");
        }
    }

    #[test]
    fn zusammengezogene_folgennummer() {
        // "101" in "Staffel 1" heisst 1x01 — vorher wurde daraus S01E101.
        assert_eq!(parse_episode("101 - Stormy Weather", "Staffel 1"), Some((1, 1)));
        assert_eq!(parse_episode("125 - The Origins", "Staffel 1"), Some((1, 25)));
        assert_eq!(parse_episode("201 - The Collector", "Staffel 2"), Some((2, 1)));
        assert_eq!(parse_episode("612 - Letzte", "Staffel 6"), Some((6, 12)));
    }

    #[test]
    fn nur_bei_passender_staffel_zerlegen() {
        // Fuehrende Ziffer passt NICHT zur Staffel -> Zahl bleibt die Folge.
        assert_eq!(parse_episode("250 - Titel", "Staffel 1"), Some((1, 250)));
        // Zweistellige Nummern bleiben unangetastet.
        assert_eq!(parse_episode("07 - Titel", "Staffel 1"), Some((1, 7)));
        // "100" waere Folge 0 - das ergibt keinen Sinn, also unveraendert.
        assert_eq!(parse_episode("100 - Titel", "Staffel 1"), Some((1, 100)));
    }

    #[test]
    fn domain_endung_faellt_weg() {
        assert_eq!(strip_domain_suffix("miraculous to"), "miraculous");
        assert_eq!(strip_domain_suffix("kinox to"), "kinox");
        assert_eq!(strip_domain_suffix("serien stream sx"), "serien stream");
    }

    #[test]
    fn echte_titel_mit_solchen_woertern_bleiben() {
        // „Person of Interest" endet nicht auf einer TLD; „Chicago Med" schon
        // fast — aber „med" steht nicht in der Liste. Wichtig ist vor allem,
        // dass zu kurze Reste nicht abgeschnitten werden.
        assert_eq!(strip_domain_suffix("Person of Interest"), "Person of Interest");
        assert_eq!(strip_domain_suffix("Up to"), "Up to"); // Rest waere nur 2 Zeichen
        assert_eq!(strip_domain_suffix("Miraculous"), "Miraculous");
    }
}
