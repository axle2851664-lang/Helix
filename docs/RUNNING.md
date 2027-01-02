# Running Victor and Axum

Double-click **`start.cmd`** in the project folder. That is the whole thing.

It checks the folder, Node, the branch, the workspace links and the ports,
builds both applications, serves them, and opens them in your browser. Leave
the window open; closing it stops them. Ctrl+C stops them too.

```
  Victor and Axum

  Project folder                    ok
  Node                              22.24.0
  Branch                            claude/beautiful-johnson-uiz0sc
  Workspace links                   ok
  Ports                             free
  Built                             ok

  Victor                            http://localhost:5173
  Axum                              http://localhost:5174
```

| | Address | |
|---|---|---|
| **Victor** | http://localhost:5173 | The main assistant. Dark red, a **V**, full sidebar. |
| **Axum** | http://localhost:5174 | The portable one. Purple, asks for a passphrase first. |

Options, if you want them: `start.cmd -SkipBuild` serves what was built last
and starts in seconds. `-VictorOnly` and `-AxumOnly` start one of the two.

## Why the ports are fixed

A browser files saved data under the address it was saved from, and the port
is part of that address. Serve the same application on a different port and it
opens with nothing in it — no error, no explanation, just an empty screen that
looks exactly like lost data.

So both applications refuse to start on any other port rather than quietly
moving. If you see **"something already has it"**, that is this working: an
earlier window is still running. The message names the command to stop it.

This is also why the built version and the development server share a port.
They did not always, and anything saved while developing was invisible to the
built version.

## When something is wrong

**Dozens of errors about `Cannot find module '@hx/…'`** — the links that let
these packages find each other went stale, which happens when you change
branch. Run `npm install`. The build now checks this first and says so.

**`Missing script: "start:axum"`** — you are on a branch that predates it, or
`git pull` ran somewhere that is not the project folder. Check with
`git branch --show-current`; the prompt should read `...\Helix>`.

**`git pull` says "Already up to date" but lists new commits** — those commits
are for a branch you are not on. `git pull` only updates the branch you have
checked out.

**Axum opens empty and your passphrase no longer works** — it is almost
certainly being served from a different address than before. Check the port is
5174.

## Developing rather than running

`npm run dev` and `npm run dev:axum` rebuild as you edit, and cost you a great
deal for it: measured here, 163 files fetched per page load against 3, each of
which Windows also scans. Use them while editing code, not otherwise.

## Bringing data over from a previous installation

Victor → **Storage** → *Bring data from a previous installation*. Type the
name the data was saved under and press **Look**; it reports what it found
before copying anything. Nothing already present is overwritten and the old
copy is left where it is.

It has to be the same browser, at the same address, as the installation that
saved it.

Conversations stay out of sight until **Keep conversation history** is on
under Settings → Privacy. They are copied either way.

## What Axum may put into Victor

Victor → **Settings** → **Axum**. Notes and conversations have a switch each,
both on to begin with.

These refuse the transfer itself, not just the offer of it: Axum is a separate
program and does not ask Victor's screen for permission. Turning one off takes
effect on the very next thing Axum sends, with no restart.

They can only ever narrow what the link allows. Neither switch, and nothing
that could go wrong with them, lets Axum *read* anything out of Victor —
reading was never a standing permission, so there is nothing there to turn on.
Victor lending a specific memory is a separate, deliberate act, one item at a
time.

## Reading replies aloud

Axum → the switch beside the model controls. Off to begin with, since a drive
plugged in on a shared or quiet machine should not start talking.

It uses whatever voice the machine has and says which one, because the browser
offers no way to ask for a particular kind of voice — only names to match
against what happens to be installed. On a machine with no English voice it
says so rather than reading in the wrong accent.
