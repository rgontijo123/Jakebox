import Link from "next/link";
import { getT } from "@/lib/i18n/server";
import { db } from "@/lib/db";
import { userIdFromUnsubscribeToken } from "@/lib/notify";

export const metadata = { title: "E-mails · Jakebox", robots: { index: false } };

/** Opened from the link at the bottom of the "your song is ready" emails.
 * Turning the notices off takes a click on a button (a POST), not just
 * opening the link: mail scanners open links on their own. */
export default async function UnsubscribePage({ searchParams }: { searchParams: Promise<{ t?: string }> }) {
  const { t } = await getT();
  const { t: token } = await searchParams;
  const userId = userIdFromUnsubscribeToken(token);
  const user = userId
    ? await db.user.findUnique({ where: { id: userId }, select: { email: true, emailNotifications: true } })
    : null;

  return (
    <main className="flex flex-1 flex-col items-center px-6 py-16">
      <div className="w-full max-w-md flex flex-col gap-6 text-center">
        <h1 className="text-2xl font-semibold">{t("unsub_title")}</h1>
        {!user ? (
          <p className="text-sm text-zinc-400">{t("unsub_invalid")}</p>
        ) : (
          <>
            <p className="text-sm text-zinc-400 leading-relaxed">
              {user.emailNotifications ? t("unsub_on", { email: user.email }) : t("unsub_off", { email: user.email })}
            </p>
            <form method="post" action="/api/unsubscribe">
              <input type="hidden" name="t" value={token} />
              <input type="hidden" name="on" value={user.emailNotifications ? "0" : "1"} />
              <button
                type="submit"
                className={
                  user.emailNotifications
                    ? "rounded-full border border-zinc-600 px-6 py-2.5 text-sm hover:bg-zinc-800"
                    : "rounded-full bg-[#F5B900] px-6 py-2.5 text-sm font-semibold text-black hover:brightness-110"
                }
              >
                {user.emailNotifications ? t("unsub_turn_off") : t("unsub_turn_on")}
              </button>
            </form>
            <p className="text-xs text-zinc-500">{t("unsub_note")}</p>
          </>
        )}
        <Link href="/" className="text-sm text-[#F5B900] underline">
          Jakebox
        </Link>
      </div>
    </main>
  );
}
