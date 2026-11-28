import { beforeEach, describe, expect, it, vi } from "vitest";
import { createUpgradeHandler } from "src/cli/handlers/upgradeHandler";
import type { QuartzRunner } from "src/process/runners/QuartzRunner";
import { buildParams, buildPlugin } from "./helpers";
import {
	QuartzCompatibility,
	V4_MANAGEMENT_UNSUPPORTED,
} from "src/quartz/QuartzCompatibility";
import type { QuartzVersion } from "src/quartz/QuartzConfigTypes";
import { QuartzVersionDetector } from "src/quartz/QuartzVersionDetector";
import { NodeDetector } from "src/quartz/NodeDetector";

const { directories } = vi.hoisted(() => ({
	directories: new Set<string>(),
}));

vi.mock("src/utils/external-fs", () => ({
	expandTilde: (path: string) => path,
	joinPath: (...parts: string[]) => parts.join("/"),
	externalIsDirectorySync: (path: string) => directories.has(path),
}));

const exitedZero = {
	exitCode: 0,
	killed: false,
	stdout: "",
	stderr: "",
};

describe("upgradeHandler", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		vi.restoreAllMocks();
		directories.clear();
		directories.add("/tmp/quartz/content");
		vi.spyOn(NodeDetector.prototype, "checkRequirement").mockResolvedValue({
			ok: true,
			version: "22.22.0",
			required: ">=22.22",
		});
	});

	it.each<QuartzVersion>(["v4", "unknown"])(
		"blocks upgrades for %s",
		async (version) => {
			const upgrade = vi.fn();
			const plugin = buildPlugin({
				settings: {
					...buildPlugin().settings,
					enableSystemCommands: true,
					quartzRepoPath: "/repo",
				},
				quartzRunner: { upgrade } as unknown as QuartzRunner,
			});
			plugin.quartzCompatibility = new QuartzCompatibility(plugin);
			vi.spyOn(
				plugin.quartzCompatibility,
				"getVersion",
			).mockResolvedValue(version);
			const handler = createUpgradeHandler(plugin);

			expect(await handler(buildParams())).toEqual({
				success: false,
				error: V4_MANAGEMENT_UNSUPPORTED,
			});
			expect(await handler(buildParams({}, ["dry-run"]))).toEqual({
				success: false,
				error: V4_MANAGEMENT_UNSUPPORTED,
			});
			expect(upgrade).not.toHaveBeenCalled();
		},
	);

	it("runs the local quartz upgrade and reports the version change", async () => {
		const versions = ["5.2.0", "5.3.1"];
		vi.spyOn(
			QuartzVersionDetector,
			"getQuartzPackageVersion",
		).mockImplementation(async () => versions.shift() ?? null);
		const quartzRunner = {
			upgrade: vi.fn(async () => ({
				ok: true,
				data: {},
				processResult: exitedZero,
			})),
		} as unknown as QuartzRunner;
		const plugin = buildPlugin({
			settings: {
				...buildPlugin().settings,
				enableSystemCommands: true,
				quartzRepoPath: "/tmp/quartz",
			},
			quartzRunner,
		});
		const handler = createUpgradeHandler(plugin);

		const result = await handler(buildParams());
		expect(quartzRunner.upgrade).toHaveBeenCalledWith({
			cwd: "/tmp/quartz",
		});
		expect(result).toEqual({
			success: true,
			data: {
				message: "Quartz upgraded from 5.2.0 to 5.3.1.",
				status: "upgraded",
				fromVersion: "5.2.0",
				toVersion: "5.3.1",
			},
		});
	});

	it("returns an error when the quartz upgrade fails", async () => {
		vi.spyOn(
			QuartzVersionDetector,
			"getQuartzPackageVersion",
		).mockResolvedValue("5.2.0");
		const quartzRunner = {
			upgrade: vi.fn(async () => ({
				ok: false,
				error: "Upgrade failed",
				processResult: { ...exitedZero, exitCode: 1 },
			})),
		} as unknown as QuartzRunner;
		const plugin = buildPlugin({
			settings: {
				...buildPlugin().settings,
				enableSystemCommands: true,
				quartzRepoPath: "/tmp/quartz",
			},
			quartzRunner,
		});
		const handler = createUpgradeHandler(plugin);

		const result = await handler(buildParams());
		expect(result).toEqual({
			success: false,
			error: "Quartz upgrade failed.\nThe upgrade exited with code 1.",
		});
	});

	it("fails an exit-0 upgrade that left the content stashed and points at restore", async () => {
		vi.spyOn(
			QuartzVersionDetector,
			"getQuartzPackageVersion",
		).mockResolvedValue("5.2.0");
		const quartzRunner = {
			upgrade: vi.fn(async () => {
				directories.delete("/tmp/quartz/content");
				directories.add("/tmp/quartz/.quartz-cache/content-cache");
				return { ok: true, data: {}, processResult: exitedZero };
			}),
		} as unknown as QuartzRunner;
		const plugin = buildPlugin({
			settings: {
				...buildPlugin().settings,
				enableSystemCommands: true,
				quartzRepoPath: "/tmp/quartz",
			},
			quartzRunner,
		});

		const result = await createUpgradeHandler(plugin)(buildParams());

		expect(result.success).toBe(false);
		expect(result.error).toContain(
			"Your content folder is still in .quartz-cache/content-cache.",
		);
		expect(result.error).toContain(
			"obsidian quartz-syncer:quartz-restore force",
		);
	});

	it("does not upgrade while a previous upgrade's content stash exists", async () => {
		directories.add("/tmp/quartz/.quartz-cache/content-cache");
		vi.spyOn(
			QuartzVersionDetector,
			"getQuartzPackageVersion",
		).mockResolvedValue("5.2.0");
		const upgrade = vi.fn();
		const plugin = buildPlugin({
			settings: {
				...buildPlugin().settings,
				enableSystemCommands: true,
				quartzRepoPath: "/tmp/quartz",
			},
			quartzRunner: { upgrade } as unknown as QuartzRunner,
		});

		const result = await createUpgradeHandler(plugin)(buildParams());

		expect(result.success).toBe(false);
		expect(upgrade).not.toHaveBeenCalled();
	});

	it("refuses to upgrade on a Node.js below the floor", async () => {
		const check = vi
			.spyOn(NodeDetector.prototype, "checkRequirement")
			.mockResolvedValue({
				ok: false,
				version: "22.12.0",
				required: ">=22.22",
				message: "Quartz needs Node.js >=22.22",
			});
		const upgrade = vi.fn();
		const plugin = buildPlugin({
			settings: {
				...buildPlugin().settings,
				enableSystemCommands: true,
				quartzRepoPath: "/tmp/quartz",
			},
			quartzRunner: { upgrade } as unknown as QuartzRunner,
		});

		expect(await createUpgradeHandler(plugin)(buildParams())).toEqual({
			success: false,
			error: "Quartz needs Node.js >=22.22",
		});
		expect(check).toHaveBeenCalledWith("/tmp/quartz", {
			atLeastDefault: true,
		});
		expect(upgrade).not.toHaveBeenCalled();
	});

	it("returns an error when local Quartz repo path is not configured", async () => {
		const plugin = buildPlugin();
		const handler = createUpgradeHandler(plugin);

		const result = await handler(buildParams());
		expect(result.success).toBe(false);
		expect(result.error).toContain(
			"No local Quartz repository path configured",
		);
	});
});
