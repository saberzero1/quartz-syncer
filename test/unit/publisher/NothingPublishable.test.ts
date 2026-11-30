import { describe, expect, it } from "vitest";
import type { App } from "obsidian";
import type QuartzSyncerSettings from "src/models/settings";
import { diagnoseNothingPublishable } from "src/publisher/NothingPublishable";

function makeApp(
	notes: Record<string, Record<string, unknown> | undefined>,
	folders: string[] = [],
): App {
	const files = Object.keys(notes).map((path) => ({ path }));
	return {
		vault: {
			getMarkdownFiles: () => files,
			getFolderByPath: (path: string) =>
				folders.includes(path) ? { path } : null,
		},
		metadataCache: {
			getFileCache: (file: { path: string }) => ({
				frontmatter: notes[file.path],
			}),
		},
	} as unknown as App;
}

function makeSettings(
	overrides: Partial<QuartzSyncerSettings> = {},
): QuartzSyncerSettings {
	return {
		vaultPath: "/",
		publishFrontmatterKey: "publish",
		allNotesPublishableByDefault: false,
		...overrides,
	} as QuartzSyncerSettings;
}

const allDeleted = { unpublished: 0, changed: 0, published: 0, deleted: 720 };

describe("diagnoseNothingPublishable", () => {
	it("stays quiet while anything is publishable", () => {
		const app = makeApp({});

		expect(
			diagnoseNothingPublishable(app, makeSettings(), {
				...allDeleted,
				published: 1,
			}),
		).toBeNull();
	});

	it("stays quiet when nothing would be deleted", () => {
		expect(
			diagnoseNothingPublishable(makeApp({}), makeSettings(), {
				...allDeleted,
				deleted: 0,
			}),
		).toBeNull();
	});

	it("names a vault root folder that no longer exists, and the notes outside it", () => {
		const app = makeApp(
			{
				"Blog (new)/a.md": { publish: true },
				"Blog (new)/b.md": { publish: true },
			},
			["Blog (new)"],
		);

		const diagnosis = diagnoseNothingPublishable(
			app,
			makeSettings({ vaultPath: "Blog/" }),
			allDeleted,
		);

		expect(diagnosis?.deletedCount).toBe(720);
		expect(diagnosis?.reasons).toEqual([
			'The vault root folder "Blog" does not exist in this vault. Was it renamed or moved?',
			'2 notes have "publish: true" outside the vault root folder "Blog".',
		]);
	});

	it("points at a publish key that no note sets as written", () => {
		const app = makeApp({
			"a.md": { Publish: true },
			"b.md": { publish: false },
			"c.md": { title: "C" },
		});

		expect(
			diagnoseNothingPublishable(app, makeSettings(), allDeleted)
				?.reasons,
		).toEqual([
			'No note has "publish: true". 2 notes set "publish" with other spelling or capitalisation, or to a value that is not true.',
		]);
	});

	it("falls back to indexing or syncing when the settings look right", () => {
		const app = makeApp({ "a.md": { title: "A" } });

		expect(
			diagnoseNothingPublishable(
				app,
				makeSettings({ allNotesPublishableByDefault: true }),
				allDeleted,
			)?.reasons,
		).toEqual([
			"Obsidian may not have finished indexing or syncing this vault. Wait for it, then refresh.",
		]);
	});
});
