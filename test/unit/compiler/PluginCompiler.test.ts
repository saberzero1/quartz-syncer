import { beforeEach, describe, expect, it, vi } from "vitest";
import { PluginCompiler } from "src/compiler/PluginCompiler";
import { App, MetadataCache } from "obsidian";
import type QuartzSyncerSettings from "src/models/settings";
import { PublishFile } from "src/publishFile/PublishFile";
import type {
	PluginIntegration,
	PatternDescriptor,
	PatternMatch,
	QuartzAssets,
	IntegrationCompileResult,
} from "src/compiler/integrations/types";
import { integrationRegistry } from "src/compiler/integrations";
import { SyncerPageCompiler } from "src/compiler/SyncerPageCompiler";

vi.mock("src/compiler/integrations", () => ({
	integrationRegistry: {
		getEnabled: vi.fn().mockReturnValue([]),
		getVaultDependentEnabled: vi.fn().mockReturnValue([]),
		getCollectedAssets: () => new Map(),
	},
}));

function makeSettings(
	overrides: Partial<QuartzSyncerSettings> = {},
): QuartzSyncerSettings {
	return {
		vaultPath: "/",
		useDataview: false,
		useDatacore: false,
		useAutoCardLink: false,
		useFantasyStatblocks: false,
		useBases: false,
		useCanvas: false,
		useExcalidraw: false,
		...overrides,
	} as QuartzSyncerSettings;
}

function makeIntegration(
	patterns: PatternDescriptor[],
	compileFn: (match: PatternMatch) => string | IntegrationCompileResult,
): PluginIntegration {
	return {
		id: "test-integration",
		name: "Test",
		settingKey: "useDataview",
		isVaultDependent: false,
		priority: 0,
		assets: {} as QuartzAssets,
		category: "core",
		isAvailable: () => true,
		getPatterns: () => patterns,
		compile: async (match: PatternMatch) => {
			const result = compileFn(match);

			return typeof result === "string"
				? { text: result, successful: true }
				: result;
		},
	};
}

