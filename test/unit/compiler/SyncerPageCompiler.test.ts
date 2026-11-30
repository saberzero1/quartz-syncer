/**
 * Layer 2: Compiler step unit tests.
 *
 * Each compiler step is tested in isolation with mocked Obsidian APIs.
 * During migration to remark-obsidian, the step implementations change
 * but these behavioral contracts must hold.
 */

import { SyncerPageCompiler } from "src/compiler/SyncerPageCompiler";
import { App, MetadataCache, Vault, TFile } from "obsidian";
import QuartzSyncerSettings from "src/models/settings";
import { PublishFile } from "src/publishFile/PublishFile";
import { DataStore } from "src/cache/DataStore";
import { vi, type Mock } from "vitest";

vi.mock("src/cache/DataStore");

function makeSettings(
	overrides: Partial<QuartzSyncerSettings> = {},
): QuartzSyncerSettings {
	return {
		vaultPath: "/",
		useExcalidraw: false,
		useDataview: false,
		usePermalink: false,
		includeAllFrontmatter: false,
		showCreatedTimestamp: false,
		showUpdatedTimestamp: false,
		showPublishedTimestamp: false,
		publishFrontmatterKey: "publish",
		allNotesPublishableByDefault: false,
		contentFolder: "content",
		createdTimestampKey: "created",
		updatedTimestampKey: "updated",
		publishedTimestampKey: "published",
		timestampFormat: "YYYY-MM-DD",
		frontmatterFormat: "yaml",
		useCache: false,
		syncCache: false,
		persistCache: false,
		cacheTimestamp: 0,
		cache: "",
		useAutoCardLink: false,
		useDatacore: false,
		useFantasyStatblocks: false,
		useBases: false,
		useCanvas: false,
		manageSyncerStyles: false,
		noteSettingsIsInitialized: false,
		lastUsedSettingsTab: "",
		pluginVersion: "0.0.0",
		diffViewStyle: "auto",
		gitRemoteUrl: "",
		gitBranch: "main",
		gitAuthType: "none",
		gitAuthUsername: "",
		gitCorsProxyUrl: "",
		gitProviderHint: "github",
		...overrides,
	} as QuartzSyncerSettings;
}

function makeCompiler(
	settingsOverrides: Partial<QuartzSyncerSettings> = {},
	metadataCache?: MetadataCache,
) {
	const app = new App();
	const vault = new Vault();
	const settings = makeSettings(settingsOverrides);
	const mc = metadataCache ?? new MetadataCache();
	const datastore = {} as DataStore;

	const compiler = new SyncerPageCompiler(
		app,
		vault,
		settings,
		mc,
		datastore,
	);

	return { compiler, vault, metadataCache: mc, settings, app };
}

function makeMockPublishFile(
	overrides: Partial<{
		path: string;
		name: string;
		extension: string;
		frontmatter: Record<string, unknown>;
		cachedReadValue: string;
		compiledFrontmatter: string;
	}> = {},
) {
	const path = overrides.path ?? "notes/test.md";
	const name = overrides.name ?? "test.md";

	return {
		file: {
			path,
			name,
			extension: overrides.extension ?? "md",
			stat: { mtime: 0, ctime: 0, size: 0 },
			basename: name.replace(/\.[^.]+$/, ""),
			parent: null,
		} as unknown as TFile,
		getPath: vi.fn().mockReturnValue(path),
		getVaultPath: vi.fn().mockReturnValue(path),
		getType: vi.fn().mockReturnValue("markdown"),
		cachedRead: vi.fn().mockResolvedValue(overrides.cachedReadValue ?? ""),
		getCompiledFrontmatter: vi
			.fn()
			.mockReturnValue(
				overrides.compiledFrontmatter ?? "---\npublish: true\n---\n",
			),
		getFrontmatter: vi.fn().mockReturnValue(overrides.frontmatter ?? {}),
		getMetadata: vi.fn().mockReturnValue({}),
		getBlock: vi.fn().mockReturnValue(undefined),
		correctDynamicContentAfterCompile: vi.fn(),
		isDynamic: vi.fn().mockReturnValue(false),
		meta: {
			getCreatedAt: vi.fn().mockReturnValue(null),
			getUpdatedAt: vi.fn().mockReturnValue(null),
			getPublishedAt: vi.fn().mockReturnValue(null),
		},
		settings: makeSettings(),
		metadataCache: new MetadataCache(),
		vault: new Vault(),
		compiler: {},
		frontmatter: overrides.frontmatter ?? {},
		datastore: {} as DataStore,
	} as unknown as PublishFile;
}

