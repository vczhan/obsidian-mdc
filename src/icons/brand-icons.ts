/**
 * Brand icons (colored) for common languages and dev tools.
 *
 * Obsidian's built-in `getIcon` only knows lucide names and renders them in a
 * single `currentColor`, which can't represent official brand colors. This
 * module ships a curated table of SVG path data (from `simple-icons`, see
 * `brand-data.ts`) plus each brand's official color, so filenames like
 * `app.vue`, `vite.config.ts` or `package.json` can show a recognizable
 * colored logo instead of a generic `file-code` glyph.
 *
 * Matching precedence (highest first):
 *   1. Basename exact match   — e.g. `package.json` → npm, `Dockerfile` → docker
 *   2. Basename prefix match  — e.g. `vite.config.ts` → vite, `nuxt.config.ts` → nuxt
 *   3. Extension match        — e.g. `.ts` → typescript, `.vue` → vue
 *
 * Anything not matched here falls through to the lucide-based lookup in
 * `file-icons.ts`, so coverage and appearance are strictly additive.
 */

import { getExtension } from "../parser/meta";
import { BRAND_ICONS, type BrandIconKey } from "./brand-data";

const SVG_NS = "http://www.w3.org/2000/svg";

/** Extension → brand icon key. */
const EXTENSION_TO_BRAND: Record<string, BrandIconKey> = {
	// JS family — `.jsx`/`.tsx` are React files: they get the React logo, which
	// is the recognizable mark for them (the ecosystems that write JSX/TSX).
	js: "javascript",
	mjs: "javascript",
	cjs: "javascript",
	jsx: "react",
	// TS family
	ts: "typescript",
	mts: "typescript",
	cts: "typescript",
	tsx: "react",
	// Frameworks
	vue: "vue",
	svelte: "svelte",
	astro: "astro",
	// Styles
	css: "css",
	scss: "sass",
	less: "css",
	// Markup
	html: "html",
	htm: "html",
	// Data / API
	graphql: "graphql",
	gql: "graphql",
	// Systems languages
	py: "python",
	go: "go",
	java: "java",
	php: "php",
	rb: "ruby",
	kt: "kotlin",
	swift: "swift",
	dart: "dart",
	rs: "rust",
	c: "c",
	h: "c",
	cpp: "cpp",
	cc: "cpp",
	cxx: "cpp",
	hpp: "cpp",
	cs: "csharp",
	// Shell
	sh: "bash",
	bash: "bash",
	zsh: "bash",
};

/** Basename exact-match → brand icon key (case-insensitive). */
const BASENAME_TO_BRAND: Record<string, BrandIconKey> = {
	// — Lockfiles / config files (matched by full basename) —
	// npm
	"package.json": "npm",
	"package-lock.json": "npm",
	"npm-shrinkwrap.json": "npm",
	".npmrc": "npm",
	// pnpm
	"pnpm-lock.yaml": "pnpm",
	"pnpm-workspace.yaml": "pnpm",
	// yarn
	"yarn.lock": "yarn",
	".yarnrc.yml": "yarn",
	// bun
	"bun.lockb": "bun",
	"bunfig.toml": "bun",
	"bun.lock": "bun",
	// babel
	".babelrc": "babel",
	".babelrc.json": "babel",
	".babelrc.js": "babel",
	".babelrc.cjs": "babel",
	".babelrc.mjs": "babel",
	"babel.config.json": "babel",
	"babel.config.js": "babel",
	"babel.config.cjs": "babel",
	"babel.config.mjs": "babel",
	// containers / VCS
	dockerfile: "docker",
	".dockerignore": "docker",
	".gitignore": "git",

	// — Bare tool / language names —
	// These are the typical labels used inside code-group tabs, e.g.
	//   ```bash [pnpm]
	// where the "filename" is literally "pnpm". Matching the bare name lets
	// these tabs pick up a brand icon without a real file extension.
	// Dev tools
	pnpm: "pnpm",
	npm: "npm",
	yarn: "yarn",
	bun: "bun",
	vite: "vite",
	vitest: "vitest",
	webpack: "webpack",
	rollup: "rollup",
	esbuild: "esbuild",
	babel: "babel",
	deno: "deno",
	node: "nodejs",
	nodejs: "nodejs",
	docker: "docker",
	git: "git",
	nginx: "nginx",
	tailwind: "tailwind",
	tailwindcss: "tailwind",
	// Frameworks
	vue: "vue",
	react: "react",
	svelte: "svelte",
	solid: "solid",
	angular: "angular",
	astro: "astro",
	next: "next",
	nextjs: "next",
	nuxt: "nuxt",
	// Languages (short + full forms, both commonly used as tab labels)
	js: "javascript",
	javascript: "javascript",
	ts: "typescript",
	typescript: "typescript",
	c: "c",
	cpp: "cpp",
	"c++": "cpp",
	cs: "csharp",
	"c#": "csharp",
	csharp: "csharp",
	go: "go",
	golang: "go",
	java: "java",
	php: "php",
	py: "python",
	python: "python",
	rb: "ruby",
	ruby: "ruby",
	kt: "kotlin",
	kotlin: "kotlin",
	swift: "swift",
	dart: "dart",
	rs: "rust",
	rust: "rust",
	css: "css",
	scss: "sass",
	sass: "sass",
	less: "css",
	html: "html",
	graphql: "graphql",
	gql: "graphql",
	bash: "bash",
	sh: "bash",
	shell: "bash",
	zsh: "bash",
};

