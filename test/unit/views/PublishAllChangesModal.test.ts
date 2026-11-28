import { describe, expect, it, vi } from "vitest";
import type { App } from "obsidian";
import type { PendingChanges } from "src/services/PublishAllChanges";
import { PublishAllChangesModal } from "src/views/PublishAllChangesModal";

const { Element } = vi.hoisted(() => {
	class Element {
		children: Element[] = [];
		attrs: Record<string, string> = {};
		text = "";
		cls = "";
		click = () => {};
		createEl(_tag: string, options: { text?: string; cls?: string } = {}) {
			const child = new Element();
			child.text = options.text ?? "";
			child.cls = options.cls ?? "";
			this.children.push(child);
			return child;
		}
		createDiv(options: { cls?: string }) {
			return this.createEl("div", options);
		}
		setText(text: string) {
			this.text = text;
		}
		setAttrs(attrs: Record<string, string>) {
			Object.assign(this.attrs, attrs);
			return this;
		}
		empty() {
			this.children = [];
		}
		addEventListener(_event: string, callback: () => void) {
			this.click = callback;
		}
		find(role: string): Element[] {
			return [
				...(this.attrs["data-qs"] === role ? [this] : []),
				...this.children.flatMap((child) => child.find(role)),
			];
		}
		allText(): string[] {
			return [
				...(this.text ? [this.text] : []),
				...this.children.flatMap((child) => child.allText()),
			];
		}
	}
	return { Element };
});

vi.mock("obsidian", () => ({
	Platform: { isDesktopApp: true },
	Modal: class {
		modalEl = new Element();
		contentEl = new Element();
		titleEl = new Element();
		isOpen = false;
		onOpen() {}
		onClose() {}
		open() {
			this.isOpen = true;
			this.onOpen();
		}
		close() {
			if (!this.isOpen) return;
			this.isOpen = false;
			this.onClose();
		}
	},
}));

function pending(overrides: Partial<PendingChanges> = {}): PendingChanges {
	return {
		files: [],
		newNotes: 3,
		changedNotes: 2,
		linkedMedia: 4,
		dynamicNotes: 0,
		...overrides,
	};
}

function open(changes = pending(), destination: "remote" | "local" = "remote") {
	const onResult = vi.fn<(confirmed: boolean) => void>();
	const modal = new PublishAllChangesModal(
		{} as App,
		changes,
		destination,
		onResult,
	);
	modal.open();
	const modalEl = modal.modalEl as unknown as InstanceType<typeof Element>;
	const contentEl = modal.contentEl as unknown as InstanceType<
		typeof Element
	>;
	const button = (role: string) => {
		const found = contentEl.find(role)[0];
		if (!found) throw new Error(`no ${role}`);
		return found;
	};
	return { modal, modalEl, contentEl, onResult, button };
}

describe("PublishAllChangesModal", () => {
	it("carries the DOM contract and lists every count", () => {
		const { modal, modalEl, contentEl } = open();

		expect(modalEl.attrs["data-qs"]).toBe("publish-all");
		expect(
			(modal.titleEl as unknown as InstanceType<typeof Element>).text,
		).toBe("Publish all changes");
		expect(
			contentEl.find("publish-all-count").map((row) => ({
				field: row.attrs["data-qs-field"],
				value: row.attrs["data-qs-value"],
				text: row.text,
			})),
		).toEqual([
			{ field: "new", value: "3", text: "New notes: 3" },
			{ field: "changed", value: "2", text: "Changed notes: 2" },
			{ field: "media", value: "4", text: "Linked media files: 4" },
		]);
		expect(contentEl.allText()).toContain("Publish 5 notes to the remote?");
		expect(contentEl.find("publish-all-confirm")[0]?.text).toBe("Publish");
		expect(contentEl.find("publish-all-cancel")[0]?.text).toBe("Cancel");
	});

	it("names the local folder and uses the singular for one note", () => {
		const { contentEl } = open(
			pending({ newNotes: 1, changedNotes: 0, linkedMedia: 0 }),
			"local",
		);

		expect(contentEl.allText()).toContain(
			"Publish 1 note to the local folder?",
		);
	});

	it("explains dynamic notes only when there are some", () => {
		const without = open().contentEl.allText().join("\n");
		const withDynamic = open(pending({ dynamicNotes: 2 }))
			.contentEl.allText()
			.join("\n");

		expect(without).not.toContain("Dataview");
		expect(withDynamic).toContain(
			"2 changed notes use Dataview or Datacore queries and may turn out to be unchanged.",
		);
	});

	it("resolves true once on Publish and closes", () => {
		const { modal, onResult, button } = open();

		button("publish-all-confirm").click();

		expect(onResult).toHaveBeenCalledExactlyOnceWith(true);
		expect((modal as unknown as { isOpen: boolean }).isOpen).toBe(false);
	});

	it("resolves false on Cancel", () => {
		const { onResult, button } = open();

		button("publish-all-cancel").click();

		expect(onResult).toHaveBeenCalledExactlyOnceWith(false);
	});

	it("resolves false when closed any other way, such as Escape", () => {
		const { modal, onResult } = open();

		modal.close();

		expect(onResult).toHaveBeenCalledExactlyOnceWith(false);
	});

	it("confirm() resolves with the user's answer", async () => {
		const openSpy = vi.spyOn(PublishAllChangesModal.prototype, "open");
		const answer = PublishAllChangesModal.confirm(
			{} as App,
			pending(),
			"remote",
		);
		const modal = openSpy.mock.contexts[0] as PublishAllChangesModal;
		const contentEl = modal.contentEl as unknown as InstanceType<
			typeof Element
		>;

		contentEl.find("publish-all-confirm")[0]?.click();

		await expect(answer).resolves.toBe(true);
		openSpy.mockRestore();
	});
});
