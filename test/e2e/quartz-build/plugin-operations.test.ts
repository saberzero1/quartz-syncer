import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";

import { cleanupTestDir, createTestQuartzDir } from "./quartz-setup";
import { outputExists, runQuartzBuild, writeNoteToQuartz } from "./helpers";

function runQuartzPlugin(
	quartzDir: string,
	subcommand: string,
	args: string[] = [],
): { exitCode: number; stdout: string; stderr: string } {
	const result = spawnSync("npx", ["quartz", "plugin", subcommand, ...args], {
		cwd: quartzDir,
		encoding: "utf-8",
		timeout: 120_000,
	});
	return {
		exitCode: result.status ?? 1,
		stdout: result.stdout ?? "",
		stderr: result.stderr ?? (result.error ? String(result.error) : ""),
	};
}

function resetContentDir(baseDir: string): void {
	const contentDir = join(baseDir, "content");
	rmSync(contentDir, { recursive: true, force: true });
	mkdirSync(contentDir, { recursive: true });
}

function readUserQuartzConfig(quartzDir: string): string | null {
	const userConfigPath = join(quartzDir, "quartz.config.yaml");
	if (!existsSync(userConfigPath)) {
		return null;
	}
	return readFileSync(userConfigPath, "utf-8");
}

/**
 * Install explorer from GitHub. Quartz's default config already has explorer from npm, and
 * `plugin add` skips a name that is configured (exit 0), so the npm entry is removed first, as
 * Quartz's own message says to do when switching sources.
 */
function addExplorerFromGithub(quartzDir: string) {
	const removeResult = runQuartzPlugin(quartzDir, "remove", [
		"@quartz-community/explorer",
	]);
	expect(removeResult.exitCode).toBe(0);
	return runQuartzPlugin(quartzDir, "add", [
		"github:quartz-community/explorer",
	]);
}

let quartzDir = "";

beforeEach(() => {
	quartzDir = createTestQuartzDir();
	resetContentDir(quartzDir);
});

afterEach(() => {
	if (quartzDir) {
		cleanupTestDir(quartzDir);
		quartzDir = "";
	}
});

describe("Quartz plugin operations", () => {
	it("Baseline build succeeds", async () => {
		writeNoteToQuartz(
			quartzDir,
			"index.md",
			"---\ntitle: Home\npublish: true\n---\nBaseline",
		);
		const result = await runQuartzBuild(quartzDir);
		expect(result.exitCode).toBe(0);
		expect(outputExists(quartzDir)).toBe(true);
	}, 120_000);

	it("Add plugin from github source", async () => {
		const addResult = addExplorerFromGithub(quartzDir);
		expect(addResult.exitCode).toBe(0);
		const pluginPath = join(quartzDir, ".quartz", "plugins", "explorer");
		expect(existsSync(pluginPath)).toBe(true);
		expect(readUserQuartzConfig(quartzDir)).toContain(
			"github:quartz-community/explorer",
		);
		writeNoteToQuartz(
			quartzDir,
			"index.md",
			"---\ntitle: Plugin Add\npublish: true\n---\nAdded plugin",
		);
		const buildResult = await runQuartzBuild(quartzDir);
		expect(buildResult.exitCode).toBe(0);
		expect(outputExists(quartzDir)).toBe(true);
	}, 120_000);

	it("Remove plugin", async () => {
		const addResult = addExplorerFromGithub(quartzDir);
		expect(addResult.exitCode).toBe(0);
		const removeResult = runQuartzPlugin(quartzDir, "remove", ["explorer"]);
		expect(removeResult.exitCode).toBe(0);
		const pluginPath = join(quartzDir, ".quartz", "plugins", "explorer");
		expect(existsSync(pluginPath)).toBe(false);
		expect(readUserQuartzConfig(quartzDir)).not.toContain(
			"github:quartz-community/explorer",
		);
		writeNoteToQuartz(
			quartzDir,
			"index.md",
			"---\ntitle: Plugin Remove\npublish: true\n---\nRemoved plugin",
		);
		const buildResult = await runQuartzBuild(quartzDir);
		expect(buildResult.exitCode).toBe(0);
		expect(outputExists(quartzDir)).toBe(true);
	}, 120_000);

	it("Install plugins from config", async () => {
		const installResult = runQuartzPlugin(quartzDir, "install");
		expect(installResult.exitCode).toBe(0);
		writeNoteToQuartz(
			quartzDir,
			"index.md",
			"---\ntitle: Plugin Install\npublish: true\n---\nInstalled plugins",
		);
		const buildResult = await runQuartzBuild(quartzDir);
		expect(buildResult.exitCode).toBe(0);
		expect(outputExists(quartzDir)).toBe(true);
	}, 120_000);

	it("Add non-existent plugin fails gracefully", () => {
		const result = runQuartzPlugin(quartzDir, "add", [
			"github:nonexistent-org/nonexistent-plugin-12345",
		]);
		console.info(`Non-existent plugin add exit ${result.exitCode}`);
		const output = result.stdout + result.stderr;
		expect(output).toContain("Failed to add");
	}, 120_000);

	it("Build after adding and then removing a plugin", async () => {
		const addResult = addExplorerFromGithub(quartzDir);
		expect(addResult.exitCode).toBe(0);
		writeNoteToQuartz(
			quartzDir,
			"index.md",
			"---\ntitle: Plugin Lifecycle\npublish: true\n---\nLifecycle test",
		);
		const buildAfterAdd = await runQuartzBuild(quartzDir);
		expect(buildAfterAdd.exitCode).toBe(0);
		const removeResult = runQuartzPlugin(quartzDir, "remove", ["explorer"]);
		expect(removeResult.exitCode).toBe(0);
		const buildAfterRemove = await runQuartzBuild(quartzDir);
		expect(buildAfterRemove.exitCode).toBe(0);
	}, 120_000);
});
