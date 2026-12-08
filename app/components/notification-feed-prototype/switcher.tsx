// PROTOTYPE, throwaway: floating variant switcher + sample sender (#16). Never merge.
import { useEffect, useState } from "react";
import { useFetcher, useSearchParams } from "react-router";
import { ChevronLeft, ChevronRight, Send } from "lucide-react";
import { kinds } from "./feed";

export const VARIANTS = [
  { key: "A", name: "Bell + popover" },
  { key: "B", name: "Sidebar entry + drawer" },
  { key: "C", name: "Inbox page + toasts" },
] as const;
export type VariantKey = (typeof VARIANTS)[number]["key"];

const STORAGE = "prototype-notification-feed-variant";

// URL wins; localStorage keeps the choice when sidebar links drop the ?variant= param.
export function usePrototypeVariant(): VariantKey {
  const [params] = useSearchParams();
  const fromUrl = params.get("variant")?.toUpperCase();
  const [stored, setStored] = useState<string | null>(null);
  useEffect(() => setStored(localStorage.getItem(STORAGE)), []);
  useEffect(() => {
    if (fromUrl) localStorage.setItem(STORAGE, fromUrl);
  }, [fromUrl]);
  const key = fromUrl ?? stored ?? "A";
  return (VARIANTS.find((v) => v.key === key)?.key ?? "A") as VariantKey;
}

export function PrototypeSwitcher({ current }: { current: VariantKey }) {
  const [, setParams] = useSearchParams();
  const fetcher = useFetcher();
  const [type, setType] = useState("discussion-reply");
  const index = VARIANTS.findIndex((v) => v.key === current);

  const go = (delta: number) => {
    const next = VARIANTS[(index + delta + VARIANTS.length) % VARIANTS.length].key;
    setParams(
      (p) => {
        p.set("variant", next);
        return p;
      },
      { replace: true }
    );
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest("input, textarea, select, [contenteditable]")) return;
      if (e.key === "ArrowLeft") go(-1);
      if (e.key === "ArrowRight") go(1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  if (process.env.NODE_ENV === "production") return null;

  return (
    <div className="fixed bottom-4 left-1/2 z-[60] flex -translate-x-1/2 items-center gap-1 whitespace-nowrap rounded-full bg-zinc-900 px-2 py-1.5 text-sm text-white shadow-2xl ring-1 ring-white/10">
      <button onClick={() => go(-1)} className="rounded-full p-1 hover:bg-white/10" title="Previous variant (←)">
        <ChevronLeft className="size-4" />
      </button>
      <span className="px-1 text-center text-xs font-medium">
        {current} <span className="text-white/60">({VARIANTS[index].name})</span>
      </span>
      <button onClick={() => go(1)} className="rounded-full p-1 hover:bg-white/10" title="Next variant (→)">
        <ChevronRight className="size-4" />
      </button>
      <span className="mx-1 h-5 w-px bg-white/20" />
      <select
        value={type}
        onChange={(e) => setType(e.target.value)}
        className="max-w-40 rounded-full bg-white/10 px-2 py-1 text-xs text-white outline-none"
      >
        {Object.keys(kinds).map((k) => (
          <option key={k} value={k} className="text-black">
            {k}
          </option>
        ))}
      </select>
      <button
        onClick={() => fetcher.submit({ type }, { method: "post", action: "/api/prototype-notify" })}
        disabled={fetcher.state !== "idle"}
        className="flex items-center gap-1 rounded-full bg-white px-3 py-1 text-xs font-semibold text-zinc-900 hover:bg-white/90 disabled:opacity-50"
        title="Trigger this Notification to me via Knock"
      >
        <Send className="size-3" />
        {fetcher.state !== "idle" ? "Sending…" : "Send"}
      </button>
    </div>
  );
}
