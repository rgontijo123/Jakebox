import { Resend } from "resend";

const resend = process.env.RESEND_API_KEY ? new Resend(process.env.RESEND_API_KEY) : null;
// resend.dev's sandbox sender works with zero setup but only delivers to
// the Resend account's own verified address -- fine for initial testing,
// swap EMAIL_FROM to a verified domain address once this goes to real users.
const FROM = process.env.EMAIL_FROM ?? "Jakebox <onboarding@resend.dev>";

export const APP_URL = process.env.APP_URL ?? "https://jakeboxmusic.com";

type EmailLocale = "en" | "pt";

// Where the /contact form lands -- override with CONTACT_EMAIL on Render.
const CONTACT_TO = process.env.CONTACT_EMAIL ?? "contact@jakeboxmusic.com";

/** Shared look for account emails: dark header, one paragraph block, an
 * optional gold button, small footer. Inline styles only (email clients). */
function layout(bodyHtml: string, button?: { label: string; url: string }, footerHtml = "") {
  const cta = button
    ? `<p style="margin:28px 0"><a href="${button.url}" style="background:#F5B900;color:#000;text-decoration:none;font-weight:600;padding:12px 24px;border-radius:999px;display:inline-block">${button.label}</a></p>`
    : "";
  return `<!doctype html><html><head><meta charset="utf-8"></head>
<body style="margin:0;background:#f4f4f5;font-family:Arial,Helvetica,sans-serif;color:#18181b">
  <div style="max-width:520px;margin:0 auto;padding:24px">
    <div style="background:#09090b;color:#fff;padding:18px 24px;border-radius:12px 12px 0 0;font-size:20px;font-weight:700">Jakebox</div>
    <div style="background:#fff;padding:24px;border-radius:0 0 12px 12px;font-size:15px;line-height:1.6">
      ${bodyHtml}${cta}
    </div>
    <p style="font-size:12px;color:#71717a;text-align:center;margin-top:16px">
      Jakebox · <a href="${APP_URL}" style="color:#71717a">jakeboxmusic.com</a> · contact@jakeboxmusic.com
    </p>${footerHtml ? `\n    <p style="font-size:12px;color:#71717a;text-align:center;margin-top:4px">${footerHtml}</p>` : ""}
  </div>
</body></html>`;
}

async function send(to: string, subject: string, html: string, what: string) {
  if (!resend) {
    console.warn(`RESEND_API_KEY not set -- skipping "${what}" email to ${to}`);
    return false;
  }
  // replies ("just answer this email") reach the contact inbox
  const { error } = await resend.emails.send({ from: FROM, to, replyTo: CONTACT_TO, subject, html });
  if (error) {
    console.error(`"${what}" email failed`, error);
    return false;
  }
  return true;
}

export async function sendPasswordResetEmail(to: string, resetUrl: string, locale: EmailLocale = "en") {
  if (!resend) console.warn(`reset link for ${to}: ${resetUrl}`);
  const pt = locale === "pt";
  return send(
    to,
    pt ? "Redefina sua senha do Jakebox" : "Reset your Jakebox password",
    layout(
      pt
        ? `<p>Recebemos um pedido para redefinir a senha da sua conta no Jakebox.</p>
           <p>O link vale por 1 hora. Se não foi você, pode ignorar este e-mail: sua senha continua a mesma.</p>`
        : `<p>Someone requested a password reset for this Jakebox account.</p>
           <p>The link expires in 1 hour. If you didn't request this, you can safely ignore this email -- your password hasn't changed.</p>`,
      { label: pt ? "Escolher nova senha" : "Choose a new password", url: resetUrl },
    ),
    "password reset",
  );
}

export async function sendPasswordChangedEmail(to: string, locale: EmailLocale = "en") {
  const pt = locale === "pt";
  return send(
    to,
    pt ? "Sua senha do Jakebox foi alterada" : "Your Jakebox password was changed",
    layout(
      pt
        ? `<p>A senha da sua conta no Jakebox acabou de ser alterada.</p>
           <p>Se foi você, está tudo certo. Se não foi, responda este e-mail ou escreva para contact@jakeboxmusic.com imediatamente.</p>`
        : `<p>The password for your Jakebox account was just changed.</p>
           <p>If this was you, you're all set. If not, reply to this email or write to contact@jakeboxmusic.com right away.</p>`,
      { label: pt ? "Entrar no Jakebox" : "Log in to Jakebox", url: `${APP_URL}/login` },
    ),
    "password changed",
  );
}

