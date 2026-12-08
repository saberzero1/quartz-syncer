import type QuartzSyncer from "src/main";
import type { PublishTarget } from "src/models/settings";
import type { Publisher } from "src/publisher/Publisher";
import {
	describeBlocker,
	resolvePublishTarget,
} from "src/publisher/PublishTargetResolver";
import type { PublishResult, PublishStatus } from "src/publisher/types";
import type { PublishFile } from "src/publishFile/PublishFile";
import { isPdfFile } from "src/utils/mediaTypes";

/** What "publish all changes" would publish, derived from one status. */
export type PendingChanges = {
	/** Unpublished notes first, then changed notes. */
	files: PublishFile[];
	newNotes: number;
	changedNotes: number;
	/**
	 * Distinct media files linked by those notes. Publishing uploads only the
	 * ones that differ from the destination, so this is an upper bound.
	 */
	linkedMedia: number;
	/**
	 * Changed notes whose output depends on queries. Their category is not
	 * known until they are compiled, so some may turn out to be unchanged.
	 */
	dynamicNotes: number;
};

export type PublishAllOutcome =
	| { kind: "no-destination"; message: string }
	| { kind: "busy" }
	| { kind: "nothing-to-publish" }
	| { kind: "cancelled"; pending: PendingChanges }
	| { kind: "destination-changed"; pending: PendingChanges }
	| {
			kind: "published";
			pending: PendingChanges;
			destination: PublishTarget;
			result: PublishResult;
	  }
	| { kind: "failed"; error: string; pending?: PendingChanges };

export type PublishAllOptions = {
	/**
	 * Asked once the pending changes are known. Omit to publish without
	 * asking; resolve `false` to cancel.
	 */
	confirm?: (
		pending: PendingChanges,
		destination: PublishTarget,
	) => Promise<boolean>;
	/**
	 * Called once a destination is resolved, before the status load, which
	 * can take a while on a cold cache. Never called for a refusal.
	 */
	onCheckingStatus?: () => void;
	/** Called right before the publish starts. */
	onPublishing?: (pending: PendingChanges) => void;
	message?: string;
};

export const PUBLISH_ALL_COMMIT_MESSAGE = "Published via Quartz Syncer";

/**
 * The notes a full publish covers: every unpublished and changed note.
 * Deleted notes are deliberately excluded — removing files from the site is
 * the job of the Publication Center's Delete button and the CLI's `sync force`.
 */
export function collectPendingChanges(
	status: PublishStatus,
	excludePdfFiles = false,
): PendingChanges {
	const files = [...status.unpublished, ...status.changed];
	const media = new Set<string>();

	for (const file of files) {
		for (const link of status.mediaLinks?.get(file.getVaultPath()) ?? []) {
			if (excludePdfFiles && isPdfFile(link)) continue;
			media.add(link);
		}
	}

	const dynamic = status.dynamic;

	return {
		files,
		newNotes: status.unpublished.length,
		changedNotes: status.changed.length,
		linkedMedia: media.size,
		dynamicNotes: dynamic
			? status.changed.filter((file) => dynamic.has(file.getVaultPath()))
					.length
			: 0,
	};
}

const running = new WeakSet<QuartzSyncer>();

/**
 * Publish every new and changed note, with its linked media, to the resolved
 * destination. Shared by the command palette and the operability facade so
 * both refuse, count and publish identically.
 */
export async function publishAllChanges(
	plugin: QuartzSyncer,
	options: PublishAllOptions = {},
): Promise<PublishAllOutcome> {
	const target = resolvePublishTarget(plugin.settings);
	const publisher = target.effective ? plugin.getPublisher() : null;

	if (!target.effective || !publisher) {
		return {
			kind: "no-destination",
			message: describeBlocker(
				target.blocker ?? "none-configured",
				plugin.settings,
			),
		};
	}

	if (running.has(plugin)) return { kind: "busy" };

	running.add(plugin);

	// Auto-publish must not race this publish, but an already paused engine
	// (an open Publication Center) is left for its owner to resume.
	const engine = plugin.getBackgroundEngine();
	const pausedHere = !!engine && !engine.isAutoPublishPaused;

	if (pausedHere) plugin.pauseAutoPublish();

	publisher.beginDynamicSession();

	let pending: PendingChanges | undefined;

	try {
		const destination = plugin.statusCache.getDestination();

		options.onCheckingStatus?.();

		const status = await loadStatus(plugin, publisher);

		if (plugin.statusCache.getDestination() !== destination) {
			return {
				kind: "destination-changed",
				pending: collectPendingChanges(
					status,
					plugin.settings.excludePdfFiles,
				),
			};
		}

		plugin.statusCache.setStatus(status, destination);
		pending = collectPendingChanges(
			status,
			plugin.settings.excludePdfFiles,
		);

		if (pending.files.length === 0) return { kind: "nothing-to-publish" };

		if (
			options.confirm &&
			!(await options.confirm(pending, target.effective))
		) {
			return { kind: "cancelled", pending };
		}

		// Settings may have changed while the confirmation was open; publishing
		// then would write to a destination the user did not confirm.
		const current = plugin.getPublisher();

		if (
			!current ||
			plugin.statusCache.getDestination() !== destination ||
			resolvePublishTarget(plugin.settings).effective !== target.effective
		) {
			return { kind: "destination-changed", pending };
		}

		options.onPublishing?.(pending);

		const result = await current.publishBatch(
			pending.files,
			options.message ?? PUBLISH_ALL_COMMIT_MESSAGE,
		);

		if (!result.success) {
			return {
				kind: "failed",
				error: result.error ?? "Publish failed",
				pending,
			};
		}

		return {
			kind: "published",
			pending,
			destination: target.effective,
			result,
		};
	} catch (error) {
		return {
			kind: "failed",
			error: error instanceof Error ? error.message : String(error),
			pending,
		};
	} finally {
		publisher.endDynamicSession();

		if (pausedHere) plugin.resumeAutoPublish();

		running.delete(plugin);
	}
}

/** Reuses a status load already in flight, as the Publication Center does. */
async function loadStatus(
	plugin: QuartzSyncer,
	publisher: Publisher,
): Promise<PublishStatus> {
	const statusCache = plugin.statusCache;
	let inflight = statusCache.getInflight();

	if (!inflight) {
		inflight = publisher.getPublishStatus();
		statusCache.setInflight(inflight);
	}

	try {
		return await inflight;
	} finally {
		statusCache.clearInflight(inflight);
	}
}
