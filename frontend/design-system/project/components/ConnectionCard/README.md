# ConnectionCard

The card for one connected account on Settings > Connected accounts (Claude, Gradescope, Google Calendar): a header with the name, a status chip, an optional meta line, a quick action shown only while collapsed and Collapse / Expand; a body with a blurb, a check-list and an optional side panel; and an inset footer with a note and actions.

```tsx
import { ConnectionCard } from "@/components/ui";
```

## Props

### ConnectionCard

| Prop | Type | Default | Notes |
| --- | --- | --- | --- |
| `idBase` | `string` |  |  |
| `name` | `string` |  |  |
| `onToggleOpen` | `() => void` |  |  |
| `open` | `boolean` |  |  |
| `status` | `{ label: string; tone: StatusTone; }` |  | The state as a dot and a word: ok (green), off (gray), attention (red). |
| `actions`? | `ReactNode` |  | Shown in the header always (Disconnect on the connected Claude card). |
| `headingLevel`? | `3 \| 4` | `3` |  |
| `meta`? | `ReactNode` |  | After the chip: when it last synced, since when it is connected. |
| `quickAction`? | `ReactNode` |  | Shown in the header only while collapsed (Connect, Sync now). |
| `testid`? | `string` |  |  |

### ConnectionDetails

| Prop | Type | Default | Notes |
| --- | --- | --- | --- |
| `blurb` | `string` |  |  |
| `items` | `readonly { title: string; body: string; }[]` |  |  |
| `side`? | `ReactNode` |  |  |

### ConnectionFooter

| Prop | Type | Default | Notes |
| --- | --- | --- | --- |
| `note` | `ReactNode` |  |  |

## States

- Expanded
- With Side Panel
- Collapsed

Source: `frontend/src/components/connections/ConnectionCard.tsx`. The preview is a static render of its Storybook stories, styled by `components/bundle.css`; build with the classes it shows.
