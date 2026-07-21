import { getIcon } from "obsidian";
import { getExtension } from "../parser/meta";
import { buildBrandIcon } from "./brand-icons";

/**
 * File-type icons.
 *
 * We map extensions to Obsidian's built-in lucide icon names (via `getIcon`).
 * Where no specific icon exists, we fall back to a generic "file" icon so the
 * layout stays consistent. The mapping favours the file types most commonly
 * shown in code-group / code-tree blocks (web & config languages).
 */
const EXTENSION_TO_ICON: Record<string, string> = {
	// JS / TS family
	ts: "file-code",
	tsx: "file-code",
	js: "file-code",
	jsx: "file-code",
	mjs: "file-code",
	cjs: "file-code",
	vue: "file-code",
	svelte: "file-code",
	// Styles
	css: "file-code",
	scss: "file-code",
	less: "file-code",
	// Markup / docs
	html: "file-code",
	xml: "file-code",
	svg: "image",
	md: "file-text",
	mdc: "file-text",
	markdown: "file-text",
	// Data / config
	json: "file-json",
	jsonc: "file-json",
	yaml: "file-code",
	yml: "file-code",
	toml: "file-code",
	ini: "settings",
	env: "settings",
	// Shell
	sh: "terminal",
	bash: "terminal",
	zsh: "terminal",
	fish: "terminal",
	ps1: "terminal",
	bat: "terminal",
	// Systems languages
	py: "file-code",
	rb: "file-code",
	go: "file-code",
	rs: "file-code",
	java: "file-code",
	kt: "file-code",
	c: "file-code",
	h: "file-code",
	cpp: "file-code",
	cc: "file-code",
	hpp: "file-code",
	cs: "file-code",
	php: "file-code",
	swift: "file-code",
	dart: "file-code",
	// Misc
	sql: "database",
	db: "database",
	graphql: "file-code",
	gql: "file-code",
	dockerfile: "file-code",
	txt: "file-text",
	log: "file-text",
	png: "image",
	jpg: "image",
	jpeg: "image",
	gif: "image",
	webp: "image",
	ico: "image",
	pdf: "file-text",
	zip: "file-archive",
	tar: "file-archive",
	gz: "file-archive",
};

/** Special-case basenames that should override extension lookup. */
const BASENAME_TO_ICON: Record<string, string> = {
	dockerfile: "file-code",
	makefile: "file-code",
	"package.json": "file-json",
	"tsconfig.json": "file-json",
	"package-lock.json": "file-json",
	"pnpm-lock.yaml": "file-json",
	"yarn.lock": "file-json",
};

/** Resolve a lucide icon name for a filename, or null if none suitable. */
export function iconForFile(filename: string): string | null {
	if (!filename) return null;
	const lower = filename.toLowerCase();
	const base = lower.slice(lower.lastIndexOf("/") + 1);
	if (BASENAME_TO_ICON[base]) return BASENAME_TO_ICON[base];
	const ext = getExtension(filename);
	return EXTENSION_TO_ICON[ext] ?? null;
}

/**
 * Build an icon element for a filename. Returns null if the icon should not be
 * shown (e.g. unknown icon) — callers decide whether to render a fallback.
 *
 * Resolution order:
 *   1. Brand icon (colored, e.g. the TS / Vite / npm logo) — see brand-icons.
 *   2. Lucide icon via Obsidian's `getIcon` (single-color, `currentColor`).
 *
 * The returned element always carries `.omdc-file-icon` so existing size rules
 * apply regardless of which path produced it.
 */
export function buildFileIcon(filename: string): SVGSVGElement | null {
	// 1. Prefer a colored brand icon when one matches the filename.
	const brand = buildBrandIcon(filename);
	if (brand) {
		brand.classList.add("omdc-file-icon");
		return brand;
	}

	// 2. Fall back to a lucide glyph.
	const iconName = iconForFile(filename);
	if (!iconName) return null;
	const icon = getIcon(iconName);
	if (!icon) return null;
	icon.classList.add("omdc-file-icon");
	return icon;
}
