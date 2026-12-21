# ClaudeConnectCard

Settings > Connected accounts before Claude is connected: a header that collapses the card, then what connecting does, Connect, an example of a saved note, and the server URL for Claude Code or another MCP app. Hidden while the mcp_connect flag is off.

```tsx
import { ClaudeConnectCard } from "@/components/ui";
```

## Props

### ClaudeConnectCard

| Prop | Type | Default | Notes |
| --- | --- | --- | --- |
| `onConnect` | `() => void` |  | Copies the server URL and shows the steps. |
| `onCopy` | `() => void` |  |  |
| `onToggleOpen` | `() => void` |  |  |
| `onToggleSteps` | `() => void` |  |  |
| `serverUrl` | `string` |  |  |
| `connectRef`? | `Ref<HTMLButtonElement>` |  | The visible Connect button (the header's while collapsed), for a caller that hands focus to it. |
| `copyState`? | `"idle" \| "copied" \| "failed"` | `idle` |  |
| `open`? | `boolean` | `true` | The card's body is shown (Collapse / Expand in its header). |
| `showSteps`? | `boolean` | `false` | The steps to add Sapling in Claude are open. |

## States

- Not Connected
- Steps Open
- Copy Failed
- Collapsed

Source: `frontend/src/components/mcp/ClaudeConnectCard.tsx`. The preview is a static render of its Storybook stories, styled by `components/bundle.css`; build with the classes it shows.