export async function sendWelcomeEmail(to: string, freeSongs: number, locale: EmailLocale = "en") {
  const pt = locale === "pt";
  return send(
    to,
    pt ? "Bem-vindo ao Jakebox! Suas músicas grátis estão esperando" : "Welcome to Jakebox! Your free songs are waiting",
    layout(
      pt
        ? `<p>Sua conta no Jakebox está pronta. 🎶</p>
           <p>Você ganhou <b>${freeSongs} músicas grátis</b> para experimentar: escolha um gênero, escreva a letra e o Jakebox cria uma música original em poucos minutos. Quando quiser, gere também o vídeo vertical para postar nas redes.</p>
           <p>Quando quiser continuar criando, é só escolher um plano mensal ou um pacote de créditos.</p>`
        : `<p>Your Jakebox account is ready. 🎶</p>
           <p>You've got <b>${freeSongs} free songs</b> to try it out: pick a genre, write your lyrics and Jakebox turns it into an original song in minutes. Whenever you like, make a vertical video of it to post on social media.</p>
           <p>When you want to keep creating, pick a monthly plan or a credit pack.</p>`,
      { label: pt ? "Criar minha primeira música" : "Create my first song", url: `${APP_URL}/create` },
    ),
    "welcome",
  );
}


export type ContactMessage = {
  name: string;
  email: string;
  phone: string;
  city?: string;
  country?: string;
  message: string;
};

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

/** Returns false when email isn't configured, so the caller can tell the
 * visitor to use the address directly instead of silently dropping it. */
export async function sendContactEmail(msg: ContactMessage): Promise<boolean> {
  if (!resend) {
    console.warn("RESEND_API_KEY not set -- contact message not sent", msg);
    return false;
  }
  const rows: [string, string | undefined][] = [
    ["Nome", msg.name],
    ["E-mail", msg.email],
    ["Telefone", msg.phone],
    ["Cidade", msg.city],
    ["País", msg.country],
  ];
  const { error } = await resend.emails.send({
    from: FROM,
    to: CONTACT_TO,
    // answering the email goes straight to the visitor
    replyTo: msg.email,
    subject: `Contato pelo site: ${msg.name}`,
    html: layout(`
      <p><b>Nova mensagem pelo formulário de contato.</b> Responder este e-mail responde direto para a pessoa.</p>
      ${detailsTable(rows)}
      <p style="white-space:pre-wrap;background:#f4f4f5;padding:12px;border-radius:8px">${escapeHtml(msg.message)}</p>
    `),
  });
  if (error) {
    console.error("Contact email failed", error);
    return false;
  }
  return true;
}

/** Label/value rows, empty values skipped; values are escaped here. */
function detailsTable(rows: [string, string | number | null | undefined][]) {
  return `<table cellpadding="4" style="border-collapse:collapse;font-size:14px">${rows
    .filter(([, v]) => v !== null && v !== undefined && v !== "")
    .map(([k, v]) => `<tr><td style="color:#71717a;padding-right:12px;vertical-align:top">${k}</td><td>${escapeHtml(String(v))}</td></tr>`)
    .join("")}</table>`;
}

// ---- Notices to the owner -------------------------------------------------

// Where owner notices go: OWNER_NOTIFY_EMAIL, else the contact inbox.
// OWNER_NOTIFY=off silences them (storage alerts are separate and stay on).
const OWNER_NOTIFY_TO = process.env.OWNER_NOTIFY_EMAIL || CONTACT_TO;
const ownerNotifyEnabled = () => process.env.OWNER_NOTIFY !== "off";

export type OwnerNotice = {
  subject: string;
  intro: string;
  rows: [string, string | number | null | undefined][];
  link?: { label: string; url: string };
};

/** "Someone signed up / made a song / paid": a short note to the owner's
 * inbox. Never throws -- callers fire and forget. */
export async function sendOwnerNotification(n: OwnerNotice): Promise<boolean> {
  if (!ownerNotifyEnabled()) return false;
  try {
    return await send(
      OWNER_NOTIFY_TO,
      `Jakebox: ${n.subject}`,
      layout(`<p>${n.intro}</p>${detailsTable(n.rows)}`, n.link),
      `owner notice (${n.subject})`,
    );
  } catch (err) {
    console.error("owner notice failed", err);
    return false;
  }
}

// ---- Notices to the user --------------------------------------------------

