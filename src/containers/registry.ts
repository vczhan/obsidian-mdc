import type { ObsidianMdcSettings } from "../settings";
import type { ContainerRenderInput } from "../reading/container-render";

/**
 * Directive registry — the extension point for `::name{props}` containers.
 *
 * The parser (`src/parser/container.ts`) only knows the *syntax* of a
 * container opener (`::name{...}`). Whether a given name is something we
 * should render is decided here, at runtime, by looking up the registry.
 *
 * Built-in containers (code-group / code-tree / code-collapse) are registered
 * in {@link ../containers/index.ts} at plugin load. Future MDC directives
 * (`::tabs`, `::steps`, `::card`, ...) can be added by calling
 * {@link registerContainer} without touching the parser or the dispatcher.
 */

/**
 * A renderable container component: a directive name, the setting that gates
 * it, and the Reading-View renderer that turns its source into a widget.
 */
export interface ContainerComponent {
	/** Directive name, e.g. `"code-group"`. Matched verbatim against the opener. */
	name: string;
	/**
	 * Settings key that gates this component. When set, the component is only
	 * rendered when `settings[key]` is truthy. Omit for an always-on component.
	 */
	settingKey?: keyof ObsidianMdcSettings;
	/**
	 * Reading-View render entry point: builds the widget inside `input.host`
	 * from the container's source. Returns true if a widget was built (so the
	 * dispatcher keeps the container registered); false to leave the opener
	 * as plain text.
	 */
	render: (input: ContainerRenderInput) => boolean;
	/**
	 * Whether the component is worth rendering only when the region holds at
	 * least one fenced code block. Defaults to true (the code containers);
	 * content containers like `steps` set it to false — their body is
	 * arbitrary Markdown and may hold no code at all.
	 */
	requiresBlocks?: boolean;
	/**
	 * Whether the component consumes the region's whole body as content, not
	 * just its fenced blocks. While such a widget exists, every section
	 * between the markers hides its own copy — the widget renders the body
	 * from source itself (see `main.ts`'s content-member handling).
	 */
	consumesContent?: boolean;
}

const registry = new Map<string, ContainerComponent>();

/**
 * Register a container component. If a component with the same name already
 * exists, it is replaced (last-registered-wins), which lets tests or future
 * overrides swap behaviour without restarting.
 */
export function registerContainer(comp: ContainerComponent): void {
	registry.set(comp.name, comp);
}

/** Look up a registered component by directive name. */
export function getContainer(name: string): ContainerComponent | undefined {
	return registry.get(name);
}

/** Is the given directive name registered? */
export function isRegisteredContainer(name: string): boolean {
	return registry.has(name);
}
