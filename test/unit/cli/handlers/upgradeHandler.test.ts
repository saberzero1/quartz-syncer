import { beforeEach, describe, expect, it, vi } from "vitest";
import { createUpgradeHandler } from "src/cli/handlers/upgradeHandler";
import type { QuartzRunner } from "src/process/runners/QuartzRunner";
import { buildParams, buildPlugin } from "./helpers";
import {
	QuartzCompatibility,
	V4_MANAGEMENT_UNSUPPORTED,
} from "src/quartz/QuartzCompatibility";
import type { QuartzVersion } from "src/quartz/QuartzConfigTypes";

describe("upgradeHandler", () => {
	beforeEach(() => {
		vi.clearAllMocks();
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

	it("runs the local quartz upgrade when system commands are enabled", async () => {
		const quartzRunner = {
			upgrade: vi.fn(async () => ({ ok: true })),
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
			data: { message: "Quartz upgraded successfully." },
		});
	});

	it("returns an error when the quartz upgrade fails", async () => {
		const quartzRunner = {
			upgrade: vi.fn(async () => ({ ok: false, error: "Update failed" })),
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
			error: "Update failed",
		});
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
