"use client";

// Trial "notebook" create screen (/create/novo, admin-only). It posts to the
// same /api/generations as GenerationForm; the production /create page is
// untouched. Strings are Portuguese-only while this is a prototype.

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { Kalam } from "next/font/google";
import { track } from "@/lib/analytics";
import { isInApp } from "@/lib/appMode";
import { GenrePicker } from "@/components/GenrePicker";
import { WorkspaceList } from "@/components/WorkspaceList";
import { useLocale } from "@/lib/i18n/LocaleProvider";
import { translateApiError } from "@/lib/i18n/apiErrors";
import {
  SECTION_TYPES,
  VOICES,
  kindOf,
  newSection,
  parseLyrics,
  sectionLabels,
  serializeLyrics,
  splitStyle,
  type Section,
} from "./lyrics";
import css from "./notebook.module.css";

const hand = Kalam({ weight: ["400", "700"], subsets: ["latin"] });

// Keep in sync with src/lib/credits.ts (same copy as GenerationForm).
function creditsForDuration(s: number): number {
  return s <= 60 ? 100 : 100 + Math.ceil((s - 60) / 30) * 25;
}

const STORAGE_KEY = "jakebox:notebook:v1";
const CREATE_STYLE_KEY = "jakebox:draft:stylePrompt";
const CREATE_LYRICS_KEY = "jakebox:draft:lyricsText";

type Draft = { secs: Section[]; style: string[]; bpm: number; bpmInStyle: boolean; language: string };

const STARTER: Draft = {
  secs: [newSection("Intro"), newSection("Verse"), newSection("Chorus"), newSection("Verse"), newSection("Chorus"), newSection("Outro")],
  style: [],
  bpm: 120,
  bpmInStyle: false,
  language: "pt-BR",
};

const SPARKS = [
  "Escreva uma frase de 4 palavras que dê pra cantar com as mãos pra cima.",
  "Qual é a missão que você cumpre todo dia sem ninguém ver?",
  "Repita uma palavra 4 vezes. Repetição vira refrão.",
  "Faça uma voz responder à outra, como pergunta e resposta.",
  "Descreva um lugar onde você foi feliz em 3 palavras.",
  "Escreva o que você diria pra alguém que esqueceu de sorrir.",
  "Um verso só com verbos.",
  "O que a pessoa precisa ouvir logo antes do refrão explodir?",
  "Troque uma palavra do refrão por um som: oh, hey, yeah.",
  "Escreva o refrão em outra língua e veja se ele fica mais forte.",
];

const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;

