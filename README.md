# Obsidian MDC — comark-style Code Blocks

Enhance Obsidian's Markdown code blocks with the **comark / Nuxt Content / MDC / VitePress**
syntax: filename headers with file-type icons, line highlighting (info-string and inline
`// [!code ...]` markers), line numbers, copy buttons, diff colours, and the
`::: code-group` / `::code-tree` / `::code-collapse` container widgets.

The plugin is **syntax-compatible with comark / VitePress** — your notes stay valid
Markdown, and without the plugin installed the content degrades gracefully (containers
become plain text, code blocks still render normally).

> **Reading View** supports everything: filename headers, line highlights,
> line numbers, diff, copy buttons, **and** the container widgets (`::code-group`
> tabs, `::code-tree` file tree, `::code-collapse` folds, `::steps` guides).
> **Live Preview** supports single-block enhancements (filename header, line
> highlighting, line numbers, diff, copy button) via CodeMirror 6 extensions;
> container directives render as plain text — switch to Reading View for the
> full UI.
> The floating **`[TOC]`** navigation works in **both** views.
> The syntax is a Markdown superset, so it applies to all `.md` files and stays
> compatible with graph view, backlinks, quick switcher, templates, and mobile.

---

## Features

| Feature | Syntax | Example |
| --- | --- | --- |
| Filename header | `[file.ts]` | `` ```ts [nuxt.config.ts] `` |
| File-type icons | *(automatic, by extension)* | `📄` next to filename |
| Line highlighting | `{1,3-5}` | `` ```ts [file.ts]{2} `` |
| Line highlight (inline) | `// [!code highlight]` | marks a single line |
| Focus (inline) | `// [!code focus]` | highlights line, dims the rest |
| Diff (inline) | `// [!code --]` / `// [!code ++]` | red removed / green added |
| Error / warning (inline) | `// [!code error]` / `// [!code warning]` | red / yellow marker |
| Line numbers | *(setting)* or `:line-numbers` / `:line-numbers=N` | gutter on the left |
| Copy button | *(automatic)* | top-right of every block — Obsidian's own in Reading View; the plugin's in Live Preview, where there is none (can be turned off) |
| Diff colours | `language: diff` | `+` green / `-` red |
| **CodeGroup** (tabs) | `::code-group … ::` | switchable tabs |
| **CodeTree** (file tree) | `::code-tree … ::` | IDE-style tree + code |
| **CodeCollapse** (fold) | `::code-collapse … ::` | collapsible block |
| **Steps** (numbered guide) | `::steps{level="4"} … ::` | numbered step-by-step list |
| **TOC** (floating) | `[TOC]` | "On this page" panel with scroll tracking |

All container markers accept **any number of leading colons ≥ 2** — `::` and `:::::`
are equivalent (matching comark). Adding extra colons is an optional convention for
visually distinguishing nesting depth.

---

## Syntax

### Filename + line highlighting

The info string after the fence supports `lang [filename] {lines} meta`, in any order:

````markdown
```ts [nuxt.config.ts] {2}
export default defineNuxtConfig({
  modules: ['@nuxt/ui'],       // ← line 2 highlighted
  css: ['~/assets/css/main.css']
})
```
````

Line highlights accept comma lists and inclusive ranges:

````markdown
```ts{1,3-5,8}
// lines 1, 3, 4, 5, 8 are highlighted
```
````

If a filename contains a `]`, escape it with `\\]` (comark convention):

````markdown
```ts [weird\]name.ts]
```
````

### Diff

Set the language to `diff` and prefix lines with `+` / `-`:

````markdown
```diff [nuxt.config.ts]
export default defineNuxtConfig({
  modules: [
-   '@nuxt/ui-pro'
+   '@nuxt/ui'
  ]
})
```
````

### VitePress-style line markers

Annotate individual lines directly in the source with `// [!code ...]` (or
`# [!code ...]` for hash-comment languages). The annotation is stripped from the
rendered output:

````markdown
```js
const a = 1
const b = 2 // [!code highlight]
const c = 3 // [!code focus]
const d = 4 // [!code --]
const e = 5 // [!code ++]
const f = 6 // [!code error]
const g = 7 // [!code warning]
```
````

Supported markers: `highlight`, `focus` (dims every other line), `--` / `++`
(diff removed/added), `error`, `warning`.

### Line numbers

Line numbers are off by default; enable them globally in settings, or per block
with the VitePress `:line-numbers` directive:

````markdown
```ts:line-numbers
// gutter starts at 1
```

```ts:line-numbers=2
// gutter starts at 2
```

```ts:no-line-numbers
// no gutter, even if globally enabled
```
````

### CodeGroup — switchable tabs

Wrap multiple code blocks in `::code-group … ::`. Each block's `[filename]` becomes a
tab label. `defaultValue` optionally selects the initially active tab.

````markdown
::code-group

```bash [pnpm]
pnpm add @nuxt/ui
```

