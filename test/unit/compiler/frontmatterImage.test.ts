import { describe, expect, it, vi, type Mock } from "vitest";
import { App, MetadataCache, TFile, Vault } from "obsidian";
import {
	resolveSocialImage,
	socialImageLinkTarget,
} from "src/compiler/frontmatterImage";
import { PublishFile } from "src/publishFile/PublishFile";
import { SyncerPageCompiler } from "src/compiler/SyncerPageCompiler";
import type QuartzSyncerSettings from "src/models/settings";
import type { DataStore } from "src/cache/DataStore";
import { parse as parseYaml } from "yaml";

const settings = (
	overrides: Partial<QuartzSyncerSettings> = {},
): QuartzSyncerSettings =>
	({
		vaultPath: "/",
		useDataview: false,
		usePermalink: false,
		includeAllFrontmatter: false,
		showCreatedTimestamp: false,
		showUpdatedTimestamp: false,
		showPublishedTimestamp: false,
		frontmatterFormat: "yaml",
		createdTimestampKey: "created",
		updatedTimestampKey: "updated",
		publishedTimestampKey: "published",
		timestampFormat: "YYYY-MM-DD",
		...overrides,
	}) as QuartzSyncerSettings;

const image = (path: string) => {
	const file = new TFile();
	file.path = path;
	file.extension = path.slice(path.lastIndexOf(".") + 1);
	return file;
};

/** A metadata cache that resolves `cover.png` (any spelling) to `vault/Attachments/cover.png`. */
const cacheWith = (frontmatter: Record<string, unknown>) => {
	const mc = new MetadataCache();
	(mc.getCache as Mock).mockReturnValue({ frontmatter });
	(mc.getFirstLinkpathDest as Mock).mockImplementation((link: string) =>
		/(^|\/)cover\.png$/.test(link)
			? image("vault/Attachments/cover.png")
			: /\.md$/.test(link) || link === "note"
				? image("vault/note.md")
				: null,
	);
	return mc;
};

const publishFile = (
	frontmatter: Record<string, unknown>,
	overrides: Partial<QuartzSyncerSettings> = {},
) => {
	const file = new TFile();
	file.path = "vault/notes/a.md";
	file.name = "a.md";
	file.extension = "md";
	file.stat = { mtime: 0, ctime: 0, size: 0 };
	const metadataCache = cacheWith(frontmatter);
	const s = settings({ vaultPath: "vault", ...overrides });
	const vault = new Vault();
	const compiler = new SyncerPageCompiler(
		new App(),
		vault,
		s,
		metadataCache,
		{} as DataStore,
	);
	return {
		compiler,
		file: new PublishFile({
			file,
			compiler,
			metadataCache,
			vault,
			settings: s,
			datastore: {} as DataStore,
		}),
	};
};

const frontmatterOf = (compiled: string) =>
	parseYaml(compiled.replace(/^---\n/, "").replace(/---\n$/, "")) as Record<
		string,
		unknown
	>;

describe("socialImageLinkTarget", () => {
	it("reads socialImage, then image, then cover", () => {
		expect(
			socialImageLinkTarget({ socialImage: "a.png", image: "b.png" }),
		).toBe("a.png");
		expect(socialImageLinkTarget({ image: "b.png", cover: "c.png" })).toBe(
			"b.png",
		);
		expect(socialImageLinkTarget({ cover: "c.png" })).toBe("c.png");
	});

	it("reads a wikilink, quoted or as the nested list unquoted YAML makes", () => {
		expect(socialImageLinkTarget({ image: "[[cover.png]]" })).toBe(
			"cover.png",
		);
		expect(socialImageLinkTarget({ image: "![[cover.png|alt]]" })).toBe(
			"cover.png",
		);
		expect(socialImageLinkTarget({ image: [["cover.png"]] })).toBe(
			"cover.png",
		);
	});

	it("reads a path, without its leading slash and decoded", () => {
		expect(
			socialImageLinkTarget({ cover: "/Attachments/my%20cover.png" }),
		).toBe("Attachments/my cover.png");
		expect(socialImageLinkTarget({ cover: "./cover.png" })).toBe(
			"./cover.png",
		);
	});

	it("names nothing for a URL, an empty value or a non-string", () => {
		expect(
			socialImageLinkTarget({ image: "https://cdn.example/a.png" }),
		).toBeUndefined();
		expect(socialImageLinkTarget({ image: "" })).toBeUndefined();
		expect(socialImageLinkTarget({ image: 3 })).toBeUndefined();
		expect(socialImageLinkTarget({})).toBeUndefined();
		expect(socialImageLinkTarget(undefined)).toBeUndefined();
	});
});