function unsubscribeFooter(url: string | undefined, pt: boolean) {
  if (!url) return "";
  return pt
    ? `Não quer mais receber avisos das suas músicas? <a href="${url}" style="color:#71717a">Desativar estes e-mails</a>`
    : `Don't want notices about your songs? <a href="${url}" style="color:#71717a">Turn these emails off</a>`;
}

export type SongReadyOpts = {
  locale: EmailLocale;
  titles: string[];
  failed: number;
  url: string;
  unsubscribeUrl?: string;
};

/** One email per submission (all its versions), once they all finished. */
export async function sendSongReadyEmail(to: string, o: SongReadyOpts) {
  const pt = o.locale === "pt";
  const list = o.titles.map((t) => `<li>${escapeHtml(t)}</li>`).join("");
  const many = o.titles.length > 1;
  const failedNote =
    o.failed > 0
      ? pt
        ? `<p>${o.failed === 1 ? "Uma versão não pôde ser gerada" : `${o.failed} versões não puderam ser geradas`} e os créditos dela${o.failed === 1 ? "" : "s"} já foram devolvidos.</p>`
        : `<p>${o.failed === 1 ? "One version couldn't be made" : `${o.failed} versions couldn't be made`}; the credits for ${o.failed === 1 ? "it" : "them"} are already back in your account.</p>`
      : "";
  return send(
    to,
    pt ? (many ? "Suas músicas estão prontas! 🎶" : "Sua música está pronta! 🎶") : many ? "Your songs are ready! 🎶" : "Your song is ready! 🎶",
    layout(
      (pt
        ? `<p>${many ? "Suas músicas ficaram prontas" : "Sua música ficou pronta"} no Jakebox:</p>`
        : `<p>${many ? "Your songs are ready" : "Your song is ready"} on Jakebox:</p>`) +
        `<ul style="padding-left:20px">${list}</ul>${failedNote}` +
        (pt
          ? "<p>Ouça, baixe o MP3 ou gere o vídeo vertical para postar nas redes.</p>"
          : "<p>Listen, download the MP3 or make the vertical video to post on social media.</p>"),
      { label: pt ? "Ouvir agora" : "Listen now", url: o.url },
      unsubscribeFooter(o.unsubscribeUrl, pt),
    ),
    "song ready",
  );
}

export type GenerationFailedOpts = {
  locale: EmailLocale;
  reason: string;
  url: string;
  unsubscribeUrl?: string;
};

export async function sendGenerationFailedEmail(to: string, o: GenerationFailedOpts) {
  const pt = o.locale === "pt";
  return send(
    to,
    pt ? "Não conseguimos gerar sua música" : "We couldn't make your song",
    layout(
      pt
        ? `<p>Infelizmente a sua música não pôde ser gerada desta vez.</p>
           <p><b>Motivo:</b> ${escapeHtml(o.reason)}</p>
           <p>Nada foi cobrado: os créditos voltaram para a sua conta. Você pode tentar de novo quando quiser.</p>`
        : `<p>Unfortunately your song couldn't be made this time.</p>
           <p><b>Reason:</b> ${escapeHtml(o.reason)}</p>
           <p>You weren't charged: the credits are back in your account. You can try again whenever you like.</p>`,
      { label: pt ? "Tentar de novo" : "Try again", url: o.url },
      unsubscribeFooter(o.unsubscribeUrl, pt),
    ),
    "generation failed",
  );
}

export type ReceiptOpts = {
  locale: EmailLocale;
  /** e.g. "Pacote Standard" / "Plano Criador" */
  item: string;
  amountCents: number;
  currency: string;
  /** what it added, e.g. "1600 créditos" / "30 músicas por mês" */
  granted: string;
  renewal?: boolean;
};

export function formatMoney(cents: number, currency: string, locale: EmailLocale) {
  try {
    return new Intl.NumberFormat(locale === "pt" ? "pt-BR" : "en-US", { style: "currency", currency: currency.toUpperCase() }).format(cents / 100);
  } catch {
    return `${(cents / 100).toFixed(2)} ${currency.toUpperCase()}`;
  }
}