describe("PluginCompiler.compilePatterns", () => {
	beforeEach(() => {
		vi.mocked(integrationRegistry.getEnabled).mockReturnValue([]);
		vi.mocked(integrationRegistry.getVaultDependentEnabled).mockReturnValue(
			[],
		);
	});

	it("does not re-match pattern A output with pattern B", async () => {
		const patternA: PatternDescriptor = {
			id: "wrap",
			pattern: /\{\{wrap:(\w+)\}\}/g,
			type: "inline",
		};
		const patternB: PatternDescriptor = {
			id: "div",
			pattern: /<div class="(\w+)">/g,
			type: "inline",
		};

		const bSpy = vi.fn().mockReturnValue("<span>replaced</span>");

		const integration = makeIntegration([patternA, patternB], (match) => {
			if (match.descriptor.id === "wrap") {
				return `<div class="${match.captures[0]}">`;
			}
			return bSpy(match);
		});

		vi.mocked(integrationRegistry.getEnabled).mockReturnValue([
			integration,
		]);

		const compiler = new PluginCompiler(new App(), makeSettings());
		const step = compiler.compile;
		const file = Object.assign(Object.create(PublishFile.prototype), {
			dynamicSources: [],
		}) as PublishFile;
		const transform = step(file);

		const input = "Hello {{wrap:test}} world";
		const result = await transform(input);

		expect(result).toBe('Hello <div class="test"> world');
		expect(bSpy).not.toHaveBeenCalled();
	});

	it("inserts results holding replacement patterns literally", async () => {
		const placeholder: PatternDescriptor = {
			id: "query",
			pattern: /\{\{query\}\}/g,
			type: "inline",
		};
		const output = "$$x^2$$ costs $5, $& and $' and $` stay";
		vi.mocked(integrationRegistry.getEnabled).mockReturnValue([
			makeIntegration([placeholder], () => output),
		]);
		const file = Object.assign(Object.create(PublishFile.prototype), {
			dynamicSources: [],
		}) as PublishFile;

		const result = await new PluginCompiler(
			new App(),
			makeSettings(),
		).compile(file)("before {{query}} after");

		expect(result).toBe(`before ${output} after`);
	});

	it("does not demote a detected dynamic note while an integration is unavailable", async () => {
		const unavailable: PluginIntegration = {
			...makeIntegration([], () => ""),
			isVaultDependent: true,
			isAvailable: vi.fn().mockReturnValue(false),
		};
		vi.mocked(integrationRegistry.getVaultDependentEnabled).mockReturnValue(
			[unavailable],
		);
		vi.mocked(integrationRegistry.getEnabled).mockReturnValue([]);
		const file = Object.assign(Object.create(PublishFile.prototype), {
			dynamicSources: ["unavailable"],
		}) as PublishFile;

		await new PluginCompiler(new App(), makeSettings()).compile(file)(
			"static",
		);

		expect(file.hasDynamicContent).toBe(true);
	});

	it("promotes a note when a vault-dependent integration fires", async () => {
		const integration: PluginIntegration = {
			...makeIntegration(
				[
					{
						id: "dynamic",
						pattern: /\{\{dynamic\}\}/g,
						type: "inline",
					},
				],
				() => "rendered",
			),
			isVaultDependent: true,
		};
		vi.mocked(integrationRegistry.getVaultDependentEnabled).mockReturnValue(
			[integration],
		);
		vi.mocked(integrationRegistry.getEnabled).mockReturnValue([
			integration,
		]);
		const file = Object.assign(Object.create(PublishFile.prototype), {
			dynamicSources: [],
		}) as PublishFile;

		await new PluginCompiler(new App(), makeSettings()).compile(file)(
			"{{dynamic}}",
		);

		expect(file.hasDynamicContent).toBe(true);
	});

	it("does not treat a transformFile integration as successfully executed", async () => {
		const integration: PluginIntegration = {
			...makeIntegration([], () => ""),
			id: "dataview",
			isVaultDependent: true,
			shouldTransformFile: () => true,
			transformFile: async () => "transformed output",
		};
		vi.mocked(integrationRegistry.getVaultDependentEnabled).mockReturnValue(
			[integration],
		);
		vi.mocked(integrationRegistry.getEnabled).mockReturnValue([
			integration,
		]);
		const file = Object.assign(Object.create(PublishFile.prototype), {
			dynamicSources: ["dataview"],
		}) as PublishFile;

		const result = await new PluginCompiler(
			new App(),
			makeSettings(),
		).compileWithEvidence(file)("original");

		expect(result.text).toBe("transformed output");
		expect([...result.successfulVaultDependentExecutions]).toEqual([]);
		expect(file.dynamicSources).toEqual(["dataview"]);
	});

	it("does not make a failed integration eligible for a persisted revision", async () => {
		const integration: PluginIntegration = {
			...makeIntegration(
				[
					{
						id: "dynamic",
						pattern: /\{\{dynamic\}\}/g,
						type: "inline",
					},
				],
				(match) => ({ text: match.fullMatch, successful: false }),
			),
			id: "dataview",
			isVaultDependent: true,
		};
		vi.mocked(integrationRegistry.getVaultDependentEnabled).mockReturnValue(
			[integration],
		);
		vi.mocked(integrationRegistry.getEnabled).mockReturnValue([
			integration,
		]);
		const file = Object.assign(Object.create(PublishFile.prototype), {
			dynamicSources: ["dataview"],
		}) as PublishFile;

		const result = await new PluginCompiler(
			new App(),
			makeSettings(),
		).compileWithEvidence(file)("{{dynamic}}");

		expect(result.successfulVaultDependentExecutions.has("dataview")).toBe(
			false,
		);
		expect([...result.successfulVaultDependentExecutions]).toEqual([]);
		expect(file.dynamicSources).toEqual(["dataview"]);
	});
});

