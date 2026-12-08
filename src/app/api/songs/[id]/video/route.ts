import { NextResponse } from "next/server";
import { access } from "node:fs/promises";
import path from "node:path";
import { auth } from "@/auth";
import { db } from "@/lib/db";
import { readSongAudio, readSongVideo, saveSongVideo, newVideoStorageKey, saveSongThumbnail, newThumbnailStorageKey } from "@/lib/storage";
import { generateSongVideo } from "@/lib/video";
import { pruneVideoCache } from "@/lib/diskSpace";
import type { WordTimestamp } from "@/lib/lyrics";
import { rangeResponse } from "@/lib/rangeResponse";

// Song videos are not made at generation time any more: the client POSTs
// here to render one (kept on disk for a day, see VIDEO_CACHE_MS), then GETs
// it with ?download=1 as a plain link, which works in the Android app too.

async function loadOwnedSong(id: string, userId: string, role: string | undefined) {
  const song = await db.song.findUnique({ where: { id }, include: { generation: true, user: true } });
  const isStaff = role === "owner" || role === "admin";
  if (!song || (song.userId !== userId && !isStaff) || song.deletedAt) return null;
  return song;
}

async function videoFileExists(key: string | null): Promise<boolean> {
  if (!key) return false;
  try {
    await access(path.join(process.cwd(), "storage", "videos", key));
    return true;
  } catch {
    return false;
  }
}

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  }

  const { id } = await params;
  const song = await loadOwnedSong(id, session.user.id, session.user.role);
  if (!song || !(await videoFileExists(song.videoUrl))) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const buffer = await readSongVideo(song.videoUrl!);
  const download = new URL(req.url).searchParams.get("download") === "1";

  return rangeResponse(req, buffer, "video/mp4", {
    ...(download
      ? { "Content-Disposition": `attachment; filename="${song.title.replace(/[^a-z0-9]/gi, "_")}.mp4"` }
      : {}),
  });
}

// Renders run in the background: an encode can take longer than a proxy
// (Cloudflare: 100s) keeps a request open. The client keeps POSTing --
// 202 while it's rendering, 200 once the file is there -- then GETs it.
// Songs being rendered on this instance (repeated clicks, seen in
// production: 9 in 30s, used to start one encode each):
const rendering = new Set<string>();
// Songs whose last render failed, so the next poll reports it (once).
const failed = new Set<string>();

type OwnedSong = NonNullable<Awaited<ReturnType<typeof loadOwnedSong>>>;

async function renderVideo(song: OwnedSong) {
  try {
    await pruneVideoCache();
    const audio = await readSongAudio(song.audioUrl);
    const { video, thumbnail } = await generateSongVideo({
      audio,
      title: song.title,
      styleSummary: song.generation.stylePrompt,
      authorName: song.user.displayName ?? song.user.email,
      language: song.generation.language,
      lyricsText: song.generation.lyricsText,
      wordTimestamps: (song.wordTimestamps as unknown as WordTimestamp[] | null) ?? undefined,
    });
    const videoKey = newVideoStorageKey(song.generationId);
    await saveSongVideo(videoKey, video);
    // keep an existing cover; the video frame only fills in when there's none
    let thumbnailUrl = song.thumbnailUrl;
    if (!thumbnailUrl) {
      thumbnailUrl = newThumbnailStorageKey(song.generationId);
      await saveSongThumbnail(thumbnailUrl, thumbnail);
    }
    await db.song.update({ where: { id: song.id }, data: { videoUrl: videoKey, thumbnailUrl } });
  } catch (err) {
    console.error("On-demand video generation failed", song.id, err);
    failed.add(song.id);
  } finally {
    rendering.delete(song.id);
  }
}

/** Makes sure the song's video is on disk: 200 when it is, 202 while it's
 * being rendered (starting the render if needed), 500 if it failed. */
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  }

  const { id } = await params;
  const song = await loadOwnedSong(id, session.user.id, session.user.role);
  if (!song) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  if (await videoFileExists(song.videoUrl)) {
    return NextResponse.json({ ok: true });
  }
  if (failed.delete(song.id)) {
    return NextResponse.json({ error: "Video generation failed" }, { status: 500 });
  }
  if (!rendering.has(song.id)) {
    rendering.add(song.id);
    void renderVideo(song);
  }
  return NextResponse.json({ rendering: true }, { status: 202 });
}
