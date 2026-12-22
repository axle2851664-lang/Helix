// Command victor-link puts this machine on your Tailscale network from
// inside Victor, with no Tailscale install on the PC.
//
// WHY THIS IS A SEPARATE PROGRAM AND NOT A LIBRARY. Tailscale's C library
// cannot be built for Windows: its shim passes sockets from Go to C over a
// Unix domain socket with SCM_RIGHTS, which Windows has no equivalent of.
// That is the mechanism it is built around, not a detail at its edge. tsnet
// itself is pure Go and cross-compiles cleanly, so Victor ships this
// executable inside his own folder and starts and stops it with himself.
// From the outside that is indistinguishable from built in: nothing to
// install, nothing to sign into separately, no service and no second icon.
//
// WHAT IT DOES. Joins the tailnet, listens there, and forwards each
// connection to Victor's own listener on loopback.
//
// WHY IT HAS TO DO THE CHECKING. Victor's listener refuses any peer outside
// 100.64.0.0/10, which is what keeps it unreachable from a coffee-shop
// network. Forwarded through here, every remote peer would arrive from
// 127.0.0.1 and sail past that check. So this program takes over that guard
// and makes it stronger: it asks Tailscale who the peer actually is and
// refuses anyone outside your own tailnet. The shared key behind it is
// unchanged and still carries its own weight.
//
// IT STORES NO CREDENTIAL. Sign-in is interactive: it prints a URL, you
// approve the machine once, and Tailscale's own state lives in the state
// directory. Nothing secret is read from a flag or written by this program.
package main

import (
	"context"
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"net"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"tailscale.com/tsnet"
)

// A line of status on stdout, one JSON object per line, for the Rust side
// to read. Deliberately not a log format: Victor shows these to a person.
type status struct {
	State string `json:"state"`
	// Where to go to approve this machine. Only with state "needs-login".
	AuthURL string `json:"authUrl,omitempty"`
	// This machine's name on the tailnet. Only with state "up".
	Name string `json:"name,omitempty"`
	// Plain words, safe to show.
	Detail string `json:"detail,omitempty"`
}

func say(s status) {
	line, err := json.Marshal(s)
	if err != nil {
		return
	}
	fmt.Fprintln(os.Stdout, string(line))
}

func main() {
	hostname := flag.String("hostname", "victor", "name for this machine on the tailnet")
	stateDir := flag.String("state", "", "directory for Tailscale's own state (required)")
	tailnetPort := flag.Int("tailnet-port", 8422, "port to listen on, on the tailnet")
	localPort := flag.Int("local-port", 0, "Victor's own listener on loopback (required)")
	flag.Parse()

	if *stateDir == "" || *localPort == 0 {
		say(status{State: "failed", Detail: "victor-link needs -state and -local-port."})
		os.Exit(2)
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	srv := &tsnet.Server{
		Hostname: *hostname,
		Dir:      *stateDir,
		// Tailscale's own chatter is not for the person reading Victor's
		// status. Anything they need is said through say() instead.
		Logf: func(string, ...any) {},
	}
	defer srv.Close()

	say(status{State: "starting"})

	if err := srv.Start(); err != nil {
		say(status{State: "failed", Detail: "Could not start: " + err.Error()})
		os.Exit(1)
	}

	go watch(ctx, srv)

	listener, err := srv.Listen("tcp", fmt.Sprintf(":%d", *tailnetPort))
	if err != nil {
		say(status{State: "failed", Detail: "Could not listen on the tailnet: " + err.Error()})
		os.Exit(1)
	}
	defer listener.Close()

	go func() {
		<-ctx.Done()
		listener.Close()
	}()

	for {
		conn, err := listener.Accept()
		if err != nil {
			if ctx.Err() != nil {
				say(status{State: "stopped"})
				return
			}
			continue
		}
		go forward(ctx, srv, conn, *localPort)
	}
}

// watch reports sign-in and connection state as it changes.
//
// Polled rather than subscribed because the state we care about is small
// and the transitions are rare; a person waiting to approve a machine is
// the only audience, and a second is well inside what they notice.
func watch(ctx context.Context, srv *tsnet.Server) {
	client, err := srv.LocalClient()
	if err != nil {
		say(status{State: "failed", Detail: "Could not read the link's own state."})
		return
	}

	/*
	   How long to wait before saying that nothing is happening.

	   Without this the program sits on "starting" indefinitely when it
	   cannot reach Tailscale - a firewall, no internet, a blocked host -
	   and the person watching has no idea whether to wait or to go and
	   fix something. Observed exactly that while building it: twelve
	   seconds of silence and then nothing.
	*/
	const quietFor = 20 * time.Second

	started := time.Now()
	said := false
	last := ""
	for {
		if ctx.Err() != nil {
			return
		}

		st, err := client.Status(ctx)

		progressing := err == nil && st != nil &&
			(st.BackendState == "Running" || st.AuthURL != "")

		if !progressing && !said && time.Since(started) > quietFor {
			said = true
			say(status{
				State: "unreachable",
				Detail: "Victor cannot reach Tailscale. Check this machine's " +
					"internet connection, and that nothing is blocking " +
					"controlplane.tailscale.com.",
			})
		}
		if progressing {
			said = false
		}

		switch {
		case err != nil:
			// Transient while starting. Saying "failed" here would flash a
			// failure in front of someone during an ordinary startup.
		case st.BackendState == "NeedsLogin" && st.AuthURL != "":
			if last != st.AuthURL {
				last = st.AuthURL
				say(status{State: "needs-login", AuthURL: st.AuthURL})
			}
		case st.BackendState == "Running":
			name := ""
			if st.Self != nil {
				name = strings.TrimSuffix(st.Self.DNSName, ".")
			}
			if last != "up:"+name {
				last = "up:" + name
				say(status{State: "up", Name: name})
			}
		}

		select {
		case <-ctx.Done():
			return
		case <-time.After(time.Second):
		}
	}
}

// forward hands one tailnet connection to Victor's own listener.
func forward(ctx context.Context, srv *tsnet.Server, peer net.Conn, localPort int) {
	defer peer.Close()

	if !allowed(ctx, srv, peer) {
		return
	}

	local, err := net.DialTimeout("tcp", fmt.Sprintf("127.0.0.1:%d", localPort), 5*time.Second)
	if err != nil {
		return
	}
	defer local.Close()

	done := make(chan struct{}, 2)
	go func() { _, _ = io.Copy(local, peer); done <- struct{}{} }()
	go func() { _, _ = io.Copy(peer, local); done <- struct{}{} }()
	<-done
}

// allowed asks Tailscale who is calling.
//
// REFUSES WHEN IT CANNOT TELL. An identity lookup that errors is not a
// reason to let someone through: that is the one case where failing open
// turns the whole guard into decoration.
func allowed(ctx context.Context, srv *tsnet.Server, peer net.Conn) bool {
	client, err := srv.LocalClient()
	if err != nil {
		return false
	}

	lookup, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()

	who, err := client.WhoIs(lookup, peer.RemoteAddr().String())
	if err != nil || who == nil || who.Node == nil {
		return false
	}

	// A node shared into the tailnet from someone else's account is not
	// this user's machine, whatever the address range says.
	return !who.Node.Hostinfo.ShareeNode()
}
