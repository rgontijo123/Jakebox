import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { db } from "@/lib/db";

/** The signed-in user's songs (generated and uploaded), newest first: what
 * the "reference song" picker offers. Not just the last page of
 * generations, which hid older songs and uploads. */
export async function GET() {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  }
  const songs = await db.song.findMany({
    where: { userId: session.user.id, deletedAt: null },
    orderBy: { createdAt: "desc" },
    take: 200,
    select: { id: true, title: true, provider: true },
  });
  return NextResponse.json({
    songs: songs.map((s) => ({ id: s.id, title: s.title, uploaded: s.provider === "upload" })),
  });
}
