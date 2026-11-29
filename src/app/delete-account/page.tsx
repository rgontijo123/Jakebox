import { pageMetadata } from "@/lib/seo";
import { getLocale } from "@/lib/i18n/server";
import { LegalDoc, type LegalDocContent } from "@/components/LegalDoc";

export async function generateMetadata() {
  return pageMetadata("delete-account", "/delete-account", await getLocale());
}

const EMAIL = "contact@jakeboxmusic.com";

/** Public account-deletion instructions -- the URL Google Play requires for
 * apps that let users create an account (linked from the Data safety form). */
const DOC: Record<"en" | "pt", LegalDocContent> = {
  en: {
    title: "Delete your Jakebox account",
    updated: "Last updated",
    sections: [
      {
        title: "How to request deletion",
        body: [
          `Send an email to ${EMAIL} from the email address you use on Jakebox, with the subject "Delete my account". You can also use the contact form at jakeboxmusic.com/contact.`,
          "We confirm the request by email and delete the account within 30 days.",
        ],
      },
      {
        title: "What is deleted",
        body: [
          "Your account (email address, name and password), your lyrics and style prompts, the songs, cover images and music videos you created, your voice recordings and uploaded audio, your saved styles, your votes, and your public songs on the Explore page and Jakebox Radio.",
        ],
      },
      {
        title: "What is kept",
        body: [
          "Records of payments you made (date, amount and what was purchased) are kept for up to 5 years, as required for tax and accounting purposes. Card details are never stored by Jakebox; they stay with our payment processor, Stripe.",
        ],
      },
      {
        title: "Deleting only some data",
        body: [
          "You don't need to delete your account to remove individual songs or voice recordings: delete them from your library at any time, or make a public song private again.",
        ],
      },
    ],
  },
  pt: {
    title: "Excluir sua conta do Jakebox",
    updated: "Última atualização",
    sections: [
      {
        title: "Como pedir a exclusão",
        body: [
          `Envie um e-mail para ${EMAIL} a partir do e-mail que você usa no Jakebox, com o assunto "Excluir minha conta". Você também pode usar o formulário em jakeboxmusic.com/contact.`,
          "Confirmamos o pedido por e-mail e excluímos a conta em até 30 dias.",
        ],
      },
      {
        title: "O que é apagado",
        body: [
          "Sua conta (e-mail, nome e senha), suas letras e descrições de estilo, as músicas, capas e videoclipes que você criou, suas gravações de voz e áudios enviados, seus estilos salvos, seus votos e suas músicas públicas na página Comunidade e na Rádio Jakebox.",
        ],
      },
      {
        title: "O que é mantido",
        body: [
          "Os registros de pagamentos feitos (data, valor e o que foi comprado) ficam guardados por até 5 anos, por exigência fiscal e contábil. Os dados do cartão nunca ficam com o Jakebox; eles ficam com o processador de pagamentos, o Stripe.",
        ],
      },
      {
        title: "Apagar só alguns dados",
        body: [
          "Não é preciso excluir a conta para remover músicas ou gravações de voz: apague-as na sua biblioteca a qualquer momento, ou deixe privada de novo uma música pública.",
        ],
      },
    ],
  },
};

export default async function DeleteAccountPage() {
  return <LegalDoc doc={DOC[(await getLocale()) === "pt" ? "pt" : "en"]} />;
}
