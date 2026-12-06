/** Guards the storage disk (1 GB on Render): a full disk made generations fail
 * after the provider had already been paid. Checked before every generation. */

import { statfs, readdir, stat, unlink } from "node:fs/promises";
import path from "node:path";
import { sendStorageAlertEmail } from "@/lib/email";

const STORAGE_DIR = path.join(process.cwd(), "storage");
const VIDEOS_DIR = path.join(STORAGE_DIR, "videos");

/** Room one batch needs: up to 2 MP3s plus covers, with slack. */
const MIN_FREE_BYTES = 60 * 1024 * 1024;
const ALERT_USED_RATIO = 0.8;
const ALERT_EVERY_MS = 24 * 60 * 60 * 1000;
/** Song videos are rendered on demand for a download and kept only briefly. */
export const VIDEO_CACHE_MS = 24 * 60 * 60 * 1000;

let lastAlert = 0;

export async function storageUsage(): Promise<{ total: number; free: number } | null> {
  try {
    const s = await statfs(STORAGE_DIR);
    return { total: s.blocks * s.bsize, free: s.bavail * s.bsize };
  } catch {
    return null; // no storage dir yet (fresh checkout): nothing to guard
  }
}

/** Deletes rendered song videos older than VIDEO_CACHE_MS. */
export async function pruneVideoCache(): Promise<void> {
  let names: string[];
  try {
    names = await readdir(VIDEOS_DIR);
  } catch {
    return;
  }
  const cutoff = Date.now() - VIDEO_CACHE_MS;
  for (const name of names) {
    const file = path.join(VIDEOS_DIR, name);
    try {
      if ((await stat(file)).mtimeMs < cutoff) await unlink(file);
    } catch {}
  }
}

/** True when a new generation can be stored. Clears expired videos first and
 * emails the owner (at most daily) once the disk passes ALERT_USED_RATIO. */
export async function hasRoomForGeneration(): Promise<boolean> {
  await pruneVideoCache();
  const usage = await storageUsage();
  if (!usage) return true;
  const usedRatio = 1 - usage.free / usage.total;
  if (usedRatio >= ALERT_USED_RATIO && Date.now() - lastAlert > ALERT_EVERY_MS) {
    lastAlert = Date.now();
    sendStorageAlertEmail(usedRatio, usage.free).catch((err) => console.error("storage alert email failed", err));
  }
  return usage.free >= MIN_FREE_BYTES;
}
