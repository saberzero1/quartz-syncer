import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type QuartzSyncer from "src/main";
import { NodeDetector } from "src/quartz/NodeDetector";
import { cloneQuartzSite } from "src/views/QuartzHub/SetupTab";

const ok = { ok: true as const, data: {}, processResult: undefined };
const target = {
	url: "https://example.com/site.git",
	parentDir: "/home",
	destName: "site",
	fullDestPath: "/home/site",
};

function buildPlugin(pluginInstall = vi.fn(async () => ok)) {
	const calls: string[] = [];
	const plugin = {
		settings: { quartzRepoPath: "" },
		saveSettings: vi.fn(async () => {
			calls.push("link");
		}),
		gitRunner: {
			clone: vi.fn(async () => {
				calls.push("clone");
				return ok;
			}),
		},
		npmRunner: {
			install: vi.fn(async () => {
				calls.push("npm install");
				return ok;
			}),
		},
		quartzRunner: {
			pluginInstall: vi.fn(async (...args: unknown[]) => {
				calls.push("plugin install");
				return pluginInstall(...(args as []));
			}),
		},
	};
	return {
		plugin: plugin as unknown as Pick<
			QuartzSyncer,
			| "gitRunner"
			| "npmRunner"
			| "quartzRunner"
			| "settings"
			| "saveSettings"
		>,
		raw: plugin,
		calls,
	};
}

const io = () => ({
	onStdout: vi.fn(),
	onStderr: vi.fn(),
	signal: new AbortController().signal,
});

describe("cloneQuartzSite", () => {
	beforeEach(() => {
		vi.spyOn(NodeDetector.prototype, "checkRequirement").mockResolvedValue({
			ok: true,
			version: "22.22.0",
			required: ">=22.22",
		});
	});

	afterEach(() => {
		vi.restoreAllMocks();
	});

	it("installs the Quartz plugins after npm install, then links the site", async () => {
		const { plugin, raw, calls } = buildPlugin();

		await cloneQuartzSite(plugin, target, io());

		expect(calls).toEqual([
			"clone",
			"npm install",
			"plugin install",
			"link",
		]);
		expect(raw.quartzRunner.pluginInstall).toHaveBeenCalledWith(
			expect.objectContaining({ cwd: "/home/site", timeout: -1 }),
		);
		expect(plugin.settings.quartzRepoPath).toBe("/home/site");
	});

	it("links the site but reports a failed plugin install", async () => {
		const { plugin } = buildPlugin(
			vi.fn(async () => ({ ok: false, error: "network down" })),
		);

		await expect(cloneQuartzSite(plugin, target, io())).rejects.toThrow(
			"Cloned and linked /home/site, but installing its Quartz plugins failed: network down. Run `npx quartz plugin install` in the site folder.",
		);
		expect(plugin.settings.quartzRepoPath).toBe("/home/site");
	});

	it("does not clone on an unsupported Node.js", async () => {
		vi.spyOn(NodeDetector.prototype, "checkRequirement").mockResolvedValue({
			ok: false,
			version: "20.0.0",
			required: ">=22.22",
			message: "Quartz needs Node.js >=22.22",
		});
		const { plugin, calls } = buildPlugin();

		await expect(cloneQuartzSite(plugin, target, io())).rejects.toThrow(
			"Quartz needs Node.js >=22.22",
		);
		expect(calls).toEqual([]);
	});

	it("stops before npm install when the cloned site needs a newer Node.js", async () => {
		vi.spyOn(NodeDetector.prototype, "checkRequirement")
			.mockResolvedValueOnce({
				ok: true,
				version: "22.22.0",
				required: ">=22.22",
			})
			.mockResolvedValueOnce({
				ok: false,
				version: "22.22.0",
				required: ">=24",
				message: "Quartz needs Node.js >=24",
			});
		const { plugin, calls } = buildPlugin();

		await expect(cloneQuartzSite(plugin, target, io())).rejects.toThrow(
			"Cloned to /home/site, but did not install it: Quartz needs Node.js >=24",
		);
		expect(calls).toEqual(["clone"]);
		expect(plugin.settings.quartzRepoPath).toBe("");
	});
});
