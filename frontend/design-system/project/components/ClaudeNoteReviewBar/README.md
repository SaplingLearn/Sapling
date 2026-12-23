# ClaudeNoteReviewBar

Reviewing notes Claude saved in the notetaker: the bar on a note that waits for review (Keep, or Remove into the trash), the kept line, the list's banner and filter, and the From Claude chip on a row.

```tsx
import { ClaudeNoteReviewBar } from "@/components/ui";
```

## Props

### useClaudeNoteReview

| Prop | Type | Default | Notes |
| --- | --- | --- | --- |
| `notes` | `N[]` |  |  |
| `setReviewState` | `(ids: string[], state: "pending" \| "kept") => void` |  |  |
| `userId` | `string` |  |  |

### NotesSourceToggle

| Prop | Type | Default | Notes |
| --- | --- | --- | --- |
| `onChange` | `(next: NoteSourceFilter) => void` |  |  |
| `value` | `"all" \| "claude"` |  |  |

### ClaudeNotesBanner

| Prop | Type | Default | Notes |
| --- | --- | --- | --- |
| `count` | `number` |  |  |
| `onKeepAll` | `() => void` |  |  |
| `busy`? | `boolean` | `false` |  |

### FromClaudeChip

| Prop | Type | Default | Notes |
| --- | --- | --- | --- |
| `testid`? | `string` |  |  |

### ClaudeNoteReviewBar

| Prop | Type | Default | Notes |
| --- | --- | --- | --- |
| `onKeep` | `() => void` |  |  |
| `onRemove` | `() => void` |  |  |
| `savedWhen` | `string` |  | When it was saved, already worded ("2m ago"). |
| `busy`? | `boolean` | `false` |  |

### ClaudeNoteStatus

| Prop | Type | Default | Notes |
| --- | --- | --- | --- |
| `busy` | `boolean` |  |  |
| `note` | `ReviewableNote` |  |  |
| `onKeep` | `() => Promise<boolean \| undefined>` |  |  |
| `onRemove` | `() => Promise<void>` |  |  |
| `when` | `string` |  |  |

### fromClaude

| Prop | Type | Default | Notes |
| --- | --- | --- | --- |
| `id` | `string` |  |  |
| `reviewState`? | `"pending" \| "kept" \| null` |  |  |
| `source`? | `"app" \| "mcp"` |  |  |

### awaitingReview

| Prop | Type | Default | Notes |
| --- | --- | --- | --- |
| `id` | `string` |  |  |
| `reviewState`? | `"pending" \| "kept" \| null` |  |  |
| `source`? | `"app" \| "mcp"` |  |  |

### ClaudeNoteKeptLine

| Prop | Type | Default | Notes |
| --- | --- | --- | --- |
| `when` | `string` |  |  |

## States

- Waiting For Review
- Busy
- Kept
- List Banner
- Row Chip
- Source Filter

Source: `frontend/src/components/mcp/NotesFromClaude.tsx`. The preview is a static render of its Storybook stories, styled by `components/bundle.css`; build with the classes it shows.
