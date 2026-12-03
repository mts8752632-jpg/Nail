# Design system

Tokens: `apps/mobile/constants/theme.ts`. Components: `apps/mobile/components/ui`.

## Colours (light; dark theme mirrors roles)
Background `#F7F6F3` · Surface `#FFFFFF` · Primary `#29272E` · Secondary `#77737D` · Accent Lavender `#A995D8` ·
Soft Pink `#E9C9D7` (tints only) · Success `#4E9B79` · Warning `#D9A441` · Danger `#D96B75` · Border `#EBE8E5`.
Pink is never a dominant surface; the product reads as a premium fintech app.

## Typography
iOS system font, scale `largeTitle 32 / title1 26 / title2 21 / title3 18 / body 16 / callout 15 / subhead 14 / footnote 13 / caption 12`,
tabular numerals for money. Dynamic Type is on (capped at 1.6× to keep layouts intact).

## Components (spec §4.3)
| Spec | Component | Status |
|---|---|---|
| Primary / Secondary Button | `Button` (`primary`, `secondary`, `ghost`, `danger`) | ✅ |
| Icon Button | `IconButton` (badge support) | ✅ |
| Input Field | `TextField` (label, hint, error alert, secure toggle) | ✅ |
| Search Field | `SearchField` | ✅ |
| Dropdown | `Select` (bottom-sheet picker) | ✅ |
| Bottom Sheet / Modal | `BottomSheet` (native Modal, VoiceOver modal) | ✅ |
| Status Badge | `StatusBadge` | ✅ |
| Filter Chip | `FilterChip` | ✅ |
| Segmented Control | `SegmentedControl` | ✅ |
| Empty / Loading / Error state | `EmptyState`, `LoadingState`, `ErrorState` | ✅ |
| Success feedback | `ToastHost` + `useToast` | ✅ |
| Card | `Card` | ✅ |
| Date / Time Picker, Calendar Cell, Appointment Card, Client Card | stage 2 (feature components) | ⏳ |
| Financial Card, Chart Card | stages 6–7 | ⏳ |

## Accessibility
Every interactive element ≥ 44 pt, has `accessibilityRole` + label; errors are announced (`accessibilityRole="alert"`);
toasts call `announceForAccessibility`; sheets set `accessibilityViewIsModal`.
