# ImageLightbox

Use it when a thumbnail is too small to read: it shows the same image uncropped at viewport size, over everything. Pair it with `useLightbox` for the open index and `LIGHTBOX_TRIGGER` for the thumbnail button. Focus trap, Escape and scroll lock come from Dialog's `useOverlayBehaviour`; arrow keys step a group.

```tsx
import { ImageLightbox } from "@/components/ui";
```

## Props

### ImageLightbox

| Prop | Type | Default | Notes |
| --- | --- | --- | --- |
| `images` | `readonly LightboxImage[]` |  |  |
| `index` | `number` |  |  |
| `onClose` | `() => void` |  |  |
| `onIndex` | `(next: number) => void` |  |  |

## States

- Single
- Group

Source: `frontend/src/components/ui/ImageLightbox.tsx`. The preview is a static render of its Storybook stories, styled by `components/bundle.css`; build with the classes it shows.
