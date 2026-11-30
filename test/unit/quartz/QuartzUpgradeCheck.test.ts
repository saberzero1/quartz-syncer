import { beforeEach, describe, expect, it, vi } from "vitest";
import type { GitRunner } from "src/process/runners/GitRunner";
import type { QuartzRunner } from "src/process/runners/QuartzRunner";
import type { ProcessResult } from "src/process/types";
import {
	assessUpgrade,
	describeUpgradeOutcome,
	runCheckedUpgrade,
	upgradeBlockers,
	type QuartzSiteState,
} from "src/quartz/QuartzUpgradeCheck";
import { QuartzVersionDetector } from "src/quartz/QuartzVersionDetector";

const { directories } = vi.hoisted(() => ({
	directories: new Set<string>(),
}));

vi.mock("src/utils/external-fs", () => ({
	joinPath: (...parts: string[]) => parts.join("/"),
	externalIsDirectorySync: (path: string) => directories.has(path),
	resolveExternalPath: (path: string) => path,
	resolveWithin: (base: string, path: string) => `${base}/${path}`,
	readExternalFile: vi.fn(),
}));

const site = (overrides: Partial<QuartzSiteState> = {}): QuartzSiteState => ({
	version: "5.2.0",
	unmergedFiles: [],
	mergeInProgress: false,
	contentStashed: false,
	contentPresent: true,
	...overrides,
});

const exited = (
	exitCode: number,
	stdout = "",
): Pick<ProcessResult, "exitCode" | "killed" | "stdout" | "stderr"> => ({
	exitCode,
	killed: false,
	stdout,
	stderr: "",
});

describe("assessUpgrade", () => {
	it("reports an upgrade when the version moved and the site is clean", () => {
		const outcome = assessUpgrade(
			site(),
			site({ version: "5.3.1" }),
			exited(0),
		);

		expect(outcome.status).toBe("upgraded");
		expect(describeUpgradeOutcome(outcome)).toBe(
			"Quartz upgraded from 5.2.0 to 5.3.1.",
		);
	});

	it("treats an unchanged version as up to date when nothing newer is known", () => {
		const outcome = assessUpgrade(site(), site(), exited(0));

		expect(outcome.status).toBe("unchanged");
		expect(describeUpgradeOutcome(outcome)).toBe(
			"Quartz is up to date (5.2.0).",
		);
	});

	it("fails on exit 0 when the version did not move although a newer one is available", () => {
		const outcome = assessUpgrade(site(), site(), exited(0), "5.3.1");

		expect(outcome.status).toBe("failed");
		expect(outcome.problems).toContain(
			"Quartz is still at 5.2.0 although 5.3.1 is available.",
		);
	});

	it("fails on exit 0 when the pull failed", () => {
		const outcome = assessUpgrade(
			site(),
			site(),
			exited(
				0,
				"An error occurred while pulling updates.\nCheck your network connection",
			),
		);

		expect(outcome.status).toBe("failed");
		expect(outcome.problems).toEqual([
			"Quartz could not pull the upstream changes.",
		]);
	});

	it("fails on exit 0 with conflicts, lists the files and how to abort", () => {
		const outcome = assessUpgrade(
			site(),
			site({
				unmergedFiles: ["quartz/build.ts", "package.json"],
				mergeInProgress: true,
			}),
			exited(0),
		);

		expect(outcome.status).toBe("failed");
		expect(outcome.conflicts).toEqual(["quartz/build.ts", "package.json"]);
		const text = describeUpgradeOutcome(outcome);
		expect(text).toContain(
			"The upgrade stopped with merge conflicts in: quartz/build.ts, package.json.",
		);
		expect(text).toContain("git merge --abort");
	});

	it("treats MERGE_HEAD without unmerged files as an unfinished merge", () => {
		const outcome = assessUpgrade(
			site(),
			site({ mergeInProgress: true }),
			exited(0),
		);

		expect(outcome.status).toBe("failed");
		expect(outcome.mergeInProgress).toBe(true);
	});

	it("fails and offers restore when content was left in the cache", () => {
		const outcome = assessUpgrade(
			site(),
			site({ contentStashed: true, contentPresent: false }),
			{ exitCode: 1, killed: true, stdout: "", stderr: "" },
		);

		expect(outcome.status).toBe("failed");
		expect(outcome.canRestore).toBe(true);
		expect(outcome.problems).toEqual([
			"The upgrade was interrupted before it finished.",
			"Your content folder is still in .quartz-cache/content-cache.",
		]);
		expect(describeUpgradeOutcome(outcome)).toContain("npx quartz restore");
	});

	it("does not offer restore when both content/ and a stash exist", () => {
		const outcome = assessUpgrade(
			site(),
			site({ contentStashed: true, contentPresent: true }),
			exited(0),
		);

		expect(outcome.status).toBe("failed");
		expect(outcome.canRestore).toBe(false);
	});

	it("fails when the content folder disappeared without a stash", () => {
		const outcome = assessUpgrade(
			site(),
			site({ contentPresent: false }),
			exited(0),
		);

		expect(outcome.status).toBe("failed");
		expect(outcome.problems).toEqual(["The content folder is missing."]);
	});

	it("fails on a non-zero exit even when the version moved", () => {
		const outcome = assessUpgrade(
			site(),
			site({ version: "5.3.1" }),
			exited(1),
		);

		expect(outcome.status).toBe("failed");
		expect(outcome.problems).toEqual(["The upgrade exited with code 1."]);
	});
});