```bash [yarn]
yarn add @nuxt/ui
```

```bash [npm]
npm install @nuxt/ui
```

::
````

### CodeTree — file tree + code view

Like CodeGroup, but rendered as a left-hand file tree and a right-hand code pane.
Useful for showing a project's file layout. `defaultValue` picks the initially
selected file.

````markdown
::code-tree{defaultValue="app/app.config.ts"}

```ts [nuxt.config.ts]
export default defineNuxtConfig({
  modules: ['@nuxt/ui']
})
```

```ts [app/app.config.ts]
export default defineAppConfig({
  ui: { colors: { primary: 'sky' } }
})
```

::
````

The widget is capped at **450 px** — longer files scroll inside the code pane.
To change the cap, add a CSS snippet setting the widget's variable:

```css
.omdc-code-tree { --omdc-max-height: 600px; }
```

### Steps — numbered guides

Wrap content in `::steps` (Nuxt UI-compatible). Every heading of the configured
level (`level="2"` … `level="6"`, default 3) becomes a numbered step joined by a
line; everything between the headings is the step's body and renders as normal
Markdown — code blocks keep all their enhancements.

````markdown
::steps{level="4"}

#### Add the module

```ts [nuxt.config.ts]
export default defineNuxtConfig({ modules: ['@nuxt/ui'] })
```

#### Start the dev server

```bash
npm run dev
```

::
````

### CodeCollapse — collapsible code preview

Wrap a (typically long) code block to make it collapsible, Nuxt UI's
`ProseCodeCollapse`: collapsed, the block shows as a preview clipped at 200px
with an **Expand code** button floating over a fade-out; expanded, the full
code shows (scrolling internally past 80vh) with a **Collapse code** button at
its foot. Collapsed by default.

````markdown
::code-collapse

```css [main.css]
@import "tailwindcss";
@import "@nuxt/ui";
```

::
````

### Table of contents — `[TOC]`

Declare `[TOC]` on a line of its own — conventionally right after the frontmatter —
to get a floating **"On this page"** navigation, Nuxt UI's `ContentToc` with its
`circuit` highlight: a top-right panel listing the note's headings (H2 up to the
configured depth) as a nested list beside a rail that bends with the nesting, an
accent segment on the rail, and click-to-jump.

```markdown
---
title: My note
---

[TOC]

## First section

### Subsection

## Second section
```

- Works in **Reading View and Live Preview**. Reading View hides the marker;
  Live Preview keeps the line visible (dimmed) so it stays editable.
- **Every heading that is on screen is highlighted** — its row and the stretch of
  rail behind it — so several rows light up at once, like Nuxt UI's docs. Inside
  a long section with no heading on screen, the heading of the section being read
  stays lit instead.
- The panel appears only when the note has headings to list, and respects the
  plugin's scope settings.
- Case-insensitive (`[toc]` works too). Frontmatter and fenced code are skipped,
  so a literal `[TOC]` inside a code block never triggers anything.
- A note whose headings are all H1s lists those; otherwise H2 is the top level.

---

## Installation

### From release

1. Download `main.js`, `manifest.json`, and `styles.css` from the latest release.
2. In your vault, create `.obsidian/plugins/obsidian-mdc/`.
3. Copy the three files into that folder.
4. Settings → Community plugins → enable **MDC Code Blocks**.

### From source

```bash
git clone <this-repo>
cd Obsidian-MDC
npm install
npm run build     # produces main.js
```

Then copy `main.js`, `manifest.json`, `styles.css` into
`.obsidian/plugins/obsidian-mdc/` and enable the plugin.

For development with live rebuild:

```bash
npm run dev       # watches src/ and rebuilds main.js on change
```

---

## Settings

Open **Settings → MDC Code Blocks**.

**Scope** — where the plugin is active:

- **All notes** *(default)* — every `.md` file.
- **Specific folders** — only notes under the listed folder paths.
- **Frontmatter flag** — only notes whose frontmatter has the configured key set to `true`:

  ```yaml
  ---
  comark: true
  ---
  ```

