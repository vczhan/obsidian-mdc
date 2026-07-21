/**
 * Parser self-test — verifies our parser output matches comark's documented
 * behaviour, using authoritative test cases drawn from comark's SPEC suite
 * (packages/comark/SPEC/COMARK/*.md) and the @nuxtjs/mdc docs.
 *
 * Run with: npm run test:parser
 * (tsx is a devDependency. The source files import each other without
 * extensions, which Node's built-in type stripping does not resolve.)
 *
 * Not bundled into the plugin — this lives in scripts/ for development only.
 */

// Run the pure parser logic by importing the source directly.
import { parseHighlights } from "../src/parser/highlights.ts";
import { parseMeta, getExtension } from "../src/parser/meta.ts";
import {
	matchBlockOpen,
	matchBlockClose,
	matchContainer,
	parseBlockProps,
	isContainerName,
} from "../src/parser/container.ts";
import { MARKER_RE, markerWordToKind, MARKER_KIND_TO_CLASS } from "../src/parser/line-markers.ts";
import { buildSourceMap, regionAt, regionByOpener, fenceInfoNear } from "../src/parser/source-map.ts";

let passed = 0;
let failed = 0;

function eq(actual, expected) {
	return JSON.stringify(actual) === JSON.stringify(expected);
}

function test(name, actual, expected) {
	if (eq(actual, expected)) {
		passed++;
		console.log(`  ✓ ${name}`);
	} else {
		failed++;
		console.log(`  ✗ ${name}`);
		console.log(`      expected: ${JSON.stringify(expected)}`);
		console.log(`      actual:   ${JSON.stringify(actual)}`);
	}
}

console.log("\n── parseHighlights ──");
test("single line", parseHighlights("2"), [2]);
test("comma list", parseHighlights("1,3,5"), [1, 3, 5]);
test("range", parseHighlights("3-5"), [3, 4, 5]);
test("mixed (comark canonical {1,3-5,8})", parseHighlights("1,3-5,8"), [1, 3, 4, 5, 8]);
test("reverse range", parseHighlights("5-3"), [3, 4, 5]);
test("dedup + sort", parseHighlights("3,3,1,2"), [1, 2, 3]);
test("empty", parseHighlights(""), []);
test("whitespace tolerated", parseHighlights(" 1 , 2 - 3 "), [1, 2, 3]);
test("invalid segment skipped entirely", parseHighlights("abc,2,def-4"), [2]);

console.log("\n── parseMeta (comark canonical examples) ──");
// From @nuxtjs/mdc docs: ```js [file.js]{2} meta-info=val
test("canonical js example", parseMeta("js [file.js]{2} meta-info=val"), {
	language: "js",
	filename: "file.js",
	highlights: [2],
	meta: "meta-info=val",
});
test("language only", parseMeta("ts"), {
	language: "ts",
	filename: "",
	highlights: [],
	meta: "",
});
test("language + filename", parseMeta("ts [nuxt.config.ts]"), {
	language: "ts",
	filename: "nuxt.config.ts",
	highlights: [],
	meta: "",
});
test("language + highlights", parseMeta("ts{2}"), {
	language: "ts",
	filename: "",
	highlights: [2],
	meta: "",
});
test("order-independent: highlights before filename", parseMeta("ts {2} [a.ts]"), {
	language: "ts",
	filename: "a.ts",
	highlights: [2],
	meta: "",
});
test("empty info string", parseMeta(""), {
	language: "",
	filename: "",
	highlights: [],
	meta: "",
});
test("filename with escaped bracket (comark \\\\])", parseMeta("ts [weird\\]name.ts]"), {
	language: "ts",
	filename: "weird]name.ts",
	highlights: [],
	meta: "",
});
test("range highlights", parseMeta("ts{1,3-5}"), {
	language: "ts",
	filename: "",
	highlights: [1, 3, 4, 5],
	meta: "",
});

