/**
 * View-agnostic container model.
 *
 * The Reading View reduces its collected containers to this shape so the
 * widget-DOM builders in `src/widgets/` are decoupled from DOM specifics.
 */

/** A single code block's parsed metadata (no DOM / position coupling). */
export interface CodeBlockModel {
	filename: string;
	language: string;
	highlights: number[];
}

/** A recognised container with its member blocks. */
export interface ContainerModel {
	/** Container component name (`code-group` / `code-tree` / `code-collapse`, or any registered directive). */
	name: string;
	/** Parsed props from the opener (e.g. `{ defaultValue: "x.ts" }`). */
	props: Record<string, string | boolean>;
	/** Member code blocks in source order. */
	blocks: CodeBlockModel[];
}

/**
 * Resolve the initially-active block index for a container, honouring the
 * `defaultValue` prop (matches by filename) and falling back to 0.
 */
export function defaultActiveIndex(model: ContainerModel): number {
	const dv = model.props.defaultValue;
	if (typeof dv === "string") {
		const idx = model.blocks.findIndex((b) => b.filename === dv);
		if (idx >= 0) return idx;
	}
	return 0;
}
