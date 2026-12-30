"use client";

import React from "react";

type Attach<E> = (el: E | null) => (() => void) | void;

/**
 * Refs for a keyed list of elements, kept in `els` (key → element, for writes
 * that bypass React). `refFor(key)` is the same function on every render while
 * that element is mounted: an inline callback is a new one each time, so React
 * would detach and re-attach every element on every render (#874). When the
 * element goes, React runs the returned cleanup and both entries go with it.
 */
export function useElementRefs<K, E extends Element>(els: React.RefObject<Map<K, E>>): (key: K) => Attach<E> {
  const [refFor] = React.useState(() => {
    const attachers = new Map<K, Attach<E>>();
    return (key: K): Attach<E> => {
      const known = attachers.get(key);
      if (known) return known;
      const attach: Attach<E> = (el) => {
        if (!el) return;
        els.current.set(key, el);
        attachers.set(key, attach);
        return () => {
          // A new element may have taken the key already.
          if (els.current.get(key) === el) els.current.delete(key);
          if (attachers.get(key) === attach) attachers.delete(key);
        };
      };
      attachers.set(key, attach);
      return attach;
    };
  });
  return refFor;
}
