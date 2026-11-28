import type QuartzSyncer from "src/main";
import type { CliHandler } from "src/cli/types";
import { NodeDetector } from "src/quartz/NodeDetector";
import { requireGit, requireQuartzRunner } from "src/cli/handlers/guards";
import { V4_MANAGEMENT_UNSUPPORTED } from "src/quartz/QuartzCompatibility";
import {
	describeUpgradeOutcome,
	runCheckedUpgrade,
} from "src/quartz/QuartzUpgradeCheck";
import { expandTilde } from "src/utils/external-fs";

export function createUpgradeHandler(plugin: QuartzSyncer): CliHandler {
	return async (params) => {
		if (!(await plugin.quartzCompatibility.supportsV5Management())) {
			return { success: false, error: V4_MANAGEMENT_UNSUPPORTED };
		}

		const runnerCheck = requireQuartzRunner(plugin);
		if (runnerCheck) {
			return runnerCheck;
		}
		const quartzRunner = plugin.quartzRunner;
		if (!quartzRunner) {
			return {
				success: false,
				error: "System commands are not available. Enable them in settings and ensure Node.js is installed.",
			};
		}

		const gitCheck = await requireGit(plugin);
		if (gitCheck) {
			return gitCheck;
		}

		const nodeCheck = await new NodeDetector().checkRequirement(
			expandTilde(plugin.settings.quartzRepoPath),
			{ atLeastDefault: true },
		);
		if (!nodeCheck.ok) {
			return { success: false, error: nodeCheck.message };
		}

		const isDryRun = params.flags.has("dry-run");

		if (isDryRun) {
			return {
				success: true,
				data: {
					message:
						"Dry run: would run 'npx quartz upgrade' in local Quartz repository.",
					quartzRepoPath: plugin.settings.quartzRepoPath,
				},
			};
		}

		const run = await runCheckedUpgrade(
			{ quartzRunner, gitRunner: plugin.gitRunner },
			{ cwd: expandTilde(plugin.settings.quartzRepoPath) },
		);

		if (run.kind === "blocked") {
			return { success: false, error: run.blockers.join("\n") };
		}

		const { outcome } = run;
		if (outcome.status === "failed") {
			const nextSteps = outcome.canRestore
				? [
						...outcome.nextSteps,
						"From the CLI: obsidian quartz-syncer:quartz-restore force",
					]
				: outcome.nextSteps;
			return {
				success: false,
				error: describeUpgradeOutcome({ ...outcome, nextSteps }),
			};
		}

		return {
			success: true,
			data: {
				message: describeUpgradeOutcome(outcome),
				status: outcome.status,
				fromVersion: outcome.fromVersion,
				toVersion: outcome.toVersion,
			},
		};
	};
}
