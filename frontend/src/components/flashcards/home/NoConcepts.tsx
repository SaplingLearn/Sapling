"use client";
import React from "react";
import Link from "next/link";
import { useIsNavHidden } from "@/lib/useNavHidden";

/** Nothing to make a set of yet, and where the concepts come from. The way
 *  there is the Library; a student it is hidden from (`hide_library`) is told
 *  the same without a link that would only land on the Dashboard. */
export function NoConcepts({ hasCourse }: { hasCourse: boolean }) {
  const libraryHidden = useIsNavHidden()("/library");
  const library = libraryHidden ? null : <Link href="/library">Library</Link>;
  return (
    <p className="m-0 text-md text-text-dim" data-testid="flashcards-no-concepts">
      {hasCourse
        ? library
          ? <>No concepts for this course yet. Upload its material in the {library} and you can make sets of them here.</>
          : <>No concepts for this course yet. Once its material is uploaded you can make sets of them here.</>
        : library
          ? <>Add a course to make flashcards for it. Material you upload in the {library} becomes the concepts your sets are made of.</>
          : <>Add a course to make flashcards for it. Its material becomes the concepts your sets are made of.</>}
    </p>
  );
}

