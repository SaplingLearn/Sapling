# GradescopeCard

Gradescope on Settings > Connected accounts, in the shared connection card: its state in the header, what it does, the linked courses, and Sync now, Reconnect and Disconnect.

```tsx
import { GradescopeCard } from "@/components/ui";
```

## Props

| Prop | Type | Default | Notes |
| --- | --- | --- | --- |
| `linked` | `LinkedCourse[] \| null` |  | The student's courses and whether each is linked; null while unknown. |
| `loading` | `boolean` |  |  |
| `onConnect` | `() => void` |  |  |
| `onDisconnect` | `() => void` |  |  |
| `onReconnect` | `() => void` |  |  |
| `onSync` | `() => void` |  |  |
| `onToggleOpen` | `() => void` |  |  |
| `open` | `boolean` |  |  |
| `status` | `GradescopeStatus \| null` |  |  |
| `syncedAgo` | `string \| null` |  | When it last synced, already worded ("2 hr ago"), or null. |
| `syncing` | `boolean` |  |  |
| `syncSummary` | `string` |  |  |

## States

- Connected
- Synced
- Not Connected
- Needs Reconnect
- Checking
- Collapsed

Source: `frontend/src/components/connections/GradescopeCard.tsx`. The preview is a static render of its Storybook stories, styled by `components/bundle.css`; build with the classes it shows.
