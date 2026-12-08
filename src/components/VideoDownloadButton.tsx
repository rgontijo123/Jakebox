"use client";

import { useState } from "react";

/** Downloads a song's MP4, rendering it first on the server if needed (songs
 * no longer get a video at generation time). The download itself is a plain
 * navigation so it also works inside the Android app's WebView. */
export function VideoDownloadButton({
  songId,
  className,
  children,
  busyChildren,
  title,
}: {
  songId: string;
  className?: string;
  children: React.ReactNode;
  busyChildren?: React.ReactNode;
  title?: string;
}) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function handleClick(e: React.MouseEvent) {
    e.stopPropagation();
    if (busy) return;
    setBusy(true);
    setFailed(false);
    try {
      // 202 (or 409 from an older server): still rendering -- poll for up
      // to ~10 minutes; a long song takes a minute or two to encode
      let res = await fetch(`/api/songs/${songId}/video`, { method: "POST" });
      for (let i = 0; (res.status === 202 || res.status === 409) && i < 200; i++) {
        await new Promise((r) => setTimeout(r, 3000));
        res = await fetch(`/api/songs/${songId}/video`, { method: "POST" });
      }
      if (res.status !== 200) throw new Error(String(res.status));
      window.location.href = `/api/songs/${songId}/video?download=1`;
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <button
      type="button"
      onClick={handleClick}
      disabled={busy}
      title={failed ? `${title ?? ""} ✕`.trim() : title}
      aria-label={title}
      aria-busy={busy}
      className={`${className ?? ""} ${failed ? "text-red-400" : ""}`}
    >
      {busy ? busyChildren ?? children : children}
    </button>
  );
}
