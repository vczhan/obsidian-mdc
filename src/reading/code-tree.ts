import type { ContainerRenderInput } from "./container-render";
import { renderMemberBlock } from "./container-render";
import { div } from "../utils/dom";
import { buildCodeTreeDom } from "../widgets/code-tree-dom";
import { defaultActiveIndex } from "../container-model";

/**
 * Render a `::code-tree` container as an IDE-style file tree + code view
 * (Reading View). The tree sidebar uses the shared {@link buildCodeTreeDom};
 * the right-hand code panels are Reading-View-specific DOM.
 *
 * Returns true if a widget was built.
 */
export function renderCodeTree(input: ContainerRenderInput): boolean {
	const { model, blocks, host, env } = input;
	if (blocks.length === 0) return false;

	const view = div("omdc-tree-view");
	const active0 = defaultActiveIndex(model);
	const panelEls = blocks.map(() => {
		const panel = div("omdc-tree-panel");
		view.appendChild(panel);
		return panel;
	});

	const tree = buildCodeTreeDom(model, env.settings, {
		activeIndex: active0,
		onSelect: (index) => {
			panelEls.forEach((panel, i) => panel.toggleClass("omdc-tree-panel--active", i === index));
			// Tree items carry data-omdc-index (the source-order block index);
			// match by it rather than by DOM position, since items are rendered
			// alphabetically while panels are in source order.
			tree.findAll(".omdc-tree-item").forEach((item) => {
				item.toggleClass("omdc-tree-item--active", Number(item.dataset.omdcIndex) === index);
			});
		},
	});
	panelEls.forEach((panel, i) => panel.toggleClass("omdc-tree-panel--active", i === active0));

	const container = div("omdc-code-tree");
	container.appendChild(tree);
	container.appendChild(view);
	// The widget must be in place before its blocks are rendered: rendering a
	// block runs the markdown post-processors, this plugin's included, which
	// must find the block inside the container.
	host.appendChild(container);

	blocks.forEach((block, i) => renderMemberBlock(block, panelEls[i], env));
	return true;
}
