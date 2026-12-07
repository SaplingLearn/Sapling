"use client";
import React from "react";
import { Avatar } from "@/components/Avatar";
import { useToast } from "@/components/ToastProvider";
import { useUser } from "@/context/UserContext";
import { fetchCosmetics, fetchCosmeticsCatalog, equipCosmetic, type CatalogCosmetic } from "@/lib/api";
import type { UserCosmetic, CosmeticType, EquippedCosmetics } from "@/lib/types";
import { humanizeError } from "@/lib/errorMessage";
import { sentenceCase } from "@/lib/sentenceCase";
import { cn } from "@/lib/cn";

const COSMETIC_TAB_LABELS: Record<CosmeticType, string> = {
  avatar_frame: "Frames",
  banner: "Banners",
  name_color: "Name colors",
  title: "Titles",
};

export function CosmeticsManager({ userId }: { userId: string }) {
  const toast = useToast();
  const { userName, avatarUrl, refreshProfile } = useUser();
  const [subTab, setSubTab] = React.useState<CosmeticType>("avatar_frame");
  const [owned, setOwned] = React.useState<Record<CosmeticType, UserCosmetic[]>>({
    avatar_frame: [], banner: [], name_color: [], title: [],
  });
  const [catalog, setCatalog] = React.useState<Record<CosmeticType, CatalogCosmetic[]>>({
    avatar_frame: [], banner: [], name_color: [], title: [],
  });
  const [equipped, setEquipped] = React.useState<EquippedCosmetics>({});
  const [busy, setBusy] = React.useState(false);

  const load = React.useCallback(async () => {
    try {
      const [r, c] = await Promise.all([
        fetchCosmetics(userId),
        fetchCosmeticsCatalog(userId),
      ]);
      setOwned(r.cosmetics);
      setEquipped(r.equipped as EquippedCosmetics);
      setCatalog(c.catalog);
    } catch (err) {
      console.error("cosmetics load", err);
    }
  }, [userId]);

  React.useEffect(() => { load(); }, [load]);

  const equippedId = equipped[subTab]?.id ?? null;

  const equip = async (cosmeticId: string | null) => {
    setBusy(true);
    try {
      await equipCosmetic(userId, subTab, cosmeticId);
      await load();
      await refreshProfile();
      toast.success(cosmeticId ? "Equipped" : "Unequipped");
    } catch (err) {
      toast.error(humanizeError(err, "Couldn't update that. Try again."));
    } finally {
      setBusy(false);
    }
  };

  const ownedList = owned[subTab] || [];
  const lockedList = (catalog[subTab] || []).filter(c => !c.owned);
  const kind = COSMETIC_TAB_LABELS[subTab].toLowerCase();

  return (
    <div className="max-w-180">
      <h2 className="h-serif text-2xl m-0">Cosmetics</h2>
      <p className="text-sm text-text-dim mt-1 mb-4">Decorations for your profile. You can wear one of each kind.</p>
      <div role="tablist" aria-label="Kind of cosmetic" className="flex gap-1 border-b border-b-border mb-5 overflow-x-auto">
        {(Object.keys(COSMETIC_TAB_LABELS) as CosmeticType[]).map(t => (
          <button
            key={t}
            type="button"
            role="tab"
            aria-selected={subTab === t}
            onClick={() => setSubTab(t)}
            className={cn("py-2 px-3.5 text-md whitespace-nowrap", subTab === t ? "font-semibold" : "font-normal", subTab === t ? "text-text" : "text-text-dim", subTab === t ? "border-b-2 border-b-text" : "border-b-2 border-b-transparent")}
          >
            {COSMETIC_TAB_LABELS[t]}
          </button>
        ))}
      </div>

      {/* One list: what you own first, then what is still to unlock. */}
      <section aria-labelledby="cosmetics-yours" data-testid="cosmetics-yours">
        <h3 id="cosmetics-yours" className="text-md font-semibold mt-0 mb-3">Yours</h3>
        {ownedList.length === 0 ? (
          <p className="m-0 py-4 px-4.5 rounded-sm bg-bg-subtle text-sm text-text-dim">
            {lockedList.length > 0
              ? `You haven't unlocked any ${kind} yet. Each one below says how to earn it.`
              : `There are no ${kind} to unlock yet.`}
          </p>
        ) : (
          <div className={GRID}>
            {ownedList.map(uc => {
              const c = uc.cosmetic;
              const isEquipped = equippedId === c.id;
              return (
                <CosmeticCard
                  key={c.id}
                  cosmetic={c}
                  userName={userName}
                  avatarUrl={avatarUrl}
                  isEquipped={isEquipped}
                  locked={false}
                  disabled={busy}
                  onClick={() => equip(isEquipped ? null : c.id)}
                />
              );
            })}
          </div>
        )}
      </section>

      {lockedList.length > 0 && (
        <section aria-labelledby="cosmetics-locked" data-testid="cosmetics-locked" className="mt-7">
          <h3 id="cosmetics-locked" className="text-md font-semibold mt-0 mb-3">Still to unlock</h3>
          <div className={GRID}>
            {lockedList.map(c => (
              <CosmeticCard
                key={c.id}
                cosmetic={c}
                userName={userName}
                avatarUrl={avatarUrl}
                isEquipped={false}
                locked
                unlockSource={c.unlock_source}
                disabled={busy}
              />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

const GRID = "grid grid-cols-[repeat(auto-fill,minmax(--spacing(45),1fr))] gap-3";

function CosmeticCard({
  cosmetic, userName, avatarUrl, isEquipped, locked, unlockSource, disabled, onClick,
}: {
  cosmetic: UserCosmetic["cosmetic"];
  userName: string;
  avatarUrl: string;
  isEquipped: boolean;
  locked: boolean;
  unlockSource?: string | null;
  disabled: boolean;
  onClick?: () => void;
}) {
  // A locked card is not faded: its section ("Still to unlock") and its
  // "Unlock: …" line say it, and a faded card's text fails WCAG AA contrast.
  return (
    <div
      className={cn("card", "p-3 flex flex-col items-center gap-2 border-t-3 -outline-offset-1 relative", isEquipped ? "outline-2 outline-accent" : "outline-none")}
      style={{ borderTopColor: `var(--rarity-${cosmetic.rarity}, var(--border))` }}
    >
      <CosmeticPreview cosmetic={cosmetic} userName={userName} avatarUrl={avatarUrl} />
      <div className="text-sm font-semibold text-center">{cosmetic.name}</div>
      <div className="text-sm text-text-muted">
        {sentenceCase(cosmetic.rarity)}
        {isEquipped && <span className="text-accent font-semibold">, equipped</span>}
      </div>
      {locked ? (
        <div className="text-xs text-text-dim text-center min-h-8">
          {unlockSource ? `Unlock: ${unlockSource}` : "Locked"}
        </div>
      ) : (
        <button
          type="button"
          className={cn(`btn btn--sm ${isEquipped ? "" : "btn--primary"}`, "w-full")}
          onClick={onClick}
          disabled={disabled || !onClick}
        >
          {isEquipped ? "Unequip" : "Equip"}
        </button>
      )}
    </div>
  );
}

function CosmeticPreview({
  cosmetic, userName, avatarUrl,
}: {
  cosmetic: UserCosmetic["cosmetic"];
  userName: string;
  avatarUrl: string;
}) {
  if (cosmetic.type === "avatar_frame") {
    return (
      <div className="relative w-16 h-16">
        <Avatar name={userName || "?"} size={52} img={avatarUrl || undefined} />
        {cosmetic.asset_url && (
          <img
            src={cosmetic.asset_url}
            alt=""
            width={64}
            height={64}
            loading="lazy"
            decoding="async"
            className="absolute inset-0 w-full h-full pointer-events-none object-contain"
          />
        )}
      </div>
    );
  }
  if (cosmetic.type === "banner" && cosmetic.asset_url) {
    return (
      <div className="w-full h-12 rounded-sm overflow-hidden border border-border">
        <img src={cosmetic.asset_url} alt="" width={180} height={48} loading="lazy" decoding="async" className="w-full h-full object-cover" />
      </div>
    );
  }
  if (cosmetic.type === "name_color") {
    const css = cosmetic.css_value || "var(--text)";
    const isGradient = /gradient\(/i.test(css);
    const style: React.CSSProperties = isGradient
      ? { backgroundImage: css, WebkitBackgroundClip: "text", backgroundClip: "text", color: "transparent" }
      : { color: css };
    return <div className="h-serif text-xl font-semibold" style={{ ...style }}>{userName || "Preview"}</div>;
  }
  if (cosmetic.type === "title") {
    return (
      <span className="chip text-sm">
        {cosmetic.css_value || cosmetic.name}
      </span>
    );
  }
  return null;
}
