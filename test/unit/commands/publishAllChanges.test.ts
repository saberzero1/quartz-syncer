import { beforeEach, describe, expect, it, vi } from "vitest";
import { notices, resetNotices } from "obsidian";
import { DEFAULT_SETTINGS } from "src/main";
import type QuartzSyncer from "src/main";
import type { Publisher } from "src/publisher/Publisher";
import type { PublishStatus } from "src/publisher/types";
import type { PublishFile } from "src/publishFile/PublishFile";
import { StatusCacheService } from "src/services/StatusCacheService";
import {
	collectPendingChanges,
	publishAllChanges,
} from "src/services/PublishAllChanges";
import { runPublishAllChangesCommand } from "src/commands/publishAllChanges";
import { PublishAllChangesModal } from "src/views/PublishAllChangesModal";

vi.mock("src/views/PublishAllChangesModal", async (importOriginal) => {
	const original =
		await importOriginal<
			typeof import("src/views/PublishAllChangesModal")
		>();

	return {
		...original,
		PublishAllChangesModal: { confirm: vi.fn() },
	};
});

const confirmModal = vi.mocked(PublishAllChangesModal.confirm);

function note(path: string): PublishFile {
	return { getVaultPath: () => path, file: { path } } as PublishFile;
}

function pendingStatus(): PublishStatus {
	return {
		unpublished: [note("New.md")],
		changed: [note("Changed.md"), note("Query.md")],
		published: [note("Synced.md")],
		deleted: ["Removed.md"],
		media: [],
		arbitrary: [],
		mediaLinks: new Map([
			["New.md", ["a.png", "b.png"]],
			["Changed.md", ["b.png"]],
			["Synced.md", ["c.png"]],
		]),
		dynamic: new Set(["Query.md", "Synced.md"]),
	};
}

function emptyStatus(): PublishStatus {
	return {
		unpublished: [],
		changed: [],
		published: [note("Synced.md")],
		deleted: ["Removed.md"],
		media: [],
		arbitrary: [],
	};
}

function setup(
	options: {
		status?: PublishStatus;
		confirm?: boolean;
		settings?: Partial<QuartzSyncer["settings"]>;
		autoPublishPaused?: boolean;
	} = {},
) {
	const publisher = {
		beginDynamicSession: vi.fn(),
		endDynamicSession: vi.fn(),
		getPublishStatus: vi
			.fn<Publisher["getPublishStatus"]>()
			.mockResolvedValue(options.status ?? pendingStatus()),
		publishBatch: vi.fn<Publisher["publishBatch"]>().mockResolvedValue({
			success: true,
			commitSha: "abc123",
			filesPublished: 3,
			filesDeleted: 0,
		}),
		deleteBatch: vi.fn(),
	};
	const statusCache = new StatusCacheService("", "");
	statusCache.setDestination("remote:https://example.com/r.git#v5");
	const engine = { isAutoPublishPaused: options.autoPublishPaused ?? false };
	const plugin = {
		app: {},
		settings: {
			...DEFAULT_SETTINGS,
			gitRemoteUrl: "https://example.com/r.git",
			confirmPublishAllChanges: options.confirm ?? true,
			...options.settings,
		},
		statusCache,
		getPublisher: vi.fn(() => publisher as unknown as Publisher),
		getBackgroundEngine: vi.fn(() => engine),
		pauseAutoPublish: vi.fn(),
		resumeAutoPublish: vi.fn(),
	} as unknown as QuartzSyncer;

	return { plugin, publisher, statusCache };
}

beforeEach(() => {
	resetNotices();
	confirmModal.mockReset();
});

describe("collectPendingChanges", () => {
	it("counts new and changed notes, distinct linked media and dynamic notes", () => {
		const pending = collectPendingChanges(pendingStatus());

		expect(pending.files.map((file) => file.getVaultPath())).toEqual([
			"New.md",
			"Changed.md",
			"Query.md",
		]);
		expect(pending).toMatchObject({
			newNotes: 1,
			changedNotes: 2,
			// a.png and b.png; c.png belongs to an already published note.
			linkedMedia: 2,
			// Synced.md is dynamic but not pending.
			dynamicNotes: 1,
		});
	});

	it("never includes deleted notes", () => {
		const pending = collectPendingChanges(emptyStatus());

		expect(pending.files).toEqual([]);
		expect(pending.linkedMedia).toBe(0);
	});
});

