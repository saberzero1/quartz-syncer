import type { GitRunner } from "src/process/runners/GitRunner";
import type {
	QuartzRunner,
	QuartzRunnerOptions,
} from "src/process/runners/QuartzRunner";
import type { ProcessResult } from "src/process/types";
import { LocalFileSource } from "src/quartz/LocalFileSource";
import { QuartzVersionDetector } from "src/quartz/QuartzVersionDetector";
import { satisfiesQuartzVersion } from "src/quartz/QuartzVersionRange";
import { externalIsDirectorySync, joinPath } from "src/utils/external-fs";

/**
 * `quartz upgrade` exits 0 when its pull fails or conflicts, so a zero exit
 * code says nothing about the outcome. These checks read the site itself.
 */

/** Where `quartz upgrade` moves `content/` while it pulls (Quartz 5.x). */
export const CONTENT_CACHE_PATH = ".quartz-cache/content-cache";
/** `quartz upgrade` runs without `--directory`, so it stashes `content/`. */
export const CONTENT_FOLDER = "content";

export interface QuartzSiteState {
	version: string | null;
	unmergedFiles: string[];
	mergeInProgress: boolean;
	/** A stash at {@link CONTENT_CACHE_PATH} exists. */
	contentStashed: boolean;
	/** The {@link CONTENT_FOLDER} directory exists. */
	contentPresent: boolean;
}

export type UpgradeOutcomeStatus = "upgraded" | "unchanged" | "failed";

export interface UpgradeOutcome {
	status: UpgradeOutcomeStatus;
	fromVersion: string | null;
	toVersion: string | null;
	conflicts: string[];
	mergeInProgress: boolean;
	contentStashed: boolean;
	/** Restoring is only safe to offer when content/ is gone and the stash is the only copy. */
	canRestore: boolean;
	problems: string[];
	nextSteps: string[];
}

const PULL_FAILED = /An error occurred (?:above )?while pulling updates/;

export async function inspectQuartzSite(
	repoPath: string,
	gitRunner: Pick<GitRunner, "unmergedFiles" | "mergeInProgress"> | null,
): Promise<QuartzSiteState> {
	const version = await QuartzVersionDetector.getQuartzPackageVersion(
		new LocalFileSource(repoPath),
	);
	let unmergedFiles: string[] = [];
	let mergeInProgress = false;
	if (gitRunner) {
		const unmerged = await gitRunner.unmergedFiles({ cwd: repoPath });
		if (unmerged.ok) unmergedFiles = unmerged.data.files;
		const merge = await gitRunner.mergeInProgress({ cwd: repoPath });
		if (merge.ok) mergeInProgress = merge.data.inProgress;
	}
	return {
		version,
		unmergedFiles,
		mergeInProgress,
		contentStashed: externalIsDirectorySync(
			joinPath(repoPath, CONTENT_CACHE_PATH),
		),
		contentPresent: externalIsDirectorySync(
			joinPath(repoPath, CONTENT_FOLDER),
		),
	};
}

/**
 * Reasons not to start an upgrade. A leftover stash is the important one:
 * `quartz upgrade` deletes `.quartz-cache/content-cache` before stashing
 * again, which would destroy the only copy of the content.
 */
export function upgradeBlockers(state: QuartzSiteState): string[] {
	const blockers: string[] = [];
	if (state.contentStashed) {
		blockers.push(
			state.contentPresent
				? `A previous upgrade left a copy of your content in ${CONTENT_CACHE_PATH}. Compare it with ${CONTENT_FOLDER}/, keep the complete one, and delete ${CONTENT_CACHE_PATH} before upgrading.`
				: `Your content is still in ${CONTENT_CACHE_PATH} from a previous upgrade. Restore it (Quartz Hub: Restore content, or \`npx quartz restore\`) before upgrading.`,
		);
	}
	if (state.mergeInProgress || state.unmergedFiles.length > 0) {
		blockers.push(
			`A merge is in progress in the site repository${formatFileList(state.unmergedFiles)}. Resolve and commit it, or run \`git merge --abort\`, before upgrading.`,
		);
	}
	return blockers;
}

