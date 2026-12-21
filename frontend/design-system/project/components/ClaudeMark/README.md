# ClaudeMark

The mark for Claude on the consent page and the Notes review bar: a generic assistant icon drawn for Sapling, never Anthropic's logo, which needs permission first. Swap the asset here and every surface follows.

```tsx
import { ClaudeMark } from "@/components/ui";
```

## Props

| Prop | Type | Default | Notes |
| --- | --- | --- | --- |
| `className`? | `string` |  |  |
| `size`? | `"sm" \| "xl"` | `sm` |  |

## States

- Small
- Extra Large

Source: `frontend/src/components/mcp/ClaudeMark.tsx`. The preview is a static render of its Storybook stories, styled by `components/bundle.css`; build with the classes it shows.
