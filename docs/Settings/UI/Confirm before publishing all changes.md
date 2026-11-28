---
title: Confirm before publishing all changes
description: Ask before the Publish all changes command publishes.
created: 2026-11-28T12:00:00Z+0100
modified: 2026-11-28T12:00:00Z+0100
publish: true
tags: [settings/ui]
default_value: "true"
---

The `Quartz Syncer: Publish all changes` command publishes every **Unpublished** and **Changed** note, with the media they link to, to your publish destination. It does not delete anything.

When this setting is enabled (the default), the command first shows a confirmation with the number of new notes, changed notes and linked media files, and publishes only when you press **Publish**. Press **Cancel** or Escape to publish nothing.

When disabled, the command publishes right away.

Either way:

- If nothing is new or changed, the command says so and publishes nothing.
- If no publish destination is configured, the command refuses with the reason, the same one the Publication Center shows.
- Linked media is uploaded only where it differs from the published copy, so the media count is an upper bound.

The CLI equivalent is `obsidian quartz-syncer:publish`, which never asks. See [[Guides/CLI#quartz-syncerpublish|the CLI guide]].
