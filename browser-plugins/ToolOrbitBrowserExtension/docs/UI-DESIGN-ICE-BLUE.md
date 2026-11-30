# ToolOrbit Browser Extension — Ice Blue UI

> Active visual system · V1.9.1  
> Reference basis: user-provided `reva-button-lab.html` (Revaprasetya button study)

## 1. Design direction

ToolOrbit Browser Extension adopts a clean editorial interface inspired by the supplied Revaprasetya reference: white canvas, deep navy typography, bright blue interaction states, ice-blue surfaces, fine separators, generous spacing, and precise monospaced metadata.

This is a visual-system adaptation for a compact Chrome side panel, not a full copy of the reference website.

## 2. Color tokens

| Token | Value | Role |
|---|---|---|
| Navy | `#144372` | Main text, brand, resting primary button |
| Blue | `#2D87E4` | Interaction, emphasis, hover, focus and ripple |
| Ice | `#ECF6FF` | Soft panels, tags, code and selected states |
| White | `#FFFFFF` | Main canvas and raised surfaces |
| Navy line | `rgba(20,67,114,.10)` | Dividers and quiet borders |
| Navy scrim | `rgba(20,67,114,.30)` | Image and overlay dimming |
| Blue glow | `rgba(45,135,228,.28)` | Hover halo |
| Blue ripple | `rgba(45,135,228,.45)` | Ripple start color |

The interface uses one blue hue for focus, glow and ripple. Avoid introducing unrelated accent colors into the main visual hierarchy.

## 3. Typography

- Display and interface text: `Bricolage Grotesque`, with system sans-serif fallbacks.
- Technical labels, IDs, versions and small metadata: `IBM Plex Mono`, with monospace fallbacks.
- Chinese text falls back to installed CJK system fonts.
- The Chrome extension must not load remote font scripts or stylesheets. Bundle font files locally before requiring exact font rendering; until then, preserve the specified stack and safe fallbacks.
- Keep headings compact and high contrast; metadata may use uppercase monospaced labels but must remain readable at side-panel widths.

## 4. Layout and surfaces

- Replace the vertical industrial brand rail with a horizontal brand header and local-running status.
- Keep the homepage editorial: a clear two-line hero, concise supporting copy, primary action, then module directory.
- Use white surfaces, thin navy borders, restrained ice-blue panels and subtle blue shadows.
- Functional pages share a consistent back header, section cards, form controls, result lists and status labels.
- Use 5px button radii, 6–9px control radii and 9–12px card radii; avoid hard square HUD frames.
- Keep the existing 320–480px side-panel responsive behavior and prevent horizontal overflow.

## 5. Button system

### Layer structure

The featured homepage CTA uses three independent visual layers, following the supplied `reva-button-lab.html`:

1. **Button surface** — deep navy resting fill, bright blue hover / pressed fill.
2. **Pixel flower texture** — `.button-texture > .button-flower`, clipped to the button's rounded bounds. It uses the original 421×163 PNG, displayed at approximately 280.864×109 CSS pixels at the reference scale, with `opacity: .2`. The texture is used only on the homepage's featured CTA; other primary actions remain quieter.
3. **Two ripple rings** — `::before` and `::after` are independent pseudo-elements behind the label. Each expands an 18px transparent blue ring beyond the button bounds. The second ring starts 180ms after the first.

The button itself must keep `overflow: visible` so the ripple rings are not clipped. Only the nested texture layer uses `overflow: hidden` to clip the flower to the button radius.

### Hover

- Only fine-pointer devices receive the hover interaction.
- Background color changes from `#144372` to `#2D87E4` over approximately 250ms.
- The blue outline / halo eases over approximately 600ms.
- The two rings run for 1.4s and 1.6s, with the second delayed by 180ms.
- The arrow moves 4px to the right.

### Press, release and keyboard

- Pointer down and keyboard Space / Enter set the immediate `is-pressed` state and start a fresh pair of ripple animations.
- Pointer up releases the blue pressed fill immediately, while `is-rippling` remains until the second ring's `animationend` event. This prevents a quick click from cutting off the feedback.
- `pointercancel`, `pointerleave`, `lostpointercapture`, element blur and window blur clear the pressed state.
- Disabled buttons do not trigger the interaction.
- Secondary buttons retain their quiet ice-blue hover and do not compete with the primary CTA.

## 6. Motion and feedback

- Shared easing: `cubic-bezier(.16,1,.3,1)`.
- Button color transition: approximately 250ms.
- Hover halo transition: approximately 600ms.
- First ripple: 1.4s; second ripple: 1.6s with a 180ms delay; both expand 18px.
- The effect is non-blocking. It never delays the button's actual click action or moves neighboring content.
- Respect `prefers-reduced-motion`: disable the expanding rings and arrow movement while preserving the immediate blue state change and visible keyboard focus.
- Use CSS only for the side-panel button effect. Do not run the reference page's full-page WebGL water simulation inside the functional extension panel.

## 7. Functional page coverage

The visual system applies consistently to:

- Plugin board and module search
- Plugin manager and package review
- Link batch processor
- Visual interaction engine
- Browser automation console
- Workflow canvas and node inspector
- Site integrations and local-service states

## 8. Accessibility and performance

- Maintain readable contrast for body copy, metadata, status and controls.
- Never rely on color alone for success, warning, permission or connection states.
- Keep all existing keyboard shortcuts and focus behavior.
- Preserve native form semantics and button hit areas.
- Do not add remote JavaScript, remote fonts, remote images, eval, new permissions or new runtime dependencies.
- All decoration is non-interactive and must not block pointer events.

## 9. Functional invariants

V1.9.1 is a visual replacement only. Keep unchanged:

- Manifest V3 and the existing extension key / ID
- Permissions and optional host permissions
- Internal plugin IDs and package format
- Plugin SDK and message protocol
- Storage keys and local data structures
- Browser automation, workflow execution and site authorization behavior