describe("resolveSocialImage", () => {
	it("resolves the target like a link from the note, media only", () => {
		const mc = cacheWith({});
		expect(
			resolveSocialImage(mc, { image: "[[cover.png]]" }, "vault/a.md")
				?.path,
		).toBe("vault/Attachments/cover.png");
		expect(mc.getFirstLinkpathDest).toHaveBeenCalledWith(
			"cover.png",
			"vault/a.md",
		);
		expect(
			resolveSocialImage(mc, { image: "[[note]]" }, "vault/a.md"),
		).toBeNull();
		expect(
			resolveSocialImage(mc, { image: "missing.png" }, "vault/a.md"),
		).toBeNull();
	});
});

describe("publishing a note with an Obsidian image or cover", () => {
	it("points socialImage at the image's published path", () => {
		const { file } = publishFile({ image: "[[cover.png]]" });
		expect(frontmatterOf(file.getCompiledFrontmatter(""))).toMatchObject({
			socialImage: "Attachments/cover.png",
		});
	});

	it("also with all properties included, over the note's own socialImage link", () => {
		const { file } = publishFile(
			{ socialImage: "[[cover.png]]", cover: "[[cover.png]]" },
			{ includeAllFrontmatter: true },
		);
		const published = frontmatterOf(file.getCompiledFrontmatter(""));
		expect(published.socialImage).toBe("Attachments/cover.png");
		expect(published.cover).toBe("[[cover.png]]");
	});

	it("keeps a URL, or a value that names no vault file, as written", () => {
		expect(
			frontmatterOf(
				publishFile({
					image: "https://cdn.example/a.png",
				}).file.getCompiledFrontmatter(""),
			).socialImage,
		).toBe("https://cdn.example/a.png");
		expect(
			frontmatterOf(
				publishFile({
					socialImage: "covers/a.png",
				}).file.getCompiledFrontmatter(""),
			).socialImage,
		).toBe("covers/a.png");
	});

	it("publishes the image with the note, once, also when it is embedded too", async () => {
		const { compiler, file } = publishFile({ cover: "[[cover.png]]" });
		const [, assets] = await compiler.convertFileLinks(file)("Body");
		expect(assets).toEqual([
			{
				path: "vault/Attachments/cover.png",
				vaultPath: "vault/Attachments/cover.png",
			},
		]);
		expect(await compiler.extractBlobLinks(file)).toEqual([
			"vault/Attachments/cover.png",
		]);

		const mc = (file as unknown as { metadataCache: MetadataCache })
			.metadataCache;
		(mc.getCache as Mock).mockReturnValue({
			frontmatter: { cover: "[[cover.png]]" },
			embeds: [{ link: "cover.png", original: "![[cover.png]]" }],
		});
		(mc.fileToLinktext as Mock).mockReturnValue("Attachments/cover.png");
		const [, both] =
			await compiler.convertFileLinks(file)("![[cover.png]]");
		expect(both).toHaveLength(1);
	});
});

vi.mock("src/compiler/integrations/apis/dataview", () => ({
	getDataviewApi: vi.fn(),
	getEffectiveDataviewSyntax: vi.fn(),
	isDataviewSyntaxResolved: vi.fn().mockReturnValue(true),
}));
