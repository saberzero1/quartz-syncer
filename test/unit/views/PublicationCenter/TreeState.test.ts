import { describe, expect, it } from "vitest";
import { TreeState } from "src/views/PublicationCenter/TreeState";

function fixture(): TreeState {
	const state = new TreeState();
	state.setEntries([
		{ path: "notes/dynamic.md", category: "changed" },
		{ path: "notes/changed.md", category: "changed" },
		{ path: "notes/published.md", category: "published" },
	]);
	return state;
}

describe("TreeState category moves", () => {
	it("updates the path category without resetting selection or folder state", () => {
		const state = fixture();
		state.selectFile("notes/dynamic.md");
		state.filterText = "dynamic";
		const folders = new Set(state.expandedFolders);

		state.moveCategory("notes/dynamic.md", "published");

		expect(state.getCategory("notes/dynamic.md")).toBe("published");
		expect(state.getSelectedFiles()).toEqual(["notes/dynamic.md"]);
		expect(state.getSelectedCount("changed")).toBe(0);
		expect(state.getSelectedCount("published")).toBe(1);
		expect(state.getFolderSelectionState("notes")).toEqual({
			checked: false,
			indeterminate: true,
		});
		expect(state.expandedFolders).toEqual(folders);
		expect(state.filterText).toBe("dynamic");
	});

	it("increments the changed count when a published path moves to changed", () => {
		const state = fixture();

		state.moveCategory("notes/published.md", "changed");

		expect(state.getCategory("notes/published.md")).toBe("changed");
		expect(state.getCategoryCount("changed")).toBe(3);
		expect(state.getCategoryCount("published")).toBe(0);
	});

	it("increments the published count when a changed path moves to published", () => {
		const state = fixture();

		state.moveCategory("notes/dynamic.md", "published");

		expect(state.getCategoryCount("changed")).toBe(1);
		expect(state.getCategoryCount("published")).toBe(2);
	});

	it("selects only remaining changed paths after a move to published", () => {
		const state = fixture();
		state.moveCategory("notes/dynamic.md", "published");

		state.selectAll("changed");

		expect(state.getSelectedFiles()).toEqual(["notes/changed.md"]);
		expect(state.getSelectedCount("changed")).toBe(1);
		expect(state.getSelectedCount("published")).toBe(0);
	});
});

describe("TreeState preselection", () => {
	function preselectFixture(): TreeState {
		const state = new TreeState();
		state.setEntries([
			{ path: "notes/new.md", category: "unpublished" },
			{ path: "notes/changed.md", category: "changed" },
			{ path: "notes/published.md", category: "published" },
			{ path: "notes/deleted.md", category: "deleted" },
		]);
		state.setKnownFiles([
			"notes/new.md",
			"notes/changed.md",
			"notes/published.md",
			"notes/deleted.md",
			"media/linked.png",
		]);
		state.setLinkedMediaFiles(
			new Map([["notes/new.md", new Set(["media/linked.png"])]]),
		);
		return state;
	}

	it("selects pending notes and their linked media, nothing else", () => {
		const state = preselectFixture();

		const changed = state.applyPreselection([
			"notes/new.md",
			"notes/changed.md",
		]);

		expect(changed).toBe(true);
		expect(state.getSelectedFiles().sort()).toEqual([
			"media/linked.png",
			"notes/changed.md",
			"notes/new.md",
		]);
		expect(state.getSelectedCount("published")).toBe(0);
		expect(state.getSelectedCount("deleted")).toBe(0);
		expect(state.getFolderSelectionState("notes")).toEqual({
			checked: false,
			indeterminate: true,
		});
	});

	it("is idempotent and reports no change when reapplied", () => {
		const state = preselectFixture();
		const pending = ["notes/new.md", "notes/changed.md"];
		state.applyPreselection(pending);
		const before = state.getSelectedFiles().sort();

		expect(state.applyPreselection(pending)).toBe(false);
		expect(state.getSelectedFiles().sort()).toEqual(before);
	});

	it("never reselects a note the user unselected", () => {
		const state = preselectFixture();
		const pending = ["notes/new.md", "notes/changed.md"];
		state.applyPreselection(pending);

		state.toggleFile("notes/new.md");

		expect(state.applyPreselection(pending)).toBe(false);
		expect(state.getSelectedFiles()).toEqual(["notes/changed.md"]);
	});

	it("treats unselect-all as unselecting every preselected note", () => {
		const state = preselectFixture();
		const pending = ["notes/new.md", "notes/changed.md"];
		state.applyPreselection(pending);

		state.deselectAll();

		expect(state.applyPreselection(pending)).toBe(false);
		expect(state.getSelectedFiles()).toEqual([]);
	});

	it("unselects a preselected note that is no longer pending, with its media", () => {
		const state = preselectFixture();
		state.applyPreselection(["notes/new.md", "notes/changed.md"]);
		state.moveCategory("notes/new.md", "published");

		expect(state.applyPreselection(["notes/changed.md"])).toBe(true);
		expect(state.getSelectedFiles()).toEqual(["notes/changed.md"]);
	});

	it("keeps a note the user selected even once it stops being pending", () => {
		const state = preselectFixture();
		state.selectFile("notes/changed.md");
		state.applyPreselection(["notes/new.md", "notes/changed.md"]);

		state.applyPreselection(["notes/new.md"]);

		expect(state.getSelectedFiles()).toContain("notes/changed.md");
	});

	it("preselects a note that becomes pending in a later status", () => {
		const state = preselectFixture();
		state.applyPreselection(["notes/new.md"]);

		expect(
			state.applyPreselection(["notes/new.md", "notes/published.md"]),
		).toBe(true);
		expect(state.getSelectedFiles()).toContain("notes/published.md");
	});

	it("skips paths the current status does not know", () => {
		const state = preselectFixture();

		state.applyPreselection(["notes/gone.md"]);

		expect(state.getSelectedFiles()).toEqual([]);
	});
});
