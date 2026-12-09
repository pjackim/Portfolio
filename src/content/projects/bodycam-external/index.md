---
# Sources: ../BodyCam (github.com/mort-sh/BodyCam-External) @ 3ef9eaf (2026-10-03) — README.md,
# CLAUDE.md (What this is, Where offsets come from, Architecture, the traps index),
# docs/traps/spawning.md (edit mode's laser and inverted-hull outline), docs/traps/zombies.md,
# docs/superpowers/specs/2026-09-04-bodycam-external-tool-design.md (SDK counts),
# docs/superpowers/specs/2026-09-06-world-editor-design.md, bodycam/mapcache.py and
# bodycam/world.py (map footprint), bodycam/puppet.py (teleport), bodycam/gamemodes.py,
# pyproject.toml, and the message of commit 3ef9eaf (the crash triage after the 09-25 game
# update). Counts taken 2026-10-03: 245 commits from 2026-09-04, 105 Python files under
# bodycam/, 9 panel tabs in bodycam/ui/pages, 25 offline checks and 41 probes in scripts/.
# media: all of it the owner's own, recorded against a live match on 2026-10-03.
# panel-overview, panel-lobby and panel-diagnostics ← ../BodyCam/.media/{overview,lobby,
# overview-bottom}.jpg, cropped to the 2198×824 panel (the desktop behind it cut off at the
# bottom, 256–257 px, and 8 px at the left); orbs-and-zombie
# ← .media/zombie-spawn.jpg. cover.webp is the frame at 1:09 of world-editor.mp4 (the owner's
# recording, ~/Videos/portfolio-to-add/bodycam), cropped 16:10. The loops are trims of the same
# folder: world-editor.mp4 0:06–0:18 and 1:03.5–1:18, teleport-map.mp4 0:00–0:14,
# zombie-spawn-single.mp4 0:06–0:20; the recordings' audio is dropped. Every file is one
# `npm run media` encode straight from its original (lossless stills; loops at 1920 px):
# cover `--frame 69 --crop 2304:1440:0:0`, the three panels `--crop 2198:824:8:0`, the loops
# `--trim 6-18`, `--trim 63.5-78`, `--trim 0-14` and `--trim 6-20`. Not used: the server
# browser shots (they list other players' lobby names) and the overview, classic-features,
# detach-menu and zombie-horde recordings.
title: 'BodyCam External'
summary: 'A Python tool that edits a running Unreal Engine 5.5 game from outside its process: a live world editor, zombie spawner, click-to-teleport map and glass control panel.'
year: 2026
period: 'Sept – Oct 2026'
group: security
capabilities: [offensive-security, engines-systems, engineering-practice]
stack: [Python, pymem, PyQt6, Keystone, Capstone, Unreal Engine 5, Reverse engineering]
cover: ./cover.webp
coverAlt: "The BodyCam control panel's Spawn tab open beside a red-lit corridor: the world editor's light library with Emergency red armed, its brightness, colour and reach controls, and the lit LOUNGE doorway in the game."
coverPosition: 'center 6%'
featured: true
order: 1
showOnHome: false
draft: false
highlights:
  - Grab, clone, delete or place objects at the crosshair from outside the game, marked by a laser and an inverted-hull outline the game itself draws.
  - Click a top-down map of the level to teleport, or to spawn zombies in any mode, though the game's own Zombies maps never shipped.
  - 'Has the game run its own functions on its own thread: a ProcessEvent hook takes queued calls only at a ReceiveTick entry, to stay out of replication.'
  - Traced three of four crash dumps after a game update to stale offsets, then made the zombie spawner look up every field it writes by name, live.
  - Saves each value before its first write and restores it on detach; the only code it puts inside the game is one hook and a few bytecode patches.
media:
  - kind: video
    src: ./world-editor-outline.mp4
    pair: edit-mode
    alt: 'Edit mode in the game: a red laser runs from the gun to whatever the crosshair hits, and a thin green outline traces a door, a wall monitor and a railing, while large floor slabs fill solid green.'
    caption: 'The outline is green when the editor can act on the target.'
  - kind: video
    src: ./world-editor-lights.mp4
    pair: world-editor
    alt: "A red point light placed in a corridor from the panel's light library, then its colour switched to green while brightness and reach are adjusted in the properties card beside the game."
    caption: "Placing a light and retuning it live. Only the host sees runtime lights; they don't replicate."
  - kind: video
    src: ./teleport-map.mp4
    pair: map-and-spawner
    alt: "The Spawn tab in teleport mode: a click on the level's top-down map moves the player to that spot, and the game view beside the panel jumps from corridor to corridor."
    caption: "Click to teleport on a map drawn from the level's own placed meshes."
  - kind: video
    src: ./zombie-spawn-single.mp4
    pair: zombies
    alt: 'The Spawn tab in spawn mode: a click on the map drops a zombie into a graffiti-covered corridor, and it heads toward the player.'
    caption: 'Spawn mode: a click on the map puts a zombie in the corridor, in a mode that has none of its own.'
  - kind: image
    src: ./panel-overview.webp
    pair: out-of-process
    alt: 'The Overview tab over the live game: player, zombie, orb and dispatch tiles, the world chain from UWorld down to the local pawn, resource usage with a memory-traffic graph, and an Owed to the game list of restore points and byte patches.'
    caption: 'Overview, attached to a live match: the world chain, memory traffic, and what the tool will put back on detach.'
    wide: true
  - kind: image
    src: ./orbs-and-zombie.webp
    alt: "The Spawn tab's map of the Trenches level with nine orbs placed and a wave size of 10, beside the game view where a zombie stands in a forest of dead trees next to a danger-mines sign."
    caption: 'Nine orbs placed on the Trenches map, and a zombie in the woods: that Deathmatch level has none of its own.'
    wide: true
  - kind: image
    src: ./panel-lobby.webp
    pair: control-panel
    alt: 'The Lobby tab: a roster with team lock and stack controls, and a host-only column of lobby-wide rows for gravity, slow motion, unlimited ammo, Quick Scope, Speed + Melee and boundaries, each tagged Replicates, Players, Host-local or One-shot.'
    caption: 'Lobby: every toggle carries a reach tag that says who it affects.'
    wide: true
  - kind: image
    src: ./panel-diagnostics.webp
    pair: game-thread
    alt: "The lower half of the Overview: subsystem status tiles, the ProcessEvent hook's prologue, cave and anchor with queue, dispatch, gate-skip and game-thread counters reading healthy, and the start of the build snapshot."
    caption: "Diagnostics: the ProcessEvent hook, its game-thread gate, and status tiles for the tool's main subsystems."
    wide: true
