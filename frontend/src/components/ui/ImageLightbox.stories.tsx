import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import React from "react";
import { ImageLightbox, LIGHTBOX_TRIGGER, useLightbox, type LightboxImage } from "./ImageLightbox";
import { Button } from "./Button";

/** Inline SVG data URLs: a story must not reach the network. */
const plate = (label: string, bg: string) =>
  `data:image/svg+xml;utf8,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="650">
       <rect width="900" height="650" fill="${bg}"/>
       <text x="50%" y="50%" fill="white" font-family="sans-serif" font-size="56"
             text-anchor="middle" dominant-baseline="middle">${label}</text>
     </svg>`,
  )}`;

const ONE: LightboxImage[] = [{ src: plate("Worksheet", "darkslategray"), alt: "Screenshot 1" }];
const MANY: LightboxImage[] = [
  { src: plate("Page 1", "darkslategray"), alt: "Screenshot 1" },
  { src: plate("Page 2", "darkslateblue"), alt: "Screenshot 2" },
  { src: plate("Page 3", "sienna"), alt: "Screenshot 3" },
];

function Gallery({ images }: { images: LightboxImage[] }) {
  const lightbox = useLightbox();
  return (
    <div className="flex flex-col gap-4 p-6">
      <p className="m-0 text-md text-text-dim">
        Thumbnails crop; click one to read it. Esc closes{images.length > 1 ? ", ← → step" : ""}.
      </p>
      <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0">
        {images.map((img, i) => (
          <li key={img.src}
            className="relative size-14 shrink-0 overflow-hidden rounded-sm border border-border bg-bg-subtle">
            <button type="button" className={LIGHTBOX_TRIGGER} onClick={() => lightbox.open(i)}
              aria-label={`View ${img.alt} full screen`}>
              <img src={img.src} alt={img.alt} className="size-full object-cover" />
            </button>
          </li>
        ))}
      </ul>
      <div><Button onClick={() => lightbox.open(0)}>Open the first</Button></div>
      {lightbox.index !== null && (
        <ImageLightbox images={images} index={lightbox.index} onIndex={lightbox.move} onClose={lightbox.close} />
      )}
    </div>
  );
}

const meta = {
  title: "Overlays/ImageLightbox",
  component: Gallery,
  parameters: {
    layout: "fullscreen",
    docs: {
      description: {
        component:
          "Use it when a thumbnail is too small to read: it shows the same image uncropped at viewport size, over everything. " +
          "Pair it with `useLightbox` for the open index and `LIGHTBOX_TRIGGER` for the thumbnail button. " +
          "Focus trap, Escape and scroll lock come from Dialog's `useOverlayBehaviour`; arrow keys step a group.",
      },
    },
  },
} satisfies Meta<typeof Gallery>;

export default meta;
type Story = StoryObj<typeof meta>;

/** One image: no arrows, no counter. */
export const Single: Story = { args: { images: ONE } };

/** A group: arrows both sides and an "n of m" caption. */
export const Group: Story = { args: { images: MANY } };
