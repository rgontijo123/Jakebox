import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { APP_URL } from "@/lib/email";
import { userIdFromUnsubscribeToken } from "@/lib/notify";

/** The button on /unsubscribe: turns the song notices off (on=0) or back on. */
export async function POST(req: Request) {
  const form = await req.formData().catch(() => null);
  const token = form?.get("t");
  const userId = typeof token === "string" ? userIdFromUnsubscribeToken(token) : null;
  if (!userId) return NextResponse.json({ error: "Invalid link" }, { status: 400 });

  await db.user.update({ where: { id: userId }, data: { emailNotifications: form?.get("on") === "1" } });
  return NextResponse.redirect(`${APP_URL}/unsubscribe?t=${encodeURIComponent(token as string)}`, 303);
}
