/**
 * Built-in container registration.
 *
 * Wires the renderers (code-group / code-tree / code-collapse / steps) into
 * the directive {@link registry}, and injects the registry as the parser's
 * runtime name validator — so `matchContainer` recognises anything the
 * registry knows about.
 *
 * Called once from `Plugin.onload`. Idempotent: re-registration replaces,
 * and the validator injection is a stable assignment.
 */

import { renderCodeGroup } from "../reading/code-group";
import { renderCodeTree } from "../reading/code-tree";
import { renderCodeCollapse } from "../reading/code-collapse";
import { renderSteps } from "../reading/steps";
import { setNameValidator } from "../parser/container";
import {
	registerContainer,
	isRegisteredContainer,
	type ContainerComponent,
} from "./registry";

/** The built-in container components registered by this plugin. */
export const BUILTIN_CONTAINERS: readonly ContainerComponent[] = [
	{
		name: "code-group",
		settingKey: "enableCodeGroup",
		render: (input) => renderCodeGroup(input),
	},
	{
		name: "code-tree",
		settingKey: "enableCodeTree",
		render: (input) => renderCodeTree(input),
	},
	{
		name: "code-collapse",
		settingKey: "enableCodeCollapse",
		render: (input) => renderCodeCollapse(input),
	},
	{
		name: "steps",
		settingKey: "enableSteps",
		requiresBlocks: false,
		consumesContent: true,
		render: (input) => renderSteps(input),
	},
];

/**
 * Register the built-in container components and wire the registry into the
 * parser as the runtime name validator. Safe to call multiple times.
 */
export function registerBuiltinContainers(): void {
	for (const comp of BUILTIN_CONTAINERS) {
		registerContainer(comp);
	}
	// Inject the registry as the parser's name validator, so matchContainer
	// recognises any directive registered here (or later, by future code).
	setNameValidator(isRegisteredContainer);
}
