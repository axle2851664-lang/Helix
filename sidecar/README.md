# THE TAILNET HELPER

`victor-link` is how Victor joins your private network without a
Tailscale install on the machine. It is built from `victor-link/main.go`
and placed beside Victor's own executable.

## Building it

From this directory:

```
cd victor-link
GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go build -o ../../src-tauri/victor-link.exe .
```

No C compiler and no cross-toolchain: tsnet is pure Go. On the machine
Victor is packaged on, Go 1.24 or later is the only requirement.

## How Victor finds it

`link.rs` looks in the bundle's resource directory first, then beside
Victor's own executable. So for a development run, dropping the binary
in `src-tauri/target/debug/` is enough - no configuration at all.

**`resources` in `src-tauri/tauri.conf.json` is deliberately left
empty.** Listing `victor-link.exe` there, or even the glob
`victor-link*`, makes the build fail outright on any machine where the
helper has not been built yet:

```
glob pattern victor-link* path not found or didn't match any files.
```

That was tried and is quoted from the failure, not guessed at - a glob
matching nothing is still a missing resource as far as the bundler is
concerned. Rather than make every build depend on having Go installed,
the line stays empty and whoever packages a release adds it after
building the helper:

```json
"resources": ["victor-link.exe"],
```

At runtime a missing helper is handled properly: Victor says this build
does not include it, rather than reporting a fault with the network.

## Why it is a separate program

Tailscale's C library cannot be built for Windows. Its shim passes
sockets from Go to C over a Unix domain socket using `SCM_RIGHTS`, and
Windows has neither. That is the mechanism the library is built around,
not a detail at its edge, so there is no small patch. tsnet itself is
pure Go and cross-compiles cleanly. The full working is in
`docs/TAILSCALE-EMBEDDED.md`.

## What it does not do

It takes no auth key and stores no credential. Sign-in is interactive:
it prints a URL, Victor shows it, the machine is approved once.
