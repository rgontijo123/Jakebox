This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.

## E-mail (Resend)

Env vars on Render:

| Var | What |
| --- | --- |
| `RESEND_API_KEY` | Without it no email is sent (only logged). |
| `EMAIL_FROM` | Must be on the verified domain, e.g. `Jakebox <noreply@jakeboxmusic.com>`. The default `onboarding@resend.dev` only delivers to the Resend account owner. |
| `CONTACT_EMAIL` | Contact form inbox and reply-to of every email (default `contact@jakeboxmusic.com`). |
| `OWNER_NOTIFY_EMAIL` | Where owner notices go (signups, songs, payments); default `CONTACT_EMAIL`. |
| `OWNER_NOTIFY` | `off` silences owner notices. Actions by owner/admin accounts never notify. |
| `APP_URL` | Base of every link in emails, including password resets (default `https://jakeboxmusic.com`). |

What gets sent: welcome, password reset/changed, "your song is ready" / "couldn't be made" (one per submission, users can turn these off at `/unsubscribe`), purchase receipt, contact form, feedback, storage alert, and owner notices for signups, songs, failures, payments and cancellations (`src/lib/notify.ts`).

DNS (Cloudflare): DKIM (`resend._domainkey`) and the `send` subdomain are set up. Add DMARC so Gmail/Yahoo don't send mail to spam:

```
TXT  _dmarc  "v=DMARC1; p=none; rua=mailto:contact@jakeboxmusic.com"
```

## Maintenance page

`MAINTENANCE_MODE` on Render (`on`/`off`) decides whether every page shows the maintenance screen; without it, `MAINTENANCE_DEFAULT` in `src/lib/maintenance.ts` applies. The site as it was before the December 2026 maintenance is tagged `site-antes-da-manutencao`. Preview it any time at `/maintenance`. Logged-in owner/admin accounts still see the real site, and API routes keep working. Text and date: `src/lib/maintenance.ts`.
