import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { db } from "@/lib/db";
import { readSongThumbnail } from "@/lib/storage";
import { coverForDistribution } from "@/lib/coverExport";

/** The song's cover. `?download=1` sends it as a file at the size music
 * distributors (DistroKid, etc.) ask for instead of the stored one. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  }

  const { id } = await params;
  const song = await db.song.findUnique({ where: { id } });
  const isOwnerRole = session.user.role === "owner" || session.user.role === "admin";
  if (!song || (song.userId !== session.user.id && !isOwnerRole) || song.deletedAt || !song.thumbnailUrl) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const buffer = await readSongThumbnail(song.thumbnailUrl);

  if (new URL(req.url).searchParams.get("download") === "1") {
    const cover = await coverForDistribution(buffer);
    return new NextResponse(new Uint8Array(cover), {
      headers: {
        "Content-Type": "image/jpeg",
        "Content-Length": String(cover.byteLength),
        "Content-Disposition": `attachment; filename="${song.title.replace(/[^a-z0-9]/gi, "_")}_cover_3000x3000.jpg"`,
        "Cache-Control": "private, no-store", // the cover can be regenerated
      },
    });
  }

  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "image/jpeg",
      "Content-Length": String(buffer.byteLength),
      "Cache-Control": "private, max-age=31536000, immutable",
    },
  });
}
