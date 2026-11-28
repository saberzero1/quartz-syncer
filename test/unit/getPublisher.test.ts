import { describe, expect, it, vi } from "vitest";
import type { App, PluginManifest } from "obsidian";
import QuartzSyncer from "src/main";

const { createGitBackend } = vi.hoisted(() => ({
	createGitBackend: vi.fn(() => ({
		getCachedTree: vi.fn().mockResolvedValue([]),
	})),
}));

vi.mock("src/git/GitBackendFactory", () => ({ createGitBackend }));

describe("getPublisher", () => {
	it("builds the remote backend with the large-clone permission and token", async () => {
		const plugin = new QuartzSyncer(
			{} as App,
			{ version: "9.9.9" } as PluginManifest,
		) as QuartzSyncer;
		plugin.loadData = vi.fn().mockResolvedValue({
			publishTarget: "remote",
			gitRemoteUrl: "https://git.example.com/me/site.git",
			gitBranch: "v5",
			gitAuthType: "bearer",
			allowLargeFullClone: true,
			remoteFetchInterval: 0,
		});
		plugin.saveData = vi.fn().mockResolvedValue(undefined);
		await plugin.loadSettings();
		vi.spyOn(plugin.getSecretStorageService(), "getToken").mockReturnValue(
			"token",
		);

		plugin.getPublisher();

		expect(createGitBackend).toHaveBeenCalledWith(
			expect.objectContaining({
				remoteUrl: "https://git.example.com/me/site.git",
				branch: "v5",
				allowLargeFullClone: true,
				auth: expect.objectContaining({
					type: "bearer",
					secret: "token",
				}),
			}),
			expect.anything(),
		);
	});
});
