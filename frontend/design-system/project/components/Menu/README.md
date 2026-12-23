# Menu

A dropdown of actions, one choice, or several on/off choices (Radix DropdownMenu: arrow keys, typeahead, Escape, focus return). Never hand-build `role="menu"`.

```tsx
import { Menu } from "@/components/ui";
```

## Props

### CheckBox

| Prop | Type | Default | Notes |
| --- | --- | --- | --- |
| `checked` | `boolean` |  |  |

### MenuLabel

| Prop | Type | Default | Notes |
| --- | --- | --- | --- |
| `className`? | `string` |  |  |

### MenuSeparator

| Prop | Type | Default | Notes |
| --- | --- | --- | --- |
| `className`? | `string` |  |  |

### MenuTrigger

| Prop | Type | Default | Notes |
| --- | --- | --- | --- |
| `asChild`? | `boolean` |  |  |

### MenuGroup

| Prop | Type | Default | Notes |
| --- | --- | --- | --- |
| `asChild`? | `boolean` |  |  |

### MenuRadioGroup

| Prop | Type | Default | Notes |
| --- | --- | --- | --- |
| `asChild`? | `boolean` |  |  |

### MenuContent

| Prop | Type | Default | Notes |
| --- | --- | --- | --- |
| `label` | `string` |  | The menu's accessible name. |
| `asChild`? | `boolean` |  |  |
| `width`? | `string` | `w-52.5` | Panel width as a Tailwind class. |

### MenuItem

| Prop | Type | Default | Notes |
| --- | --- | --- | --- |
| `asChild`? | `boolean` |  |  |

### MenuRadioItem

| Prop | Type | Default | Notes |
| --- | --- | --- | --- |
| `asChild`? | `boolean` |  |  |
| `check`? | `ReactNode` |  |  |

### MenuCheckboxItem

| Prop | Type | Default | Notes |
| --- | --- | --- | --- |
| `asChild`? | `boolean` |  |  |

## States

- Actions
- Closed
- Radio Choice
- Checkbox Choices
- Labelled Group

Source: `frontend/src/components/ui/Menu.tsx`. The preview is a static render of its Storybook stories, styled by `components/bundle.css`; build with the classes it shows.
