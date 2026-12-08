"use client";

import { useEffect, useState } from "react";
import { CreateSidebar } from "@/components/CreateSidebar";
import { GenerationForm, type RemixSeed, type StyleSeed } from "@/components/GenerationForm";
import { WorkspaceList } from "@/components/WorkspaceList";
import { useLocale } from "@/lib/i18n/LocaleProvider";

export function CreateWorkspace() {
  const { t } = useLocale();
  const [refreshKey, setRefreshKey] = useState(0);
  const [remixSeed, setRemixSeed] = useState<RemixSeed | null>(null);
  const [styleSeed, setStyleSeed] = useState<StyleSeed | null>(null);
  const [searchInput, setSearchInput] = useState("");
  const [searchQuery, setSearchQuery] = useState("");

  // Debounce so typing a search term doesn't fire a request per keystroke.
  useEffect(() => {
    const timer = setTimeout(() => setSearchQuery(searchInput), 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  return (
    <div className="w-full max-w-7xl grid lg:grid-cols-[200px_minmax(0,1fr)] xl:grid-cols-[200px_minmax(0,580px)_minmax(0,1fr)] gap-8 items-start">
      <div className="lg:sticky lg:top-6">
        <CreateSidebar
          searchQuery={searchInput}
          onSearchChange={setSearchInput}
          onApplyStylePreset={(pv) => setStyleSeed({ value: pv, nonce: Date.now() })}
          onUploaded={() => setRefreshKey((k) => k + 1)}
        />
      </div>
      <div className="min-w-0 xl:sticky xl:top-6">
        <GenerationForm
          refreshKey={refreshKey}
          onUploaded={() => setRefreshKey((k) => k + 1)}
          onCreated={() => setRefreshKey((k) => k + 1)}
          remixSeed={remixSeed}
          styleSeed={styleSeed}
        />
      </div>
      <div className="min-w-0 lg:col-start-2 xl:col-start-3" id="songs-list">
        <h2 className="text-sm font-medium text-zinc-400 mb-3">{t("create_your_songs")}</h2>
        <WorkspaceList
          refreshKey={refreshKey}
          searchQuery={searchQuery}
          onRemix={(stylePrompt, lyricsText) => setRemixSeed({ stylePrompt, lyricsText, nonce: Date.now() })}
        />
      </div>
    </div>
  );
}
