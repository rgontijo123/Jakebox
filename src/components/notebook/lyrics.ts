// Notebook lyrics model: a song is a list of sections; it serializes to the
// plain "[Section]" lyrics text that /api/generations already takes, and parses
// that text back (drafts from /create, remixes) into sections.

export type Section = { id: string; type: string; voice: string; bars: number; text: string };

export type SectionKind = { color: string; energy: number; kick: boolean; bass: boolean; bars: number };

export const SECTION_TYPES: Record<string, SectionKind> = {
  Intro: { color: "#93b4ff", energy: 0.3, kick: false, bass: false, bars: 8 },
  Verse: { color: "#c4b5fd", energy: 0.55, kick: true, bass: true, bars: 16 },
  "Pre-Chorus": { color: "#f5c542", energy: 0.68, kick: true, bass: true, bars: 8 },
  Chorus: { color: "#E28B3D", energy: 0.95, kick: true, bass: true, bars: 16 },
  Bridge: { color: "#F6C9C9", energy: 0.42, kick: false, bass: true, bars: 8 },
  Build: { color: "#f5c542", energy: 0.62, kick: true, bass: true, bars: 16 },
  Drop: { color: "#E28B3D", energy: 1, kick: true, bass: true, bars: 32 },
  Breakdown: { color: "#F6C9C9", energy: 0.22, kick: false, bass: false, bars: 16 },
  Outro: { color: "#93b4ff", energy: 0.35, kick: true, bass: false, bars: 8 },
};

const UNKNOWN: SectionKind = { color: "#a1a1aa", energy: 0.5, kick: true, bass: true, bars: 8 };
export const kindOf = (type: string) => SECTION_TYPES[type] ?? UNKNOWN;

export const VOICES = ["", "Male Vocal", "Female Vocal", "Duet"];

let counter = 0;
export const newId = () => `s${Date.now().toString(36)}${(counter++).toString(36)}`;

export function newSection(type: string, voice = "", text = ""): Section {
  return { id: newId(), type, voice, bars: kindOf(type).bars, text };
}

/** Display labels: repeated types get numbered ("Verse 1", "Verse 2"). */
export function sectionLabels(secs: Section[]): string[] {
  const seen: Record<string, number> = {};
  return secs.map((s) => {
    const total = secs.filter((x) => x.type === s.type).length;
    seen[s.type] = (seen[s.type] ?? 0) + 1;
    return total > 1 ? `${s.type} ${seen[s.type]}` : s.type;
  });
}

/** Only verses are numbered in the lyrics sent out; a repeated chorus is the same chorus. */
const SUNG = new Set(["Verse", "Pre-Chorus", "Chorus", "Bridge"]);

/** Empty sung sections are skipped; an empty Intro/Drop/Breakdown/etc. is kept
 *  as a bare tag, since it still shapes the arrangement as an instrumental part. */
export function serializeLyrics(secs: Section[]): string {
  if (!secs.some((s) => s.text.trim())) return "";
  const kept = secs.filter((s) => s.text.trim() || !SUNG.has(s.type));
  const verseTotal = kept.filter((s) => s.type === "Verse").length;
  let verseN = 0;
  return kept
    .map((s) => {
      let label = s.type;
      if (s.type === "Verse" && verseTotal > 1) label = `Verse ${++verseN}`;
      if (s.voice) label += ` - ${s.voice}`;
      return s.text.trim() ? `[${label}]\n${s.text.trim()}` : `[${label}]`;
    })
    .join("\n\n");
}

function matchType(raw: string): string {
  const name = raw.replace(/\s*\d+\s*$/, "").trim();
  const norm = name.toLowerCase().replace(/[\s_-]+/g, "");
  if (norm === "prechorus") return "Pre-Chorus";
  if (norm === "hook" || norm === "refrain") return "Chorus";
  return Object.keys(SECTION_TYPES).find((k) => k.toLowerCase().replace(/-/g, "") === norm) ?? (name || "Verse");
}

function matchVoice(raw: string): string {
  if (/duet/i.test(raw)) return "Duet";
  if (/female|woman|girl/i.test(raw)) return "Female Vocal";
  if (/\bmale\b|\bman\b|\bboy\b/i.test(raw)) return "Male Vocal";
  return raw.trim();
}

export function parseLyrics(text: string): Section[] {
  const out: Section[] = [];
  let cur: Section | null = null;
  for (const line of text.replace(/\r\n/g, "\n").split("\n")) {
    const head = line.match(/^\s*\[([^\]]+)\]\s*$/);
    if (head) {
      const [typePart, ...rest] = head[1].split(/\s+-\s+|\s*[:|]\s*/);
      cur = newSection(matchType(typePart), rest.length ? matchVoice(rest.join(" ")) : "");
      out.push(cur);
      continue;
    }
    if (!cur) {
      if (!line.trim()) continue;
      cur = newSection("Verse");
      out.push(cur);
    }
    cur.text += (cur.text ? "\n" : "") + line;
  }
  for (const s of out) s.text = s.text.replace(/\s+$/, "");
  return out;
}

export const splitStyle = (prompt: string) =>
  prompt
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean);