console.log("\n── parseMeta: VitePress :line-numbers directives ──");
test("language only stays clean (no false directive)", parseMeta("ts").language, "ts");
test(":line-numbers directive", parseMeta("ts:line-numbers"), {
	language: "ts",
	filename: "",
	highlights: [],
	meta: "",
	lineNumbers: "on",
});
test(":line-numbers=2 directive", parseMeta("ts:line-numbers=2"), {
	language: "ts",
	filename: "",
	highlights: [],
	meta: "",
	lineNumbers: "on",
	lineNumberStart: 2,
});
test(":no-line-numbers directive", parseMeta("ts:no-line-numbers"), {
	language: "ts",
	filename: "",
	highlights: [],
	meta: "",
	lineNumbers: "off",
});
test("language with colon in name is NOT swallowed (e.g. ts:line-numbers → ts)", parseMeta("ts:line-numbers {1}").language, "ts");
test("directive + highlight + filename combined", parseMeta("ts:line-numbers=2 [file.ts] {3}"), {
	language: "ts",
	filename: "file.ts",
	highlights: [3],
	meta: "",
	lineNumbers: "on",
	lineNumberStart: 2,
});
test("directive does not leak into meta", parseMeta("ts:line-numbers").meta, "");

console.log("\n── getExtension ──");
test("simple ext", getExtension("file.ts"), "ts");
test("path with dots in dir", getExtension("app/config/main.test.js"), "js");
test("no extension", getExtension("Makefile"), "");
test("hidden file", getExtension(".eslintrc"), "");

console.log("\n── container: matchBlockOpen (≥2 colons) ──");
test("two-colon opener", matchBlockOpen("::code-group"), {
	name: "code-group",
	colons: 2,
	propsRaw: "",
});
test("three-colon opener (MDC style)", matchBlockOpen(":::code-group"), {
	name: "code-group",
	colons: 3,
	propsRaw: "",
});
test("three-colon opener WITH space (VitePress style)", matchBlockOpen("::: code-group"), {
	name: "code-group",
	colons: 3,
	propsRaw: "",
});
test("two-colon opener WITH space", matchBlockOpen(":: code-group"), {
	name: "code-group",
	colons: 2,
	propsRaw: "",
});
test("opener with multiple spaces after colons", matchBlockOpen(":::   code-group"), {
	name: "code-group",
	colons: 3,
	propsRaw: "",
});
test("opener with props", matchBlockOpen('::code-tree{defaultValue="app/app.config.ts"}'), {
	name: "code-tree",
	colons: 2,
	propsRaw: 'defaultValue="app/app.config.ts"',
});
test("four-colon opener (nested)", matchBlockOpen("::::inner"), {
	name: "inner",
	colons: 4,
	propsRaw: "",
});
test("single colon is NOT a block opener", matchBlockOpen(":badge{label=x}"), null);
test("plain text is not an opener", matchBlockOpen("hello world"), null);

console.log("\n── container: matchBlockClose ──");
test("two-colon closer", matchBlockClose("::"), { colons: 2 });
test("three-colon closer", matchBlockClose(":::"), { colons: 3 });
test("closer with trailing spaces", matchBlockClose("::  "), { colons: 2 });
test("not a closer (has text)", matchBlockClose(":: not a closer"), null);

console.log("\n── container: matchContainer (built-in only) ──");
test("code-group recognised", matchContainer("::code-group")?.name, "code-group");
test("code-tree recognised", matchContainer(":::code-tree")?.name, "code-tree");
test("code-collapse recognised", matchContainer("::code-collapse")?.name, "code-collapse");
test("unknown component ignored", matchContainer("::alert"), null);
test("props parsed", matchContainer('::code-tree{defaultValue="x.ts"}')?.props, {
	defaultValue: "x.ts",
});

console.log("\n── container: parseBlockProps ──");
test("single quoted prop", parseBlockProps('defaultValue="app/x.ts"'), {
	defaultValue: "app/x.ts",
});
test("multiple props", parseBlockProps('a="1" b="2"'), { a: "1", b: "2" });
test("single-quoted value", parseBlockProps("x='y'"), { x: "y" });
test("boolean prop", parseBlockProps("disabled"), { disabled: true });
test("mixed props", parseBlockProps('theme="dark" collapsible'), {
	theme: "dark",
	collapsible: true,
});
test("empty", parseBlockProps(""), {});