/**
 * Basename prefix → brand icon key. A filename whose stem (basename without the
 * last extension) starts with one of these prefixes matches. Covers config
 * files like `vite.config.ts`, `nuxt.config.ts`, `docker-compose.yml`, …
 *
 * Kept as an array of tuples and iterated rather than a Record so we can match
 * by prefix rather than exact key.
 */
const BASENAME_PREFIX_TO_BRAND: Array<[prefix: string, key: BrandIconKey]> = [
	["vite.config", "vite"],
	["vitest.config", "vitest"],
	["webpack.config", "webpack"],
	["webpack.common", "webpack"],
	["webpack.dev", "webpack"],
	["webpack.prod", "webpack"],
	["rollup.config", "rollup"],
	["nuxt.config", "nuxt"],
	["next.config", "next"],
	["astro.config", "astro"],
	["svelte.config", "svelte"],
	["vue.config", "vue"],
	["tailwind.config", "tailwind"],
	["docker-compose", "docker"],
	["dockerfile", "docker"],
	["nginx", "nginx"],
];

/**
 * Resolve a brand icon key for a filename, or null if no brand applies.
 *
 * Precedence: basename-exact > basename-prefix > extension. Lowercased.
 *
 * "filename" here is loosely defined — in code-group tabs it's really the
 * bracket label (e.g. `[pnpm]` → "pnpm", or the block's language when it has
 * no filename), not a path. The basename-exact table therefore also includes
 * bare tool/language names so tabs render with their brand icon.
 */
export function brandIconForFile(filename: string): BrandIconKey | null {
	if (!filename) return null;
	const lower = filename.toLowerCase();
	const base = lower.slice(lower.lastIndexOf("/") + 1);

	// 1. Exact basename match (package.json, yarn.lock, Dockerfile, …).
	if (BASENAME_TO_BRAND[base]) return BASENAME_TO_BRAND[base];

	// 2. Basename prefix match (vite.config.*, nuxt.config.*, …). Match against
	//    the basename with one trailing extension stripped, so `vite.config.ts`
	//    reduces to `vite.config` and matches.
	const dot = base.lastIndexOf(".");
	if (dot > 0) {
		const stem = base.slice(0, dot);
		for (const [prefix, key] of BASENAME_PREFIX_TO_BRAND) {
			if (stem === prefix) return key;
		}
	}

	// 3. Extension match (.ts → typescript, .vue → vue, …).
	const ext = getExtension(filename);
	return EXTENSION_TO_BRAND[ext] ?? null;
}

/**
 * Build a colored brand-icon `<svg>` for a filename.
 *
 * Returns null if no brand icon matches, so callers can fall back to a lucide
 * glyph. The returned element uses an explicit `fill` (the brand color) rather
 * than `currentColor`, so it renders in color regardless of theme.
 */
export function buildBrandIcon(filename: string): SVGSVGElement | null {
	const key = brandIconForFile(filename);
	if (!key) return null;
	const icon = BRAND_ICONS[key];
	if (!icon) return null;

	const svg = document.createElementNS(SVG_NS, "svg");
	svg.setAttribute("viewBox", "0 0 24 24");
	svg.setAttribute("aria-hidden", "true");

	const path = document.createElementNS(SVG_NS, "path");
	path.setAttribute("d", icon.path);
	path.setAttribute("fill", icon.color);
	svg.appendChild(path);

	return svg;
}
