/** Server-only wrapper around MusicAPI.ai's Sonic endpoint (api.musicapi.ai)
 * -- a third-party service, NOT an official Suno/Udio API (neither publishes
 * one). Sonic markets itself as "Suno-compatible"; the "running"-state audio
 * URL it hands back mid-generation actually points at sunodownload.ai,
 * suggesting this really does proxy Suno itself rather than an imitation --
 * unconfirmed further than that, and long-term availability is still
 * unproven. Never import this from a client component -- the API key must
 * stay server-side.
 *
 * Response shape confirmed against a live generation (2026-09-12):
 *   POST /api/v1/sonic/create body { custom_mode, mv, title, tags, prompt }
 *   -> { code, message, task_id }. In custom_mode:true, `prompt` holds the
 *   actual lyrics (not a description) and `tags` holds style/genre; `title`
 *   is a required INPUT (unlike the other providers, which only return a
 *   title as output).
 *
 *   Poll GET /api/v1/sonic/task/{task_id}. Before either song is ready this
 *   returns HTTP 202 with { type: "not_ready", error: "..." } -- not an
 *   error, just "keep polling". Once ready: HTTP 200 with
 *   { code, message, data: [song, song] } -- generation always comes back as
 *   a PAIR, and the two songs finish independently (one row can already be
 *   "succeeded" while the other is still "running"). Each song row:
 *   { clip_id, state, title, tags, lyrics, audio_url, duration (a numeric
 *   string, e.g. "17.04"), image_url, video_url, mv, ... }. We use whichever
 *   song reaches "succeeded" first and ignore the other -- Jakebox already
 *   has its own versions/A-B mechanism at a level above this.
 *
 * GUESSED (unconfirmed):
 *   - Instrumental tracks: no instrumental flag surfaced in the create
 *     request even in custom_mode -- routed through custom_mode:false +
 *     `gpt_description_prompt` describing an instrumental track instead.
 *   - Failure state string (guessed "failed"/"error"; only "running" and
 *     "succeeded" confirmed so far).
 *   - "Aligned lyrics" is listed as a Sonic capability but never appeared in
 *     this response -- may be a separate endpoint. Until confirmed, returns
 *     wordTimestamps: []. */

import { MusicGenerationError, type GenerateMusicParams, type GenerateMusicResult } from "@/lib/musicProviderTypes";
import { transcodeToMp3 } from "@/lib/audio";
import { deriveFallbackTitle } from "@/lib/lyrics";
import { fetchWithTimeout } from "@/lib/fetchWithTimeout";

export type { GenerateMusicParams, GenerateMusicResult } from "@/lib/musicProviderTypes";

const MUSICAPI_KEY = process.env.MUSICAPI_KEY;
const BASE_URL = "https://api.musicapi.ai";
const MODEL_VERSION = "sonic-v5-5";

const LANGUAGE_NAMES: Record<string, string> = {
  en: "English",
  "pt-BR": "Brazilian Portuguese (pt-BR)",
  "pt-PT": "European Portuguese (pt-PT)",
  es: "Spanish",
  de: "German",
  ja: "Japanese",
};

export class MusicApiError extends MusicGenerationError {}

// Same vocal/pacing/instrument hints already proven necessary for
// ElevenLabs, Treblo, and Mureka.
const VOCAL_HINT =
  "melodic sung vocals with a clear musical melody, not spoken word, not rap, not monotone narration";
const PACING_HINT =
  "natural, unhurried vocal pacing, not rushed -- a brief pause after every comma, and a clear breathing pause at the end of every line";
const INSTRUMENT_HINT =
  "full instrumental arrangement (drums, bass, and other instruments as fits the genre) playing continuously under the vocals";

function buildTags(params: GenerateMusicParams): string {
  const languageName = LANGUAGE_NAMES[params.language] ?? params.language;
  const needsLanguageHint = !params.instrumental && languageName !== "English";
  const languagePrefix = needsLanguageHint ? `[${languageName} vocals, native accent] ` : "";
  if (params.instrumental) return params.stylePrompt;
  return `${languagePrefix}${params.stylePrompt}. ${VOCAL_HINT}. ${PACING_HINT}. ${INSTRUMENT_HINT}.`;
}