console.log("\n── isContainerName ──");
test("code-group is container", isContainerName("code-group"), true);
test("alert is NOT container", isContainerName("alert"), false);

console.log("\n── line markers shared API (MARKER_RE / markerWordToKind / MARKER_KIND_TO_CLASS) ──");
{
	// MARKER_RE matches the canonical words.
	const line = "const b = 2 // [!code highlight]";
	MARKER_RE.lastIndex = 0;
	const m = MARKER_RE.exec(line);
	test("MARKER_RE matches highlight", m?.[1], "highlight");
	test("markerWordToKind(highlight)", markerWordToKind("highlight"), "highlight");
	test("MARKER_KIND_TO_CLASS[highlight]", MARKER_KIND_TO_CLASS.highlight, "omdc-line-highlighted");
}
{
	MARKER_RE.lastIndex = 0;
	const m = MARKER_RE.exec("a // [!code --]");
	test("MARKER_RE matches --", m?.[1], "--");
	test("markerWordToKind(--)", markerWordToKind("--"), "diff-del");
	test("MARKER_KIND_TO_CLASS[diff-del]", MARKER_KIND_TO_CLASS["diff-del"], "omdc-diff-del");
}
{
	MARKER_RE.lastIndex = 0;
	const m = MARKER_RE.exec("b // [!code ++]");
	test("MARKER_RE matches ++", m?.[1], "++");
	test("markerWordToKind(++)", markerWordToKind("++"), "diff-add");
	test("MARKER_KIND_TO_CLASS[diff-add]", MARKER_KIND_TO_CLASS["diff-add"], "omdc-diff-add");
}
{
	MARKER_RE.lastIndex = 0;
	const m = MARKER_RE.exec("x // [!code focus]");
	test("MARKER_RE matches focus", m?.[1], "focus");
	test("markerWordToKind(focus)", markerWordToKind("focus"), "focus");
}
{
	MARKER_RE.lastIndex = 0;
	const m = MARKER_RE.exec("z // [!code error]");
	test("MARKER_RE matches error", m?.[1], "error");
	test("MARKER_KIND_TO_CLASS[error]", MARKER_KIND_TO_CLASS.error, "omdc-line-error");
}
{
	MARKER_RE.lastIndex = 0;
	const m = MARKER_RE.exec("w // [!code warning]");
	test("MARKER_RE matches warning", m?.[1], "warning");
	test("MARKER_KIND_TO_CLASS[warning]", MARKER_KIND_TO_CLASS.warning, "omdc-line-warning");
}
{
	// Hash-comment variant.
	MARKER_RE.lastIndex = 0;
	const m = MARKER_RE.exec("# config = 1 # [!code highlight]");
	test("hash-comment marker recognised", m?.[1], "highlight");
}
{
	// No marker on plain code.
	MARKER_RE.lastIndex = 0;
	const m = MARKER_RE.exec("plain code without markers");
	test("no match on plain code", m, null);
}

console.log("\n── source map: fenced code blocks ──");
{
	// Markers and fences quoted inside other code blocks must not leak out.
	const doc = [
		"---",
		"title: '::: not a marker'",
		"---",
		"intro",
		"",
		"````md",
		"```js",
		"::: code-group",
		"```",
		"````",
		"",
		"~~~ts [a.ts] {2}",
		"x",
		"~~~",
		"",
		"```txt",
		"never closed",
	].join("\n");
	const map = buildSourceMap(doc);
	test("frontmatter is not scanned", map.frontmatterEnd, 3);
	test("shorter fence inside a longer one stays code", [map.fenceOf[7], map.fenceOf[8], map.fenceClose[5]], [5, 5, 9]);
	test("tilde fence keeps its full info string", fenceInfoNear(map, 11, 11), "ts [a.ts] {2}");
	test("unclosed fence runs to the end of the note", map.fenceClose[15], 16);
	test("no container is found inside code", regionAt(map, 7), null);
}

