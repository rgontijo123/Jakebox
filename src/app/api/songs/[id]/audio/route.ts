import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { db } from "@/lib/db";
import { readSongAudio, readSongThumbnail } from "@/lib/storage";
import { mp3WithCover } from "@/lib/audio";
import { rangeResponse } from "@/lib/rangeResponse";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  }

  const { id } = await params;
  const song = await db.song.findUnique({ where: { id }, include: { user: { select: { displayName: true } } } });
  const isOwnerRole = session.user.role === "owner" || session.user.role === "admin";
  if (!song || (song.userId !== session.user.id && !isOwnerRole) || song.deletedAt) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  let buffer = await readSongAudio(song.audioUrl);
  const download = new URL(req.url).searchParams.get("download") === "1";
  if (download && song.format === "mp3" && song.thumbnailUrl) {
    const cover = await readSongThumbnail(song.thumbnailUrl).catch(() => null);
    if (cover) buffer = await mp3WithCover(buffer, cover, { title: song.title, artist: song.user.displayName ?? "Jakebox" });
  }

  const contentType =
    song.format === "wav" ? "audio/wav" : song.format === "ogg" ? "audio/ogg" : "audio/mpeg";

  return rangeResponse(req, buffer, contentType, {
    ...(download
      ? { "Content-Disposition": `attachment; filename="${song.title.replace(/[^a-z0-9]/gi, "_")}.${song.format}"` }
      : {}),
  });
}
