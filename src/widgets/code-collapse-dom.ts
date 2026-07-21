import { getIcon } from "obsidian";
import { button, div, span } from "../utils/dom";

/**
 * DOM builder for a CodeCollapse widget — Nuxt UI's ProseCodeCollapse
 * (src/theme/prose/code-collapse.ts).
 *
 * The root is a muted wrapper; the member blocks (rendered by the caller
 * into `.omdc-collapse-body`) keep their own card chrome, and a footer bar
 * floats over the bottom of the wrapper carrying the toggle button.
 * Collapsed, the wrapper clips the blocks to a preview window and the
 * footer fades the code out behind the button; expanded, the blocks show
 * in full and the footer goes transparent. The button reads Nuxt UI's
 * locale strings ("Expand code" / "Collapse code", `{text} {name}` with
 * name "code") and its chevron-down rotates 180° while open.
 *
 * @returns `{ container, footer }` — the caller appends the body between
 * them (`container > body + footer`, matching the source order), and owns
 * placing the whole widget into its host.
 */
export function buildCodeCollapseDom(opts: { expanded?: boolean } = {}): {
	container: HTMLElement;
	footer: HTMLElement;
	setExpanded: (expanded: boolean) => void;
} {
	const container = div("omdc-code-collapse");
	const footer = div("omdc-collapse-footer");
	const trigger = button("omdc-collapse-trigger", "Toggle code");

	const chevron = getIcon("chevron-down");
	if (chevron) {
		chevron.classList.add("omdc-collapse-chevron");
		trigger.appendChild(chevron);
	}
	const label = span("omdc-collapse-label");
	trigger.appendChild(label);
	footer.appendChild(trigger);

	let expanded = !!opts.expanded;
	const setExpanded = (on: boolean): void => {
		expanded = on;
		container.toggleClass("omdc-code-collapse--expanded", expanded);
		trigger.setAttribute("data-state", expanded ? "open" : "closed");
		trigger.setAttribute("aria-expanded", String(expanded));
		label.textContent = expanded ? "Collapse code" : "Expand code";
	};
	trigger.addEventListener("click", (evt) => {
		evt.preventDefault();
		setExpanded(!expanded);
	});
	setExpanded(expanded);

	return { container, footer, setExpanded };
}