describe("upgradeBlockers", () => {
	it("allows a clean site", () => {
		expect(upgradeBlockers(site())).toEqual([]);
	});

	it("blocks while content is stashed, since upgrade would delete the stash", () => {
		expect(
			upgradeBlockers(
				site({ contentStashed: true, contentPresent: false }),
			),
		).toEqual([expect.stringContaining("Restore it")]);
	});

	it("blocks during a merge", () => {
		expect(upgradeBlockers(site({ unmergedFiles: ["a.ts"] }))).toEqual([
			expect.stringContaining("in: a.ts"),
		]);
	});
});

describe("runCheckedUpgrade", () => {
	const gitRunner = (files: string[] = []) =>
		({
			unmergedFiles: vi.fn(async () => ({
				ok: true,
				data: { files },
			})),
			mergeInProgress: vi.fn(async () => ({
				ok: true,
				data: { inProgress: files.length > 0 },
			})),
		}) as unknown as Pick<GitRunner, "unmergedFiles" | "mergeInProgress">;

	beforeEach(() => {
		directories.clear();
		directories.add("/site/content");
		vi.restoreAllMocks();
	});

	it("refuses to start while content is stashed", async () => {
		directories.add("/site/.quartz-cache/content-cache");
		const upgrade = vi.fn();
		vi.spyOn(
			QuartzVersionDetector,
			"getQuartzPackageVersion",
		).mockResolvedValue("5.2.0");

		const run = await runCheckedUpgrade(
			{
				quartzRunner: { upgrade } as unknown as QuartzRunner,
				gitRunner: gitRunner(),
			},
			{ cwd: "/site" },
		);

		expect(run.kind).toBe("blocked");
		expect(upgrade).not.toHaveBeenCalled();
	});

	it("judges an exit-0 run by the site's state afterwards", async () => {
		vi.spyOn(
			QuartzVersionDetector,
			"getQuartzPackageVersion",
		).mockResolvedValue("5.2.0");
		const git = gitRunner();
		const upgrade = vi.fn(async () => {
			// the pull conflicted: from now on git reports unmerged files
			vi.mocked(git.unmergedFiles).mockResolvedValue({
				ok: true,
				data: { files: ["quartz/cfg.ts"] },
			} as Awaited<ReturnType<GitRunner["unmergedFiles"]>>);
			return {
				ok: true as const,
				data: {},
				processResult: {
					exitCode: 0,
					killed: false,
					stdout: "",
					stderr: "",
				},
			};
		});

		const run = await runCheckedUpgrade(
			{
				quartzRunner: { upgrade } as unknown as QuartzRunner,
				gitRunner: git,
			},
			{ cwd: "/site" },
		);

		expect(upgrade).toHaveBeenCalledWith({ cwd: "/site" });
		expect(run.kind === "ran" && run.outcome.status).toBe("failed");
		expect(run.kind === "ran" && run.outcome.conflicts).toEqual([
			"quartz/cfg.ts",
		]);
	});

	it("reports a refusal that never ran a process", async () => {
		vi.spyOn(
			QuartzVersionDetector,
			"getQuartzPackageVersion",
		).mockResolvedValue("5.2.0");
		const upgrade = vi.fn(async () => ({
			ok: false as const,
			error: "Desktop only",
		}));

		const run = await runCheckedUpgrade(
			{
				quartzRunner: { upgrade } as unknown as QuartzRunner,
				gitRunner: gitRunner(),
			},
			{ cwd: "/site" },
		);

		expect(run.kind === "ran" && run.outcome.status).toBe("failed");
		expect(run.kind === "ran" && run.outcome.problems).toEqual([
			"Desktop only",
		]);
	});
});