// Sonic is Suno-compatible: Suno reads [Verse], [Chorus] and lines like
// [Verse 2 - Male, Robotic Vocoder] as meta tags -- they shape the song's
// structure and who sings each part, and are not sung -- so they are sent
// (stripping them is why vocal cues in the lyrics had no effect). Only
// {...} lines, this app's non-sung stage-direction cues, are stripped.
// treblo.ts/mureka.ts still strip both: those models aren't Suno-style.
function stripStageDirections(lyricsText: string): string {
  return lyricsText
    .split("\n")
    .filter((line) => !/^\s*\{[^}]*\}\s*$/.test(line))
    .join("\n");
}

type SonicSong = { audio_url?: string; title?: string; state?: string; duration?: string; image_url?: string };
type SonicTask = { data?: SonicSong[]; error?: string; type?: string; message?: string; reason_code?: string };

/** MusicAPI's own explanation of a failure (docs.musicapi.ai/error-handling):
 * `message` plus a `reason_code` such as "copyright" or "moderation". */
function apiFailure(body: SonicTask | null, fallback: string, status: number) {
  return new MusicApiError(body?.message ?? body?.error ?? fallback, status, body?.reason_code);
}

const TERMINAL_FAILURE = /fail|error|reject|cancel/i;

async function pollUntilDone(taskId: string, headers: Record<string, string>): Promise<SonicSong> {
  return (await pollTakes(taskId, headers, 1))[0];
}

/** After the first take is ready, how long to wait for the other one. */
const EXTRA_TAKE_WAIT_MS = 120_000;

/** Polls until `wanted` takes are ready (at least one; the others are given
 * up on after EXTRA_TAKE_WAIT_MS or if they fail). */
async function pollTakes(taskId: string, headers: Record<string, string>, wanted: number): Promise<SonicSong[]> {
  const maxAttempts = 144; // ~12 min at 5s intervals -- MusicAPI has had 5+ min queues
  let firstReadyAt = 0;
  let readySoFar: SonicSong[] = [];
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    let res: Response;
    try {
      res = await fetchWithTimeout(`${BASE_URL}/api/v1/sonic/task/${taskId}`, { headers });
    } catch {
      // a hung connection shouldn't burn the whole attempt budget on one
      // stuck request -- count it as a failed attempt and keep polling
      await new Promise((r) => setTimeout(r, 5000));
      continue;
    }
    // 202 { type: "not_ready" } before either song exists yet -- not an
    // error, just keep polling.
    if (res.status !== 202 && !res.ok) {
      const body = await res.json().catch(() => null);
      throw apiFailure(body, `MusicAPI status check failed (${res.status})`, res.status);
    }
    if (res.ok) {
      const data = (await res.json()) as SonicTask;
      // a refused/failed task answers 200 with type "forbidden"/"failed"/
      // "api_error" and no songs -- without this it was polled for 12 min
      if (data.type && data.type !== "not_ready" && !data.data?.length) {
        throw apiFailure(data, `MusicAPI task failed (${data.type})`, 502);
      }
      const songs = data.data ?? [];
      // Generation comes back as a pair that finish independently.
      const ready = songs.filter((s) => s.state === "succeeded" && s.audio_url);
      const failed = songs.filter((s) => TERMINAL_FAILURE.test(s.state ?? ""));
      if (!ready.length && failed.length && failed.length === songs.length) {
        throw new MusicApiError(`MusicAPI generation failed (state: ${failed[0].state})`, 502);
      }
      if (ready.length) {
        readySoFar = ready;
        firstReadyAt ||= Date.now();
        const settled = ready.length + failed.length >= songs.length;
        if (ready.length >= wanted || settled || Date.now() - firstReadyAt > EXTRA_TAKE_WAIT_MS) {
          return ready.slice(0, Math.max(1, wanted));
        }
      }
    }
    await new Promise((r) => setTimeout(r, 5000));
  }
  if (readySoFar.length) return readySoFar.slice(0, Math.max(1, wanted));
  throw new MusicApiError("MusicAPI generation timed out", 504);
}

/** The audio URL is sometimes reported before its file is on the CDN (seen
 * in production as a 404 right after "done"), so a missing file is retried
 * for a while before the already-paid-for song is given up on. */
