// Command axum-tailnet is the network helper AXUM shells out to.
//
// # Why a separate process at all
//
// libtailscale, the C library that would let this be linked in directly, is
// Unix-only. Its C API hands connections to the caller as file descriptors
// passed over a Unix socket with SCM_RIGHTS, and Windows has neither
// socketpair(2) nor ancillary data on its AF_UNIX implementation. The
// portability gap is structural rather than a missing port, so a bundled
// pure-Go helper speaking a line protocol over stdio is the version that works
// on all three desktop operating systems.
//
// # Why stdio and not a local port
//
// The auth key never appears in argv. On a borrowed computer the process list
// is readable by every other user on the machine, so a key passed as a command
// line argument is a key handed to anyone with a terminal. It arrives on stdin,
// once, and is not written anywhere.
//
// A local TCP port would be worse again: any process on the host could connect
// to it.
//
// # Why the state directory is temporary
//
// tsnet persists node state and **ignores the auth key whenever it finds
// existing state**. Persisting state would therefore mean the same node
// re-enrolling every session and sitting in the tailnet's device list between
// sessions, which is the opposite of what was asked for. So state goes to a
// fresh temporary directory each run and is removed on exit.
//
// That directory is host residue, and it is reported on stdout at startup so
// the caller can record it in its residue ledger and clean it up even if this
// process is killed.
package main

import (
	"bufio"
	"context"
	"encoding/json"
	"fmt"
	"os"
	"os/signal"
	"path/filepath"
	"syscall"
	"time"

	"tailscale.com/tsnet"
)

// config arrives as a single JSON line on stdin, and only on stdin.
type config struct {
	AuthKey  string `json:"authKey"`
	Hostname string `json:"hostname"`
	// Always true in AXUM's use. Present so the field is explicit in the
	// protocol rather than implied by this program's defaults.
	Ephemeral bool `json:"ephemeral"`
	// How long to wait for the tailnet to come up before giving up and saying
	// so. A borrowed network may be slow or may block the coordination server
	// outright; waiting forever would leave the caller with no answer at all.
	TimeoutSeconds int `json:"timeoutSeconds"`
}

// event is one JSON line on stdout. Every state AXUM can be in is one of these,
// and there is no state that is reported by the absence of a line.
type event struct {
	Kind string `json:"kind"`
	// Set on kind "residue": the temporary directory this process created.
	Path string `json:"path,omitempty"`
	// Set on kind "up": this node's name and addresses on the tailnet.
	Name  string   `json:"name,omitempty"`
	Addrs []string `json:"addrs,omitempty"`
	// Set on kind "error" and kind "down": why, in a sentence.
	Reason string `json:"reason,omitempty"`
}

func emit(e event) {
	line, err := json.Marshal(e)
	if err != nil {
		return
	}
	fmt.Fprintln(os.Stdout, string(line))
	os.Stdout.Sync()
}

func main() {
	if err := run(); err != nil {
		emit(event{Kind: "error", Reason: err.Error()})
		os.Exit(1)
	}
}

func run() error {
	var cfg config
	if err := json.NewDecoder(bufio.NewReader(os.Stdin)).Decode(&cfg); err != nil {
		return fmt.Errorf("the configuration on stdin could not be read: %w", err)
	}
	if cfg.AuthKey == "" {
		return fmt.Errorf("no auth key was supplied")
	}
	if cfg.Hostname == "" {
		return fmt.Errorf("no hostname was supplied")
	}
	if cfg.TimeoutSeconds <= 0 {
		cfg.TimeoutSeconds = 45
	}

	// A fresh state directory every run, so the auth key is actually used and
	// the node is actually new. See the package comment.
	stateDir, err := os.MkdirTemp("", "axum-tsnet-")
	if err != nil {
		return fmt.Errorf("no temporary directory could be created for node state: %w", err)
	}
	// Reported before anything else can fail, so the caller can clean up after
	// this process even if it is killed rather than exiting.
	emit(event{Kind: "residue", Path: stateDir})
	defer os.RemoveAll(stateDir)

	srv := &tsnet.Server{
		Hostname:  cfg.Hostname,
		AuthKey:   cfg.AuthKey,
		Dir:       filepath.Join(stateDir, "state"),
		Ephemeral: cfg.Ephemeral,
		// Logging is discarded rather than routed anywhere: tsnet's logs are
		// verbose and can carry node names and addresses, and on a borrowed
		// machine the safest place for them is nowhere.
		Logf: func(string, ...any) {},
	}
	defer srv.Close()

	ctx, cancel := context.WithTimeout(
		context.Background(), time.Duration(cfg.TimeoutSeconds)*time.Second)
	defer cancel()

	status, err := srv.Up(ctx)
	if err != nil {
		return fmt.Errorf("the tailnet did not come up: %w", err)
	}

	addrs := make([]string, 0, len(status.TailscaleIPs))
	for _, ip := range status.TailscaleIPs {
		addrs = append(addrs, ip.String())
	}
	emit(event{Kind: "up", Name: status.Self.HostName, Addrs: addrs})

	// Stay up until told to stop. A clean shutdown matters here beyond the
	// usual: an ephemeral node is reaped by the coordination server only after
	// it goes offline, so exiting cleanly is what takes it out of the list.
	stop := make(chan os.Signal, 1)
	signal.Notify(stop, os.Interrupt, syscall.SIGTERM)
	<-stop

	emit(event{Kind: "down", Reason: "asked to stop"})
	return nil
}
