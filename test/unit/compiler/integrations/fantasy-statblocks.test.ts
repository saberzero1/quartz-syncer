import { afterEach, describe, expect, it } from "vitest";
import { FantasyStatblocksIntegration } from "src/compiler/integrations/fantasy-statblocks";

type TestWindow = typeof window & {
	app?: { plugins?: { enabledPlugins?: Set<string> } };
	FantasyStatblocks?: unknown;
};

const testWindow = window as TestWindow;

function enablePlugins(...ids: string[]): void {
	testWindow.app = { plugins: { enabledPlugins: new Set(ids) } };
}

afterEach(() => {
	delete testWindow.app;
	delete testWindow.FantasyStatblocks;
});

// saberzero1/quartz-syncer#149: since 2.0.0 the integration looked for the plugin ID
// "fantasy-statblocks", but Fantasy Statblocks' manifest ID is "obsidian-5e-statblocks",
// so statblocks were published as their code block.
describe("FantasyStatblocksIntegration.isAvailable", () => {
	it("is available when Fantasy Statblocks (obsidian-5e-statblocks) is enabled", () => {
		enablePlugins("obsidian-5e-statblocks");
		testWindow.FantasyStatblocks = { renderMarkdown: () => undefined };

		expect(FantasyStatblocksIntegration.isAvailable()).toBe(true);
	});

	it("is not available when the plugin is not enabled", () => {
		enablePlugins("dataview");
		testWindow.FantasyStatblocks = { renderMarkdown: () => undefined };

		expect(FantasyStatblocksIntegration.isAvailable()).toBe(false);
	});
});