describe("SyncerPageCompiler", () => {
	describe("astTransform — comment stripping", () => {
		it("removes a single-line comment", async () => {
			const { compiler } = makeCompiler();
			const file = makeMockPublishFile();

			const result = await compiler.astTransform(file)(
				"Hello %%hidden%% world",
			);

			expect(result.trim()).toBe("Hello  world");
		});

		it("removes a multi-line comment", async () => {
			const { compiler } = makeCompiler();
			const file = makeMockPublishFile();

			const result = await compiler.astTransform(file)(
				"Before\n%%\nThis is a\nmultiline comment\n%%\nAfter",
			);

			expect(result).toContain("Before");
			expect(result).toContain("After");
			expect(result).not.toContain("multiline comment");
		});

		it("preserves comments inside code blocks", async () => {
			const { compiler } = makeCompiler();
			const file = makeMockPublishFile();

			const result = await compiler.astTransform(file)(
				"```\n%%keep me%%\n```",
			);

			expect(result).toContain("%%keep me%%");
		});

		it("preserves comments inside code fences", async () => {
			const { compiler } = makeCompiler();
			const file = makeMockPublishFile();

			const result = await compiler.astTransform(file)(
				"```javascript\n%%keep me%%\n```",
			);

			expect(result).toContain("%%keep me%%");
		});

		it("returns text unchanged when no comments exist", async () => {
			const { compiler } = makeCompiler();
			const file = makeMockPublishFile();

			const result = await compiler.astTransform(file)(
				"No comments here, just text.",
			);

			expect(result.trim()).toBe("No comments here, just text.");
		});

		it("removes multiple comments in one text", async () => {
			const { compiler } = makeCompiler();
			const file = makeMockPublishFile();

			const result = await compiler.astTransform(file)(
				"A %%one%% B %%two%% C",
			);

			expect(result).toContain("A");
			expect(result).toContain("B");
			expect(result).toContain("C");
			expect(result).not.toContain("one");
			expect(result).not.toContain("two");
		});

		it("preserves comments inside inline code", async () => {
			const { compiler } = makeCompiler();
			const file = makeMockPublishFile();

			const result = await compiler.astTransform(file)(
				"Inline `%%comment%%` stays",
			);

			expect(result).toContain("`%%comment%%`");
		});

		it("removes comments at end of line", async () => {
			const { compiler } = makeCompiler();
			const file = makeMockPublishFile();

			const result = await compiler.astTransform(file)(
				"Text before %%hidden%%",
			);

			expect(result).toContain("Text before");
			expect(result).not.toContain("hidden");
		});
	});

	describe("astTransform — math preservation", () => {
		it("preserves inline math subscripts without escaping", async () => {
			const { compiler } = makeCompiler();
			const file = makeMockPublishFile();

			const result = await compiler.astTransform(file)("$x_i$");

			expect(result).toContain("$x_i$");
			expect(result).not.toContain("\\_");
		});

		it("preserves inline math with multiple subscripts", async () => {
			const { compiler } = makeCompiler();
			const file = makeMockPublishFile();

			const result =
				await compiler.astTransform(file)("$a_{ij} + b_{kl}$");

			expect(result).toContain("$a_{ij} + b_{kl}$");
			expect(result).not.toContain("\\_");
		});

		it("preserves display math without escaping", async () => {
			const { compiler } = makeCompiler();
			const file = makeMockPublishFile();

			const result =
				await compiler.astTransform(file)("$$\nx_{ij} = y\n$$");

			expect(result).toContain("x_{ij} = y");
			expect(result).not.toContain("\\_");
			expect(result).not.toContain("\\=");
		});

		it("preserves inline math with equals sign", async () => {
			const { compiler } = makeCompiler();
			const file = makeMockPublishFile();

			const result = await compiler.astTransform(file)("$a = b$");

			expect(result).toContain("$a = b$");
		});

		it("preserves inline math blocks with underscores", async () => {
			const { compiler } = makeCompiler();
			const file = makeMockPublishFile();

			const result = await compiler.astTransform(file)("$a_{ij}$");

			expect(result).toContain("$a_{ij}$");
			expect(result).not.toContain("\\_");
		});

		it("preserves multiline display math blocks", async () => {
			const { compiler } = makeCompiler();
			const file = makeMockPublishFile();

			const result = await compiler.astTransform(file)(
				"$$\nE = mc^2\\n\\n\\text{line two}\n$$",
			);

			expect(result).toContain("E = mc^2");
			expect(result).toContain("\\text{line two}");
			expect(result).not.toContain("\\_");
		});
	});

	describe("astTransform — task list markers", () => {
		it("preserves unchecked task list markers", async () => {
			const { compiler } = makeCompiler();
			const file = makeMockPublishFile();

			const result = await compiler.astTransform(file)(
				"- [ ] unchecked task",
			);

			expect(result.trim()).toBe("- [ ] unchecked task");
		});

		it("preserves checked task list markers", async () => {
			const { compiler } = makeCompiler();
			const file = makeMockPublishFile();

			const result =
				await compiler.astTransform(file)("- [x] checked task");

			expect(result.trim()).toBe("- [x] checked task");
		});

		it("preserves mixed task and non-task items", async () => {
			const { compiler } = makeCompiler();
			const file = makeMockPublishFile();

			const result = await compiler.astTransform(file)(
				"- [ ] task one\n- regular item\n- [x] task two",
			);

			expect(result).toContain("- [ ] task one");
			expect(result).toContain("- regular item");
			expect(result).toContain("- [x] task two");
		});

		it("preserves custom task characters", async () => {
			const { compiler } = makeCompiler();
			const file = makeMockPublishFile();

			const result = await compiler.astTransform(file)(
				"- [/] in progress\n- [-] cancelled",
			);

			expect(result).toContain("[/] in progress");
			expect(result).toContain("[-] cancelled");
		});

		it("preserves nested task lists", async () => {
			const { compiler } = makeCompiler();
			const file = makeMockPublishFile();

			const result = await compiler.astTransform(file)(
				"- [ ] parent\n    - [x] child",
			);

			expect(result).toContain("[ ] parent");
			expect(result).toContain("[x] child");
		});
	});

	describe("astTransform — GFM", () => {
		async function compile(text: string): Promise<string> {
			const { compiler } = makeCompiler();
			const file = makeMockPublishFile();

			return compiler.astTransform(file)(text);
		}

		/** Compiling the output again must not change it. */
		async function expectStable(output: string): Promise<void> {
			expect(await compile(output)).toBe(output);
		}

		it("leaves a table as written", async () => {
			const result = await compile(
				"| a | b |\n| --- | :-: |\n| 1 | **2** |\n",
			);

			expect(result).toBe("| a | b |\n| --- | :-: |\n| 1 | **2** |\n");
			await expectStable(result);
		});

		it("leaves a table inside a blockquote as written", async () => {
			const result = await compile(
				"> | a | b |\n> | --- | --- |\n> | 1 | 2 |\n",
			);

			expect(result).toBe("> | a | b |\n> | --- | --- |\n> | 1 | 2 |\n");
			await expectStable(result);
		});

		it("leaves a table inside a callout as written", async () => {
			const result = await compile(
				"> [!note] Title\n> | a | b |\n> | --- | --- |\n> | 1 | 2 |\n",
			);

			expect(result).toBe(
				"> [!note] Title\n> | a | b |\n> | --- | --- |\n> | 1 | 2 |\n",
			);
			await expectStable(result);
		});

		it("keeps wikilink alias pipes escaped inside table cells", async () => {
			const result = await compile(
				"| Link | Embed |\n| --- | --- |\n| [[a\\|b]] | ![[img.png\\|100]] |\n",
			);

			expect(result).toContain("| [[a\\|b]] | ![[img.png\\|100]] |");
			expect(result.split("\n")[2]?.match(/(?<!\\)\|/g)).toHaveLength(3);
			await expectStable(result);
		});

		it("writes strikethrough back", async () => {
			const result = await compile("~~strike~~ text\n");

			expect(result).toBe("~~strike~~ text\n");
		});

		it("keeps a single tilde literal", async () => {
			const result = await compile("about ~350 kB\n");

			expect(result).toBe("about \\~350 kB\n");
		});

		it("writes task lists back", async () => {
			const result = await compile("- [ ] task\n- [x] done\n");

			expect(result).toBe("- [ ] task\n- [x] done\n");
		});

		it("writes footnotes back", async () => {
			const result = await compile("a[^1]\n\n[^1]: foot\n");

			expect(result).toBe("a[^1]\n\n[^1]: foot\n");
		});

		// Issue #148: one-line display math in a callout lost its `$$`.
		it("keeps one-line display math inside a callout", async () => {
			const result = await compile(
				"> [!note] callout\n> $$\\text{latex block}$$\n",
			);

			expect(result).toBe(
				"> [!note] callout\n> $$\\text{latex block}$$\n",
			);
		});
	});

	describe("escapeTableWikilinks", () => {
		it("escapes a wikilink with pipe inside a table row", () => {
			const result =
				SyncerPageCompiler.escapeTableWikilinks("| [[Note|Label]] |");

			expect(result).toContain("| [[Note\\|Label]] |");
		});

		it("escapes multiple wikilinks with pipes in one table row", () => {
			const result = SyncerPageCompiler.escapeTableWikilinks(
				"| [[A|Alpha]] | [[B|Beta]] |",
			);

			expect(result).toContain("[[A\\|Alpha]]");
			expect(result).toContain("[[B\\|Beta]]");
		});

		it("does not escape wikilinks without pipes in table rows", () => {
			const result =
				SyncerPageCompiler.escapeTableWikilinks("| [[Note]] |");

			expect(result).toContain("| [[Note]] |");
			expect(result).not.toContain("\\|");
		});

		it("escapes embed wikilinks with pipes in table rows", () => {
			const result = SyncerPageCompiler.escapeTableWikilinks(
				"| ![[image.png|400]] |",
			);

			expect(result).toContain("![[image.png\\|400]]");
		});

		it("does not escape pipes outside table rows", () => {
			const result =
				SyncerPageCompiler.escapeTableWikilinks("![[image.png|400]]");

			expect(result).toBe("![[image.png|400]]");
		});

		it("escapes wikilinks on blockquoted and callout table rows", () => {
			const result = SyncerPageCompiler.escapeTableWikilinks(
				"> [!note]\n> | [[A|Alpha]] |\n> > | [[B|Beta]] |",
			);

			expect(result).toBe(
				"> [!note]\n> | [[A\\|Alpha]] |\n> > | [[B\\|Beta]] |",
			);
		});

		it("escapes every unescaped pipe of a wikilink", () => {
			const result =
				SyncerPageCompiler.escapeTableWikilinks("| [[A\\|B|C]] |");

			expect(result).toBe("| [[A\\|B\\|C]] |");
		});

		it("preserves already-escaped pipes", () => {
			const result = SyncerPageCompiler.escapeTableWikilinks(
				"| ![[image.png\\|400]] |",
			);

			expect(result).not.toContain("\\\\|");
			expect(result).toContain("![[image.png\\|400]]");
		});
	});

	describe("astTransform — vault path stripping", () => {
		it("strips vault path from markdown links", async () => {
			const { compiler } = makeCompiler({ vaultPath: "garden/" });
			const file = makeMockPublishFile();

			const result = await compiler.astTransform(file)(
				"See [My Note](garden/my-note)",
			);

			expect(result).toContain("[My Note](my-note)");
		});

		it("strips vault path from markdown images", async () => {
			const { compiler } = makeCompiler({ vaultPath: "garden/" });
			const file = makeMockPublishFile();

			const result = await compiler.astTransform(file)(
				"![Alt](garden/img.png)",
			);

			expect(result).toContain("![Alt](img.png)");
		});

		it("does nothing when vaultPath is root", async () => {
			const { compiler } = makeCompiler({ vaultPath: "/" });
			const file = makeMockPublishFile();

			const result = await compiler.astTransform(file)(
				"See [My Note](some/note)",
			);

			expect(result).toContain("[My Note](some/note)");
		});

		it("does nothing when vaultPath is empty", async () => {
			const { compiler } = makeCompiler({ vaultPath: "" });
			const file = makeMockPublishFile();

			const result = await compiler.astTransform(file)(
				"See [My Note](some/note)",
			);

			expect(result).toContain("[My Note](some/note)");
		});

		it("does nothing when vaultPath is a bare dot", async () => {
			const { compiler } = makeCompiler({ vaultPath: "." });
			const file = makeMockPublishFile();

			const result = await compiler.astTransform(file)(
				"See [My Note](some/note)",
			);

			expect(result).toContain("[My Note](some/note)");
		});

		it("strips an un-normalized vaultPath without leaving a leading slash", async () => {
			for (const vaultPath of ["garden", "garden/", "/garden"]) {
				const { compiler } = makeCompiler({ vaultPath });
				const file = makeMockPublishFile();

				const result = await compiler.astTransform(file)(
					"See [My Note](garden/my-note)",
				);

				expect(result).toContain("[My Note](my-note)");
				expect(result).not.toContain("(/my-note)");
			}
		});

		it("does not strip a shared prefix off a sibling folder", async () => {
			const { compiler } = makeCompiler({ vaultPath: "garden" });
			const file = makeMockPublishFile();

			const result = await compiler.astTransform(file)(
				"See [My Note](garden-old/my-note)",
			);

			expect(result).toContain("[My Note](garden-old/my-note)");
		});
	});

	describe("astTransform — callout unescaping", () => {
		it("unescapes a basic callout", async () => {
			const { compiler } = makeCompiler();
			const file = makeMockPublishFile();

			const result = await compiler.astTransform(file)(
				"> [!note] Title\n> Content",
			);

			expect(result).toContain("> [!note] Title");
			expect(result).not.toContain("\\[");
		});

		it("unescapes a nested callout", async () => {
			const { compiler } = makeCompiler();
			const file = makeMockPublishFile();

			const result = await compiler.astTransform(file)(
				"> > [!warning] Nested\n> > Content",
			);

			expect(result).toContain("> > [!warning] Nested");
			expect(result).not.toContain("\\[");
		});

		it("unescapes a callout with pipe-separated metadata", async () => {
			const { compiler } = makeCompiler();
			const file = makeMockPublishFile();

			const result = await compiler.astTransform(file)(
				"> [!columns|no-title 3]\n> Content",
			);

			expect(result).toContain("> [!columns|no-title 3]");
			expect(result).not.toContain("\\[");
		});

		it("unescapes a nested callout with pipe-separated metadata", async () => {
			const { compiler } = makeCompiler();
			const file = makeMockPublishFile();

			const result = await compiler.astTransform(file)(
				"> > [!columns|no-title 3]\n> > Content",
			);

			expect(result).toContain("> > [!columns|no-title 3]");
			expect(result).not.toContain("\\[");
		});

		it("unescapes a foldable callout with metadata", async () => {
			const { compiler } = makeCompiler();
			const file = makeMockPublishFile();

			const result = await compiler.astTransform(file)(
				"> [!note|wide]+ Foldable\n> Content",
			);

			expect(result).toContain("> [!note|wide]+ Foldable");
			expect(result).not.toContain("\\[");
		});

		it("unescapes callouts with metadata strings", async () => {
			const { compiler } = makeCompiler();
			const file = makeMockPublishFile();

			const result = await compiler.astTransform(file)(
				"> [!note|metadata] Title\n> Content",
			);

			expect(result).toContain("> [!note|metadata] Title");
			expect(result).not.toContain("\\[");
		});

		it("unescapes collapsed foldable callouts", async () => {
			const { compiler } = makeCompiler();
			const file = makeMockPublishFile();

			const result = await compiler.astTransform(file)(
				"> [!note]- Collapsed\n> Content",
			);

			expect(result).toContain("> [!note]- Collapsed");
			expect(result).not.toContain("\\[");
		});

		it("unescapes expanded foldable callouts", async () => {
			const { compiler } = makeCompiler();
			const file = makeMockPublishFile();

			const result = await compiler.astTransform(file)(
				"> [!note]+ Expanded\n> Content",
			);

			expect(result).toContain("> [!note]+ Expanded");
			expect(result).not.toContain("\\[");
		});

		it("unescapes nested callouts inside callouts", async () => {
			const { compiler } = makeCompiler();
			const file = makeMockPublishFile();

			const result = await compiler.astTransform(file)(
				"> [!note] Outer\n> > [!warning] Inner\n> > Content",
			);

			expect(result).toContain("> [!note] Outer");
			expect(result).toContain("> > [!warning] Inner");
			expect(result).not.toContain("\\[");
		});
	});

	describe("astTransform — footnote unescaping", () => {
		it("unescapes an inline footnote reference", async () => {
			const { compiler } = makeCompiler();
			const file = makeMockPublishFile();

			const result = await compiler.astTransform(file)(
				"Some text [^1] more text",
			);

			expect(result).toContain("[^1]");
			expect(result).not.toContain("\\[^1]");
		});

		it("unescapes a footnote definition", async () => {
			const { compiler } = makeCompiler();
			const file = makeMockPublishFile();

			const result = await compiler.astTransform(file)(
				"[^1]: This is a footnote",
			);

			expect(result).toContain("[^1]:");
			expect(result).not.toContain("\\[^1]:");
		});

		it("unescapes a footnote reference inside a callout", async () => {
			const { compiler } = makeCompiler();
			const file = makeMockPublishFile();

			const result = await compiler.astTransform(file)(
				"> [!note] Title\n> Content with [^1] ref",
			);

			expect(result).toContain("[^1]");
			expect(result).not.toContain("\\[^1]");
			expect(result).toContain("[!note]");
			expect(result).not.toContain("\\[!note]");
		});

		it("unescapes a named footnote reference", async () => {
			const { compiler } = makeCompiler();
			const file = makeMockPublishFile();

			const result = await compiler.astTransform(file)(
				"See this [^my-note] for details",
			);

			expect(result).toContain("[^my-note]");
			expect(result).not.toContain("\\[^my-note]");
		});

		it("preserves footnote definitions with rich content", async () => {
			const { compiler } = makeCompiler();
			const file = makeMockPublishFile();

			const result = await compiler.astTransform(file)(
				"[^1]: with *bold* and [link](url)",
			);

			expect(result).toContain("[^1]: with *bold* and [link](url)");
			expect(result).not.toContain("\\[^1]:");
		});

		it("preserves multiple footnote references in a paragraph", async () => {
			const { compiler } = makeCompiler();
			const file = makeMockPublishFile();

			const result = await compiler.astTransform(file)(
				"Multiple refs [^1] and [^2] here.",
			);

			expect(result).toContain("[^1]");
			expect(result).toContain("[^2]");
			expect(result).not.toContain("\\[^1]");
			expect(result).not.toContain("\\[^2]");
		});

		it("preserves footnote definitions with multiple paragraphs", async () => {
			const { compiler } = makeCompiler();
			const file = makeMockPublishFile();

			const result = await compiler.astTransform(file)(
				"[^1]: First paragraph\n\n\tSecond paragraph",
			);

			expect(result).toContain("[^1]: First paragraph");
			expect(result).toContain("Second paragraph");
			expect(result).not.toContain("\\[^1]:");
		});
	});

	describe("convertFrontMatter", () => {
		it("replaces frontmatter with compiled version", () => {
			const { compiler } = makeCompiler();

			const file = makeMockPublishFile({
				compiledFrontmatter: "---\npublish: true\ntitle: Test\n---\n",
			});

			const input = "---\ndraft: true\n---\n\nBody content here.";

			const result = compiler.convertFrontMatter(file)(input);

			expect(result).toContain("publish: true");
			expect(result).toContain("title: Test");
			expect(result).toContain("Body content here.");
			expect(result).not.toContain("draft: true");
		});

		it("prepends compiled frontmatter when the note has none", () => {
			const { compiler } = makeCompiler();

			const file = makeMockPublishFile({
				compiledFrontmatter: "---\npublish: true\n---\n",
			});

			const input = "Just body content, no frontmatter.";
			const result = compiler.convertFrontMatter(file)(input);

			expect(result).toBe(
				"---\npublish: true\n---\nJust body content, no frontmatter.",
			);
		});

		it("replaces an empty frontmatter block instead of adding a second", () => {
			const { compiler } = makeCompiler();

			const file = makeMockPublishFile({
				compiledFrontmatter: "---\npublish: true\n---\n",
			});

			const result = compiler.convertFrontMatter(file)("---\n---\nBody");

			expect(result).toBe("---\npublish: true\n---\n\nBody");
		});

		it("publishes a note without frontmatter with publish: true", async () => {
			const { compiler } = makeCompiler();

			const file = makeMockPublishFile({
				cachedReadValue: "# Heading\n\nBody\n",
				compiledFrontmatter: "---\npublish: true\n---\n",
			});

			const text = await compiler.runCompilerSteps(file, [
				compiler.convertFrontMatter,
				compiler.astTransform,
			])("# Heading\n\nBody\n");

			expect(text).toBe("---\npublish: true\n---\n# Heading\n\nBody\n");
		});
	});

	describe("convertFileLinks", () => {
		it("keeps a $ in an embedded file's path", async () => {
			const mc = new MetadataCache();

			(mc.getCache as Mock).mockReturnValue({
				embeds: [{ link: "a$&b.png", original: "![[a$&b.png]]" }],
			});

			const linkedFile = {
				path: "media/a$&b.png",
				extension: "png",
			} as TFile;

			(mc.getFirstLinkpathDest as Mock).mockReturnValue(linkedFile);
			(mc.fileToLinktext as Mock).mockReturnValue("media/a$&b.png");

			const { compiler } = makeCompiler({}, mc);
			const file = makeMockPublishFile({ path: "note.md" });

			const [text] =
				await compiler.convertFileLinks(file)("x ![[a$&b.png]] y");

			expect(text).toBe("x ![[media/a$&b.png]] y");
		});

		it("resolves embeds from the note's own path", async () => {
			const mc = new MetadataCache();

			(mc.getCache as Mock).mockReturnValue({});

			const linkedFile = {
				path: "attachments/image.png",
				extension: "png",
			} as TFile;

			(mc.getFirstLinkpathDest as Mock).mockReturnValue(linkedFile);

			const { compiler, vault } = makeCompiler({}, mc);
			const file = makeMockPublishFile({ path: "folder/note.md" });

			vi.spyOn(vault, "readBinary").mockResolvedValue(new ArrayBuffer(0));

			const [text] =
				await compiler.convertFileLinks(file)("![[image.png]]");
			expect(vault.readBinary).not.toHaveBeenCalled();

			expect(mc.getFirstLinkpathDest).toHaveBeenCalledWith(
				"image.png",
				"folder/note.md",
			);
			expect(text).toBe("![[attachments/image.png]]");
		});

		it("preserves anchors in wikilink embeds", async () => {
			const mc = new MetadataCache();

			(mc.getCache as Mock).mockReturnValue({
				embeds: [
					{ link: "image.png", original: "![[image.png#center]]" },
				],
			});

			const linkedFile = {
				path: "attachments/image.png",
				extension: "png",
			} as TFile;

			(mc.getFirstLinkpathDest as Mock).mockImplementation(
				(path: string) => {
					if (path === "image.png") return linkedFile;
					if (path === "attachments/image.png") return linkedFile;
					return null;
				},
			);
			(mc.fileToLinktext as Mock).mockReturnValue(
				"attachments/image.png",
			);

			const { compiler, vault } = makeCompiler({}, mc);
			const file = makeMockPublishFile({ path: "folder/note.md" });

			vi.spyOn(vault, "readBinary").mockResolvedValue(new ArrayBuffer(0));

			const [result, assets] = await compiler.convertFileLinks(file)(
				"![[image.png#center]]",
			);

			expect(result).toBe("![[attachments/image.png#center]]");
			expect(assets).toEqual([
				{
					path: "attachments/image.png",
					vaultPath: "attachments/image.png",
				},
			]);
			expect(vault.readBinary).not.toHaveBeenCalled();
		});

		it("preserves dimensions in wikilink embeds", async () => {
			const mc = new MetadataCache();

			(mc.getCache as Mock).mockReturnValue({
				embeds: [
					{ link: "image.png", original: "![[image.png|300x200]]" },
				],
			});

			const linkedFile = {
				path: "attachments/image.png",
				extension: "png",
			} as TFile;

			(mc.getFirstLinkpathDest as Mock).mockImplementation(
				(path: string) => {
					if (path === "image.png") return linkedFile;
					if (path === "attachments/image.png") return linkedFile;
					return null;
				},
			);
			(mc.fileToLinktext as Mock).mockReturnValue(
				"attachments/image.png",
			);

			const { compiler, vault } = makeCompiler({}, mc);
			const file = makeMockPublishFile({ path: "folder/note.md" });

			vi.spyOn(vault, "readBinary").mockResolvedValue(new ArrayBuffer(0));

			const [result] = await compiler.convertFileLinks(file)(
				"![[image.png|300x200]]",
			);

			expect(result).toBe("![[attachments/image.png|300x200]]");
		});

		it("preserves anchors and dimensions in wikilink embeds", async () => {
			const mc = new MetadataCache();

			(mc.getCache as Mock).mockReturnValue({
				embeds: [
					{
						link: "image.png",
						original: "![[image.png#center|300]]",
					},
				],
			});

			const linkedFile = {
				path: "attachments/image.png",
				extension: "png",
			} as TFile;

			(mc.getFirstLinkpathDest as Mock).mockImplementation(
				(path: string) => {
					if (path === "image.png") return linkedFile;
					if (path === "attachments/image.png") return linkedFile;
					return null;
				},
			);
			(mc.fileToLinktext as Mock).mockReturnValue(
				"attachments/image.png",
			);

			const { compiler, vault } = makeCompiler({}, mc);
			const file = makeMockPublishFile({ path: "folder/note.md" });

			vi.spyOn(vault, "readBinary").mockResolvedValue(new ArrayBuffer(0));

			const [result] = await compiler.convertFileLinks(file)(
				"![[image.png#center|300]]",
			);

			expect(result).toBe("![[attachments/image.png#center|300]]");
		});

		it("preserves anchors in markdown image links", async () => {
			const mc = new MetadataCache();

			(mc.getCache as Mock).mockReturnValue({
				embeds: [
					{ link: "image.png", original: "![alt](image.png#center)" },
				],
			});

			const linkedFile = {
				path: "attachments/image.png",
				extension: "png",
			} as TFile;

			(mc.getFirstLinkpathDest as Mock).mockImplementation(
				(path: string) => {
					if (path === "image.png") return linkedFile;
					if (path === "attachments/image.png") return linkedFile;
					return null;
				},
			);
			(mc.fileToLinktext as Mock).mockReturnValue(
				"attachments/image.png",
			);

			const { compiler, vault } = makeCompiler({}, mc);
			const file = makeMockPublishFile({ path: "folder/note.md" });

			vi.spyOn(vault, "readBinary").mockResolvedValue(new ArrayBuffer(0));

			const [result] = await compiler.convertFileLinks(file)(
				"![alt](image.png#center)",
			);

			expect(result).toBe("![alt](attachments/image.png#center)");
		});

		it("supports unicode filenames in embeds", async () => {
			const mc = new MetadataCache();

			(mc.getCache as Mock).mockReturnValue({
				embeds: [{ link: "日本語.png", original: "![[日本語.png]]" }],
			});

			const linkedFile = {
				path: "attachments/日本語.png",
				extension: "png",
			} as TFile;

			(mc.getFirstLinkpathDest as Mock).mockImplementation(
				(path: string) => {
					if (path === "日本語.png") return linkedFile;
					if (path === "attachments/日本語.png") return linkedFile;
					return null;
				},
			);
			(mc.fileToLinktext as Mock).mockReturnValue(
				"attachments/日本語.png",
			);

			const { compiler, vault } = makeCompiler({}, mc);
			const file = makeMockPublishFile({ path: "folder/note.md" });

			vi.spyOn(vault, "readBinary").mockResolvedValue(new ArrayBuffer(0));

			const [result] =
				await compiler.convertFileLinks(file)("![[日本語.png]]");

			expect(result).toBe("![[attachments/日本語.png]]");
		});

		it("replaces escaped pipes in table embeds", async () => {
			const mc = new MetadataCache();

			(mc.getCache as Mock).mockReturnValue({
				embeds: [{ link: "img", original: "![[img|300]]" }],
			});

			const linkedFile = {
				path: "attachments/img.png",
				extension: "png",
			} as TFile;

			(mc.getFirstLinkpathDest as Mock).mockImplementation(
				(path: string) => {
					if (path === "img") return linkedFile;
					if (path === "attachments/img.png") return linkedFile;
					return null;
				},
			);
			(mc.fileToLinktext as Mock).mockReturnValue("attachments/img.png");

			const { compiler, vault } = makeCompiler({}, mc);
			const file = makeMockPublishFile({ path: "folder/note.md" });

			vi.spyOn(vault, "readBinary").mockResolvedValue(new ArrayBuffer(0));

			const [result] =
				await compiler.convertFileLinks(file)("| ![[img\\|300]] |");

			// The pipe stays escaped: unescaped, it would split the table cell.
			expect(result).toBe("| ![[attachments/img.png\\|300]] |");
		});

		it("replaces multiple embeds of the same file", async () => {
			const mc = new MetadataCache();

			(mc.getCache as Mock).mockReturnValue({
				embeds: [
					{ link: "image.png", original: "![[image.png]]" },
					{ link: "image.png", original: "![[image.png]]" },
				],
			});

			const linkedFile = {
				path: "attachments/image.png",
				extension: "png",
			} as TFile;

			(mc.getFirstLinkpathDest as Mock).mockImplementation(
				(path: string) => {
					if (path === "image.png") return linkedFile;
					if (path === "attachments/image.png") return linkedFile;
					return null;
				},
			);
			(mc.fileToLinktext as Mock).mockReturnValue(
				"attachments/image.png",
			);

			const { compiler, vault } = makeCompiler({}, mc);
			const file = makeMockPublishFile({ path: "folder/note.md" });

			vi.spyOn(vault, "readBinary").mockResolvedValue(new ArrayBuffer(0));

			const [result] = await compiler.convertFileLinks(file)(
				"![[image.png]] and ![[image.png]]",
			);

			const matches = result.match(/!\[\[attachments\/image\.png\]\]/g);
			expect(matches).toHaveLength(2);
		});

		it("supports PDF embeds", async () => {
			const mc = new MetadataCache();

			(mc.getCache as Mock).mockReturnValue({
				embeds: [
					{ link: "document.pdf", original: "![[document.pdf]]" },
				],
			});

			const linkedFile = {
				path: "attachments/document.pdf",
				extension: "pdf",
			} as TFile;

			(mc.getFirstLinkpathDest as Mock).mockImplementation(
				(path: string) => {
					if (path === "document.pdf") return linkedFile;
					if (path === "attachments/document.pdf") return linkedFile;
					return null;
				},
			);
			(mc.fileToLinktext as Mock).mockReturnValue(
				"attachments/document.pdf",
			);

			const { compiler, vault } = makeCompiler({}, mc);
			const file = makeMockPublishFile({ path: "folder/note.md" });

			vi.spyOn(vault, "readBinary").mockResolvedValue(new ArrayBuffer(0));

			const [result, assets] =
				await compiler.convertFileLinks(file)("![[document.pdf]]");

			expect(result).toBe("![[attachments/document.pdf]]");
			expect(assets[0]?.path).toBe("attachments/document.pdf");
		});
	});

	describe("linked media", () => {
		function makeLinkCache() {
			const mc = new MetadataCache();
			const files: Record<string, TFile> = {
				"report.pdf": {
					path: "docs/report.pdf",
					extension: "pdf",
				} as TFile,
				"file.pdf": {
					path: "docs/file.pdf",
					extension: "pdf",
				} as TFile,
				"song.mp3": {
					path: "audio/song.mp3",
					extension: "mp3",
				} as TFile,
				"photo.png": {
					path: "media/photo.png",
					extension: "png",
				} as TFile,
				Other: { path: "Other.md", extension: "md" } as TFile,
			};

			(mc.getCache as Mock).mockReturnValue({
				embeds: [{ link: "photo.png", original: "![[photo.png]]" }],
				links: [
					{ link: "report.pdf", original: "[[report.pdf]]" },
					{
						link: "report.pdf#page=2",
						original: "[[report.pdf#page=2|page 2]]",
					},
					{ link: "file.pdf", original: "[x](file.pdf)" },
					{ link: "song.mp3", original: "[[song.mp3]]" },
					{ link: "Other", original: "[[Other]]" },
					{ link: "missing.pdf", original: "[[missing.pdf]]" },
					{ link: "photo.png", original: "[[photo.png]]" },
				],
			});
			(mc.getFirstLinkpathDest as Mock).mockImplementation(
				(link: string) =>
					files[link] ??
					Object.values(files).find((f) => f.path === link) ??
					null,
			);
			(mc.fileToLinktext as Mock).mockImplementation(
				(f: TFile) => f.path,
			);

			return mc;
		}

		const expected = [
			"media/photo.png",
			"docs/report.pdf",
			"docs/file.pdf",
			"audio/song.mp3",
		];

		it("counts links to media files as media, once each", async () => {
			const { compiler } = makeCompiler({}, makeLinkCache());

			const assets = await compiler.extractBlobLinks(
				makeMockPublishFile(),
			);

			expect(assets).toEqual(expected);
		});

		it("publishes the targets of links to media files", async () => {
			const { compiler } = makeCompiler({}, makeLinkCache());
			const text =
				"![[photo.png]] [[report.pdf]] [[report.pdf#page=2|page 2]] [x](file.pdf) [[song.mp3]] [[Other]] [[missing.pdf]]";

			const [compiled, assets] = await compiler.convertFileLinks(
				makeMockPublishFile(),
			)(text);

			expect(assets.map((asset) => asset.vaultPath)).toEqual(expected);
			// Only embeds are rewritten; links resolve as links to notes do.
			expect(compiled).toBe(
				"![[media/photo.png]] [[report.pdf]] [[report.pdf#page=2|page 2]] [x](file.pdf) [[song.mp3]] [[Other]] [[missing.pdf]]",
			);
		});

		it("publishes linked media of a note without embeds", async () => {
			const mc = new MetadataCache();

			(mc.getCache as Mock).mockReturnValue({
				links: [{ link: "report.pdf", original: "[[report.pdf]]" }],
			});
			(mc.getFirstLinkpathDest as Mock).mockReturnValue({
				path: "docs/report.pdf",
				extension: "pdf",
			});

			const { compiler } = makeCompiler({}, mc);

			const [, assets] = await compiler.convertFileLinks(
				makeMockPublishFile(),
			)("[[report.pdf]]");

			expect(assets).toEqual([
				{ path: "docs/report.pdf", vaultPath: "docs/report.pdf" },
			]);
		});
	});

	describe("references inside %%comments%%", () => {
		// Obsidian's metadata cache lists these like any other reference.
		const source = [
			"Visible ![[shown.png]]",
			"",
			"%% ![[inline.png]] %%",
			"",
			"%%",
			"[[block.pdf]]",
			"%%",
			"",
		].join("\n");
		const at = (needle: string) => ({
			start: { offset: source.indexOf(needle) },
		});

		function setup() {
			const mc = new MetadataCache();

			(mc.getCache as Mock).mockReturnValue({
				embeds: [
					{
						link: "shown.png",
						original: "![[shown.png]]",
						position: at("![[shown.png]]"),
					},
					{
						link: "inline.png",
						original: "![[inline.png]]",
						position: at("![[inline.png]]"),
					},
				],
				links: [
					{
						link: "block.pdf",
						original: "[[block.pdf]]",
						position: at("[[block.pdf]]"),
					},
				],
			});
			(mc.getFirstLinkpathDest as Mock).mockImplementation(
				(link: string) => ({
					path: link.startsWith("attachments/")
						? link
						: `attachments/${link}`,
					extension: link.split(".").pop(),
				}),
			);

			const { compiler } = makeCompiler({}, mc);
			const file = makeMockPublishFile({ cachedReadValue: source });

			return { compiler, file };
		}

		it("are not listed as linked media", async () => {
			const { compiler, file } = setup();

			expect(await compiler.extractBlobLinks(file)).toEqual([
				"attachments/shown.png",
			]);
		});

		it("are not uploaded with the note", async () => {
			const { compiler, file } = setup();

			const [, assets] = await compiler.convertFileLinks(file)(
				"Visible ![[shown.png]]\n",
			);

			expect(assets.map((asset) => asset.path)).toEqual([
				"attachments/shown.png",
			]);
		});
	});

	describe("extractBlobLinks", () => {
		it("extracts transcluded image paths", async () => {
			const mc = new MetadataCache();

			(mc.getCache as Mock).mockReturnValue({
				embeds: [{ link: "photo.png", original: "![[photo.png]]" }],
			});

			(mc.getFirstLinkpathDest as Mock).mockReturnValue({
				path: "attachments/photo.png",
				extension: "png",
			});

			const { compiler } = makeCompiler({}, mc);
			const file = makeMockPublishFile();

			const assets = await compiler.extractBlobLinks(file);

			expect(assets).toContain("attachments/photo.png");
		});

		it("extracts markdown-style image paths", async () => {
			const mc = new MetadataCache();

			(mc.getCache as Mock).mockReturnValue({
				embeds: [{ link: "photo.jpg", original: "![alt](photo.jpg)" }],
			});

			(mc.getFirstLinkpathDest as Mock).mockReturnValue({
				path: "attachments/photo.jpg",
				extension: "jpg",
			});

			const { compiler } = makeCompiler({}, mc);
			const file = makeMockPublishFile();

			const assets = await compiler.extractBlobLinks(file);

			expect(assets).toContain("attachments/photo.jpg");
		});

		it("skips embeds that resolve to non-asset files", async () => {
			const mc = new MetadataCache();

			(mc.getCache as Mock).mockReturnValue({
				embeds: [{ link: "note", original: "![[note]]" }],
			});

			(mc.getFirstLinkpathDest as Mock).mockReturnValue({
				path: "notes/note.md",
				extension: "md",
			});

			const { compiler } = makeCompiler({}, mc);
			const file = makeMockPublishFile();

			const assets = await compiler.extractBlobLinks(file);

			expect(assets).toHaveLength(0);
		});

		it("skips embeds that do not resolve", async () => {
			const mc = new MetadataCache();

			(mc.getCache as Mock).mockReturnValue({
				embeds: [
					{
						link: "nonexistent.png",
						original: "![[nonexistent.png]]",
					},
				],
			});

			(mc.getFirstLinkpathDest as Mock).mockReturnValue(null);

			const { compiler } = makeCompiler({}, mc);
			const file = makeMockPublishFile();

			const assets = await compiler.extractBlobLinks(file);

			expect(assets).toHaveLength(0);
		});

		it("resolves embeds with anchors stripped by Obsidian", async () => {
			const mc = new MetadataCache();

			(mc.getCache as Mock).mockReturnValue({
				embeds: [{ link: "doc.pdf", original: "![[doc.pdf#page=3]]" }],
			});

			(mc.getFirstLinkpathDest as Mock).mockImplementation(
				(path: string) => {
					if (path === "doc.pdf") {
						return {
							path: "attachments/doc.pdf",
							extension: "pdf",
						};
					}

					return null;
				},
			);

			const { compiler } = makeCompiler({}, mc);
			const file = makeMockPublishFile();

			const assets = await compiler.extractBlobLinks(file);

			expect(assets).toContain("attachments/doc.pdf");
		});

		it("handles multiple blobs in one file", async () => {
			const mc = new MetadataCache();

			(mc.getCache as Mock).mockReturnValue({
				embeds: [
					{ link: "a.png", original: "![[a.png]]" },
					{ link: "b.jpg", original: "![[b.jpg]]" },
				],
			});

			(mc.getFirstLinkpathDest as Mock).mockImplementation(
				(path: string) => {
					if (path === "a.png")
						return { path: "img/a.png", extension: "png" };

					if (path === "b.jpg")
						return { path: "img/b.jpg", extension: "jpg" };

					return null;
				},
			);

			const { compiler } = makeCompiler({}, mc);
			const file = makeMockPublishFile();

			const assets = await compiler.extractBlobLinks(file);

			expect(assets).toContain("img/a.png");
			expect(assets).toContain("img/b.jpg");
			expect(assets).toHaveLength(2);
		});

		it("extracts asset references from canvas nodes", async () => {
			const mc = new MetadataCache();

			(mc.getFirstLinkpathDest as Mock).mockImplementation(
				(path: string) => {
					if (path === "img/diagram.png") {
						return {
							path: "img/diagram.png",
							extension: "png",
						};
					}

					if (path === "notes/card.md") {
						return {
							path: "notes/card.md",
							extension: "md",
						};
					}

					return null;
				},
			);

			const { compiler } = makeCompiler({}, mc);

			const canvasJson = JSON.stringify({
				nodes: [
					{ type: "file", file: "img/diagram.png" },
					{ type: "file", file: "notes/card.md" },
					{ type: "text", text: "some text" },
				],
			});

			const file = makeMockPublishFile({
				cachedReadValue: canvasJson,
			});

			(file.getType as Mock).mockReturnValue("canvas");

			const assets = await compiler.extractBlobLinks(file);

			expect(assets).toContain("img/diagram.png");
			expect(assets).not.toContain("notes/card.md");
			expect(assets).toHaveLength(1);
		});

		it("returns empty when cache has no embeds", async () => {
			const mc = new MetadataCache();
			(mc.getCache as Mock).mockReturnValue({});

			const { compiler } = makeCompiler({}, mc);
			const file = makeMockPublishFile();

			const assets = await compiler.extractBlobLinks(file);

			expect(assets).toHaveLength(0);
		});
	});

	describe("query-generated assets", () => {
		const makeDynamicFile = (compiledText: string) =>
			Object.assign(
				makeMockPublishFile({ cachedReadValue: compiledText }),
				{ hasDynamicContent: true },
			);

		const imageFile = {
			path: "images/query-output.png",
			extension: "png",
		} as TFile;

		it("collects an embed that only exists in compiled output", async () => {
			const mc = new MetadataCache();
			(mc.getCache as Mock).mockReturnValue({ embeds: [] });
			(mc.getFirstLinkpathDest as Mock).mockImplementation(
				(link: string) =>
					link === "images/query-output.png" ? imageFile : null,
			);

			const { compiler } = makeCompiler({}, mc);
			const file = makeDynamicFile("![[images/query-output.png]]");

			const [, assets] = await compiler.convertFileLinks(file)(
				"![[images/query-output.png]]",
			);

			expect(assets.map((asset) => asset.vaultPath)).toEqual([
				"images/query-output.png",
			]);
		});

		it("ignores an embed inside a fenced code block", async () => {
			const mc = new MetadataCache();
			(mc.getCache as Mock).mockReturnValue({ embeds: [] });
			(mc.getFirstLinkpathDest as Mock).mockImplementation(
				(link: string) =>
					link === "images/query-output.png" ? imageFile : null,
			);

			const { compiler } = makeCompiler({}, mc);
			const fenced = [
				"```md",
				"![[images/query-output.png]]",
				"```",
			].join("\n");
			const file = makeDynamicFile(fenced);

			const [, assets] = await compiler.convertFileLinks(file)(fenced);

			expect(assets).toEqual([]);
		});

		it("ignores an embed inside a %% comment", async () => {
			const mc = new MetadataCache();
			(mc.getCache as Mock).mockReturnValue({ embeds: [] });
			(mc.getFirstLinkpathDest as Mock).mockImplementation(
				(link: string) =>
					link === "images/query-output.png" ? imageFile : null,
			);

			const { compiler } = makeCompiler({}, mc);
			const commented = "Text %%![[images/query-output.png]]%% more";
			const file = makeDynamicFile(commented);

			const [, assets] = await compiler.convertFileLinks(file)(commented);

			expect(assets).toEqual([]);
		});

		it("reads embeds from the compiled text of a static note too", async () => {
			const mc = new MetadataCache();
			(mc.getCache as Mock).mockReturnValue({ embeds: [] });
			(mc.getFirstLinkpathDest as Mock).mockReturnValue(imageFile);

			const { compiler } = makeCompiler({}, mc);
			const file = makeMockPublishFile();

			const [, assets] = await compiler.convertFileLinks(file)(
				"![[images/query-output.png]]",
			);

			expect(assets.map((asset) => asset.vaultPath)).toEqual([
				"images/query-output.png",
			]);
		});
	});

	describe("runCompilerSteps", () => {
		it("chains multiple steps in order", async () => {
			const { compiler } = makeCompiler();
			const file = makeMockPublishFile();

			const step1 = () => (text: string) => text + " [step1]";
			const step2 = () => (text: string) => text + " [step2]";

			const result = await compiler.runCompilerSteps(file, [
				step1,
				step2,
			])("input");

			expect(result).toBe("input [step1] [step2]");
		});

		it("handles async steps", async () => {
			const { compiler } = makeCompiler();
			const file = makeMockPublishFile();

			const asyncStep = () => async (text: string) => text + " [async]";

			const result = await compiler.runCompilerSteps(file, [asyncStep])(
				"input",
			);

			expect(result).toBe("input [async]");
		});
	});
});

