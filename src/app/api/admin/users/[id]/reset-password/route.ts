import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { db } from "@/lib/db";
import { APP_URL, sendPasswordResetEmail } from "@/lib/email";
import { getLocale } from "@/lib/i18n/server";
import { createPasswordResetUrl } from "@/lib/passwordReset";

/** Emails the user a reset link (the admin never sees or sets the password). */
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (session?.user?.role !== "owner" && session?.user?.role !== "admin") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { id } = await params;
  const target = await db.user.findUnique({ where: { id } });
  if (!target) return NextResponse.json({ error: "Not found" }, { status: 404 });

  // never the request's Origin/Host: anyone can forge those and get the
  // emailed link (and its token) pointing at their own site
  const origin = APP_URL;
  const resetUrl = await createPasswordResetUrl(target.id, origin);
  const sent = await sendPasswordResetEmail(target.email, resetUrl, await getLocale());
  if (!sent) return NextResponse.json({ error: "Email could not be sent" }, { status: 502 });

  return NextResponse.json({ ok: true });
}
