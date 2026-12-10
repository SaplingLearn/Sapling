"use client";
// A page's back link that honours `?return=` (lib/returnTarget.ts): opened
// from the Tutor, it goes back to the exact place there (the session, the
// course page, the Tutor home); opened from anywhere else it is the page's
// own back link (`href`/`label`), or nothing on a page that has none.
// A return to a place this student's flags hide is ignored.
import React, { useSyncExternalStore } from "react";
import { readReturn, returnBack } from "@/lib/returnTarget";
import { useIsNavHidden } from "@/lib/useNavHidden";
import { BackLink } from "./BackLink";

type Own = { href: string; label: string } | { href?: undefined; label?: undefined };

const subscribe = (onChange: () => void) => {
  window.addEventListener("popstate", onChange);
  return () => window.removeEventListener("popstate", onChange);
};
// the server (and hydration) render has no `return`: the page's own link, then this one
const returnNow = () => readReturn(new URLSearchParams(window.location.search));
const noReturn = () => null;

export function ReturnBackLink(own: Own) {
  const isHidden = useIsNavHidden();
  const wanted = useSyncExternalStore(subscribe, returnNow, noReturn);
  const to = wanted && !isHidden(wanted) ? wanted : null;
  const link = to ? returnBack(to) : own.href !== undefined ? { href: own.href, label: own.label } : null;
  return link ? <BackLink href={link.href} label={link.label} /> : null;
}
