# StatusDot

A state shown as a small colored dot and a word, for connected accounts and their links: green for connected or linked, gray for not connected, red for something that needs the student (sign in again, sync failed). The word carries the meaning; the dot is decorative.

```tsx
import { StatusDot } from "@/components/ui";
```

## Props

| Prop | Type | Default | Notes |
| --- | --- | --- | --- |
| `tone` | `"ok" \| "off" \| "attention"` |  |  |
| `className`? | `string` |  |  |
| `size`? | `"sm" \| "md"` | `md` |  |
| `testid`? | `string` |  |  |

## States

- Connected
- Not Connected
- Needs Attention
- Small In A List

Source: `frontend/src/components/ui/StatusDot.tsx`. The preview is a static render of its Storybook stories, styled by `components/bundle.css`; build with the classes it shows.
