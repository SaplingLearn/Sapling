# GoogleCalendarCard

Google Calendar on Settings > Connected accounts, in the shared connection card: what it does and Connect, which starts the same consent flow as the Calendar page.

```tsx
import { GoogleCalendarCard } from "@/components/ui";
```

## Props

### GoogleCalendarCard

| Prop | Type | Default | Notes |
| --- | --- | --- | --- |
| `onConnect` | `() => void` |  |  |
| `onToggleOpen` | `() => void` |  |  |
| `open` | `boolean` |  |  |
| `state` | `"loading" \| "connected" \| "not_connected" \| "unknown"` |  |  |

### GoogleCalendarSection

| Prop | Type | Default | Notes |
| --- | --- | --- | --- |
| `userId` | `string` |  |  |

## States

- Not Connected
- Connected
- Collapsed
- Checking

Source: `frontend/src/components/connections/GoogleCalendarCard.tsx`. The preview is a static render of its Storybook stories, styled by `components/bundle.css`; build with the classes it shows.