async function downloadAudio(url: string): Promise<Buffer> {
  let status = 0;
  for (let attempt = 0; attempt < 8; attempt++) {
    if (attempt) await new Promise((r) => setTimeout(r, 5000 * attempt));
    const res = await fetchWithTimeout(url, {}, 60_000).catch(() => null);
    if (res?.ok) return Buffer.from(await res.arrayBuffer());
    status = res?.status ?? 0;
    if (res && ![403, 404, 408, 425, 429].includes(status) && status < 500) break;
  }
  throw new MusicApiError(`Failed to download generated audio (${status})`, status || 502);
}

/** Waits for a Sonic task and downloads the first finished take. Shared by
 * the normal flow and by resumeMusicApiTask after a server restart. */
async function finishSonicTask(
  taskId: string,
  headers: Record<string, string>,
  fallbackTitle: string,
  takes = 1,
): Promise<GenerateMusicResult> {
  const songs = await pollTakes(taskId, headers, takes);
  const [main, ...extra] = songs;
  const result = await toResult(main, fallbackTitle);
  if (extra.length) {
    // a spare take that won't download is just dropped, never a failure
    const extraTakes = await Promise.all(extra.map((s) => toResult(s, fallbackTitle).catch(() => null)));
    result.extraTakes = extraTakes.filter((r): r is GenerateMusicResult => r !== null);
  }
  return result;
}

async function toResult(song: SonicSong, fallbackTitle: string): Promise<GenerateMusicResult> {
  const audioUrl = song.audio_url;
  if (!audioUrl) throw new MusicApiError("MusicAPI response didn't include an audio URL", 502);

  const downloaded = await downloadAudio(audioUrl);
  const sourceFormat = audioUrl.endsWith(".wav") ? "wav" : audioUrl.endsWith(".ogg") ? "ogg" : "mp3";
  const audio = sourceFormat === "mp3" ? downloaded : await transcodeToMp3(downloaded);

  // No confirmed word-level timestamp support -- see file-level comment.
  return { audio, format: "mp3", title: song.title ?? fallbackTitle, wordTimestamps: [], coverImageUrl: song.image_url ?? null };
}

/** Picks up a task created before a server restart: MusicAPI keeps working
 * on it (and already charged for it), so only the polling has to resume. */
export async function resumeMusicApiTask(taskId: string, fallbackTitle: string): Promise<GenerateMusicResult> {
  if (!MUSICAPI_KEY) throw new Error("MUSICAPI_KEY is not set");
  return finishSonicTask(taskId, { Authorization: `Bearer ${MUSICAPI_KEY}`, "Content-Type": "application/json" }, fallbackTitle);
}

export async function generateMusic(params: GenerateMusicParams): Promise<GenerateMusicResult> {
  if (!MUSICAPI_KEY) {
    throw new Error("MUSICAPI_KEY is not set");
  }

  const headers = {
    Authorization: `Bearer ${MUSICAPI_KEY}`,
    "Content-Type": "application/json",
  };

  const title = deriveFallbackTitle(params.lyricsText, params.stylePrompt);
  const requestBody: Record<string, unknown> = {
    mv: MODEL_VERSION,
    title,
    tags: buildTags(params),
    custom_mode: !params.instrumental,
  };
  if (params.instrumental) {
    requestBody.gpt_description_prompt = params.stylePrompt;
  } else {
    requestBody.prompt = stripStageDirections(params.lyricsText);
  }

  const createRes = await fetchWithTimeout(
    `${BASE_URL}/api/v1/sonic/create`,
    { method: "POST", headers, body: JSON.stringify(requestBody) },
    45_000,
  );

  if (!createRes.ok) {
    const body = await createRes.json().catch(() => null);
    throw new MusicApiError(body?.error ?? `MusicAPI request failed (${createRes.status})`, createRes.status);
  }

  const created = (await createRes.json()) as { task_id?: string };
  const taskId = created.task_id;
  if (!taskId) {
    throw new MusicApiError("MusicAPI response didn't include a task_id", 502);
  }

  await params.onTask?.("musicapi", taskId);
  return finishSonicTask(taskId, headers, title, params.takes ?? 1);
}

/** Raw Sonic generation with our own tags/lyrics, bypassing buildTags()'s
 * "sung vocals, not spoken word" hints -- used for the radio announcer,
 * which is meant to be spoken. Returns the first finished take as MP3. */
