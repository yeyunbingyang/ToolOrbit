# ToolOrbit Browser Extension — Ice Blue UI

> Active visual system · V1.9.0  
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

### Resting state
- Background: `#144372`
- Text: `#FFFFFF`
- Small radius: `5px`
- Font weight: `500`
- Letter spacing: approximately `-.05em`

### Hover and focus
- Background changes to `#2D87E4`.
- Add a 1px blue outline and a soft 22px blue halo.
- Arrow affordances translate horizontally by approximately 4px.
- Keyboard focus uses a visible 2px blue outline with 3px offset.

### Texture and ripple
- Use the reference's pixel-dither flower texture as a low-opacity button overlay (`opacity: .2`).
- The hover ripple expands from the button bounds and fades out.
- Use two staggered visual rings; keep the effect CSS-only and lightweight.
- Active state should feel immediate and pressed; disabled state removes the glow and keeps clear contrast.

## 6. Motion and feedback

- Shared easing: `cubic-bezier(.16,1,.3,1)`.
- Button color transition: approximately `250ms`.
- Hover halo transition: approximately `600ms`.
- Ripple duration: approximately `1.4s`, with a second ring visually offset.
- Cards may lift slightly on hover and gain a restrained blue border/shadow.
- Respect `prefers-reduced-motion`.

### Water effect scope

The reference page includes a WebGL water simulation that refracts the entire page. ToolOrbit uses the lightweight CSS ripple and restrained blue surface highlights instead of importing that full-page WebGL simulation into the extension side panel. This keeps the extension responsive and avoids adding a high-cost rendering loop to functional views.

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

V1.9.0 is a visual replacement only. Keep unchanged:

- Manifest V3 and the existing extension key / ID
- Permissions and optional host permissions
- Internal plugin IDs and package format
- Plugin SDK and message protocol
- Storage keys and local data structures
- Browser automation, workflow execution and site authorization behavior