export function assessUpgrade(
	before: QuartzSiteState,
	after: QuartzSiteState,
	result?: Pick<ProcessResult, "exitCode" | "killed" | "stdout" | "stderr">,
	expectedVersion?: string | null,
): UpgradeOutcome {
	const problems: string[] = [];
	const nextSteps: string[] = [];
	const conflicts = after.unmergedFiles;
	const mergeInProgress = after.mergeInProgress || conflicts.length > 0;
	const canRestore = after.contentStashed && !after.contentPresent;

	if (result?.killed) {
		problems.push("The upgrade was interrupted before it finished.");
	} else if (result && result.exitCode !== 0) {
		problems.push(`The upgrade exited with code ${result.exitCode}.`);
	}

	if (mergeInProgress) {
		problems.push(
			`The upgrade stopped with merge conflicts${formatFileList(conflicts)}.`,
		);
		nextSteps.push(
			"Resolve the conflicts, commit, then run `npx quartz sync --no-pull`; or run `git merge --abort` in the site folder to go back to the previous version.",
		);
	} else if (result && PULL_FAILED.test(result.stdout + result.stderr)) {
		problems.push("Quartz could not pull the upstream changes.");
		nextSteps.push(
			"Check your network connection and git credentials, then try again.",
		);
	}

	if (after.contentStashed) {
		if (canRestore) {
			problems.push(
				`Your content folder is still in ${CONTENT_CACHE_PATH}.`,
			);
			nextSteps.push(
				"Restore it: Quartz Hub → Restore content, or run `npx quartz restore` in the site folder.",
			);
		} else {
			problems.push(
				`A copy of your content was left in ${CONTENT_CACHE_PATH}.`,
			);
			nextSteps.push(
				`Compare it with ${CONTENT_FOLDER}/ and keep the complete one; \`npx quartz restore\` replaces ${CONTENT_FOLDER}/ with the copy.`,
			);
		}
	} else if (before.contentPresent && !after.contentPresent) {
		problems.push(`The ${CONTENT_FOLDER} folder is missing.`);
		nextSteps.push(
			"Check `git status` in the site folder; republish your notes if they are gone.",
		);
	}

	const fromVersion = before.version;
	const toVersion = after.version;
	const versionChanged = fromVersion !== toVersion;
	if (
		problems.length === 0 &&
		!versionChanged &&
		expectedVersion &&
		toVersion &&
		satisfiesQuartzVersion(`>${toVersion}`, expectedVersion) === true
	) {
		problems.push(
			`Quartz is still at ${toVersion} although ${expectedVersion} is available.`,
		);
		nextSteps.push("Check the output above for errors, then try again.");
	}

	const status: UpgradeOutcomeStatus =
		problems.length > 0
			? "failed"
			: versionChanged
				? "upgraded"
				: "unchanged";

	return {
		status,
		fromVersion,
		toVersion,
		conflicts,
		mergeInProgress,
		contentStashed: after.contentStashed,
		canRestore,
		problems,
		nextSteps,
	};
}

export function describeUpgradeOutcome(outcome: UpgradeOutcome): string {
	if (outcome.status === "upgraded") {
		return `Quartz upgraded from ${outcome.fromVersion ?? "unknown"} to ${outcome.toVersion ?? "unknown"}.`;
	}
	if (outcome.status === "unchanged") {
		return `Quartz is up to date (${outcome.toVersion ?? "version unknown"}).`;
	}
	return [
		"Quartz upgrade failed.",
		...outcome.problems,
		...(outcome.nextSteps.length > 0
			? ["Next steps:", ...outcome.nextSteps.map((step) => `- ${step}`)]
			: []),
	].join("\n");
}

export type CheckedUpgradeResult =
	| { kind: "blocked"; blockers: string[] }
	| { kind: "ran"; outcome: UpgradeOutcome };

/**
 * Runs `npx quartz upgrade` between two inspections of the site and judges
 * the result from the site's state rather than the exit code.
 */
export async function runCheckedUpgrade(
	deps: {
		quartzRunner: Pick<QuartzRunner, "upgrade">;
		gitRunner: Pick<GitRunner, "unmergedFiles" | "mergeInProgress"> | null;
	},
	options: Omit<QuartzRunnerOptions, "cwd" | "port"> & {
		cwd: string;
		expectedVersion?: string | null;
	},
): Promise<CheckedUpgradeResult> {
	const { cwd, expectedVersion, ...runnerOptions } = options;
	const before = await inspectQuartzSite(cwd, deps.gitRunner);
	const blockers = upgradeBlockers(before);
	if (blockers.length > 0) {
		return { kind: "blocked", blockers };
	}

	const result = await deps.quartzRunner.upgrade({ cwd, ...runnerOptions });
	const after = await inspectQuartzSite(cwd, deps.gitRunner);
	const outcome = assessUpgrade(
		before,
		after,
		result.processResult,
		expectedVersion,
	);
	if (!result.ok && !result.processResult) {
		// Refused before it started (desktop only, runner busy, …).
		outcome.status = "failed";
		outcome.problems.unshift(result.error);
	}
	return { kind: "ran", outcome };
}

function formatFileList(files: string[]): string {
	return files.length > 0 ? ` in: ${files.join(", ")}` : "";
}
