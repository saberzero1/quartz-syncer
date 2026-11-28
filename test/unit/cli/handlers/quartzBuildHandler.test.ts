import { afterEach, describe, expect, it, vi } from "vitest";
import { createQuartzBuildHandler } from "src/cli/handlers/quartzBuildHandler";
import type { QuartzRunner } from "src/process/runners/QuartzRunner";
import { NodeDetector } from "src/quartz/NodeDetector";
import { buildParams, buildPlugin } from "./helpers";

vi.mock("src/utils/external-fs", () => ({
	expandTilde: (path: string) => path,
}));

const pluginWith = (build: ReturnType<typeof vi.fn>) =>
	buildPlugin({
		settings: {
			...buildPlugin().settings,
			enableSystemCommands: true,
			quartzRepoPath: "/site",
		},
		quartzRunner: { build } as unknown as QuartzRunner,
	});

describe("quartzBuildHandler", () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it("builds without a timeout once Node.js meets the site's floor", async () => {
		vi.spyOn(NodeDetector.prototype, "checkRequirement").mockResolvedValue({
			ok: true,
			version: "22.22.0",
			required: ">=22.22",
		});
		const build = vi.fn(async () => ({ ok: true }));

		const result = await createQuartzBuildHandler(pluginWith(build))(
			buildParams(),
		);

		expect(build).toHaveBeenCalledWith({ cwd: "/site", timeout: -1 });
		expect(result.success).toBe(true);
	});

	it("refuses to build on an unsupported Node.js", async () => {
		const check = vi
			.spyOn(NodeDetector.prototype, "checkRequirement")
			.mockResolvedValue({
				ok: false,
				version: "22.12.0",
				required: ">=22.22",
				message: "Quartz needs Node.js >=22.22",
			});
		const build = vi.fn();

		const result = await createQuartzBuildHandler(pluginWith(build))(
			buildParams(),
		);

		expect(check).toHaveBeenCalledWith("/site");
		expect(result).toEqual({
			success: false,
			error: "Quartz needs Node.js >=22.22",
		});
		expect(build).not.toHaveBeenCalled();
	});
});
