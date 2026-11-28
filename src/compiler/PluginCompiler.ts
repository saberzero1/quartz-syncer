import { TCompilerStep } from "src/compiler/SyncerPageCompiler";
import { PublishFile } from "src/publishFile/PublishFile";
import { App } from "obsidian";
import { escapeInsertedTableWikilinks } from "src/compiler/tableRows";
import {
	applyEdits,
	codeAndCommentRanges,
	isInsideRange,
	type TextEdit,
	type TextRange,
} from "src/compiler/textEdits";
import { DATAVIEW_LINK_TARGET_BLANK_REGEX } from "src/utils/regexes";
import QuartzSyncerSettings from "src/models/settings";
import {
	integrationRegistry,
	PatternMatch,
	CompileContext,
	PluginIntegration,
} from "./integrations";
import {
	getPerfMetrics,
	perfMetricsEnabled,
} from "src/operability/PerfMetrics";

export class PluginCompiler {
	app: App;
	settings: QuartzSyncerSettings;

	constructor(app: App, settings: QuartzSyncerSettings) {
		this.app = app;
		this.settings = settings;
	}

	compile: TCompilerStep = (file: PublishFile) => {
		return async (text: string) =>
			(await this.compileWithEvidence(file)(text)).text;
	};

	compileWithEvidence = (file: PublishFile) => {
		return async (text: string) => {
			const startedAt = perfMetricsEnabled ? performance.now() : 0;
			let compiledText = text;

			const vaultDependentIntegrations =
				integrationRegistry.getVaultDependentEnabled(this.settings);
			const availableAtStart = new Set(
				vaultDependentIntegrations
					.filter((integration) => integration.isAvailable())
					.map((integration) => integration.id),
			);
			const enabledIntegrations = integrationRegistry.getEnabled(
				this.settings,
			);
			const enabledVaultDependent = new Set(
				enabledIntegrations
					.filter((integration) => integration.isVaultDependent)
					.map((integration) => integration.id),
			);
			const observedVaultDependent = new Set<string>();
			const successfulVaultDependent = new Set<string>();
			const failedVaultDependent = new Set<string>();

			const context: CompileContext = {
				app: this.app,
				file,
			};

			for (const integration of enabledIntegrations) {
				if (integration.shouldTransformFile?.(file)) {
					compiledText = await integration.transformFile!(
						file,
						compiledText,
						context,
					);

					if (integration.isVaultDependent) {
						observedVaultDependent.add(integration.id);
						failedVaultDependent.add(integration.id);
					}
				}
			}

			for (const integration of enabledIntegrations) {
				const result = await this.compilePatterns(
					integration,
					compiledText,
					context,
				);
				compiledText = result.text;
				if (result.matched && integration.isVaultDependent) {
					observedVaultDependent.add(integration.id);
					if (result.failed) {
						failedVaultDependent.add(integration.id);
						successfulVaultDependent.delete(integration.id);
					} else if (!failedVaultDependent.has(integration.id)) {
						successfulVaultDependent.add(integration.id);
					}
				}
			}

			const availableAtEnd = new Set(
				vaultDependentIntegrations
					.filter((integration) => integration.isAvailable())
					.map((integration) => integration.id),
			);
			for (const source of successfulVaultDependent) {
				if (
					!availableAtStart.has(source) ||
					!availableAtEnd.has(source)
				) {
					successfulVaultDependent.delete(source);
				}
			}
			const allVaultDependentAvailable = vaultDependentIntegrations.every(
				(integration) =>
					availableAtStart.has(integration.id) &&
					enabledVaultDependent.has(integration.id) &&
					availableAtEnd.has(integration.id) &&
					!failedVaultDependent.has(integration.id),
			);
			file.correctDynamicContentAfterCompile(
				observedVaultDependent,
				allVaultDependentAvailable,
			);
			if (perfMetricsEnabled) {
				getPerfMetrics()?.addDuration("integrationMs", startedAt);
			}

			return {
				text: compiledText,
				successfulVaultDependentExecutions: successfulVaultDependent,
			};
		};
	};

	private async compilePatterns(
		integration: PluginIntegration,
		text: string,
		context: CompileContext,
	): Promise<{ text: string; matched: boolean; failed: boolean }> {
		let matched = false;
		let failed = false;
		const patterns = integration.getPatterns();
		const edits: TextEdit[] = [];
		let skipRanges: TextRange[] | null = null;

		for (const descriptor of patterns) {
			// Without `g`, `exec` restarts at 0 every time and never ends.
			const flags = descriptor.pattern.flags.includes("g")
				? descriptor.pattern.flags
				: `${descriptor.pattern.flags}g`;
			const regex = new RegExp(descriptor.pattern.source, flags);
			let match: RegExpExecArray | null;

			// Match against this integration's input, not the text being built,
			// so one pattern's output never triggers another pattern.
			while ((match = regex.exec(text)) !== null) {
				if (match[0] === "") {
					regex.lastIndex += 1;
					continue;
				}

				// A query written inside a code block (documenting one) or a
				// comment is not run. Parsed once, and only once something matched.
				skipRanges ??= codeAndCommentRanges(text);

				if (isInsideRange(match.index, skipRanges)) continue;

				const patternMatch: PatternMatch = {
					descriptor,
					fullMatch: match[0],
					captures: match.slice(1),
				};

				matched = true;
				const result = await integration.compile(patternMatch, context);
				if (!result.successful) failed = true;

				// Dataview renders links with `target="_blank"`; Quartz opens
				// internal links itself.
				const output = result.text.replace(
					DATAVIEW_LINK_TARGET_BLANK_REGEX,
					"",
				);

				edits.push({
					start: match.index,
					end: match.index + match[0].length,
					// An integration result is inserted as-is. A wikilink alias
					// pipe in it would split a table cell (#151, #154).
					text: escapeInsertedTableWikilinks(
						text,
						match.index,
						output,
					),
				});
			}
		}

		// At their own positions: replacing the first occurrence of the match
		// text hit an identical query written earlier, in a code block.
		return { text: applyEdits(text, edits), matched, failed };
	}

	getEnabledIntegrations(): PluginIntegration[] {
		return integrationRegistry.getEnabled(this.settings);
	}

	getCollectedAssets(): Map<string, { scss?: string }> {
		return integrationRegistry.getCollectedAssets(this.settings);
	}
}
