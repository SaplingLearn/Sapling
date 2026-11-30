# SearchFieldMenu

A sort or filter choice inside a SearchField, passed as its `trailing`: use it for any single-choice dropdown that orders or narrows the results the field searches. Chip rows, on/off toggles, view switches and actions stay outside the field.

```tsx
import { SearchFieldMenu } from "@/components/ui";
```

## Props

### SearchFieldMenu

| Prop | Type | Default | Notes |
| --- | --- | --- | --- |
| `label` | `string` |  | What the choice is, shown before it: "Sort", "Type", "Rarity". |
| `onChange` | `(value: V) => void` |  |  |
| `options` | `{ value: V; label: string; }[]` |  |  |
| `value` | `string` |  |  |
| `size`? | `"sm" \| "md" \| "lg"` | `md` | Match the SearchField's `size`. Default `md`. |
| `testid`? | `string` |  | On the trigger; each option is `${testid}-${value}`. |

## States

- Sort
- Sort And Filter
- Small
- Large

Source: `frontend/src/components/ui/SearchFieldMenu.tsx`. The preview is a static render of its Storybook stories, styled by `components/bundle.css`; build with the classes it shows.
