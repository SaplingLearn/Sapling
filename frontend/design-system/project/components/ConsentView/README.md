# ConsentView

The one approval page Claude's sign-in opens (/connect/claude): who is signed in, what Claude can and can't do, one Allow and Cancel. Fine-grained control is in Settings, not here.

```tsx
import { ConsentView } from "@/components/ui";
```

## Props

### ConsentView

| Prop | Type | Default | Notes |
| --- | --- | --- | --- |
| `onAllow` | `() => void` |  |  |
| `onCancel` | `() => void` |  |  |
| `onNotYou` | `() => void` |  |  |
| `onRetry` | `() => void` |  |  |
| `onSignIn` | `() => void` |  | Google sign-in, coming back to this same page (and request). |
| `state` | `ConsentState` |  |  |
| `decideError`? | `string \| null` | `null` |  |
| `deciding`? | `"allow" \| "cancel" \| null` | `null` |  |

## States

- Ready
- Allowing
- Decision Failed
- Loading
- Signed Out
- Expired
- Load Failed

Source: `frontend/src/components/mcp/ClaudeConsent.tsx`. The preview is a static render of its Storybook stories, styled by `components/bundle.css`; build with the classes it shows.
