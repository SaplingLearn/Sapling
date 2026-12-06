import Image from "next/image";
import { usePrefersReducedMotion } from "@/lib/usePrefersReducedMotion";

type ExampleAsset = {
  src: string;
  poster: string;
  width: number;
  height: number;
  description: string;
};

export type TourExampleAsset = ExampleAsset & (
  | { kind: "animation" }
  | { kind: "video"; captions?: { src: string; language: string; label: string } }
);

export function TourExample({ example }: { example: TourExampleAsset }) {
  const reducedMotion = usePrefersReducedMotion();
  return (
    <figure className="mt-3 overflow-hidden rounded-sm border border-border bg-bg-subtle">
      {example.kind === "video" && !reducedMotion ? (
        <video
          aria-label={example.description}
          autoPlay
          muted
          loop
          playsInline
          poster={example.poster}
          src={example.src}
          width={example.width}
          height={example.height}
          className="mx-auto block max-h-60 w-full object-contain"
        >
          {example.captions && <track kind="captions" default src={example.captions.src} srcLang={example.captions.language} label={example.captions.label} />}
        </video>
      ) : (
        <Image
          unoptimized
          src={reducedMotion ? example.poster : example.src}
          alt={example.description}
          width={example.width}
          height={example.height}
          className="mx-auto block h-auto max-h-60 w-full object-contain"
        />
      )}
      <figcaption className="px-2 py-1 text-sm text-text-dim">Feature example</figcaption>
    </figure>
  );
}
