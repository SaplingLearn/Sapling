# ClaudeConnectedCard

Settings > Connected accounts once Claude is connected: the connection's summary and Disconnect, a switch per thing Claude may write, and which courses it may use. The switches save at once and roll back if the save fails.

```tsx
import { ClaudeConnectedCard } from "@/components/ui";
```

## Props

### ClaudeNotice

| Prop | Type | Default | Notes |
| --- | --- | --- | --- |
| `actions`? | `ReactNode` |  |  |
| `icon`? | `ReactNode` |  |  |
| `testid`? | `string` |  |  |

### ClaudeConnectedCard

| Prop | Type | Default | Notes |
| --- | --- | --- | --- |
| `connection` | `McpConnection` |  |  |
| `coursesLabel` | `string` |  | The Courses row's line: every course, or the chosen ones. |
| `nowMs` | `number` |  |  |
| `onChooseCourses` | `() => void` |  |  |
| `onDisconnect` | `() => void` |  |  |
| `onToggle` | `(key: McpScopeKey, next: boolean) => void` |  |  |
| `onToggleOpen` | `() => void` |  |  |
| `open`? | `boolean` | `true` | The abilities and courses are shown (Collapse / Expand in the header). |

### ClaudeActivity

| Prop | Type | Default | Notes |
| --- | --- | --- | --- |
| `activity` | `McpActivity[]` |  |  |
| `nowMs` | `number` |  |  |
| `weekCounts` | `McpWeekCounts` |  |  |

## States

- All On
- Just Connected
- Some Off
- Collapsed

Source: `frontend/src/components/mcp/ClaudeConnectedCard.tsx`. The preview is a static render of its Storybook stories, styled by `components/bundle.css`; build with the classes it shows.