describe("PluginCompiler — integration results on table rows", () => {
	const placeholder: PatternDescriptor = {
		id: "query",
		pattern: /\{\{query\}\}/g,
		type: "inline",
	};

	async function compileWith(input: string, output: string) {
		vi.mocked(integrationRegistry.getVaultDependentEnabled).mockReturnValue(
			[],
		);
		vi.mocked(integrationRegistry.getEnabled).mockReturnValue([
			makeIntegration([placeholder], () => output),
		]);
		const file = Object.assign(Object.create(PublishFile.prototype), {
			dynamicSources: [],
		}) as PublishFile;

		return new PluginCompiler(new App(), makeSettings()).compile(file)(
			input,
		);
	}

	/** The rest of the pipeline: parse and write the note back. */
	async function publish(text: string) {
		const compiler = new SyncerPageCompiler(
			new App(),
			{} as never,
			makeSettings(),
			new MetadataCache(),
			{} as never,
		);

		return SyncerPageCompiler.escapeTableWikilinks(
			await compiler.astTransform({
				getVaultPath: () => "note.md",
				getPath: () => "note.md",
			} as unknown as PublishFile)(text),
		);
	}

	// Issue #154: an inline query returning an aliased link in a table cell.
	it("escapes an inline result's alias pipe in a table cell", async () => {
		const result = await compileWith(
			"| Field | Value |\n| --- | --- |\n| **Clan** | {{query}} |\n",
			"[[Clans/ForestClan.md|ForestClan]]",
		);

		expect(result).toContain(
			"| **Clan** | [[Clans/ForestClan.md\\|ForestClan]] |",
		);
		expect(await publish(result)).toContain(
			"| **Clan** | [[Clans/ForestClan.md\\|ForestClan]] |",
		);
	});

	it("escapes an inline result's alias pipe in a blockquoted table", async () => {
		const result = await compileWith(
			"> | Field | Value |\n> | --- | --- |\n> | **Clan** | {{query}} |\n",
			"[[Clans/ForestClan.md|ForestClan]]",
		);

		expect(await publish(result)).toContain(
			"> | **Clan** | [[Clans/ForestClan.md\\|ForestClan]] |",
		);
	});

	// Issue #151: a block query rendering a table inside a callout.
	it("escapes alias pipes in a block result's table inside a callout", async () => {
		const result = await compileWith(
			"> [!recite]- Interactions\n> {{query}}\n",
			"| § | Interactions |\n> | --- | --- |\n> | [[test journal.md|test journal]] | [[Hiphop Jorge Jeigo|Hiphop]] and [[plain]] |",
		);

		const published = await publish(result);

		expect(published).toContain("[[test journal.md\\|test journal]]");
		expect(published).toContain("[[Hiphop Jorge Jeigo\\|Hiphop]]");
		const row = published
			.split("\n")
			.find((line) => line.includes("Hiphop"));
		expect(row?.match(/(?<!\\)\|/g)).toHaveLength(3);
	});

	it("leaves a result outside a table unescaped", async () => {
		const result = await compileWith(
			"Clan: {{query}}\n\n| a |\n| --- |\n",
			"[[Clans/ForestClan.md|ForestClan]]",
		);

		expect(result).toContain("Clan: [[Clans/ForestClan.md|ForestClan]]");
	});

	it("does not escape an already escaped pipe twice", async () => {
		const result = await compileWith(
			"| a | {{query}} |\n",
			"[[note\\|alias]]",
		);

		expect(result).toBe("| a | [[note\\|alias]] |\n");
	});
});

