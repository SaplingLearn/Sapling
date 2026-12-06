type TourProgress = { step: string; returnTo?: string };
export const PRODUCT_TOUR_FLAG = "first_login_tour";
const memory = new Map<string, string>();
const changed = "sapling:product-tour";

function tourKey(userId: string) {
  return `sapling.product-tour.v1:${userId}`;
}

export function readTour(userId: string): string {
  if (!userId || typeof window === "undefined") return "";
  const key = tourKey(userId);
  try {
    return memory.get(key) ?? window.localStorage.getItem(key) ?? "";
  } catch {
    return memory.get(key) ?? "";
  }
}

export function parseTour(raw: string): TourProgress | null {
  try {
    const value: unknown = JSON.parse(raw);
    if (value && typeof value === "object" && "step" in value && typeof value.step === "string") {
      const returnTo = "returnTo" in value && typeof value.returnTo === "string" && /^\/[a-z0-9_-]+(?:\/[a-z0-9_-]+)*$/i.test(value.returnTo)
        ? value.returnTo : undefined;
      return { step: value.step, returnTo };
    }
  } catch {
    // Old or malformed values do not start a tour.
  }
  return null;
}

export function saveTour(userId: string, progress: TourProgress) {
  const key = tourKey(userId);
  const raw = JSON.stringify(progress);
  try {
    window.localStorage.setItem(key, raw);
    memory.delete(key);
  } catch {
    memory.set(key, raw);
    // The current session can still finish when browser storage is blocked.
  }
  window.dispatchEvent(new Event(changed));
}

export function queueProductTour(userId: string) {
  if (!readTour(userId)) saveTour(userId, { step: "start" });
}

export function subscribeTour(notify: () => void) {
  window.addEventListener(changed, notify);
  window.addEventListener("storage", notify);
  return () => {
    window.removeEventListener(changed, notify);
    window.removeEventListener("storage", notify);
  };
}

export function emptyTour() {
  return "";
}