links:
  private: [repo]
legacyPaths: []
---

## Problem

Bodycam is an Unreal Engine 5.5.4 game with no in-game console. The viewport console is never constructed and the CheatManager is compiled out, so the engine's own debug commands are accepted and silently ignored. Its Zombies mode can't be played either: both of its maps live in pak chunks that were never shipped.

So this tool works from outside the game's process.

## Approach

<div data-pair="out-of-process">

The tool is a separate Python process that reads and writes the game's memory with `pymem`. The only code it puts inside the game is a ProcessEvent trampoline and a few in-place bytecode patches, and their original bytes go back on detach. Its memory and assembler layers were ported from MordMod, an earlier tool of mine for Mordhau (Unreal Engine 4).

</div>

The main change from MordMod is how the tool learns where each field sits in the game's objects: its offset. MordMod's offsets were found by hand in Cheat Engine and Ghidra, and broke silently on game updates. Here a live layer looks each field up by name in the running game's reflection data. A generator also parses an SDK dump of the game (6,218 classes, 6,193 structs) into a checked-in offset table, but that table is only an expectation, which an audit command diffs against.

## What I built

<div data-pair="world-editor">

### World editor

Look at, grab, clone, delete or place an actor from the crosshair, with a library of 19 kinds: 13 lights, 4 devices (two drones, an RC car, a bomb) and 2 pieces of cover.

</div>

<div data-pair="edit-mode">

### Edit mode

Edit mode's feedback is drawn by the game itself: the laser is the game's own beam mesh attached to the camera, and the outline is a reverse-culled, inflated copy of the hit mesh.

</div>

### Restore ledger

The tool saves each value it changes before the first write, so it can put it back on detach. A few one-shot actions are deliberately not restorable. Restore points belong to the current world and are dropped on map change, and the Overview lists what the tool still owes the game.

<div data-pair="map-and-spawner">

### Map and spawner

Click a top-down map of the level to teleport or spawn there. The map is drawn from the level's placed meshes and cached on disk per game build. Zombie waves are dealt across orbs, which are placed at the crosshair, dragged on the map, and kept as named layouts per map.

</div>

<div data-pair="zombies">

### Zombies in any mode

The zombie classes are loaded in every mode, but spawning one with the engine's call gives a statue. So the spawner sets the fields the game's own spawner would have set (target, skin pool, perception). It also re-points each zombie's target every second, silences the game's re-target with a bytecode patch, and dresses the zombie from meshes already in memory.

</div>

<div data-pair="game-thread">

### Game-thread calls

Features that call the game's own functions go through a ProcessEvent trampoline. Its single-slot queue is drained on the game thread, and only at a ReceiveTick entry, to stay out of replication. Host-only actions check for an authority game mode and report "not host" instead of failing silently.

</div>

<div data-pair="control-panel">

### Control panel

A frameless glass PyQt6 window in the game's own menu language, with nine tabs. Scope is built into its structure: "affects only me" sits apart from "affects everyone, host required", and every lobby row has a reach tag. It also has bindable global hotkeys, saved profiles, a lobby browser, and a context pane that explains the last row clicked.

</div>

### Overlay and CLI

A click-through crosshair and ESP overlay that tracks the game window, and a Typer command line that mirrors the panel, with a GVAS reader/writer for the game's loadout save file.

## Outcome & lessons

Built in a month: the first commit is 4 September 2026, and by 3 October there are 245 commits across 105 Python files. There is no unit test suite, since most modules can't run without a live game. Verification is byte-compiling every file, 25 offline checks of the pure logic that gate every merge, and 41 hand-run probes against the running game. The save writer must round-trip the loadout file byte for byte.

Some features can only confirm that a call was dispatched, not that it did anything, so they say so rather than claiming success. ProcessEvent returning only proves the VM ran the function.

A game update on 25 September made the zombie spawner write to the wrong places. The update added a field to the character class and shifted the pawn fields below it, but the spawner kept writing the old offsets. Three of four crash dumps shared one fault: the garbage collector reading a reference slot that held `0x100`, a one-byte write into what had been a null pointer. The fix looks up every field the spawner writes live, by name, kind and size, and refuses to spawn when a required one doesn't match. A check in the merge gate now holds every hand-kept offset constant that is an SDK field to the regenerated table. The fix is covered by offline checks; it had not yet been run against the live game when I committed it.

Lobby-wide features depend on replication, and several are still unproven with a second player. The code marks which ones have been shown to work.
