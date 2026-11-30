import { beforeEach, describe, expect, it, vi } from "vitest";
import type QuartzSyncer from "src/main";
import { ActionRegistry } from "src/operability/ActionRegistry";
import type { Action } from "src/operability/types";
import {
	publishAllChanges,
	type PendingChanges,
	type PublishAllOutcome,
} from "src/services/PublishAllChanges";

vi.mock("src/services/PublishAllChanges", () => ({
	publishAllChanges: vi.fn(),
}));

const run = vi.mocked(publishAllChanges);

const pending: PendingChanges = {
	files: [],
	newNotes: 2,
	changedNotes: 1,
	linkedMedia: 3,
	dynamicNotes: 0,
};

function registry(): { registry: ActionRegistry; plugin: QuartzSyncer } {
	const plugin = {} as QuartzSyncer;

	return {
		plugin,
		registry: new ActionRegistry(
			plugin,
			() => null,
			() => null,
			() => null,
			() => null,
		),
	};
}

const action: Action = {
	name: "pub.publishAllChanges",
	params: { confirm: true, message: "Agent publish" },
};

beforeEach(() => {
	run.mockReset();
});

describe("pub.publishAllChanges", () => {
	it("requires confirm: true and then never asks again", async () => {
		const { registry: actions, plugin } = registry();
		run.mockResolvedValue({ kind: "nothing-to-publish" });

		await expect(
			actions.dispatch({
				name: "pub.publishAllChanges",
				params: {},
			} as unknown as Action),
		).resolves.toEqual({ success: false, error: "Confirmation required" });
		expect(run).not.toHaveBeenCalled();

		await actions.dispatch(action);

		// The facade's confirm stands in for the modal: no confirm callback.
		expect(run).toHaveBeenCalledExactlyOnceWith(plugin, {
			message: "Agent publish",
		});
	});

	it("reports what it published", async () => {
		run.mockResolvedValue({
			kind: "published",
			pending,
			destination: "remote",
			result: {
				success: true,
				commitSha: "abc",
				filesPublished: 3,
				filesDeleted: 0,
			},
		});

		await expect(registry().registry.dispatch(action)).resolves.toEqual({
			success: true,
			data: {
				destination: "remote",
				newNotes: 2,
				changedNotes: 1,
				linkedMedia: 3,
				success: true,
				commitSha: "abc",
				filesPublished: 3,
				filesDeleted: 0,
			},
		});
	});

	it("succeeds with zero counts when nothing is pending", async () => {
		run.mockResolvedValue({ kind: "nothing-to-publish" });

		await expect(registry().registry.dispatch(action)).resolves.toEqual({
			success: true,
			data: {
				newNotes: 0,
				changedNotes: 0,
				linkedMedia: 0,
				filesPublished: 0,
				filesDeleted: 0,
			},
		});
	});

	it.each<[PublishAllOutcome, string]>([
		[
			{ kind: "no-destination", message: "No repository configured." },
			"No repository configured.",
		],
		[{ kind: "busy" }, "Operation in progress"],
		[
			{ kind: "destination-changed", pending },
			"Publish destination changed. Nothing was published.",
		],
		[{ kind: "failed", error: "push rejected" }, "push rejected"],
	])("fails with a clear error for %j", async (outcome, error) => {
		run.mockResolvedValue(outcome);

		await expect(registry().registry.dispatch(action)).resolves.toEqual({
			success: false,
			error,
		});
	});
});