**Code blocks** — toggle filename header, file icons, line highlighting, line numbers,
and diff highlighting individually, and the copy button Live Preview adds (Reading
View uses Obsidian's own button, which this setting does not touch). **Auto-indent
on Enter** handles Enter inside code blocks, including those in callouts and
quotes: after `{`, `[` or `(` the new line is indented and an auto-paired closing
bracket moves onto its own line — Obsidian itself starts the new line at column 0
and can only offer tabs or 4 spaces. **Indent width** (2 spaces, 4 spaces or a
tab) is what both Enter and Tab insert.

**Containers** — toggle CodeGroup, CodeTree, CodeCollapse individually.

**Table of contents** — toggle the `[TOC]` panel and pick the deepest heading
level it lists (H2–H3 by default).

---

## Compatibility & design notes

- **Reading View and Live Preview are supported, with different feature sets.**
  - **Reading View** uses a lightweight post-processor that enhances the rendered
    `<pre><code>` DOM (filename header, line wrapping, highlights, copy button,
    diff) and draws the container widgets
    (`::code-group` / `::code-tree` / `::code-collapse`). All container features
    are Reading-View only.
  - **Live Preview** uses CodeMirror 6 extensions for single-block enhancements
    only: a `StateField` locates every `FencedCode` node, a settings `StateField`
    (scope-gated) drives per-line decorations (highlights, line numbers, diff),
    and a further `StateField` places a header widget (filename and a copy
    button) above each block — CodeMirror accepts block widgets from a
    `StateField` only, never from a `ViewPlugin`. A key handler adds Enter
    auto-indent and the Tab width inside code blocks (see Settings), with a
    transaction filter behind it for edits that arrive as transactions rather
    than key presses. Container directives
    render as plain text in Live Preview — switch to Reading View for the
    tabbed/tree/fold UI.
- The two views share the same parsers (`src/parser/`), the same container model
  (`src/container-model.ts`), and (where applicable) the same widget-DOM builders
  (`src/widgets/`).
- The widget chrome follows **Nuxt UI v4's prose themes** (`nuxt/ui`,
  `src/theme/prose/*.ts`): bordered rounded cards, chrome strips in the page
  background colour, rounded "elevated" pills for the active tab / tree row
  (CodeGroup's pill slides, like Nuxt UI's `TabsIndicator`), a left guide line
  for tree children, and neutral highlight bands (`bg-accented/50`) instead of
  accent-coloured line highlights. Colours map from Obsidian's own CSS variables
  (theme/accent-agnostic) to Nuxt UI's semantic tokens.
- The **code surface uses Nuxt UI's `bg-muted` palette** pinned per base theme
  (`--omdc-code-bg`: light `oklch(0.984 0.003 247.858)`, dark
  `oklch(0.279 0.041 260.031)`), composited opaque over the page colour so
  translucent theme tokens can't bleed the desktop through. Delete or override
  those two declarations in a CSS snippet to fall back to the theme's own
  `--code-background`.
- The plugin **does not re-parse** your Markdown with comark — it reads the fence
  info string from source (Reading View via the section's source text; Live
  Preview via the Lezer `CodeInfo` node) and enhances Obsidian's native
  highlighting, preserving syntax colours, internal links, and other plugins'
  work. Reading the whole info string from the source matters: Obsidian keeps only
  its first word in the DOM, which is why `ts [app.vue] {2}` highlights line 2.
- **Containers are drawn from the source, one section at a time.** Obsidian
  renders a note section by section, keeps off-screen sections detached from the
  document, and rebuilds individual sections as you edit. Instead of moving code
  blocks between sections — which none of that survives — the section holding a
  container's opener builds the whole widget itself from the container's source,
  and the sections holding its code blocks hide their own copies. Nothing waits
  on the DOM, so the result does not depend on timing, on which sections are on
  screen, or on how often the note has been re-rendered.
  - Editing a block updates the widget as soon as that block's section
    re-renders; blocks being added or removed are picked up from the document.
  - A container that is never closed, or is switched off in the settings, is left
    as plain text and its code blocks are enhanced on their own.
  - Containers do not nest: an opener inside another container is part of the
    outer one.
  - An opener inside a list or a blockquote, or in a note embedded in another
    note, is left as text — those sections hold more than the opener alone.
- **The `[TOC]` panel is a view-level overlay, not a container.** It mounts on the
  part of the note view that never scrolls (`.markdown-reading-view` /
  `.markdown-source-view`) and therefore stays pinned at the top-right corner
  while the note scrolls. The heading list comes from the metadata cache;
  positions are measured. Reading View only renders the sections near the
  viewport, so the rendered headings are aligned back to the list
  (`alignRenderedHeadings`) and the rest are interpolated between them; Live
  Preview maps the edges of the scroller to document lines through
  CodeMirror's height map (`lineBlockAtHeight`). Which rows light up is one
  shared rule (`tocHighlight`): every heading between the top and bottom of the
  viewport. The rail is drawn from the measured row positions rather than a
  fixed row height, so themes and fonts cannot drift it off the rows. Jumps go
  through `setEphemeralState({ line })` (Reading View) and
  `EditorView.scrollIntoView` (Live Preview). Both views share the marker
  scanner and model (`src/toc/model.ts`) and the panel DOM builder
  (`src/widgets/toc-dom.ts`).
- Settings changes take effect **immediately** in both views (no need to reopen the
  note): Reading View re-renders when a setting is saved; Live Preview receives a
  `setSettings` effect that propagates through the settings `StateField` and
  triggers decoration rebuilds.
- The fence-info and container parsers are unit-tested against comark's SPEC test
  cases (`npm run test:parser` via `scripts/verify-parser.mjs`), which also covers
  how the source is mapped to containers (`src/parser/source-map.ts`).

---

## License

MIT
