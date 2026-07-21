/**
 * Container / block-component parser for comark `::name{props} ... ::` syntax.
 *
 * comark accepts any number of leading colons >= 2 for both opening and
 * closing markers (`::` and `:::` are equivalent). Nesting is resolved by
 * matching opening/closing markers — adding extra colons is an optional
 * visual convention, not a syntactic requirement.
 *
 * In Obsidian's rendered HTML, a line like `::code-group` becomes a `<p>`
 * text node, so callers operate on plain text lines rather than a tokenizer.
 *
 * This module knows only the *syntax* of a container opener. Whether a given
 * name is one we render is decided by an injected validator (see
 * {@link setNameValidator}) — at runtime the validator delegates to the
 * directive registry (`src/containers/registry.ts`), so new directives can be
 * added without touching this parser. The built-in list below is the fallback
 * used when no validator has been injected (e.g. in the standalone parser
 * self-test, which doesn't load the plugin).
 */

/** Built-in container component names recognised by this plugin. */
export const CONTAINER_NAMES = ["code-group", "code-tree", "code-collapse", "steps"] as const;

/** Result of matching a container opening marker line. */
export interface BlockOpen {
	/** Component name, e.g. "code-group". */
	name: string;
	/** Number of leading colons (>= 2). */
	colons: number;
	/** Raw props string inside `{...}` (without braces), may be empty. */
	propsRaw: string;
}

const OPEN_RE = /^(:{2,})\s*([\w-]+)\s*(\{[^}]*\})?\s*$/;
const CLOSE_RE = /^(:{2,})\s*$/;

/**
 * Validator injected at runtime by the directive registry. Returns true if a
 * directive name should be treated as a renderable container. When null (the
 * default), the built-in {@link CONTAINER_NAMES} list is used instead — this
 * keeps the parser self-contained and unit-testable without loading the plugin.
 */
let nameValidator: ((name: string) => boolean) | null = null;

/**
 * Inject the runtime name validator (called once from
 * `src/containers/index.ts` during plugin load). Pass null to reset to the
 * built-in list.
 */
export function setNameValidator(fn: ((name: string) => boolean) | null): void {
	nameValidator = fn;
}

/** Detect a container opening line. Returns null if not an opener. */
export function matchBlockOpen(line: string): BlockOpen | null {
	const m = line.match(OPEN_RE);
	if (!m) return null;
	return {
		name: m[2],
		colons: m[1].length,
		propsRaw: m[3] ? m[3].slice(1, -1) : "",
	};
}

/** Detect a container closing line. Returns the colon count, or null. */
export function matchBlockClose(line: string): { colons: number } | null {
	const m = line.match(CLOSE_RE);
	if (!m) return null;
	return { colons: m[1].length };
}

/**
 * Is the given component name one we should render?
 *
 * Uses the injected runtime validator when available (so the registry can
 * recognise dynamically-registered directives); otherwise falls back to the
 * built-in list.
 */
export function isContainerName(name: string): boolean {
	if (nameValidator) return nameValidator(name);
	return (CONTAINER_NAMES as readonly string[]).includes(name);
}

/**
 * Parse a props string like `defaultValue="app/app.config.ts" theme="dark"`
 * into a key→value map. Values may be quoted ("..." or '...') or bare tokens.
 * Boolean props (no `=`) map to `true`.
 *
 * This is a small subset of comark's attribute syntax — sufficient for the
 * props our containers use (defaultValue, etc.).
 */
export function parseBlockProps(raw: string): Record<string, string | boolean> {
	const result: Record<string, string | boolean> = {};
	if (!raw) return result;

	// Tokenise by walking the string; respects quoted values.
	let i = 0;
	while (i < raw.length) {
		// skip whitespace
		while (i < raw.length && /\s/.test(raw[i])) i++;
		if (i >= raw.length) break;

		// read key ([\w-]+)
		const keyStart = i;
		while (i < raw.length && /[\w-]/.test(raw[i])) i++;
		const key = raw.slice(keyStart, i);
		if (!key) {
			i++;
			continue;
		}

		// optional ="value"
		while (i < raw.length && /\s/.test(raw[i])) i++;
		if (raw[i] === "=") {
			i++; // skip =
			while (i < raw.length && /\s/.test(raw[i])) i++;
			const quote = raw[i];
			if (quote === '"' || quote === "'") {
				i++;
				const valStart = i;
				while (i < raw.length && raw[i] !== quote) i++;
				result[key] = raw.slice(valStart, i);
				if (raw[i] === quote) i++;
			} else {
				// bare value until whitespace
				const valStart = i;
				while (i < raw.length && !/\s/.test(raw[i])) i++;
				result[key] = raw.slice(valStart, i);
			}
		} else {
			result[key] = true;
		}
	}
	return result;
}

/**
 * Recognised container opener result: parsed name + props. The name is a
 * plain string so dynamically-registered directives are representable; use
 * {@link isContainerName} or the registry to narrow to known containers.
 */
export interface ContainerOpen extends BlockOpen {
	name: string;
	props: Record<string, string | boolean>;
}

/**
 * If the line is an opening marker for a recognised container, return a
 * fully-parsed descriptor; otherwise null. "Recognised" is decided by
 * {@link isContainerName} (runtime registry, falling back to the built-in list).
 */
export function matchContainer(line: string): ContainerOpen | null {
	const open = matchBlockOpen(line);
	if (!open || !isContainerName(open.name)) return null;
	return {
		...open,
		props: parseBlockProps(open.propsRaw),
	};
}

// Which lines and code blocks fall inside a container is resolved by
// `src/parser/source-map.ts`, which builds the container regions of a whole
// document from its source text.