describe("Publish all changes command", () => {
	it("asks first when confirmation is on, then publishes every new and changed note", async () => {
		const { plugin, publisher } = setup({ confirm: true });
		confirmModal.mockResolvedValue(true);

		const outcome = await runPublishAllChangesCommand(plugin);

		expect(confirmModal).toHaveBeenCalledOnce();
		expect(confirmModal.mock.calls[0]?.[1]).toMatchObject({
			newNotes: 1,
			changedNotes: 2,
			linkedMedia: 2,
		});
		expect(confirmModal.mock.calls[0]?.[2]).toBe("remote");
		expect(publisher.publishBatch).toHaveBeenCalledOnce();
		expect(publisher.publishBatch.mock.calls[0]?.[1]).toBe(
			"Published via Quartz Syncer",
		);
		expect(
			publisher.publishBatch.mock.calls[0]?.[0].map((file) =>
				file.getVaultPath(),
			),
		).toEqual(["New.md", "Changed.md", "Query.md"]);
		expect(outcome.kind).toBe("published");
		expect(notices.at(-1)).toBe("Quartz Syncer: published 3 notes.");
	});

	it("publishes nothing when the confirmation is cancelled", async () => {
		const { plugin, publisher } = setup({ confirm: true });
		confirmModal.mockResolvedValue(false);

		const outcome = await runPublishAllChangesCommand(plugin);

		expect(outcome.kind).toBe("cancelled");
		expect(publisher.publishBatch).not.toHaveBeenCalled();
		expect(notices).toEqual(["Quartz Syncer: looking for changes…"]);
	});

	it("publishes directly when confirmation is off", async () => {
		const { plugin, publisher } = setup({ confirm: false });

		const outcome = await runPublishAllChangesCommand(plugin);

		expect(confirmModal).not.toHaveBeenCalled();
		expect(publisher.publishBatch).toHaveBeenCalledOnce();
		expect(outcome.kind).toBe("published");
		expect(notices).toEqual([
			"Quartz Syncer: looking for changes…",
			"Quartz Syncer: publishing 3 notes…",
			"Quartz Syncer: published 3 notes.",
		]);
	});

	it.each([true, false])(
		"shows a notice instead of a modal when nothing is pending (confirm %s)",
		async (confirm) => {
			const { plugin, publisher } = setup({
				confirm,
				status: emptyStatus(),
			});

			const outcome = await runPublishAllChangesCommand(plugin);

			expect(outcome.kind).toBe("nothing-to-publish");
			expect(confirmModal).not.toHaveBeenCalled();
			expect(publisher.publishBatch).not.toHaveBeenCalled();
			expect(publisher.deleteBatch).not.toHaveBeenCalled();
			expect(notices.at(-1)).toBe(
				"Quartz Syncer: no new or changed notes to publish.",
			);
		},
	);

	it("refuses without a destination, before loading any status", async () => {
		const { plugin, publisher } = setup({
			settings: { gitRemoteUrl: "", quartzRepoPath: "" },
		});

		const outcome = await runPublishAllChangesCommand(plugin);

		expect(outcome.kind).toBe("no-destination");
		expect(plugin.getPublisher).not.toHaveBeenCalled();
		expect(publisher.getPublishStatus).not.toHaveBeenCalled();
		expect(confirmModal).not.toHaveBeenCalled();
		expect(notices).toEqual([
			"Quartz Syncer: No repository configured. Nothing was published.",
		]);
	});

	// resolvePublishTarget never swaps a requested destination for another.
	it("refuses a requested local folder that is not set, rather than publishing to the remote", async () => {
		const { plugin, publisher } = setup({
			settings: { publishTarget: "local", quartzRepoPath: "" },
		});

		const outcome = await runPublishAllChangesCommand(plugin);

		expect(outcome.kind).toBe("no-destination");
		expect(publisher.publishBatch).not.toHaveBeenCalled();
		expect(notices).toEqual([
			"Quartz Syncer: Publish target is the local folder, but no local Quartz repo path is set. Nothing was published.",
		]);
	});

	it("refuses when the publisher cannot be built", async () => {
		const { plugin } = setup();
		vi.mocked(plugin.getPublisher).mockReturnValue(null);

		const outcome = await runPublishAllChangesCommand(plugin);

		expect(outcome.kind).toBe("no-destination");
	});

	it("does not publish when the destination changes while the confirmation is open", async () => {
		const { plugin, publisher, statusCache } = setup({ confirm: true });
		confirmModal.mockImplementation(async () => {
			statusCache.setDestination("local:/quartz");
			return true;
		});

		const outcome = await runPublishAllChangesCommand(plugin);

		expect(outcome.kind).toBe("destination-changed");
		expect(publisher.publishBatch).not.toHaveBeenCalled();
		expect(notices.at(-1)).toBe(
			"Quartz Syncer: the publish destination changed. Nothing was published.",
		);
	});

	it("reports a failed publish", async () => {
		const { plugin, publisher } = setup({ confirm: false });
		publisher.publishBatch.mockResolvedValue({
			success: false,
			filesPublished: 0,
			filesDeleted: 0,
			error: "push rejected",
		});

		const outcome = await runPublishAllChangesCommand(plugin);

		expect(outcome.kind).toBe("failed");
		expect(notices.at(-1)).toBe(
			"Quartz Syncer: publish failed: push rejected",
		);
	});

	it("reports a status load that throws", async () => {
		const { plugin, publisher } = setup({ confirm: false });
		publisher.getPublishStatus.mockRejectedValue(new Error("offline"));

		await runPublishAllChangesCommand(plugin);

		expect(publisher.publishBatch).not.toHaveBeenCalled();
		expect(notices.at(-1)).toBe("Quartz Syncer: publish failed: offline");
		expect(publisher.endDynamicSession).toHaveBeenCalledOnce();
	});

	it("names skipped notes", async () => {
		const { plugin, publisher } = setup({ confirm: false });
		publisher.publishBatch.mockResolvedValue({
			success: true,
			filesPublished: 2,
			filesDeleted: 0,
			failures: [{ vaultPath: "Query.md", error: "boom" }],
		});
		const error = vi.spyOn(console, "error").mockImplementation(() => {});

		await runPublishAllChangesCommand(plugin);

		expect(notices.at(-1)).toBe(
			"Quartz Syncer: published 2 notes. Skipped 1: Query.md. See console for details.",
		);
		error.mockRestore();
	});

	it("refuses a second run while one is in progress", async () => {
		const { plugin, publisher } = setup({ confirm: true });
		let release: ((value: boolean) => void) | undefined;
		confirmModal.mockReturnValue(
			new Promise((resolve) => {
				release = resolve;
			}),
		);

		const first = runPublishAllChangesCommand(plugin);
		await vi.waitFor(() => expect(confirmModal).toHaveBeenCalled());
		const second = await runPublishAllChangesCommand(plugin);
		release?.(true);
		await first;

		expect(second.kind).toBe("busy");
		expect(publisher.publishBatch).toHaveBeenCalledOnce();
		expect(notices).toContain(
			"Quartz Syncer: already publishing all changes.",
		);
	});
});

