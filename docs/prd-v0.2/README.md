# Baigong（原 AI Global Workbench）· PRD v0.2 + HTML Prototype

> 历史需求稿，正文沿用当时的产品名与示例路径；现行产品名为「百工台 · Baigong」。

## Files
- `PRD_v0.2.md` — editable Markdown requirements document. The user-provided AuraDEX UI reference is embedded via `assets/ui_reference.png`.
- `PRD_v0.2.docx` — Word version of the requirements document with the reference image embedded.
- `prototype/index.html` — standalone interactive HTML prototype.
- `assets/ui_reference.png` — original UI reference image supplied in the conversation.

## Run the prototype
Open `prototype/index.html` directly in a modern desktop browser. No build tools or network connection are required.

## Prototype boundaries
This is a front-end interaction prototype only. Launch/stop operations are simulated in browser memory. It does not execute local programs, scan disks, write SQLite, or connect to MCP. Those capabilities require the future desktop shell and local core.

## Confirmed decisions
- Hybrid architecture: desktop shell + web UI + local core.
- Mixed software registration: new portable apps use the standardized workbench folders; existing apps can be registered from external paths without moving them.
- Visual direction follows the provided AuraDEX reference: dark translucent surfaces, left navigation, top action area, category filters and resource cards.
