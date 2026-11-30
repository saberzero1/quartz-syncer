---
title: Preselect new and changed notes
description: Select every new and changed note, with its linked media, when the Publication Center opens.
created: 2026-11-28T12:00:00Z+0100
modified: 2026-11-28T12:00:00Z+0100
publish: true
tags: [settings/ui]
default_value: "false"
---

When enabled, the [[Usage Guide#The Publication Center|Publication Center]] opens with every **Unpublished** and **Changed** note already selected, together with the media they link to. Press Publish to publish them all, or unselect the ones you want to hold back first.

When disabled (the default), the Publication Center opens with nothing selected.

The preselection keeps up with the status while the Publication Center is open:

- A note you unselect stays unselected, even after the status refreshes.
- A note that turns out not to need publishing — for example a note with a Dataview or Datacore query whose output is unchanged — is unselected again, unless you selected it yourself.
- **Deleted** and **Published** notes are never preselected. Deleting stays a deliberate choice.

To publish every change without opening the Publication Center at all, use the `Quartz Syncer: Publish all changes` command. See [[Confirm before publishing all changes]].