describe("publishAllChanges", () => {
	it("pauses auto-publish for the run and wraps it in one dynamic session", async () => {
		const { plugin, publisher } = setup();

		await publishAllChanges(plugin);

		expect(plugin.pauseAutoPublish).toHaveBeenCalledOnce();
		expect(plugin.resumeAutoPublish).toHaveBeenCalledOnce();
		expect(publisher.beginDynamicSession).toHaveBeenCalledOnce();
		expect(publisher.endDynamicSession).toHaveBeenCalledOnce();
	});

	it("leaves an auto-publish pause it did not make for its owner to lift", async () => {
		const { plugin } = setup({ autoPublishPaused: true });

		await publishAllChanges(plugin);

		expect(plugin.pauseAutoPublish).not.toHaveBeenCalled();
		expect(plugin.resumeAutoPublish).not.toHaveBeenCalled();
	});

	it("stores the fresh status for the Publication Center and status bar", async () => {
		const { plugin, statusCache } = setup({ status: emptyStatus() });

		await publishAllChanges(plugin);

		expect(statusCache.getStatus()?.published[0]?.getVaultPath()).toBe(
			"Synced.md",
		);
	});

	it("joins a status load already in flight instead of starting another", async () => {
		const { plugin, publisher, statusCache } = setup();
		statusCache.setInflight(Promise.resolve(emptyStatus()));

		const outcome = await publishAllChanges(plugin);

		expect(publisher.getPublishStatus).not.toHaveBeenCalled();
		expect(outcome.kind).toBe("nothing-to-publish");
	});

	it("uses a custom commit message", async () => {
		const { plugin, publisher } = setup();

		await publishAllChanges(plugin, { message: "Weekly update" });

		expect(publisher.publishBatch.mock.calls[0]?.[1]).toBe("Weekly update");
	});
});
