import { MarkdownRenderChild, MarkdownRenderer } from "obsidian";
import type { ContainerRenderInput } from "./container-render";
import { div, isCodeBlock, isProcessed } from "../utils/dom";
import { fenceLineNear, getSourceMap } from "../parser/source-map";
import { CodeBlockRenderer } from "./code-block";

/**
 * Render a `::steps` container as a numbered step-by-step list (Reading
 * View), following Nuxt UI's Steps component: a left guide line, and each
 * heading of the configured level becomes a numbered circle overlapping the
 * line. The numbers are CSS counters (`.omdc-step-title::before`), exactly
 * like Nuxt UI's theme does it — no markup per step is needed.
 *
 * The container's whole body is arbitrary Markdown, rendered with Obsidian's
 * own renderer so prose keeps its rendering (links, formatting, other
 * plugins) and inner code blocks are enhanced from their fence info.
 */

const DEFAULT_STEP_LEVEL = 3;
const MIN_STEP_LEVEL = 1;
const MAX_STEP_LEVEL = 6;

/** The `level` prop (`:::steps{level="4"}`), clamped to 1–6; defaults to 3. */
function stepLevelOf(props: Record<string, string | boolean> | undefined): number {
	const raw = props?.level;
	const n =
		typeof raw === "number"
			? raw
			: typeof raw === "string" && raw.trim() !== ""
				? Number.parseInt(raw, 10)
				: Number.NaN;
	if (Number.isNaN(n)) return DEFAULT_STEP_LEVEL;
	return Math.min(MAX_STEP_LEVEL, Math.max(MIN_STEP_LEVEL, n));
}

/**
 * Render the region's body into `input.host`. Returns true if a widget was
 * built (the body holds content).
 */
export function renderSteps(input: ContainerRenderInput): boolean {
	const { body, host, env } = input;
	if (!body.trim()) return false;

	const level = stepLevelOf(input.model.props);
	const container = div("omdc-steps");
	// The widget must be in place before the body is rendered: rendering runs
	// the markdown post-processors, this plugin's included, which must find
	// the content inside the container.
	host.appendChild(container);
	const holder = new MarkdownRenderChild(container);
	env.owner.addChild(holder);
	try {
		MarkdownRenderer.render(env.app, body, container, env.ctx.sourcePath, holder).catch((e) => {
			console.warn("[obsidian-mdc] steps body render failed:", e);
		});
	} catch (e) {
		console.warn("[obsidian-mdc] steps body render failed:", e);
		return false;
	}

	// Headings of the configured level become step titles — the CSS renders
	// their number in a circle over the guide line.
	for (const heading of container.findAll("h1, h2, h3, h4, h5, h6")) {
		heading.toggleClass("omdc-step-title", Number(heading.tagName[1]) === level);
	}

	// Code blocks inside the body: the nested post-processor run skips them
	// (they sit inside the opener's section, marked as a container host), so
	// this is the one chance to enhance them — with their fence info from the
	// body source, since a nested render has no section information.
	const map = getSourceMap(body);
	for (const pre of container.findAll("pre")) {
		if (!isCodeBlock(pre) || isProcessed(pre)) continue;
		const code = pre.querySelector(":scope > code");
		const line = fenceLineNear(map, 0, map.lines.length - 1, code?.textContent ?? "");
		const info = line === -1 ? "" : map.fenceInfo[line];
		holder.addChild(new CodeBlockRenderer(pre, env.settings, env.ctx, info ? { info } : {}));
	}
	return true;
}
