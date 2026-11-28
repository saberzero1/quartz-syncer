import { Notice } from "obsidian";
import type QuartzSyncer from "src/main";
import {
	publishAllChanges,
	type PublishAllOutcome,
} from "src/services/PublishAllChanges";
import {
	countLabel,
	PublishAllChangesModal,
} from "src/views/PublishAllChangesModal";

/**
 * The "Publish all changes" palette command. Asks first when
 * `confirmPublishAllChanges` is on, and reports every outcome as a notice.
 */
export async function runPublishAllChangesCommand(
	plugin: QuartzSyncer,
): Promise<PublishAllOutcome> {
	let progress: Notice | null = null;
	const clearProgress = () => {
		progress?.hide();
		progress = null;
	};

	try {
		const outcome = await publishAllChanges(plugin, {
			confirm: plugin.settings.confirmPublishAllChanges
				? (pending, destination) => {
						clearProgress();

						return PublishAllChangesModal.confirm(
							plugin.app,
							pending,
							destination,
						);
					}
				: undefined,
			onCheckingStatus: () => {
				progress = new Notice("Quartz Syncer: looking for changes…", 0);
			},
			onPublishing: (pending) => {
				clearProgress();
				progress = new Notice(
					`Quartz Syncer: publishing ${countLabel(pending.files.length, "note", "notes")}…`,
					0,
				);
			},
		});

		clearProgress();
		reportOutcome(outcome);

		return outcome;
	} finally {
		clearProgress();
	}
}

function reportOutcome(outcome: PublishAllOutcome): void {
	switch (outcome.kind) {
		case "no-destination":
			new Notice(
				`Quartz Syncer: ${outcome.message} Nothing was published.`,
			);
			return;
		case "busy":
			new Notice("Quartz Syncer: already publishing all changes.");
			return;
		case "nothing-to-publish":
			new Notice("Quartz Syncer: no new or changed notes to publish.");
			return;
		case "cancelled":
			return;
		case "destination-changed":
			new Notice(
				"Quartz Syncer: the publish destination changed. Nothing was published.",
			);
			return;
		case "failed":
			new Notice(`Quartz Syncer: publish failed: ${outcome.error}`);
			return;
		case "published": {
			const { result } = outcome;
			const skipped = result.failures ?? [];

			for (const failure of skipped) {
				console.error(
					`Quartz Syncer: skipped "${failure.vaultPath}": ${failure.error}`,
				);
			}

			if (result.unchanged) {
				new Notice("Quartz Syncer: everything was already up to date.");
			} else if (skipped.length > 0) {
				new Notice(
					`Quartz Syncer: published ${countLabel(result.filesPublished, "note", "notes")}. Skipped ${skipped.length}: ${skipped
						.map((failure) => failure.vaultPath)
						.join(", ")}. See console for details.`,
					10000,
				);
			} else {
				new Notice(
					`Quartz Syncer: published ${countLabel(result.filesPublished, "note", "notes")}.`,
				);
			}
			return;
		}
	}
}
