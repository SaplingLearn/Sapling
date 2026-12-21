# ClaudeCoursePicker

The dialogs of the connected Claude card: which courses Claude may use (all, including later ones, or a picked list), and the confirm before Disconnect.

```tsx
import { ClaudeCoursePicker } from "@/components/ui";
```

## Props

### CoursePickerDialog

| Prop | Type | Default | Notes |
| --- | --- | --- | --- |
| `courses` | `PickerCourse[]` |  |  |
| `onClose` | `() => void` |  |  |
| `onSave` | `(next: string[] \| null) => void` |  |  |
| `open` | `boolean` |  |  |
| `value` | `string[] \| null` |  | The connection's `course_ids`: null = all courses. |
| `saving`? | `boolean` | `false` |  |

### DisconnectDialog

| Prop | Type | Default | Notes |
| --- | --- | --- | --- |
| `onClose` | `() => void` |  |  |
| `onConfirm` | `() => void` |  |  |
| `open` | `boolean` |  |  |
| `busy`? | `boolean` | `false` |  |
| `error`? | `string \| null` | `null` |  |

## States

- All Courses
- Picked Courses
- Confirm Disconnect
- Disconnect Failed

Source: `frontend/src/components/mcp/ClaudeDialogs.tsx`. The preview is a static render of its Storybook stories, styled by `components/bundle.css`; build with the classes it shows.
