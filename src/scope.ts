import type { MarkdownPostProcessorContext } from "obsidian";
import type { ObsidianMdcSettings, ScopeMode } from "./settings";

/**
 * Scope control — decide whether the plugin should enhance the note currently
 * being rendered, based on the configured {@link ScopeMode}.
 *
 * This pure variant takes just the path + frontmatter, so it can be reused by
 * both the Reading View post-processor (which has a `MarkdownPostProcessorContext`)
 * and the CM6 Live Preview extension (which gets the file via `editorInfoField`
 * and frontmatter via `app.metadataCache`).
 */
export function shouldProcessFile(
	sourcePath: string,
	frontmatter: Record<string, unknown> | null | undefined,
	settings: ObsidianMdcSettings,
): boolean {
	const mode: ScopeMode = settings.scopeMode;

	if (mode === "all") return true;

	if (mode === "folders") {
		const folders = (settings.scopeFolders || "")
			.split(",")
			.map((f) => f.trim().replace(/\/+$/g, ""))
			.filter(Boolean);
		if (folders.length === 0) return true; // nothing configured → treat as all
		const path = sourcePath || "";
		return folders.some((f) => path === f || path.startsWith(f + "/"));
	}

	if (mode === "frontmatter") {
		const key = settings.scopeFrontmatterKey || "comark";
		return !!frontmatter && frontmatter[key] === true;
	}

	return true;
}

/**
 * Reading-View wrapper around {@link shouldProcessFile}. Reads the path and
 * frontmatter from the post-processor context.
 *
 * Returning false here causes the post-processor to early-exit, so notes
 * outside scope pay zero cost.
 */
export function shouldProcess(ctx: MarkdownPostProcessorContext, settings: ObsidianMdcSettings): boolean {
	return shouldProcessFile(ctx.sourcePath, ctx.frontmatter as Record<string, unknown> | null, settings);
}
