import { Modal, type App } from "obsidian";
import type { PublishTarget } from "src/models/settings";
import { qsDom } from "src/operability/DomContract";
import { describePublishTarget } from "src/publisher/PublishTargetResolver";
import type { PendingChanges } from "src/services/PublishAllChanges";

export function countLabel(
	count: number,
	singular: string,
	plural: string,
): string {
	return `${count} ${count === 1 ? singular : plural}`;
}

/**
 * Confirmation for the "Publish all changes" command. Resolves `true` only
 * when Publish is pressed; Cancel, Escape and closing the modal all resolve
 * `false`.
 */
export class PublishAllChangesModal extends Modal {
	private resolved = false;

	constructor(
		app: App,
		private pending: PendingChanges,
		private destination: PublishTarget,
		private onResult: (confirmed: boolean) => void,
	) {
		super(app);
	}

	static confirm(
		app: App,
		pending: PendingChanges,
		destination: PublishTarget,
	): Promise<boolean> {
		return new Promise((resolve) => {
			new PublishAllChangesModal(
				app,
				pending,
				destination,
				resolve,
			).open();
		});
	}

	onOpen(): void {
		const { pending } = this;
		const notes = pending.newNotes + pending.changedNotes;

		this.modalEl.setAttrs(qsDom("publish-all"));
		this.titleEl.setText("Publish all changes");
		this.contentEl.empty();

		this.contentEl.createEl("p", {
			text: `Publish ${countLabel(notes, "note", "notes")} to the ${describePublishTarget(this.destination)}?`,
		});

		const list = this.contentEl.createEl("ul");
		const rows: Array<[string, string, number]> = [
			["new", "New notes", pending.newNotes],
			["changed", "Changed notes", pending.changedNotes],
			["media", "Linked media files", pending.linkedMedia],
		];

		for (const [field, label, count] of rows) {
			list.createEl("li", { text: `${label}: ${count}` }).setAttrs(
				qsDom("publish-all-count", { field, value: String(count) }),
			);
		}

		if (pending.dynamicNotes > 0) {
			this.contentEl.createEl("p", {
				text: `${countLabel(pending.dynamicNotes, "changed note uses", "changed notes use")} Dataview or Datacore queries and may turn out to be unchanged.`,
			});
		}

		this.contentEl.createEl("p", {
			text: "Media is uploaded only where it differs from the published copy. Deleted notes are not removed; use the Publication Center for that.",
			cls: "setting-item-description",
		});

		const buttons = this.contentEl.createDiv({
			cls: "modal-button-container",
		});
		const cancel = buttons.createEl("button", { text: "Cancel" });
		cancel.setAttrs(qsDom("publish-all-cancel"));
		cancel.addEventListener("click", () => this.finish(false));

		const publish = buttons.createEl("button", {
			text: "Publish",
			cls: "mod-cta",
		});
		publish.setAttrs(qsDom("publish-all-confirm"));
		publish.addEventListener("click", () => this.finish(true));
	}

	onClose(): void {
		this.contentEl.empty();
		this.settle(false);
	}

	private finish(confirmed: boolean): void {
		this.settle(confirmed);
		this.close();
	}

	private settle(confirmed: boolean): void {
		if (this.resolved) return;
		this.resolved = true;
		this.onResult(confirmed);
	}
}