describe("PluginCompiler — where queries run", () => {
	const fence: PatternDescriptor = {
		id: "dv-block",
		pattern: /```dataview\n([\s\S]*?)\n```/g,
		type: "block",
	};

	async function compileWith(
		input: string,
		patterns: PatternDescriptor[],
		output: (match: PatternMatch) => string,
	) {
		vi.mocked(integrationRegistry.getVaultDependentEnabled).mockReturnValue(
			[],
		);
		vi.mocked(integrationRegistry.getEnabled).mockReturnValue([
			makeIntegration(patterns, output),
		]);
		const file = Object.assign(Object.create(PublishFile.prototype), {
			dynamicSources: [],
		}) as PublishFile;

		return new PluginCompiler(new App(), makeSettings()).compile(file)(
			input,
		);
	}

	it("does not run a query shown inside a code block, and runs the real one", async () => {
		const input = [
			"Write it like this:",
			"",
			"````md",
			"```dataview",
			"LIST",
			"```",
			"````",
			"",
			"```dataview",
			"LIST",
			"```",
			"",
		].join("\n");

		const result = await compileWith(input, [fence], () => "- result");

		// The example stays as written; the identical query after it runs.
		expect(result).toBe(
			[
				"Write it like this:",
				"",
				"````md",
				"```dataview",
				"LIST",
				"```",
				"````",
				"",
				"- result",
				"",
			].join("\n"),
		);
	});

	it("does not run a query inside a comment", async () => {
		const compile = vi.fn(() => "- result");
		const input = "%%\n```dataview\nLIST\n```\n%%\n";

		expect(await compileWith(input, [fence], compile)).toBe(input);
		expect(compile).not.toHaveBeenCalled();
	});

	it("runs an inline query written as inline code", async () => {
		const inline: PatternDescriptor = {
			id: "dv-inline",
			pattern: /`= ([^`]+)`/g,
			type: "inline",
		};

		expect(
			await compileWith(
				"Name: `= this.file.name`",
				[inline],
				() => "Note",
			),
		).toBe("Name: Note");
	});

	it("terminates on a pattern without the global flag", async () => {
		const anyCharacter: PatternDescriptor = {
			id: "dv-unresolved",
			pattern: /[\s\S]/m,
			type: "block",
		};

		expect(
			await compileWith("ab", [anyCharacter], (m) => m.fullMatch),
		).toBe("ab");
	});

	it("drops Dataview's target=_blank from query output only", async () => {
		const placeholder: PatternDescriptor = {
			id: "query",
			pattern: /\{\{query\}\}/g,
			type: "inline",
		};
		const link =
			'<a href="Note" class="internal-link" target="_blank" rel="noopener">Note</a>';

		const result = await compileWith(
			`{{query}} and <a href="x" target="_blank" rel="noopener">mine</a>`,
			[placeholder],
			() => link,
		);

		expect(result).toBe(
			'<a href="Note" class="internal-link" >Note</a> and <a href="x" target="_blank" rel="noopener">mine</a>',
		);
	});
});

describe("PluginCompiler — query output inside callouts and lists", () => {
	const fence: PatternDescriptor = {
		id: "block",
		pattern: /```(?:dataview|dataviewjs|cardlink)\s(.+?)```/gms,
		type: "block",
	};
	const table = "| A | B |\n| --- | --- |\n| 1 | [[n\\|x]] |\n";

	async function run(input: string, output = table) {
		const seen: string[] = [];
		vi.mocked(integrationRegistry.getVaultDependentEnabled).mockReturnValue(
			[],
		);
		vi.mocked(integrationRegistry.getEnabled).mockReturnValue([
			makeIntegration([fence], (match) => {
				seen.push(match.captures[0] ?? "");
				return output;
			}),
		]);
		const file = Object.assign(Object.create(PublishFile.prototype), {
			dynamicSources: [],
		}) as PublishFile;

		const text = await new PluginCompiler(
			new App(),
			makeSettings(),
		).compile(file)(input);

		return { text, seen };
	}

	it("keeps a block's output inside its callout, for any query type", async () => {
		const { text, seen } = await run(
			"> [!info]\n> ```dataviewjs\n> dv.table([], [])\n> ```\n",
		);

		expect(seen).toEqual(["dv.table([], [])\n"]);
		expect(text).toBe(
			"> [!info]\n> | A | B |\n> | --- | --- |\n> | 1 | [[n\\|x]] |\n>\n",
		);
	});

	it("keeps it inside a nested callout", async () => {
		const { text, seen } = await run(
			"> [!a]\n> > [!b]\n> > ```dataview\n> > LIST\n> > ```\n",
			"- one\n- two",
		);

		expect(seen).toEqual(["LIST\n"]);
		expect(text).toBe("> [!a]\n> > [!b]\n> > - one\n> > - two\n");
	});

	it("keeps it inside a list item", async () => {
		const { text, seen } = await run(
			"- item\n  ```dataview\n  LIST\n  ```\n- next\n",
			"- one\n- two",
		);

		expect(seen).toEqual(["LIST\n"]);
		expect(text).toBe("- item\n  - one\n  - two\n- next\n");
	});

	it("keeps it inside a callout inside a list item", async () => {
		const { text, seen } = await run(
			"- item\n  > ```dataview\n  > LIST\n  > ```\n",
			"- one\n- two",
		);

		expect(seen).toEqual(["LIST\n"]);
		expect(text).toBe("- item\n  > - one\n  > - two\n");
	});

	it("hands a card link's YAML over without the callout markers", async () => {
		const { seen } = await run(
			"> [!note]\n> ```cardlink\n> url: https://example.com\n> title: Example\n> ```\n",
			"<div>card</div>",
		);

		expect(seen).toEqual(["url: https://example.com\ntitle: Example\n"]);
	});

	it("leaves a top-level block's output unprefixed", async () => {
		const { text } = await run("```dataview\nLIST\n```\n", "- one\n- two");

		expect(text).toBe("- one\n- two\n");
	});
});
