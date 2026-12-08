/** Who gets told what, when something happens on Jakebox: the owner hears
 * about signups, songs and payments; the user hears when their songs are
 * ready (or failed) and gets a receipt when they pay. Every function here is
 * fire-and-forget: it logs and swallows its own errors, so a mail problem
 * never breaks the signup, generation or webhook that triggered it. */

import { createHmac, timingSafeEqual } from "node:crypto";
import { db } from "@/lib/db";
import {
  APP_URL,
  formatMoney,
  sendGenerationFailedEmail,
  sendOwnerNotification,
  sendPurchaseReceiptEmail,
  sendSongReadyEmail,
} from "@/lib/email";
import { translateFailureReason } from "@/lib/i18n/apiErrors";
import { DICTIONARY, interpolate, type DictionaryKey } from "@/lib/i18n/translations";
import { sourceLabel } from "@/lib/signupSource";

type Locale = "en" | "pt";
const asLocale = (l: string | null | undefined): Locale => (l === "pt" ? "pt" : "en");
const isStaff = (role: string) => role === "owner" || role === "admin";
const adminUserUrl = (id: string) => `${APP_URL}/admin/users/${id}`;

// ---- Unsubscribe links ----------------------------------------------------

function sign(userId: string) {
  const s = process.env.AUTH_SECRET;
  if (!s) throw new Error("AUTH_SECRET not set");
  return createHmac("sha256", s).update(`unsubscribe:${userId}`).digest("base64url").slice(0, 32);
}

/** Login-free link that turns the song notices off for one account. */
export function unsubscribeUrl(userId: string) {
  return `${APP_URL}/unsubscribe?t=${userId}.${sign(userId)}`;
}

export function userIdFromUnsubscribeToken(token: string | null | undefined): string | null {
  if (!token) return null;
  const [userId, sig] = token.split(".");
  if (!userId || !sig) return null;
  const a = Buffer.from(sig);
  const b = Buffer.from(sign(userId));
  return a.length === b.length && timingSafeEqual(a, b) ? userId : null;
}

// ---- Signup ---------------------------------------------------------------

export async function notifySignup(userId: string, method: "password" | "google" | "facebook" | string) {
  try {
    const user = await db.user.findUnique({ where: { id: userId } });
    if (!user || isStaff(user.role)) return;
    const total = await db.user.count();
    await sendOwnerNotification({
      subject: `novo cadastro: ${user.email}`,
      intro: "Uma pessoa acabou de criar uma conta no Jakebox. 🎉",
      rows: [
        ["E-mail", user.email],
        ["Nome", user.displayName],
        ["Entrou com", method === "password" ? "e-mail e senha" : method === "google" ? "Google" : method === "facebook" ? "Facebook" : method],
        ["Idioma", user.locale],
        ["Veio de", sourceLabel(user.signupSource)],
        ["Site de origem", user.signupReferrer],
        ["Primeira página", user.signupLanding],
        ["Total de contas", total],
      ],
      link: { label: "Ver no admin", url: adminUserUrl(user.id) },
    });
  } catch (err) {
    console.error("[notify] signup notice failed", err);
  }
}

// ---- Generations ----------------------------------------------------------

/** Called after each version of a submission finishes (either way). Once
 * the whole submission is done, sends one email to the user and one to the
 * owner. Versions run one after another, so only the last one gets here
 * with nothing left pending. */