/** Purchase confirmation. Always sent (it's a receipt, not a notice). */
export async function sendPurchaseReceiptEmail(to: string, o: ReceiptOpts) {
  const pt = o.locale === "pt";
  const amount = formatMoney(o.amountCents, o.currency, o.locale);
  return send(
    to,
    pt
      ? o.renewal ? "Seu plano do Jakebox foi renovado" : "Pagamento confirmado no Jakebox"
      : o.renewal ? "Your Jakebox plan was renewed" : "Payment confirmed on Jakebox",
    layout(
      (pt
        ? `<p>${o.renewal ? "Seu plano foi renovado." : "Recebemos o seu pagamento, obrigado!"} 🎶</p>`
        : `<p>${o.renewal ? "Your plan was renewed." : "We received your payment, thank you!"} 🎶</p>`) +
        detailsTable([
          [pt ? "Item" : "Item", o.item],
          [pt ? "Valor" : "Amount", amount],
          [pt ? "Adicionado" : "Added", o.granted],
        ]) +
        (pt
          ? "<p>O recibo oficial do pagamento é enviado pelo Stripe. Qualquer dúvida, é só responder este e-mail.</p>"
          : "<p>The official payment receipt is sent by Stripe. Any questions, just reply to this email.</p>"),
      { label: pt ? "Criar uma música" : "Create a song", url: `${APP_URL}/create` },
    ),
    "purchase receipt",
  );
}

export type FeedbackRequestOpts = { locale: EmailLocale | null; name: string | null; songs: number; formUrl: string };

/** "What do you think of Jakebox?" -- built separately from sending so the
 * admin page can preview exactly what a given person will get. locale null
 * = account older than the locale field: both languages. */
export function feedbackRequestEmail(opts: FeedbackRequestOpts) {
  const first = opts.name?.trim().split(/\s+/)[0];
  const pt = () => {
    const hi = first ? `Oi, ${escapeHtml(first)}!` : "Oi!";
    const used =
      opts.songs > 0
        ? `Vimos que você já criou ${opts.songs === 1 ? "sua primeira música" : `${opts.songs} músicas`} no Jakebox. 🎶`
        : "Vimos que você criou sua conta no Jakebox, mas ainda não gerou nenhuma música.";
    return `<p>${hi}</p>
      <p>Aqui é a equipe do Jakebox. ${used}</p>
      <p>O Jakebox é novo e a gente quer muito saber como foi para você:</p>
      <ul style="padding-left:20px;margin:0 0 12px">
        <li>Como você ficou sabendo do Jakebox?</li>
        <li>Você conseguiu criar a sua música?</li>
        <li>Foi fácil de usar?</li>
        <li>O que você mais gostou?</li>
        <li>Do que você não gostou ou o que podemos melhorar?</li>
      </ul>
      <p>Leva menos de 1 minuto. Se preferir, é só <b>responder este e-mail</b>: a gente lê todas as respostas.</p>`;
  };
  const en = () => {
    const hi = first ? `Hi ${escapeHtml(first)}!` : "Hi!";
    const used =
      opts.songs > 0
        ? `We saw you've already created ${opts.songs === 1 ? "your first song" : `${opts.songs} songs`} on Jakebox. 🎶`
        : "We saw you signed up for Jakebox but haven't made a song yet.";
    return `<p>${hi}</p>
      <p>This is the Jakebox team. ${used}</p>
      <p>Jakebox is brand new and we'd really love to know how it went for you:</p>
      <ul style="padding-left:20px;margin:0 0 12px">
        <li>How did you hear about Jakebox?</li>
        <li>Were you able to create your song?</li>
        <li>Was it easy to use?</li>
        <li>What did you like most?</li>
        <li>What didn't you like, or what should we improve?</li>
      </ul>
      <p>It takes less than a minute. Or just <b>reply to this email</b>: we read every answer.</p>`;
  };
  const both = opts.locale === null;
  const usePt = opts.locale === "pt";
  const subject = both
    ? "Como foi criar sua música no Jakebox? / How was creating your song on Jakebox?"
    : usePt
      ? "Como foi criar sua música no Jakebox?"
      : "How was creating your song on Jakebox?";
  const body = both
    ? `${pt()}<hr style="border:none;border-top:1px solid #e4e4e7;margin:24px 0">${en()}`
    : usePt
      ? pt()
      : en();
  const label = both ? "Dar minha opinião / Give feedback" : usePt ? "Dar minha opinião" : "Give feedback";
  return { subject, html: layout(body, { label, url: opts.formUrl }) };
}

