export type QSDomRole =
	| "cache-cleanup"
	| "cache-cleanup-item"
	| "cache-cleanup-confirm"
	| "cache-cleanup-cancel"
	| "cache-cleanup-empty"
	| "pub-center"
	| "publish-all"
	| "publish-all-count"
	| "publish-all-confirm"
	| "publish-all-cancel"
	| "pub-tab"
	| "pub-row"
	| "pub-checkbox"
	| "pub-category"
	| "pub-publish-btn"
	| "pub-delete-btn"
	| "pub-search"
	| "pub-progress"
	| "pub-target"
	| "pub-error"
	| "pub-nothing-publishable"
	| "pub-retry"
	| "wizard"
	| "wizard-step"
	| "wizard-next"
	| "wizard-choice"
	| "wizard-back"
	| "wizard-input"
	| "wizard-error"
	| "statusbar"
	| "settings-test-btn"
	| "settings-test-result"
	| "notice"
	| "terminal"
	| "terminal-output"
	| "terminal-action"
	| "manual-setup"
	| "manual-input"
	| "manual-action"
	| "manual-test-result"
	| "settings-input"
	| "settings-action"
	| "settings-status"
	| "wizard-select"
	| "wizard-checkbox"
	| "wizard-action"
	| "wizard-state"
	| "hub-state"
	| "hub-plugin-row"
	| "hub-plugin-action"
	| "hub-plugin-status"
	| "hub-template-row"
	| "hub-template-action"
	| "hub-config-input"
	| "hub-config-action"
	| "hub-layout-input"
	| "hub-setup-status"
	| "plugin-browser"
	| "plugin-browser-input"
	| "plugin-browser-item"
	| "plugin-browser-action"
	| "plugin-browser-status"
	| "plugin-browser-state"
	| "pub-setup-btn"
	| "pub-add-file"
	| "diff-action"
	| "diff-view"
	| "hub"
	| "hub-tab"
	| "hub-status"
	| "hub-action"
	| "hub-serve-status"
	| "hub-setup-link"
	| "hub-setup-link-path"
	| "hub-setup-clone"
	| "hub-setup-clone-url"
	| "hub-setup-clone-dest";

/**
 * Generates stable DOM attributes for the operability DOM contract.
 * All agent/test automation uses [data-qs="..."] selectors exclusively.
 *
 * @param role - The semantic role identifier (e.g., "pub-row", "wizard-step")
 * @param keys - Optional key-value pairs for additional identification (e.g., { path: "notes/foo.md" })
 * @returns An object of attributes to set on a DOM element via el.setAttrs()
 *
 * @example
 * // In view code:
 * el.setAttrs(qsDom("pub-row", { path: file.path }));
 * // Produces: { "data-qs": "pub-row", "data-qs-path": "notes/foo.md" }
 *
 * // Agent queries:
 * // obsidian dev:dom selector='[data-qs="pub-row"]' total
 * // obsidian dev:dom selector='[data-qs="pub-row"][data-qs-path="notes/foo.md"]' text
 */
export function qsDom(
	role: QSDomRole,
	keys?: Record<string, string>,
): Record<string, string> {
	const attributes: Record<string, string> = {
		"data-qs": role,
	};

	if (!keys) {
		return attributes;
	}

	for (const [key, value] of Object.entries(keys)) {
		attributes[`data-qs-${key}`] = value;
	}

	return attributes;
}
