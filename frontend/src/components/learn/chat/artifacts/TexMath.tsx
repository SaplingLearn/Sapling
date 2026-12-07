"use client";
// A line of LaTeX typeset with the app's KaTeX: the chat's own renderer
// (MarkdownChat, its math plugins and macros), in its "inert" profile, since
// the writer that made the line read the course's documents. Loaded lazily,
// as ChatPanel loads it, so katex stays out of the server bundle.
import React from "react";
import dynamic from "next/dynamic";
import type { Components } from "react-markdown";
import { texToText, wordsAsText } from "./tex";

const MarkdownChat = dynamic(
  () => import("@/components/chat/MarkdownChat").then((m) => m.MarkdownChat),
  { ssr: false, loading: () => null },
);

/** The line is one inline formula: no paragraph around it. */
const INLINE = { p: ({ children }: { children?: React.ReactNode }) => <>{children}</> } as unknown as Components;

/** `tex` typeset (KaTeX writes MathML beside it for a screen reader). A line
 *  that cannot be set as one formula (it has a `$` of its own) is read as plain text. */
export function TexMath({ tex }: { tex: string }) {
  if (tex.includes("$")) return <>{texToText(tex)}</>;
  return <MarkdownChat profile="inert" components={INLINE}>{`$${wordsAsText(tex.trim())}$`}</MarkdownChat>;
}
