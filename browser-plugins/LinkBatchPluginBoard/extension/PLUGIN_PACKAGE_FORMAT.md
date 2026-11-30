# Plugin Package Format V1.7

## Purpose

V1.7 ZIP packages are **declarative data packages**, not arbitrary executable extensions. The package manager never evaluates JavaScript, imports code from a ZIP, inserts package HTML, or loads remote code.

## ZIP structure

```text
my-plugin.zip
├── plugin.json       # required
└── README.md         # optional
```

A single enclosing directory is accepted:

```text
my-plugin/
├── plugin.json
└── README.md
```

Only `plugin.json` and `README.md` are accepted. Nested files, executable scripts, HTML, symlinks, path traversal, encrypted entries and ZIP64 are rejected. ZIP Store and Deflate compression are supported.

Limits:

- ZIP archive: 4 MB
- Total uncompressed data: 2 MB
- Single entry: 1 MB
- `plugin.json`: 48 KB
- `README.md`: 32 KB
- Maximum entries: 24

## Minimal manifest

```json
{
  "schemaVersion": 1,
  "id": "hello-declarative",
  "name": "Hello Declarative Plugin",
  "version": "1.0.0",
  "description": "A safe declarative example plugin.",
  "author": "Example Author",
  "type": "declarative",
  "minAppVersion": "1.7.0",
  "capabilities": ["tabs"],
  "dependencies": {},
  "icon": "◇",
  "category": "demo",
  "settings": {},
  "ui": {
    "title": "Hello Plugin",
    "description": "A declarative plugin view.",
    "sections": [
      { "type": "text", "title": "About", "text": "This is a data-only plugin." },
      { "type": "button", "label": "List tabs", "action": { "type": "list-tabs" } }
    ]
  }
}
```

## UI sections

- `text`: `title?`, `text`
- `input`: `id`, `label`, `placeholder?`, `defaultValue?`, `multiline?`
- `output`: `id`, `label?`
- `button`: `label`, `action`

All text is inserted with `textContent`. Package-supplied HTML is not accepted.

## Allowlisted actions and capabilities

| Action | Required capabilities | Behaviour |
|---|---|---|
| `show-message` | none | Show a static message |
| `list-tabs` | `tabs` | List browser tab metadata |
| `open-url` | `tabs` | Open an HTTP / HTTPS URL |
| `page-info` | `browser-automation-api`, `optional-host-permissions` | Read the active page metadata |
| `find-elements` | `browser-automation-api`, `optional-host-permissions` | Find matching DOM elements |
| `read-text` | `browser-automation-api`, `optional-host-permissions` | Read text from one matching element |
| `fill-element` | `browser-automation-api`, `optional-host-permissions` | Fill one element after explicit confirmation |

`find-elements`, `read-text` and `fill-element` require either a static `selector` or a `selectorFrom` that references an earlier input section. `fill-element` also requires a static `value` or `valueFrom` input field.

The optional host permission prompt is triggered only after the user clicks the corresponding plugin action. No host permission is silently added during package import.

## Dependencies

`dependencies` is an optional object. Each dependency value supports either an exact version or a minimum version:

```json
{
  "dependencies": {
    "browser-automation": ">=1.5.0",
    "another-plugin": "1.2.0"
  }
}
```

Dependencies must already be installed, enabled and version-compatible before the plugin can activate. Cycles are rejected.

## Install, update, rollback and uninstall

- First install registers the declarative plugin and saves its package metadata.
- A package update must have a higher `x.y.z` version. Up to five previous versions are retained.
- Rollback switches to the most recent saved version.
- Uninstall removes the package and its history, but deliberately preserves `lb.plugin.<id>.*` plugin settings data.
- Reimporting a package after uninstall can restore its plugin metadata; its prior scoped settings remain available.

## Security notes

- The package hash is a SHA-256 integrity fingerprint where Web Crypto is available. It is not a publisher signature.
- V1.7 does not verify publisher identity or provide a signed marketplace.
- Third-party executable JavaScript is not supported by ZIP import. Reviewed source-code plugins must be statically packaged into the extension and reloaded.
- The host action allowlist is intentionally small. There is no arbitrary script, raw HTML, click, payment, purchase, deletion, cookie or credential action.