/** The frontmatter `convertFrontMatter` gives a mock note that has none. */
const COMPILED_FRONTMATTER = "---\npublish: true\n---\n";

describe("Obsidian comment preservation", () => {
	const preservedSettings = {
		obsidianCommentMode: "preserve",
	} as Partial<QuartzSyncerSettings>;
	it.each([
		"Before %% inline Ω \\ spaces %% after",
		"%% tabs %%\n%% tab: First %%\n%% cols %%\n%% col %%\nFirst\n%% col %%\nSecond\n%% endcols %%\n%% endtabs %%",
		"Before\n%%\n [label](Home/path) [[Home/note|alias]] ![[secret.png]]\n| [[Home/a|b]] |\n```dataview\nLIST\n```\n%%\nAfter",
		"%%\r\n  Unicode Ω\r\n\r\n payload \\ \r\n%%",
		"Before %%same%% %%same%% after",
	])("preserves raw closed comment spans: %s", async (source) => {
		const { compiler } = makeCompiler({
			...preservedSettings,
			vaultPath: "Home/",
		});
		const file = makeMockPublishFile({ cachedReadValue: source });
		const direct = await compiler.astTransform(file)(source);
		const [compiled] = await compiler.generateMarkdown(file);
		const spans = source.match(/%%[\s\S]*?%%/g) ?? [];
		for (const span of spans) {
			expect(direct).toContain(span);
			expect(compiled).toContain(span);
		}
		expect(await file.cachedRead()).toBe(source);
	});
	it("leaves Markdown around inline, quote and list comments as written", async () => {
		const { compiler } = makeCompiler(preservedSettings);
		const source =
			"> Before %%quoted%% **strong** [link](https://example.com)\n\n- Before %%listed%% *emphasis*\n\nBefore %%inline%%**after**";
		const [output] = await compiler.generateMarkdown(
			makeMockPublishFile({ cachedReadValue: source }),
		);
		expect(output).toBe(COMPILED_FRONTMATTER + source);
	});
	it("escapes a visible table-row wikilink but not one in a comment on the same row", async () => {
		const source = "| [[a|b]] %%[[c|d]]%% |";
		const compile = async (mode: "remove" | "preserve") => {
			const { compiler } = makeCompiler({ obsidianCommentMode: mode });
			const [output] = await compiler.generateMarkdown(
				makeMockPublishFile({ cachedReadValue: source }),
			);
			return output;
		};
		expect(await compile("preserve")).toBe(
			COMPILED_FRONTMATTER + "| [[a\\|b]] %%[[c|d]]%% |",
		);
		expect(await compile("remove")).toBe(
			COMPILED_FRONTMATTER + "| [[a\\|b]]  |",
		);
	});
});