export function NotebookWorkspace() {
  const { t } = useLocale();
  const [draft, setDraft] = useState<Draft>(STARTER);
  const [loaded, setLoaded] = useState(false);
  const [focus, setFocus] = useState(0);
  const [tagInput, setTagInput] = useState("");
  const [duration, setDuration] = useState(120);
  const [versions, setVersions] = useState<1 | 2>(1);
  const [rightsConfirmed, setRightsConfirmed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [outOfCredits, setOutOfCredits] = useState(false);
  const [loading, setLoading] = useState(false);
  const [credits, setCredits] = useState<{ creditBalance: number; unlimited: boolean; songQuota: number } | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [spark, setSpark] = useState(0);
  const [sent, setSent] = useState<string | null>(null);

  const { secs, style, bpm, bpmInStyle, language } = draft;
  const patch = (p: Partial<Draft>) => setDraft((d) => ({ ...d, ...p }));
  const setSecs = (fn: (s: Section[]) => Section[]) => setDraft((d) => ({ ...d, secs: fn(d.secs) }));

  const loadCredits = useCallback(async () => {
    const res = await fetch("/api/me/credits");
    if (res.ok) setCredits(await res.json());
  }, []);

  // Restore client-side only (SSR renders the starter). Falls back to the
  // regular /create draft so switching screens keeps what was typed there.
  useEffect(() => {
    let next: Draft | null = null;
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
      if (saved?.secs?.length) next = { ...STARTER, ...saved };
    } catch {}
    if (!next) {
      const lyr = localStorage.getItem(CREATE_LYRICS_KEY) ?? "";
      const sty = localStorage.getItem(CREATE_STYLE_KEY) ?? "";
      if (lyr.trim() || sty.trim()) next = { ...STARTER, secs: lyr.trim() ? parseLyrics(lyr) : STARTER.secs, style: splitStyle(sty) };
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (next) setDraft(next);
    setLoaded(true);
    loadCredits();
    window.addEventListener("focus", loadCredits);
    return () => window.removeEventListener("focus", loadCredits);
  }, [loadCredits]);

  useEffect(() => {
    if (loaded) localStorage.setItem(STORAGE_KEY, JSON.stringify(draft));
  }, [draft, loaded]);

  const labels = sectionLabels(secs);
  const lyricsText = serializeLyrics(secs);
  const stylePrompt = [...style, ...(bpmInStyle ? [`${bpm} BPM`] : [])].join(", ");
  const totalBars = secs.reduce((a, s) => a + s.bars, 0);
  const barSec = 240 / bpm;
  const arrangementSec = Math.round(totalBars * barSec);
  const lineCount = secs.reduce((a, s) => a + s.text.split("\n").filter((x) => x.trim()).length, 0);
  const words = lyricsText.replace(/\[[^\]]*\]/g, " ").trim().split(/\s+/).filter(Boolean).length;
  const recommended = words ? Math.ceil(words / 2.3) + 15 : 0;
  const tooShort = recommended > duration + 5;
  const songsFromQuota = Math.min(credits?.songQuota ?? 0, versions);
  const creditsNeeded = creditsForDuration(duration) * (versions - songsFromQuota);

  function addTag(raw: string) {
    const tag = raw.trim().replace(/,+$/, "");
    if (!tag || style.some((s) => s.toLowerCase() === tag.toLowerCase())) return;
    patch({ style: [...style, tag] });
  }

  function addSection(type: string) {
    setSecs((s) => [...s, newSection(type, type === "Drop" ? "Duet" : "")]);
    setFocus(secs.length);
    requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>(`[data-sec="${secs.length}"] textarea`)?.focus());
  }

  function move(i: number, d: number) {
    const j = i + d;
    if (j < 0 || j >= secs.length) return;
    setSecs((s) => {
      const n = [...s];
      [n[i], n[j]] = [n[j], n[i]];
      return n;
    });
    setFocus(j);
  }

  function loadFromLyrics(styleText: string, lyrics: string) {
    patch({ style: splitStyle(styleText), secs: lyrics.trim() ? parseLyrics(lyrics) : STARTER.secs });
    setFocus(0);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function submit() {
    setError(null);
    setOutOfCredits(false);
    setSent(null);
    if (!stylePrompt.trim()) return setError(t("gen_err_style"));
    if (!lyricsText.trim()) return setError(t("gen_err_lyrics"));
    if (!rightsConfirmed) return setError(t("gen_err_rights"));

    setLoading(true);
    const res = await fetch("/api/generations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        stylePrompt,
        instrumental: false,
        language,
        lyricsText,
        targetDurationSeconds: duration,
        versions,
      }),
    });
    const data = await res.json();
    setLoading(false);
    if (!res.ok) {
      setError(res.status === 402 && isInApp() ? t("err_insufficient_credits_app") : translateApiError(data.error, t, "err_generic"));
      setOutOfCredits(res.status === 402);
      loadCredits();
      return;
    }
    track("generate_song", { versions, instrumental: false, language, screen: "notebook" });
    setRightsConfirmed(false);
    setSent("Enviado! A música aparece na sua lista abaixo em alguns minutos.");
    loadCredits();
    setRefreshKey((k) => k + 1);
  }

  return (
    <div className="w-full max-w-7xl flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <p className="text-sm text-zinc-400 max-w-xl">
          Escreva por seção, como num caderno. A onda é o mapa da música: aperte play e escreva no ritmo.
        </p>
        <div className="flex gap-6">
          <Stat value={fmt(arrangementSec)} label="arranjo" />
          <Stat value={String(lineCount)} label="versos" />
          <Stat value={String(words)} label="palavras" />
        </div>
      </div>

      <Waveform
        secs={secs}
        labels={labels}
        bpm={bpm}
        focus={focus}
        onFocus={(i) => {
          setFocus(i);
          document.querySelector(`[data-sec="${i}"]`)?.scrollIntoView({ behavior: "smooth", block: "center" });
        }}
      />

      <div className="grid gap-7 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] items-start">
        {/* notebook */}
        <div className={`${css.page} ${hand.className}`}>
          <div className={css.holes} aria-hidden="true" />
          <p className={css.hint}>Frases curtas, que dê pra cantar junto.</p>
          {secs.map((s, i) => (
            <SectionBlock
              key={s.id}
              index={i}
              sec={s}
              label={labels[i]}
              seconds={s.bars * barSec}
              focused={i === focus}
              onFocus={() => setFocus(i)}
              onChange={(p) => setSecs((all) => all.map((x, k) => (k === i ? { ...x, ...p } : x)))}
              onMove={(d) => move(i, d)}
              onDelete={() => {
                if (secs.length < 2) return;
                setSecs((all) => all.filter((_, k) => k !== i));
                setFocus((f) => Math.min(f, secs.length - 2));
              }}
            />
          ))}
          <div className={css.adds}>
            {Object.keys(SECTION_TYPES).map((type) => (
              <button key={type} type="button" style={{ "--c": SECTION_TYPES[type].color } as React.CSSProperties} onClick={() => addSection(type)}>
                <span className={css.dot} />
                {type}
              </button>
            ))}
          </div>
        </div>

        {/* side */}
        <div className="flex flex-col gap-5 lg:sticky lg:top-6">
          <section className="rounded-2xl border border-zinc-800 bg-zinc-950 p-4 flex flex-col gap-3">
            <h2 className="font-semibold">Estilo</h2>
            <GenrePicker
              currentPrompt={style.join(", ")}
              onPick={(g) => patch({ style: splitStyle(g.prompt), ...(g.language ? { language: g.language } : {}) })}
            />
            <div
              className="flex flex-wrap items-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-900 p-2 min-h-[52px] cursor-text focus-within:border-[#E28B3D] focus-within:ring-2 focus-within:ring-[#E28B3D]/20"
              onClick={() => document.getElementById("nb-tag")?.focus()}
            >
              {style.map((tag, i) => (
                <span key={tag + i} className="inline-flex items-center gap-0.5 rounded-full border border-zinc-600 bg-zinc-800 py-0.5 pl-3 pr-1 text-sm">
                  {tag}
                  <button
                    type="button"
                    aria-label={`Remover ${tag}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      patch({ style: style.filter((_, k) => k !== i) });
                    }}
                    className="w-6 h-6 rounded-full text-zinc-400 hover:bg-zinc-700 hover:text-zinc-100"
                  >
                    ✕
                  </button>
                </span>
              ))}
              <input
                id="nb-tag"
                value={tagInput}
                onChange={(e) => setTagInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === ",") {
                    e.preventDefault();
                    addTag(tagInput);
                    setTagInput("");
                  } else if (e.key === "Backspace" && !tagInput && style.length) {
                    patch({ style: style.slice(0, -1) });
                  }
                }}
                onBlur={() => {
                  if (tagInput.trim()) addTag(tagInput);
                  setTagInput("");
                }}
                placeholder="Digite um estilo e Enter"
                autoComplete="off"
                className="flex-1 basis-36 bg-transparent outline-none text-base px-1 py-1.5"
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-zinc-400">
              <label className="flex items-center gap-2">
                BPM
                <input type="range" min={60} max={180} value={bpm} onChange={(e) => patch({ bpm: Number(e.target.value) })} className="accent-[#E28B3D] w-28" />
                <span className="w-8 text-zinc-100 font-semibold tabular-nums">{bpm}</span>
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={bpmInStyle} onChange={(e) => patch({ bpmInStyle: e.target.checked })} />
                pôr o BPM no style
              </label>
            </div>
            <p className="text-xs text-zinc-500">
              {style.length} {style.length === 1 ? "tag" : "tags"} · {stylePrompt.length} caracteres
            </p>
          </section>

          <section className="rounded-2xl border border-zinc-800 bg-zinc-950 p-4 flex flex-col gap-3">
            <h2 className="font-semibold">Faísca</h2>
            <p className={`${hand.className} text-xl leading-snug text-orange-100 min-h-[3em]`}>{SPARKS[spark % SPARKS.length]}</p>
            <button type="button" onClick={() => setSpark((n) => n + 1)} className="self-start rounded-lg border border-zinc-700 px-3 py-2 text-sm hover:border-[#E28B3D]">
              Outra ideia
            </button>
          </section>

          <section className="rounded-2xl border border-zinc-800 bg-zinc-950 p-4 flex flex-col gap-3 text-sm">
            <h2 className="font-semibold text-base">Gerar</h2>
            <label className="flex flex-col gap-1">
              {t("gen_language")}
              <select value={language} onChange={(e) => patch({ language: e.target.value })} className="rounded-md border border-zinc-700 bg-zinc-900 px-2 py-2">
                <option value="en">{t("lang_en")}</option>
                <option value="pt-BR">{t("lang_pt_br")}</option>
                <option value="pt-PT">{t("lang_pt_pt")}</option>
                <option value="es">{t("lang_es")}</option>
                <option value="de">{t("lang_de")}</option>
                <option value="ja">{t("lang_ja")}</option>
              </select>
            </label>
            <label className="flex flex-col gap-2">
              <span className="flex items-center gap-2">
                {t("gen_duration", { s: duration })}
                <span className="rounded-full bg-[#F5B900]/15 text-[#F5B900] text-xs font-medium px-2 py-0.5">
                  {t("gen_credits_n", { n: creditsForDuration(duration) * versions })}
                </span>
              </span>
              <input type="range" min={10} max={300} step={5} value={duration} onChange={(e) => setDuration(Number(e.target.value))} />
            </label>
            <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
              {tooShort && (
                <button type="button" onClick={() => setDuration(Math.min(300, recommended))} className="text-amber-400 underline">
                  Letra pede ~{fmt(recommended)}: ajustar
                </button>
              )}
              <button type="button" onClick={() => setDuration(Math.max(10, Math.min(300, Math.round(arrangementSec / 5) * 5)))} className="text-zinc-400 underline hover:text-zinc-100">
                Usar o tamanho do arranjo ({fmt(Math.min(300, arrangementSec))})
              </button>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-zinc-400">{t("gen_versions")}</span>
              <div className="inline-flex rounded-full border border-zinc-700 p-0.5">
                {([1, 2] as const).map((v) => (
                  <button key={v} type="button" onClick={() => setVersions(v)} className={`px-3 py-1 rounded-full ${versions === v ? "bg-[#F5B900] text-black" : "text-zinc-400 hover:text-zinc-100"}`}>
                    {v}
                  </button>
                ))}
              </div>
            </div>
            {credits && !credits.unlimited && creditsNeeded > 0 && (
              <p className={credits.creditBalance < creditsNeeded ? "text-red-400" : "text-zinc-400"}>
                {t("gen_balance", { have: credits.creditBalance, after: Math.max(0, credits.creditBalance - creditsNeeded) })}
                {credits.creditBalance < creditsNeeded && t("gen_not_enough")}
              </p>
            )}
            {credits?.unlimited && <p className="text-zinc-400">{t("gen_unlimited")}</p>}
            <label className="flex items-start gap-2 text-zinc-400">
              <input type="checkbox" checked={rightsConfirmed} onChange={(e) => setRightsConfirmed(e.target.checked)} className="mt-1" />
              {t("gen_rights")}
            </label>
            {error && (
              <div className="flex flex-wrap items-center gap-3">
                <p className="text-red-400">{error}</p>
                {outOfCredits && (
                  <Link href="/billing" className="web-only rounded-full bg-[#F5B900] text-black px-4 py-1.5 font-medium">
                    {t("gen_see_plans")}
                  </Link>
                )}
              </div>
            )}
            {sent && <p className="text-green-400">{sent}</p>}
            <button type="button" onClick={submit} disabled={loading} className="self-start rounded-full bg-[#E28B3D] text-black px-6 py-3 font-semibold hover:brightness-110 disabled:opacity-50">
              {loading ? t("gen_submitting") : t("gen_submit")}
            </button>
            <details className="text-zinc-400">
              <summary className="cursor-pointer">Ver o que vai ser enviado</summary>
              <pre className="mt-2 max-h-60 overflow-auto whitespace-pre-wrap rounded-lg border border-zinc-800 bg-zinc-900 p-3 text-xs text-zinc-300">
                {`Style: ${stylePrompt || "—"}\n\n${lyricsText || "(letra vazia)"}`}
              </pre>
            </details>
          </section>
        </div>
      </div>

      <section id="songs-list">
        <h2 className="text-sm font-medium text-zinc-400 mb-3">{t("create_your_songs")}</h2>
        <WorkspaceList refreshKey={refreshKey} onRemix={loadFromLyrics} />
      </section>
    </div>
  );
}

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <div>
      <b className="block text-2xl font-bold leading-none tabular-nums">{value}</b>
      <span className="text-xs text-zinc-400">{label}</span>
    </div>
  );
}

function SectionBlock({
  index,
  sec,
  label,
  seconds,
  focused,
  onFocus,
  onChange,
  onMove,
  onDelete,
}: {
  index: number;
  sec: Section;
  label: string;
  seconds: number;
  focused: boolean;
  onFocus: () => void;
  onChange: (p: Partial<Section>) => void;
  onMove: (d: number) => void;
  onDelete: () => void;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  // Grow in whole ruled lines, always leaving one blank line to write on.
  useLayoutEffect(() => {
    const ta = ref.current;
    if (!ta) return;
    ta.style.height = "auto";
    ta.style.height = `${Math.max(2, Math.ceil(ta.scrollHeight / 34) + 1) * 34}px`;
  }, [sec.text]);

  const lines = sec.text.split("\n").filter((x) => x.trim());
  const long = lines.some((x) => x.trim().split(/\s+/).length > 8);
  const types = SECTION_TYPES[sec.type] ? Object.keys(SECTION_TYPES) : [sec.type, ...Object.keys(SECTION_TYPES)];
  const voices = VOICES.includes(sec.voice) ? VOICES : [...VOICES, sec.voice];

  return (
    <div data-sec={index} className={`${css.sec} ${focused ? css.focus : ""}`} style={{ "--c": kindOf(sec.type).color } as React.CSSProperties}>
      <div className={css.head}>
        <select aria-label="Tipo de seção" value={sec.type} onChange={(e) => onChange({ type: e.target.value })} className={`${css.ctl} ${css.type}`}>
          {types.map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
        <select aria-label="Voz" value={sec.voice} onChange={(e) => onChange({ voice: e.target.value })} className={css.ctl}>
          {voices.map((v) => (
            <option key={v} value={v}>
              {v || "voz livre"}
            </option>
          ))}
        </select>
        <label className={css.small}>
          <input
            type="number"
            min={4}
            max={64}
            step={4}
            value={sec.bars}
            aria-label="Compassos"
            onChange={(e) => onChange({ bars: Math.max(4, Math.min(64, Math.round(Number(e.target.value) / 4) * 4 || 8)) })}
            className={`${css.ctl} ${css.bars}`}
          />
          compassos
        </label>
        <span className="flex-1" />
        <button type="button" className={css.icon} aria-label="Subir" title="Subir" onClick={() => onMove(-1)}>
          ↑
        </button>
        <button type="button" className={css.icon} aria-label="Descer" title="Descer" onClick={() => onMove(1)}>
          ↓
        </button>
        <button type="button" className={css.icon} aria-label="Apagar" title="Apagar" onClick={onDelete}>
          ✕
        </button>
      </div>
      <textarea
        ref={ref}
        rows={2}
        value={sec.text}
        placeholder="Escreva aqui…"
        spellCheck={false}
        onFocus={onFocus}
        onChange={(e) => onChange({ text: e.target.value })}
        className={css.lines}
      />
      <div className={css.meta}>
        <span>
          {label} · {fmt(seconds)}
        </span>
        <span>
          {lines.length} {lines.length === 1 ? "verso" : "versos"}
          {long && <span className={css.warn}> · verso longo, encurte pro canto</span>}
        </span>
      </div>
    </div>
  );
}

/* Arrangement waveform + a kick/bass groove at the song BPM to write against. */
function Waveform({
  secs,
  labels,
  bpm,
  focus,
  onFocus,
}: {
  secs: Section[];
  labels: string[];
  bpm: number;
  focus: number;
  onFocus: (i: number) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(800);
  const [playing, setPlaying] = useState(false);
  const [pos, setPos] = useState(-1);
  const [now, setNow] = useState<string | null>(null);
  const live = useRef({ secs, bpm });
  const audio = useRef<{ ac: AudioContext; timer: number; step: number; next: number } | null>(null);
  useEffect(() => {
    live.current = { secs, bpm };
  }, [secs, bpm]);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const stop = useCallback(() => {
    if (audio.current) clearInterval(audio.current.timer);
    if (audio.current) audio.current.timer = 0;
    setPlaying(false);
    setPos(-1);
    setNow(null);
  }, []);
  useEffect(() => stop, [stop]);

  function play() {
    if (playing) return stop();
    let ac = audio.current?.ac;
    try {
      ac ??= new AudioContext();
      ac.resume();
    } catch {
      setNow("Seu navegador não liberou o áudio aqui.");
      return;
    }
    const startBar = secs.slice(0, focus).reduce((a, s) => a + s.bars, 0);
    const st = { ac, timer: 0, step: startBar * 16, next: ac.currentTime + 0.05 };
    audio.current = st;
    const kick = (t: number) => {
      const o = ac.createOscillator(), g = ac.createGain();
      o.frequency.setValueAtTime(150, t);
      o.frequency.exponentialRampToValueAtTime(42, t + 0.12);
      g.gain.setValueAtTime(0.9, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.32);
      o.connect(g).connect(ac.destination);
      o.start(t);
      o.stop(t + 0.33);
    };
    const bass = (t: number) => {
      const o = ac.createOscillator(), f = ac.createBiquadFilter(), g = ac.createGain();
      o.type = "sawtooth";
      o.frequency.value = 41.2;
      f.type = "lowpass";
      f.Q.value = 4;
      f.frequency.setValueAtTime(520, t);
      f.frequency.exponentialRampToValueAtTime(160, t + 0.09);
      g.gain.setValueAtTime(0.3, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
      o.connect(f).connect(g).connect(ac.destination);
      o.start(t);
      o.stop(t + 0.11);
    };
    st.timer = window.setInterval(() => {
      const { secs: ss, bpm: b } = live.current;
      const s16 = 60 / b / 4;
      const total = ss.reduce((a, s) => a + s.bars, 0) * 16;
      while (st.next < ac.currentTime + 0.1) {
        if (st.step >= total) st.step = 0;
        const bar = Math.floor(st.step / 16);
        let acc = 0, i = ss.length - 1;
        for (let k = 0; k < ss.length; k++) {
          acc += ss[k].bars;
          if (bar < acc) { i = k; break; }
        }
        const kind = kindOf(ss[i].type), q = st.step % 4;
        if (q === 0 && kind.kick) kick(st.next);
        if (q && kind.bass) bass(st.next);
        if (st.step % 16 === 0) {
          const p = st.step / total, text = `Tocando ${sectionLabels(ss)[i]} · compasso ${bar + 1}`;
          setTimeout(() => {
            if (!audio.current?.timer) return;
            setPos(p);
            setNow(text);
          }, Math.max(0, (st.next - ac.currentTime) * 1000));
        }
        st.step++;
        st.next += s16;
      }
    }, 25);
    setPlaying(true);
  }

  const H = 200, top = 40, base = H - 6, amp = base - top;
  const total = secs.reduce((a, s) => a + s.bars, 0) || 1;
  const bw = W / (total * 4);
  const starts = secs.map((_, i) => secs.slice(0, i).reduce((a, s) => a + s.bars * 4 * bw, 0));
  // stable pseudo-random jitter per bar, so the picture doesn't shimmer on re-render
  const rnd = (i: number, k: number) => {
    const v = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453;
    return v - Math.floor(v);
  };

  return (
    <section className="rounded-2xl border border-zinc-800 bg-black/40 p-4">
      <div ref={box} className="relative h-[200px] cursor-pointer">
        <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Arranjo da música" className="absolute inset-0">
          {secs.map((s, i) => {
            const kind = kindOf(s.type), w = s.bars * 4 * bw, x0 = starts[i];
            const bars = [];
            for (let k = 0; k < s.bars * 4; k++) {
              const ramp = s.type === "Build" ? 0.35 + (0.65 * k) / (s.bars * 4) : 1;
              const h = Math.max(3, amp * kind.energy * ramp * (0.72 + 0.28 * rnd(i, k)) * (k % 4 === 0 ? 1 : 0.82));
              bars.push(<rect key={k} x={x0 + k * bw} y={base - h} width={Math.max(0.6, bw * 0.62)} height={h} rx={Math.min(1.5, bw * 0.3)} />);
            }
            return (
              <g key={s.id} fill={kind.color} opacity={i === focus ? 0.95 : 0.4} onClick={() => onFocus(i)}>
                {bars}
                <rect x={x0} y={0} width={w} height={H} fill="transparent" />
                <line x1={x0} x2={x0} y1={0} y2={H} stroke="#27272a" />
                {w > 54 && (
                  <text x={x0 + 6} y={16} fill={i === focus ? kind.color : "#a1a1aa"} fontSize={13} fontWeight={600}>
                    {labels[i]}
                  </text>
                )}
              </g>
            );
          })}
          {pos >= 0 && (
            <g pointerEvents="none">
              <line x1={pos * W} x2={pos * W} y1={26} y2={H} stroke="#E28B3D" strokeWidth={2} />
              <image href="/branding/jake-logo.svg" x={pos * W - 14} y={0} width={28} height={28} />
            </g>
          )}
        </svg>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={play}
          className={`rounded-full px-5 py-2.5 text-sm font-semibold ${playing ? "bg-zinc-100 text-black" : "bg-[#E28B3D] text-black hover:brightness-110"}`}
        >
          {playing ? "■ Parar" : "▶ Tocar groove"}
        </button>
        <span className="text-sm text-zinc-400">{now ?? `Kick + baixo a ${bpm} BPM, a partir da seção selecionada. Toque numa seção da onda pra ir até ela.`}</span>
      </div>
    </section>
  );
}
