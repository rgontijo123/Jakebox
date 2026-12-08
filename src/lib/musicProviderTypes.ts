/** Shared types/errors for music generation providers (ElevenLabs, Treblo, ...).
 * Kept dependency-free so both provider modules and the provider switch can
 * import it without a circular import. */

export type GenerateMusicParams = {
  stylePrompt: string;
  lyricsText: string; // raw text, Suno-style, may contain [Verse]/[Chorus]/etc tags inline
  instrumental: boolean;
  targetDurationSeconds: number;
  language: string; // e.g. "pt-BR", "en"
  /** Called as soon as a provider accepts the job, so it can be resumed
   * after a server restart (see src/lib/generationRecovery.ts). */
  onTask?: (provider: string, taskId: string) => Promise<void> | void;
  /** How many finished songs the caller can use (versions). A provider whose
   * one call yields several takes (MusicAPI: 2) returns the rest in
   * extraTakes instead of being called again -- half the cost. */
  takes?: number;
};

export type WordTimestamp = { word: string; startMs: number; endMs: number };

export type GenerateMusicResult = {
  audio: Buffer;
  format: "mp3" | "wav" | "ogg";
  title: string | null;
  wordTimestamps: WordTimestamp[];
  // Cover art the provider made for this song, if it returns one (MusicAPI
  // Sonic does: a small JPEG matching the song). Used when our own AI cover
  // isn't available.
  coverImageUrl?: string | null;
  // Which backend actually produced this (set by musicProvider.ts, not by
  // the individual provider modules themselves) -- recorded on the Song row
  // so generations can be compared across providers later.
  provider?: string;
  // Other finished takes from the same provider call (see params.takes).
  extraTakes?: GenerateMusicResult[];
};

export class MusicGenerationError extends Error {
  constructor(
    message: string,
    public status: number,
    public code?: string,
  ) {
    super(message);
    this.name = "MusicGenerationError";
  }
}