export async function generateRawSonic(params: { title: string; tags: string; prompt: string }): Promise<Buffer> {
  if (!MUSICAPI_KEY) throw new Error("MUSICAPI_KEY is not set");
  const headers = { Authorization: `Bearer ${MUSICAPI_KEY}`, "Content-Type": "application/json" };
  const createRes = await fetchWithTimeout(
    `${BASE_URL}/api/v1/sonic/create`,
    {
      method: "POST",
      headers,
      body: JSON.stringify({ mv: MODEL_VERSION, title: params.title, tags: params.tags, custom_mode: true, prompt: params.prompt }),
    },
    45_000,
  );
  if (!createRes.ok) {
    const body = await createRes.json().catch(() => null);
    throw new MusicApiError(body?.error ?? `MusicAPI request failed (${createRes.status})`, createRes.status);
  }
  const taskId = ((await createRes.json()) as { task_id?: string }).task_id;
  if (!taskId) throw new MusicApiError("MusicAPI response didn't include a task_id", 502);
  const song = await pollUntilDone(taskId, headers);
  if (!song.audio_url) throw new MusicApiError("MusicAPI response didn't include an audio URL", 502);
  const downloaded = await downloadAudio(song.audio_url);
  return song.audio_url.endsWith(".mp3") ? downloaded : transcodeToMp3(downloaded);
}

/** Clones a voice from a >10s, single-speaker, publicly-reachable MP3/WAV
 * (per docs.musicapi.ai/create-voice.md) and returns a persona_id reusable
 * across future generations via task_type: "persona_music". UNVERIFIED --
 * no live test yet; the poll response shape below (data as a single object
 * with persona_id, not the song array the rest of this file expects) comes
 * from that doc page's example, not a confirmed live call. */
export async function createVoicePersona(audioUrl: string): Promise<{ personaId: string; name: string | null }> {
  if (!MUSICAPI_KEY) throw new Error("MUSICAPI_KEY is not set");
  const headers = { Authorization: `Bearer ${MUSICAPI_KEY}`, "Content-Type": "application/json" };

  const createRes = await fetchWithTimeout(
    `${BASE_URL}/api/v1/sonic/create-voice`,
    { method: "POST", headers, body: JSON.stringify({ audio_url: audioUrl }) },
    45_000,
  );
  if (!createRes.ok) {
    const body = await createRes.json().catch(() => null);
    throw new MusicApiError(body?.error ?? `MusicAPI create-voice request failed (${createRes.status})`, createRes.status);
  }
  const created = (await createRes.json()) as { task_id?: string };
  const taskId = created.task_id;
  if (!taskId) throw new MusicApiError("MusicAPI create-voice response didn't include a task_id", 502);

  // ~15 min at 5s intervals: cloning waits in the same queue as songs, which
  // has taken 5+ min at busy times -- 3 min made new voices time out.
  const maxAttempts = 180;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    let res: Response;
    try {
      res = await fetchWithTimeout(`${BASE_URL}/api/v1/sonic/task/${taskId}`, { headers });
    } catch {
      await new Promise((r) => setTimeout(r, 5000));
      continue;
    }
    if (res.status !== 202 && !res.ok) {
      const body = await res.json().catch(() => null);
      throw new MusicApiError(body?.error ?? `MusicAPI voice status check failed (${res.status})`, res.status);
    }
    if (res.ok) {
      const data = (await res.json()) as Omit<SonicTask, "data"> & { data?: { persona_id?: string; name?: string } };
      const personaId = data.data?.persona_id;
      if (personaId) return { personaId, name: data.data?.name ?? null };
      // a refused/failed task answers 200 with a type other than "not_ready":
      // stop here instead of polling until the timeout
      if (data.type && data.type !== "not_ready") {
        throw new MusicApiError(data.message ?? data.error ?? `MusicAPI voice creation failed (${data.type})`, 502, data.reason_code);
      }
    }
    await new Promise((r) => setTimeout(r, 5000));
  }
  throw new MusicApiError("MusicAPI voice creation timed out", 504);
}

/** Generates a new song sung by a previously-cloned voice persona
 * (task_type: "persona_music"), reusing the same tags/lyrics building and
 * polling logic as generateMusic(). */