/** A plain reply also reaches us (replyTo). */
export async function sendFeedbackRequestEmail(to: string, opts: FeedbackRequestOpts) {
  if (!resend) {
    console.warn(`RESEND_API_KEY not set -- skipping feedback request to ${to} (${opts.formUrl})`);
    return false;
  }
  const { subject, html } = feedbackRequestEmail(opts);
  const { error } = await resend.emails.send({ from: FROM, to, replyTo: CONTACT_TO, subject, html });
  if (error) {
    console.error("feedback request email failed", error);
    return false;
  }
  return true;
}

export type FeedbackAnswer = {
  email: string;
  name: string | null;
  songs: number;
  rating: number | null;
  createdSong: string | null;
  ease: string | null;
  heardFrom: string | null;
  liked: string;
  improve: string;
};

const CREATED_PT: Record<string, string> = { yes: "Sim", partly: "Mais ou menos", no: "Não" };
const EASE_PT: Record<string, string> = { easy: "Fácil", ok: "Normal", hard: "Difícil" };
// where people heard about Jakebox; "other:<text>" keeps what they typed
export const HEARD_FROM = ["instagram", "facebook", "tiktok", "youtube", "linkedin", "whatsapp", "friend", "google", "other"] as const;
const HEARD_PT: Record<string, string> = {
  instagram: "Instagram",
  facebook: "Facebook",
  tiktok: "TikTok",
  youtube: "YouTube",
  linkedin: "LinkedIn",
  whatsapp: "WhatsApp",
  friend: "Indicação de amigo",
  google: "Google / pesquisa",
  other: "Outro",
};
export function heardFromLabel(v: string | null | undefined) {
  if (!v) return "-";
  if (v.startsWith("other:")) return `Outro: ${v.slice(6)}`;
  return HEARD_PT[v] ?? v;
}
export const feedbackLabels = { created: CREATED_PT, ease: EASE_PT };

/** Warns the owner that the song storage disk is filling up. */
export async function sendStorageAlertEmail(usedRatio: number, freeBytes: number) {
  if (!resend) {
    console.warn("RESEND_API_KEY not set -- storage alert not emailed", { usedRatio, freeBytes });
    return false;
  }
  const pct = Math.round(usedRatio * 100);
  const freeMb = Math.round(freeBytes / 1024 / 1024);
  const { error } = await resend.emails.send({
    from: FROM,
    to: CONTACT_TO,
    subject: `Jakebox: disco de músicas ${pct}% cheio`,
    html: `
      <p>O disco onde o Jakebox guarda as músicas está <b>${pct}% cheio</b> (${freeMb} MB livres).</p>
      <p>Quando acabar o espaço, novas gerações são recusadas antes de chegar ao serviço de música.
      Hora de liberar espaço ou aumentar o disco no Render.</p>
    `,
  });
  if (error) {
    console.error("storage alert email failed", error);
    return false;
  }
  return true;
}

/** A submitted /feedback form, to the owner's inbox (reply goes to the user). */
export async function sendFeedbackToOwner(f: FeedbackAnswer) {
  if (!resend) {
    console.warn("RESEND_API_KEY not set -- feedback not emailed", f);
    return false;
  }
  const stars = f.rating ? "★".repeat(f.rating) + "☆".repeat(5 - f.rating) : "(sem nota)";
  const { error } = await resend.emails.send({
    from: FROM,
    to: CONTACT_TO,
    replyTo: f.email,
    subject: `Feedback Jakebox ${f.rating ? `${f.rating}/5 ` : ""}de ${f.name || f.email}`,
    html: `
      <p><b>${escapeHtml(f.name || "")}</b> &lt;${escapeHtml(f.email)}&gt; · ${f.songs} música(s) criada(s)</p>
      <p style="font-size:22px;color:#F5B900;margin:8px 0">${stars}</p>
      <p><b>Como ficou sabendo do Jakebox?</b> ${escapeHtml(heardFromLabel(f.heardFrom))}</p>
      <p><b>Conseguiu criar a música?</b> ${f.createdSong ? CREATED_PT[f.createdSong] ?? "-" : "-"}</p>
      <p><b>Foi fácil de usar?</b> ${f.ease ? EASE_PT[f.ease] ?? "-" : "-"}</p>
      <p><b>O que mais gostou:</b></p><p style="white-space:pre-wrap">${escapeHtml(f.liked || "-")}</p>
      <p><b>Do que não gostou / o que melhorar:</b></p><p style="white-space:pre-wrap">${escapeHtml(f.improve || "-")}</p>
    `,
  });
  if (error) {
    console.error("feedback email to owner failed", error);
    return false;
  }
  return true;
}
