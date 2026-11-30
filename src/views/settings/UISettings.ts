import type { SettingDefinitionItem } from "obsidian";

export function uiSettingDefinitions(): SettingDefinitionItem[] {
	return [
		{
			type: "group",
			heading: "User interface",
			items: [
				{
					name: "Diff view style",
					desc: "Choose how differences are displayed when comparing local and published files.",
					aliases: ["compare", "side-by-side", "preview"],
					control: {
						type: "dropdown",
						key: "diffViewStyle",
						defaultValue: "auto",
						options: {
							auto: "Auto (Split on desktop, Unified on mobile)",
							split: "Always Split (side-by-side)",
							unified: "Always Unified (single column)",
						},
					},
				},
				{
					name: "Diff context lines",
					desc: "Number of unchanged lines shown around each change in the diff viewer.",
					control: {
						type: "number",
						key: "diffContextLines",
						defaultValue: 3,
						min: 1,
						max: 20,
					},
				},
			],
		},
		{
			type: "group",
			heading: "Publication Center",
			items: [
				{
					name: "Allow custom file publishing",
					desc: "Enable selection of arbitrary vault files in the Publication Center.",
					aliases: ["arbitrary", "custom files"],
					control: {
						type: "toggle",
						key: "allowArbitraryFilePublishing",
						defaultValue: false,
					},
				},
				{
					name: "Preselect new and changed notes",
					desc: "Select every new and changed note, with its linked media, when the Publication Center opens. Unselect any you want to hold back.",
					aliases: [
						"auto-select",
						"select changes",
						"default selection",
					],
					control: {
						type: "toggle",
						key: "preselectChangedNotes",
						defaultValue: false,
					},
				},
				{
					name: "Confirm before publishing all changes",
					desc: "Show how many notes and media files the Publish all changes command will publish, and ask before it does. When off, the command publishes right away.",
					aliases: ["publish all", "confirmation"],
					control: {
						type: "toggle",
						key: "confirmPublishAllChanges",
						defaultValue: true,
					},
				},
			],
		},
	];
}
