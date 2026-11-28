import { App, notices, resetNotices } from "obsidian";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
	TerminalOutputModal,
	type TerminalOutputExecutor,
	type TerminalOutputModalOptions,
} from "src/views/TerminalOutput/TerminalOutputModal";

type Deferred = { resolve: () => void; reject: (error: Error) => void };

function openModal(options?: TerminalOutputModalOptions) {
	let deferred: Deferred | null = null;
	let signal: AbortSignal | null = null;
	const executor: TerminalOutputExecutor = (executorOptions) => {
		signal = executorOptions.signal;
		return new Promise<void>((resolve, reject) => {
			deferred = { resolve, reject };
		});
	};
	const modal = new TerminalOutputModal(
		new App(),
		"Upgrade Quartz",
		executor,
		undefined,
		options,
	);
	modal.onOpen();
	return {
		modal,
		signal: () => signal as AbortSignal | null,
		finish: () => deferred?.resolve(),
		fail: (message: string) => deferred?.reject(new Error(message)),
	};
}

function buttonLabels(modal: TerminalOutputModal): string[] {
	const actions = vi.mocked(modal.contentEl.createDiv).mock.results[0]
		?.value as HTMLElement;
	return vi
		.mocked(actions.createEl)
		.mock.calls.map(([, info]) => (info as { text: string }).text);
}

describe("TerminalOutputModal", () => {
	beforeEach(() => {
		resetNotices();
	});

	it("aborts a cancellable command when closed", () => {
		const { modal, signal } = openModal();

		expect(buttonLabels(modal)).toEqual(["Cancel", "Copy", "Close"]);
		modal.onClose();

		expect(signal()?.aborted).toBe(true);
	});

	it("hides Cancel and keeps a non-cancellable command running when closed", async () => {
		const { modal, signal, finish } = openModal({ cancellable: false });

		expect(buttonLabels(modal)).toEqual(["Copy", "Close"]);
		modal.onClose();

		expect(signal()?.aborted).toBe(false);
		expect(notices).toEqual([
			"Upgrade Quartz is still running. You will get a notice when it finishes.",
		]);

		finish();
		await vi.waitFor(() =>
			expect(notices).toContain("Upgrade Quartz finished."),
		);
	});

	it("reports a failure after the modal was closed", async () => {
		const { modal, fail } = openModal({ cancellable: false });
		modal.onClose();

		fail("Upgrade stopped with merge conflicts");

		await vi.waitFor(() =>
			expect(notices).toContain(
				"Command failed: Upgrade stopped with merge conflicts",
			),
		);
	});

	it("lets the command offer a follow-up action", async () => {
		const modal = new TerminalOutputModal(
			new App(),
			"Upgrade Quartz",
			async ({ addAction }) => {
				addAction("Restore content", () => {});
				throw new Error("Quartz upgrade failed.");
			},
			undefined,
			{ cancellable: false },
		);
		modal.onOpen();

		await vi.waitFor(() =>
			expect(buttonLabels(modal)).toEqual([
				"Copy",
				"Close",
				"Restore content",
			]),
		);
	});
});
