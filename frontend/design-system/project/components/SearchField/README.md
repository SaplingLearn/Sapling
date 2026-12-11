# SearchField

The one search input: use it for every search box, from a toolbar filter to a page-level search. It is named by its `label` (never its placeholder), shows a clear button while there is text, clears on the first Esc and lets the second bubble to the modal or Sheet around it. `onDebouncedChange` is for server searches; `status` announces the result count.

```tsx
import { SearchField } from "@/components/ui";
```

## Props

| Prop | Type | Default | Notes |
| --- | --- | --- | --- |
| `label` | `string` |  | Required: the input's accessible name. The placeholder never is. |
| `onChange` | `(value: string) => void` |  | Every keystroke, never debounced. Also called with "" on clear. |
| `value` | `string` |  |  |
| `autoFocus`? | `boolean` |  |  |
| `className`? | `string` |  | Layout only — never the field's own look. It fills a flex row by default (`flex-auto`); narrow it here (e.g. `flex-[0_1_354px]`). Merged with `cn`, so a class here wins over the field's own. |
| `clearable`? | `boolean` | `true` | Show the × while there is text. Default true. |
| `debounceMs`? | `number` | `200` | Default 200. |
| `escapeClears`? | `boolean` | `true` | Esc clears when there is text (see above). Default true. |
| `inputProps`? | `Omit<InputHTMLAttributes<HTMLInputElement>, "value" \| "onChange" \| "type" \| "onKeyDown" \| "placeholder" \| "autoFocus" \| "className" \| "aria-busy" \| "aria-keyshortcuts">` |  |  |
| `inputRef`? | `Ref<HTMLInputElement>` |  |  |
| `landmark`? | `boolean` | `false` | Wrap in `role="search"`: page-level fields only, one per page. |
| `loading`? | `boolean` | `false` | Swaps the magnifier for a spinner and sets `aria-busy`. Screen readers don't announce that on an input: say "Searching…" through `status`. |
| `onDebouncedChange`? | `((value: string) => void)` |  | For server searches: fires `debounceMs` after typing stops, and at once when the field becomes empty (×, Esc, deleting, or the parent). Not on mount. |
| `onKeyDown`? | `KeyboardEventHandler<HTMLInputElement>` |  | Runs before the built-in keys; `preventDefault()` skips them. |
| `placeholder`? | `string` |  |  |
| `shortcut`? | `"/"` |  | "/" anywhere outside an editable field focuses this one; shows a hint. |
| `size`? | `"sm" \| "md" \| "lg"` | `md` | 36 / 44 / 56px. `sm` for toolbars and tables, `lg` for page heroes. |
| `status`? | `string` |  | A visually hidden polite live region, e.g. "4 guides found" or the no-results copy. Pass it from the first render (even as "") so the region exists before it first changes. |
| `style`? | `CSSProperties` |  |  |
| `testid`? | `string` |  | On the native <input> (tests fire change on it); the × is `${testid}-clear`. |
| `trailing`? | `ReactNode` |  | Controls inside the field, before the × (the Library's Sort/Type). |
| `variant`? | `"field" \| "bare"` | `field` | `bare` drops the border, fill and height so a host bar can draw them (style the host's `:focus-within`, or focus will be invisible). |

## States

- Default
- Small
- Large
- With Text
- With Shortcut
- With Trailing Control
- Loading
- Read Only
- Bare In Host Bar

Source: `frontend/src/components/ui/SearchField.tsx`. The preview is a static render of its Storybook stories, styled by `components/bundle.css`; build with the classes it shows.