export async function notifyGenerationSettled(generationId: string) {
  try {
    const g = await db.generation.findUnique({ where: { id: generationId }, select: { batchId: true } });
    if (!g) return;
    const batch = await db.generation.findMany({
      where: { batchId: g.batchId },
      orderBy: { createdAt: "asc" },
      include: { songs: { select: { title: true, provider: true, durationSeconds: true } }, user: true },
    });
    if (!batch.length || batch.some((v) => v.status === "pending" || v.status === "processing")) return;

    const user = batch[0].user;
    const locale = asLocale(user.locale);
    const done = batch.filter((v) => v.status === "completed");
    const failed = batch.filter((v) => v.status === "failed");
    const titles = done.flatMap((v) => v.songs.map((s) => s.title));
    const t = (key: DictionaryKey, vars?: Record<string, string | number>) => interpolate(DICTIONARY[key][locale], vars);
    const reason = failed.length ? translateFailureReason(failed[0].errorMessage, t) : "";
    const resultUrl = `${APP_URL}/generations/${g.batchId}`;

    const jobs: Promise<unknown>[] = [];
    if (user.emailNotifications) {
      const unsub = unsubscribeUrl(user.id);
      jobs.push(
        titles.length
          ? sendSongReadyEmail(user.email, { locale, titles, failed: failed.length, url: resultUrl, unsubscribeUrl: unsub })
          : sendGenerationFailedEmail(user.email, { locale, reason, url: `${APP_URL}/create`, unsubscribeUrl: unsub }),
      );
    }
    if (!isStaff(user.role)) {
      const first = batch[0];
      const persona = (first.jobParams as { personaId?: string | null } | null)?.personaId;
      jobs.push(
        sendOwnerNotification({
          subject: titles.length
            ? `nova música de ${user.displayName || user.email}`
            : `falha na geração de ${user.displayName || user.email}`,
          intro: titles.length
            ? `${user.displayName || user.email} criou ${titles.length === 1 ? "uma música" : `${titles.length} músicas`}. 🎶`
            : "Uma geração falhou e os créditos foram devolvidos.",
          rows: [
            ["Usuário", user.email],
            ["Músicas", titles.join(" · ")],
            ["Estilo", first.stylePrompt],
            ["Idioma", first.language],
            ["Duração pedida", `${first.targetDurationSeconds}s`],
            ["Provedor", done[0]?.songs[0]?.provider ?? first.jobProvider],
            ["Voz clonada", persona ? "sim" : null],
            ["Versões com falha", failed.length || null],
            ["Motivo da falha", failed[0]?.errorMessage],
          ],
          link: { label: "Ver no admin", url: adminUserUrl(user.id) },
        }),
      );
    }
    await Promise.all(jobs);
  } catch (err) {
    console.error("[notify] generation notice failed", generationId, err);
  }
}

// ---- Payments -------------------------------------------------------------

export type PaymentNotice = {
  userId: string;
  item: { pt: string; en: string };
  granted: { pt: string; en: string };
  amountCents: number;
  currency: string;
  renewal?: boolean;
};

export async function notifyPayment(p: PaymentNotice) {
  try {
    const user = await db.user.findUnique({ where: { id: p.userId } });
    if (!user) return;
    const locale = asLocale(user.locale);
    await Promise.all([
      sendPurchaseReceiptEmail(user.email, {
        locale,
        item: p.item[locale],
        granted: p.granted[locale],
        amountCents: p.amountCents,
        currency: p.currency,
        renewal: p.renewal,
      }),
      sendOwnerNotification({
        subject: `${p.renewal ? "renovação" : "pagamento"} de ${formatMoney(p.amountCents, p.currency, "pt")} (${user.email})`,
        intro: p.renewal ? "Um plano foi renovado. 💸" : "Entrou um pagamento! 💸",
        rows: [
          ["Usuário", user.email],
          ["Item", p.item.pt],
          ["Valor", formatMoney(p.amountCents, p.currency, "pt")],
          ["Adicionado", p.granted.pt],
        ],
        link: { label: "Ver no admin", url: adminUserUrl(user.id) },
      }),
    ]);
  } catch (err) {
    console.error("[notify] payment notice failed", p.userId, err);
  }
}

export async function notifySubscriptionCanceled(userId: string, planName: string | null) {
  try {
    const user = await db.user.findUnique({ where: { id: userId } });
    if (!user) return;
    await sendOwnerNotification({
      subject: `assinatura encerrada (${user.email})`,
      intro: "Uma assinatura foi encerrada.",
      rows: [
        ["Usuário", user.email],
        ["Plano", planName],
      ],
      link: { label: "Ver no admin", url: adminUserUrl(user.id) },
    });
  } catch (err) {
    console.error("[notify] cancel notice failed", userId, err);
  }
}

// ---- Music providers out of balance ---------------------------------------

const OUT_OF_CREDITS = /credits? is not enough|not enough credits|insufficient (credits|balance|funds)|balance|quota|payment required|402/i;
const PROVIDER_ALERT_EVERY_MS = 6 * 3600_000;
const lastProviderAlert = new Map<string, number>();

/** When a music provider fails because its account ran out of credits, tell
 * the owner (at most every 6h per provider) -- otherwise the first sign is
 * users' failed songs. Other errors are ignored here. */
export function reportProviderFailure(provider: string, err: unknown) {
  const message = err instanceof Error ? err.message : String(err);
  const status = (err as { status?: number } | null)?.status;
  if (!OUT_OF_CREDITS.test(message) && status !== 402) return;
  const now = Date.now();
  if (now - (lastProviderAlert.get(provider) ?? 0) < PROVIDER_ALERT_EVERY_MS) return;
  lastProviderAlert.set(provider, now);
  void sendOwnerNotification({
    subject: `provedor "${provider}" sem créditos`,
    intro: `O provedor de música <b>${provider}</b> recusou uma geração por falta de saldo. Enquanto não for recarregado, as músicas que dependem dele vão falhar (os créditos dos usuários são devolvidos).`,
    rows: [
      ["Provedor", provider],
      ["Mensagem", message],
    ],
  });
}
