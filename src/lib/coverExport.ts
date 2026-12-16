import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFile, unlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
// eslint-disable-next-line @typescript-eslint/no-require-imports -- no types published for this package
const ffmpegPath: string = require("ffmpeg-static");

const execFileAsync = promisify(execFile);

const DISTRIBUTION_SIZE = 3000;

/** A cover as music distributors want it: a square 3000x3000 RGB JPEG.
 * Stored covers are smaller (360px from MusicAPI, 1024px from the AI), which
 * DistroKid turns down. Non-square ones are cropped to the centre, the same
 * part the library shows. Made on demand so it takes no disk. */
export async function coverForDistribution(cover: Buffer): Promise<Buffer> {
  const id = randomUUID();
  const input = path.join(os.tmpdir(), `jakebox-cover-${id}`);
  const output = path.join(os.tmpdir(), `jakebox-cover-${id}.jpg`);
  try {
    await writeFile(input, cover);
    await execFileAsync(
      ffmpegPath,
      [
        "-v", "error", "-y", "-threads", "1", "-i", input,
        "-vf",
        `crop='min(iw,ih)':'min(iw,ih)',scale=${DISTRIBUTION_SIZE}:${DISTRIBUTION_SIZE}:flags=lanczos,setsar=1,unsharp=5:5:0.5`,
        "-frames:v", "1", "-pix_fmt", "yuvj444p", "-q:v", "2", "-update", "1", output,
      ],
      { timeout: 60_000 },
    );
    return await readFile(output);
  } finally {
    await unlink(input).catch(() => {});
    await unlink(output).catch(() => {});
  }
}