export async function generateWithPersona(
  params: GenerateMusicParams,
  personaId: string,
): Promise<GenerateMusicResult> {
  if (!MUSICAPI_KEY) throw new Error("MUSICAPI_KEY is not set");
  const headers = { Authorization: `Bearer ${MUSICAPI_KEY}`, "Content-Type": "application/json" };

  const title = deriveFallbackTitle(params.lyricsText, params.stylePrompt);
  const requestBody: Record<string, unknown> = {
    task_type: "persona_music",
    persona_id: personaId,
    mv: MODEL_VERSION,
    title,
    tags: buildTags(params),
    custom_mode: !params.instrumental,
  };
  if (params.instrumental) {
    requestBody.gpt_description_prompt = params.stylePrompt;
  } else {
    requestBody.prompt = stripStageDirections(params.lyricsText);
  }

  const createRes = await fetchWithTimeout(
    `${BASE_URL}/api/v1/sonic/create`,
    { method: "POST", headers, body: JSON.stringify(requestBody) },
    45_000,
  );
  if (!createRes.ok) {
    const body = await createRes.json().catch(() => null);
    throw apiFailure(body, `MusicAPI persona request failed (${createRes.status})`, createRes.status);
  }
  const created = (await createRes.json()) as { task_id?: string };
  const taskId = created.task_id;
  if (!taskId) throw new MusicApiError("MusicAPI persona response didn't include a task_id", 502);

  await params.onTask?.("musicapi", taskId);
  return finishSonicTask(taskId, headers, title);
}

/** Generates a new song using an existing (publicly-reachable) track as a
 * style/melody reference via task_type: "cover_music" -- the closest thing
 * this API offers to "inspired by this song" for a brand-new generation.
 * `audioWeight` near 0 gives the model more creative freedom to diverge
 * from the reference; near 1 stays close to it (docs.musicapi.ai). Default
 * kept low since the intent here is inspiration, not a literal cover. */
export async function generateWithReference(
  params: GenerateMusicParams,
  referenceAudioUrl: string,
  audioWeight = 0.3,
): Promise<GenerateMusicResult> {
  if (!MUSICAPI_KEY) throw new Error("MUSICAPI_KEY is not set");
  const headers = { Authorization: `Bearer ${MUSICAPI_KEY}`, "Content-Type": "application/json" };

  const title = deriveFallbackTitle(params.lyricsText, params.stylePrompt);
  const requestBody: Record<string, unknown> = {
    url: referenceAudioUrl,
    mv: MODEL_VERSION,
    title,
    tags: buildTags(params),
    custom_mode: !params.instrumental,
    audio_weight: Math.min(1, Math.max(0, audioWeight)),
  };
  if (params.instrumental) {
    requestBody.gpt_description_prompt = params.stylePrompt;
  } else {
    requestBody.prompt = stripStageDirections(params.lyricsText);
  }

  // upload-cover checks the uploaded audio before answering: the docs ask for
  // a client timeout of at least 240s (45s here made every attempt fail)
  const createRes = await fetchWithTimeout(
    `${BASE_URL}/api/v1/sonic/upload-cover`,
    { method: "POST", headers, body: JSON.stringify(requestBody) },
    300_000,
  );
  if (!createRes.ok) {
    const body = await createRes.json().catch(() => null);
    throw apiFailure(body, `MusicAPI upload-cover request failed (${createRes.status})`, createRes.status);
  }
  const created = (await createRes.json()) as {
    task_id?: string;
    steps?: { upload?: { success?: boolean; error?: string; reason_code?: string } };
  };
  // e.g. "This audio matches an existing recording in our catalog."
  const upload = created.steps?.upload;
  if (upload && upload.success === false) {
    const copyright = upload.reason_code === "copyright" || /copyright|existing recording/i.test(upload.error ?? "");
    throw new MusicApiError(upload.error ?? "Reference upload failed", 400, copyright ? "copyright" : upload.reason_code);
  }
  const taskId = created.task_id;
  if (!taskId) throw new MusicApiError("MusicAPI upload-cover response didn't include a task_id", 502);

  await params.onTask?.("musicapi", taskId);
  return finishSonicTask(taskId, headers, title);
}
