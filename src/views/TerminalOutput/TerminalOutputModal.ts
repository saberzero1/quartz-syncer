import { Modal, Notice } from "obsidian";
import { qsDom } from "src/operability/DomContract";
import type { App } from "obsidian";
import type { IOperabilityEventSink } from "src/operability/types";

export type TerminalOutputExecutor = (options: {
	onStdout: (line: string) => void;
	onStderr: (line: string) => void;
	signal: AbortSignal;
	/** Offers a follow-up action (e.g. restore) as a button in the modal. */
	addAction: (label: string, onClick: () => void) => void;
}) => Promise<void>;

export type TerminalOutputModalOptions = {
	/**
	 * False for commands that must not be interrupted (`quartz upgrade`
	 * moves `content/` aside while it runs). The Cancel button is hidden and
	 * closing the modal leaves the command running; its outcome arrives as a
	 * notice instead.
	 */
	cancellable?: boolean;
};

export class TerminalOutputModal extends Modal {
	private title: string;
	private executor: TerminalOutputExecutor;
	private outputEl: HTMLPreElement | null = null;
	private actionsEl: HTMLDivElement | null = null;
	private abortController: AbortController | null = null;
	private isRunning = false;
	private isClosed = false;
	private readonly cancellable: boolean;

	constructor(
		app: App,
		title: string,
		executor: TerminalOutputExecutor,
		private eventSink?: IOperabilityEventSink,
		options?: TerminalOutputModalOptions,
	) {
		super(app);
		this.title = title;
		this.executor = executor;
		this.cancellable = options?.cancellable ?? true;
	}

	onOpen(): void {
		this.eventSink?.emit("ui.modal.opened", { name: "terminal-output" });
		this.modalEl.addClass("qs-terminal-output");
		this.titleEl.setText(this.title);
		this.render();
		void this.runExecutor();
	}

	onClose(): void {
		this.eventSink?.emit("ui.modal.closed", { name: "terminal-output" });
		this.isClosed = true;
		if (this.cancellable) {
			this.abort();
		} else if (this.isRunning) {
			new Notice(
				`${this.title} is still running. You will get a notice when it finishes.`,
			);
		}
		this.contentEl.empty();
		this.outputEl = null;
		this.actionsEl = null;
	}

	private render(): void {
		this.contentEl.empty();

		this.modalEl.setAttrs(qsDom("terminal"));
		this.outputEl = this.contentEl.createEl("pre");
		this.outputEl.setAttrs(qsDom("terminal-output"));

		const actions = this.contentEl.createDiv({
			cls: "qs-terminal-output-actions",
		});
		this.actionsEl = actions;

		if (this.cancellable) {
			const cancelButton = actions.createEl("button", {
				text: "Cancel",
			});
			cancelButton.setAttrs(
				qsDom("terminal-action", { value: "cancel" }),
			);
			cancelButton.addEventListener("click", () => this.abort());
		}

		const copyButton = actions.createEl("button", { text: "Copy" });
		copyButton.setAttrs(qsDom("terminal-action", { value: "copy" }));
		copyButton.addEventListener("click", () => {
			void this.copyOutput();
		});

		const closeButton = actions.createEl("button", { text: "Close" });
		closeButton.setAttrs(qsDom("terminal-action", { value: "close" }));
		closeButton.addEventListener("click", () => this.close());
	}

	private appendLine(line: string, isError = false): void {
		if (!this.outputEl) return;
		const span = this.outputEl.createSpan({
			cls: isError ? "qs-terminal-stderr" : undefined,
		});
		span.textContent = `${line}\n`;
		this.outputEl.scrollTop = this.outputEl.scrollHeight;
	}

	private async runExecutor(): Promise<void> {
		this.abortController = new AbortController();
		this.isRunning = true;

		try {
			await this.executor({
				onStdout: (line) => this.appendLine(line),
				onStderr: (line) => this.appendLine(line, true),
				signal: this.abortController.signal,
				addAction: (label, onClick) => this.addAction(label, onClick),
			});
			if (this.isClosed) {
				new Notice(`${this.title} finished.`);
			}
		} catch (error) {
			const message =
				error instanceof Error ? error.message : String(error);
			this.appendLine(message, true);
			// Nobody sees the output once the modal is closed, so keep the
			// failure (and its next steps) on screen until dismissed.
			new Notice(
				`Command failed: ${message}`,
				this.isClosed ? 0 : undefined,
			);
		} finally {
			this.isRunning = false;
		}
	}

	private addAction(label: string, onClick: () => void): void {
		if (!this.actionsEl) return;
		const button = this.actionsEl.createEl("button", {
			cls: "mod-cta",
			text: label,
		});
		button.setAttrs(qsDom("terminal-action", { value: "follow-up" }));
		button.addEventListener("click", () => {
			this.close();
			onClick();
		});
	}

	private abort(): void {
		if (!this.abortController || this.abortController.signal.aborted)
			return;
		this.abortController.abort();
		if (this.isRunning) {
			this.appendLine("Process aborted.", true);
		}
	}

	private async copyOutput(): Promise<void> {
		if (!this.outputEl) return;
		try {
			await navigator.clipboard.writeText(
				this.outputEl.textContent ?? "",
			);
			new Notice("Output copied to clipboard.");
		} catch (error) {
			const message =
				error instanceof Error ? error.message : String(error);
			new Notice(`Failed to copy output: ${message}`);
		}
	}
}
