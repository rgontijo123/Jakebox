import { rm, mkdir, writeFile, readFile, rename, unlink } from "node:fs/promises";
import path from "node:path";

/** Local-disk storage for generated audio/video, kept outside `public/` so
 * files are only reachable through the authenticated /api/songs/[id]/audio
 * and /api/songs/[id]/video routes, not directly by URL. Swap for
 * Supabase/S3 storage later without changing callers -- they only deal with
 * an opaque `storageKey`. */

/** Write to a temp name and rename into place, so the real key only ever
 * points at a complete file. A plain writeFile that hits a full disk (or a
 * restart mid-write) leaves a truncated file behind -- which videoReconcile
 * then happily linked to the song, giving a black, unplayable video. */
async function writeAtomic(filePath: string, buffer: Buffer): Promise<void> {
  const tmp = `${filePath}.partial`;
  try {
    await writeFile(tmp, buffer);
    await rename(tmp, filePath);
  } catch (err) {
    await unlink(tmp).catch(() => {});
    throw err;
  }
}

const SONGS_ROOT = path.join(process.cwd(), "storage", "songs");
const VIDEOS_ROOT = path.join(process.cwd(), "storage", "videos");
const THUMBNAILS_ROOT = path.join(process.cwd(), "storage", "thumbnails");

export async function saveSongAudio(storageKey: string, buffer: Buffer): Promise<void> {
  await mkdir(SONGS_ROOT, { recursive: true });
  await writeAtomic(path.join(SONGS_ROOT, storageKey), buffer);
}

export async function readSongAudio(storageKey: string): Promise<Buffer> {
  return readFile(path.join(SONGS_ROOT, storageKey));
}

export function newStorageKey(generationId: string, format: string): string {
  return `${generationId}.${format}`;
}

export async function saveSongVideo(storageKey: string, buffer: Buffer): Promise<void> {
  await mkdir(VIDEOS_ROOT, { recursive: true });
  await writeAtomic(path.join(VIDEOS_ROOT, storageKey), buffer);
}

export async function readSongVideo(storageKey: string): Promise<Buffer> {
  return readFile(path.join(VIDEOS_ROOT, storageKey));
}

export async function deleteSongVideo(storageKey: string): Promise<void> {
  await rm(path.join(VIDEOS_ROOT, storageKey), { force: true });
}

export function newVideoStorageKey(generationId: string): string {
  return `${generationId}.mp4`;
}

export async function saveSongThumbnail(storageKey: string, buffer: Buffer): Promise<void> {
  await mkdir(THUMBNAILS_ROOT, { recursive: true });
  await writeAtomic(path.join(THUMBNAILS_ROOT, storageKey), buffer);
}

export async function readSongThumbnail(storageKey: string): Promise<Buffer> {
  return readFile(path.join(THUMBNAILS_ROOT, storageKey));
}

export function newThumbnailStorageKey(generationId: string): string {
  return `${generationId}.jpg`;
}

// Separate root from saveSongVideo's VIDEOS_ROOT -- these are user-uploaded
// clip compilations (ClipVideoJob), not the auto-generated waveform video
// that lives on Song.videoUrl, and keeping them apart avoids any chance of
// a storageKey collision between the two.
const CLIP_VIDEOS_ROOT = path.join(process.cwd(), "storage", "clip-videos");

export async function saveClipVideo(storageKey: string, buffer: Buffer): Promise<void> {
  await mkdir(CLIP_VIDEOS_ROOT, { recursive: true });
  await writeAtomic(path.join(CLIP_VIDEOS_ROOT, storageKey), buffer);
}

export async function readClipVideo(storageKey: string): Promise<Buffer> {
  return readFile(path.join(CLIP_VIDEOS_ROOT, storageKey));
}

export function newClipVideoStorageKey(jobId: string): string {
  return `${jobId}.mp4`;
}