describe("comment boundaries across publication", () => {
	it("does not collect commented metadata embeds, but still collects an identical visible embed", async () => {
		const hidden = "%% ![[secret.png]] ![[shared.png]] %%";
		const source = `${hidden}\n\n![[shared.png]]`;
		const mc = new MetadataCache();
		const embed = (link: string, start: number) => ({
			link,
			original: `![[${link}]]`,
			position: {
				start: { line: 0, col: start, offset: start },
				end: {
					line: 0,
					col: start + link.length + 5,
					offset: start + link.length + 5,
				},
			},
		});
		(mc.getCache as Mock).mockReturnValue({
			embeds: [
				embed("secret.png", source.indexOf("![[secret.png]]")),
				embed("shared.png", source.indexOf("![[shared.png]]")),
				embed("shared.png", source.lastIndexOf("![[shared.png]]")),
			],
		});
		(mc.getFirstLinkpathDest as Mock).mockImplementation(
			(path: string) => ({
				path: `Home/${path.replace(/^Home\//, "")}`,
				extension: "png",
			}),
		);
		(mc.fileToLinktext as Mock).mockImplementation(
			(file: TFile) => file.path,
		);
		const { compiler } = makeCompiler(
			{ obsidianCommentMode: "preserve", vaultPath: "Home/" },
			mc,
		);
		const [output, assets] = await compiler.generateMarkdown(
			makeMockPublishFile({ cachedReadValue: source }),
		);
		expect(output).toContain(hidden);
		expect(assets.blobs).toEqual([
			{ path: "Home/shared.png", vaultPath: "Home/shared.png" },
		]);
	});
	it("keeps comment queries opaque while executing visible queries and rewriting ordinary links", async () => {
		const originalApp = Reflect.get(window, "app");
		const tryQueryMarkdown = vi
			.fn()
			.mockResolvedValue("Rendered visible query");
		Object.defineProperty(window, "app", {
			configurable: true,
			value: {
				plugins: {
					plugins: {
						dataview: {
							settings: {},
							api: {
								settings: {},
								index: { initialized: true },
								tryQueryMarkdown,
							},
						},
					},
				},
			},
		});
		try {
			const { compiler } = makeCompiler({
				obsidianCommentMode: "preserve",
				vaultPath: "Home/",
				useDataview: true,
			});
			const payload =
				"%%\n```dataview\nLIST SECRET\n```\n[label](Home/private)\n| [[Home/note|alias]] |\n%%";
			const file = makeMockPublishFile({
				cachedReadValue: `${payload}\n\n[visible](Home/public)\n\n\`\`\`dataview\nLIST VISIBLE\n\`\`\``,
			});
			const [output] = await compiler.generateMarkdown(file);
			expect(output).toContain(payload);
			expect(output).toContain("[visible](public)");
			expect(output).toContain("Rendered visible query");
			expect(tryQueryMarkdown).toHaveBeenCalledTimes(1);
			expect(tryQueryMarkdown).toHaveBeenCalledWith(
				expect.stringContaining("VISIBLE"),
				file.getPath(),
			);
			expect(file.cachedRead).toHaveBeenCalledTimes(1);
		} finally {
			Object.defineProperty(window, "app", {
				configurable: true,
				value: originalApp,
			});
		}
	});

	it.each(["remove", "invalid", undefined])(
		"removes comments with effective mode %s",
		async (mode) => {
			const { compiler } = makeCompiler({
				obsidianCommentMode: mode,
			} as Partial<QuartzSyncerSettings>);
			const [output] = await compiler.generateMarkdown(
				makeMockPublishFile({
					cachedReadValue: "Before %%secret%% after",
				}),
			);
			expect(output).not.toContain("secret");
		},
	);
	it("uses original source for unclosed comments recognized by the parser", async () => {
		const { compiler } = makeCompiler({ obsidianCommentMode: "preserve" });
		const [output] = await compiler.generateMarkdown(
			makeMockPublishFile({ cachedReadValue: "%%unclosed" }),
		);
		expect(output).toBe(COMPILED_FRONTMATTER + "%%unclosed");
	});
	it.each([
		["%%%%", ""],
		["> %%comment%% **following**", ">  **following**"],
	])(
		"keeps %s as written in Preserve and removes the comment in Remove",
		async (source, removed) => {
			const compile = async (mode: "remove" | "preserve") => {
				const { compiler } = makeCompiler({
					obsidianCommentMode: mode,
				});
				const [output] = await compiler.generateMarkdown(
					makeMockPublishFile({ cachedReadValue: source }),
				);
				return output;
			};
			expect(await compile("preserve")).toBe(
				COMPILED_FRONTMATTER + source,
			);
			expect(await compile("remove")).toBe(
				COMPILED_FRONTMATTER + removed,
			);
		},
	);
	it("keeps code literals and concurrent compilation isolated without modifying source", async () => {
		const { compiler } = makeCompiler({ obsidianCommentMode: "preserve" });
		const sources = [
			"Before %%one%% after\n\n`%%literal%%`\n\n```js\n%%code%%\n```",
			"Before %%two%% after\n\n    %%indented%%",
		];
		const outputs = await Promise.all(
			sources.map((cachedReadValue) =>
				compiler.generateMarkdown(
					makeMockPublishFile({ cachedReadValue }),
				),
			),
		);
		expect(outputs[0]?.[0]).toContain("%%one%%");
		expect(outputs[0]?.[0]).not.toContain("%%two%%");
		expect(outputs[1]?.[0]).toContain("%%two%%");
		expect(outputs[1]?.[0]).not.toContain("%%one%%");
		expect(outputs[0]?.[0]).toContain("`%%literal%%`");
		expect(outputs[0]?.[0]).toContain("%%code%%");
		expect(outputs[1]?.[0]).toContain("%%indented%%");
		const repeated = await compiler.generateMarkdown(
			makeMockPublishFile({ cachedReadValue: sources[0] }),
		);
		expect(repeated).toEqual(outputs[0]);
	});
});

