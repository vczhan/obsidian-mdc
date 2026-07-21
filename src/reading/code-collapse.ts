import type { ContainerRenderInput } from "./container-render";
import { renderMemberBlock } from "./container-render";
import { div } from "../utils/dom";
import { buildCodeCollapseDom } from "../widgets/code-collapse-dom";

/**
 * Render a `::code-collapse` container as Nuxt UI's ProseCodeCollapse
 * (Reading View): the member blocks render as normal enhanced cards inside
 * a muted wrapper, and a floating footer carries the toggle that clips the
 * blocks to a preview window while collapsed.
 *
 * Returns true if a widget was built.
 */
export function renderCodeCollapse(input: ContainerRenderInput): boolean {
	const { blocks, host, env } = input;
	if (blocks.length === 0) return false;

	const { container, footer } = buildCodeCollapseDom({ expanded: false });
	const body = div("omdc-collapse-body");
	container.appendChild(body);
	container.appendChild(footer);
	// The widget must be in place before its blocks are rendered: rendering a
	// block runs the markdown post-processors, this plugin's included, which
	// must find the block inside the container.
	host.appendChild(container);

	// Blocks keep their own filename headers — the footer owns the toggle.
	for (const block of blocks) {
		renderMemberBlock(block, body, env);
	}
	return true;
}