console.log("\n── source map: container regions ──");
{
	const doc = [
		"::: code-group",
		"```js [a.js]",
		"const a = 1",
		"```",
		"::: code-collapse",
		"```css [b.css]",
		".b {}",
		"```",
		":::",
		"```ts [c.ts]",
		"const c = 1",
		"```",
		":::",
		'::code-tree{defaultValue="d.ts"}',
		"```ts [d.ts]",
		"const d = 1",
		"```",
		"::",
	].join("\n");
	const map = buildSourceMap(doc);
	test("two top-level regions", map.regions.length, 2);
	const group = regionAt(map, 0);
	test("region spans opener to its own closer", [group.openerLine, group.closerLine], [0, 12]);
	test("blocks of a nested marker belong to the outer region", group.blocks.map((b) => b.info), [
		"js [a.js]",
		"css [b.css]",
		"ts [c.ts]",
	]);
	test("block source is verbatim", group.blocks[0].source, "```js [a.js]\nconst a = 1\n```");
	test("nested marker resolves to the outer region", regionAt(map, 4).openerLine, 0);
	test("opener props are parsed", regionAt(map, 13).open.props, { defaultValue: "d.ts" });
	test("region found by opener text and ordinal", regionByOpener(map, "::: code-group", 0).openerLine, 0);
	test("wrong ordinal finds nothing", regionByOpener(map, "::: code-group", 1), null);
	const edited = buildSourceMap(doc.replace("const a = 1", "const a = 2"));
	test("signature tracks block content", group.signature !== edited.regions[0].signature, true);
	const same = buildSourceMap(doc);
	test("signature is stable for identical content", group.signature === same.regions[0].signature, true);
}

console.log("\n── source map: unbalanced markers ──");
{
	const doc = ["::: code-group", "```js [a.js]", "```", "::: code-tree", "```ts [b.ts]", "```", ":::", "::: code-group", "```js [c.js]", "```", ":::"].join(
		"\n",
	);
	const map = buildSourceMap(doc);
	test("an unclosed container is not a container", regionByOpener(map, "::: code-group", 0), null);
	test("blocks after an unclosed container are free", regionAt(map, 1), null);
	test("a later, closed container is still found", regionAt(map, 4).open.name, "code-tree");
	test("ordinal counts identical openers", regionByOpener(map, "::: code-group", 1).openerLine, 7);
	test("stray closers create nothing", buildSourceMap("::\n\ntext\n\n:::").regions.length, 0);
	test("marker inside an indented code block is not a marker", buildSourceMap("    ::: code-group\n    :::").regions.length, 0);
	const crlf = buildSourceMap("::: code-group\r\n```js [a.js]\r\nconst a = 1\r\n```\r\n:::\r\n");
	test("CRLF line endings: the region is still found", crlf.regions.length, 1);
	test("CRLF line endings: block source is normalised to LF", crlf.regions[0]?.blocks[0]?.source, "```js [a.js]\nconst a = 1\n```");
	const documented = buildSourceMap(
		["````md", "::: code-group", "```js [a.js]", "const a = 1", "```", ":::", "````", "", "```js [b.js]", "const b = 1", "```"].join("\n"),
	);
	test("a note that documents the syntax renders no phantom container", documented.regions.length, 0);
	test("…and its real code block is still located", fenceInfoNear(documented, 8, 8), "js [b.js]");
}

console.log("\n── source map: content containers (steps) ──");
{
	const doc = [
		':::steps{level="4"}',
		"",
		"#### Step one",
		"",
		"Some prose.",
		"",
		"```ts [a.ts]",
		"const a = 1",
		"```",
		"",
		"#### Step two",
		"",
		"More prose.",
		":::",
	].join("\n");
	const map = buildSourceMap(doc);
	test("a steps region is recognised like any container", map.regions.length, 1);
	test("its fenced blocks are its members", regionAt(map, 7)?.blocks.map((b) => b.info), ["ts [a.ts]"]);
	test("prose lines resolve into the region", regionAt(map, 3)?.openerLine, 0);
	const editedProse = buildSourceMap(doc.replace("Some prose.", "Changed prose."));
	test("signature tracks non-code content too", map.regions[0].signature !== editedProse.regions[0].signature, true);
}

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