describe("preserved comment delimiter boundaries", () => {
	// Only edited nodes change, so a preserved comment and the Markdown
	// touching it are published exactly as written.
	it.each([
		"%% tabs %%\n%% tab: First %%\n*emphasis*\n%% endtabs %%",
		"%% tabs %%\n\n%% tab: First %%\n\n*emphasis*\n\n%% endtabs %%",
		"Before %%secret%%_emphasis_",
		"Before %%secret%%*emphasis*",
		"_emphasis_%%secret%% after",
		"*emphasis*%%secret%% after",
		"Before %%secret%%**strong**",
		"**strong**%%secret%% after",
		"Before %%secret%%[link](https://example.com)",
		"[link](https://example.com)%%secret%% after",
		"%%standalone%%\n*emphasis*",
		"> %%standalone%%\n> *emphasis*",
		"- %%standalone%%\n  *emphasis*",
	])("publishes %s exactly as written", async (source) => {
		const { compiler } = makeCompiler({ obsidianCommentMode: "preserve" });
		const file = makeMockPublishFile({ cachedReadValue: source });
		expect(await compiler.astTransform(file)(source)).toBe(source);
		expect((await compiler.generateMarkdown(file))[0]).toBe(
			COMPILED_FRONTMATTER + source,
		);
	});
});
