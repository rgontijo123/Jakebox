import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { CreditBadge } from "@/components/CreditBadge";
import { NotebookWorkspace } from "@/components/notebook/NotebookWorkspace";

// Trial "notebook" version of /create, owner/admin only and not linked from
// the nav. /create stays the production screen until this one is approved.
export default async function NotebookCreatePage() {
  const session = await auth();
  const role = (session?.user as { role?: string } | undefined)?.role;
  if (!session?.user?.id) redirect("/login");
  if (role !== "owner" && role !== "admin") redirect("/create");

  return (
    <main className="flex flex-1 flex-col items-center px-4 sm:px-6 py-10 gap-6">
      <div className="w-full max-w-7xl flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold flex items-center gap-3">
          Caderno
          <span className="rounded-full border border-zinc-700 px-2.5 py-0.5 text-xs font-normal text-zinc-400">prévia, só admin</span>
        </h1>
        <CreditBadge userId={session.user.id} />
      </div>
      <NotebookWorkspace />
    </main>
  );
}
