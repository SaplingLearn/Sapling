# Popover

A small card that opens beside the thing it is about, like a calendar event's details. It is Radix's Popover: not modal, Escape or a press outside closes it, it flips to stay on screen and grows out of its anchor. For a menu of actions use `Menu`; for a panel over the page use `Sheet`; for a decision that blocks the page use `Dialog`.

```tsx
import { Popover } from "@/components/ui";
```

## Props

### PopoverTrigger

| Prop | Type | Default | Notes |
| --- | --- | --- | --- |
| `asChild`? | `boolean` |  |  |

### PopoverAnchor

| Prop | Type | Default | Notes |
| --- | --- | --- | --- |
| `asChild`? | `boolean` |  |  |

### PopoverClose

| Prop | Type | Default | Notes |
| --- | --- | --- | --- |
| `asChild`? | `boolean` |  |  |

### PopoverContent

| Prop | Type | Default | Notes |
| --- | --- | --- | --- |
| `label` | `string` |  | The card's accessible name. |
| `asChild`? | `boolean` |  |  |
| `width`? | `string` | `w-80` | Card width as a Tailwind class. |

## States

- Open
- Below
- Closed

Source: `frontend/src/components/ui/Popover.tsx`. The preview is a static render of its Storybook stories, styled by `components/bundle.css`; build with the classes it shows.
