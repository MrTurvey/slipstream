package main

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"time"
)

// A tunnel is a child process (cloudflared, ssh or tailscale) that forwards a
// public https URL to the local server.
type tunnel struct {
	url    string // guarded by mu; it can change while running
	cmd    *exec.Cmd
	logs   *ring
	exited chan struct{} // closed when the process ends
	err    error         // exit error, valid after exited is closed
	once   sync.Once
	mu     sync.Mutex
}

func tunnelLabel(name string) string {
	switch name {
	case "cloudflare":
		return "Cloudflare"
	case "ssh":
		return "SSH (localhost.run)"
	case "tailscale":
		return "Tailscale Funnel"
	}
	return name
}

func startTunnel(ctx context.Context, cfg *config, target string) (*tunnel, error) {
	switch cfg.tunnel {
	case "cloudflare":
		return startCloudflare(ctx, cfg, target)
	case "ssh":
		return startSSH(ctx, cfg, target)
	case "tailscale":
		return startTailscale(ctx, cfg, target)
	}
	return nil, fmt.Errorf("unknown tunnel %q", cfg.tunnel)
}

// ---------- Cloudflare quick tunnel ----------

var cloudflareURL = regexp.MustCompile(`https://[a-z0-9-]+\.trycloudflare\.com`)

func startCloudflare(ctx context.Context, cfg *config, target string) (*tunnel, error) {
	bin, err := ensureCloudflared(ctx, len(cfg.allow) > 0)
	if err != nil {
		return nil, err
	}
	args := []string{"tunnel", "--no-autoupdate", "--url", "http://" + target}
	for _, a := range cfg.allow {
		args = append(args, "--allowed-mail", a)
	}
	t, err := launch(ctx, launchSpec{
		bin:     bin,
		args:    args,
		verbose: cfg.verbose,
		timeout: 45 * time.Second,
		findURL: func(line string) string {
			for _, u := range cloudflareURL.FindAllString(line, -1) {
				if u != "https://api.trycloudflare.com" {
					return u
				}
			}
			return ""
		},
	})
	if err != nil {
		hint := ""
		if home, herr := os.UserHomeDir(); herr == nil {
			for _, name := range []string{"config.yml", "config.yaml"} {
				if _, serr := os.Stat(filepath.Join(home, ".cloudflared", name)); serr == nil {
					hint = "\nhint: quick tunnels can fail when " + filepath.Join(home, ".cloudflared", name) + " exists; rename it and try again"
				}
			}
		}
		return nil, fmt.Errorf("cloudflare tunnel: %w%s", err, hint)
	}
	return t, nil
}

// ---------- SSH tunnel via localhost.run ----------

// localhostRunURL reads localhost.run's JSON events (asked for with
// "-- --output json"); without them it draws a full-screen terminal UI.
func localhostRunURL(line string) string {
	if !strings.HasPrefix(line, "{") {
		return ""
	}
	var ev struct {
		Type string `json:"type"`
		Data struct {
			Address string `json:"address"`
		} `json:"data"`
	}
	if json.Unmarshal([]byte(line), &ev) != nil || !strings.HasSuffix(ev.Type, ".tunnel.registered") || ev.Data.Address == "" {
		return ""
	}
	return "https://" + ev.Data.Address
}

func startSSH(ctx context.Context, cfg *config, target string) (*tunnel, error) {
	bin, err := exec.LookPath("ssh")
	if err != nil {
		return nil, errors.New("ssh tunnel: no ssh client found (install OpenSSH, or use --tunnel cloudflare)")
	}
	// Keep localhost.run's host key in our own file rather than the user's.
	knownHosts := filepath.Join(cacheDir(), "known_hosts")
	os.MkdirAll(filepath.Dir(knownHosts), 0o755)
	args := []string{
		"-T",
		"-o", "StrictHostKeyChecking=accept-new",
		"-o", "UserKnownHostsFile=" + knownHosts,
		"-o", "ServerAliveInterval=30",
		"-o", "ExitOnForwardFailure=yes",
		"-o", "BatchMode=yes",
		"-R", "80:" + target,
		"nokey@localhost.run",
		"--", "--output", "json",
	}
	t, err := launch(ctx, launchSpec{
		bin:     bin,
		args:    args,
		verbose: cfg.verbose,
		timeout: 30 * time.Second,
		findURL: localhostRunURL,
	})
	if err != nil {
		return nil, fmt.Errorf("ssh tunnel: %w", err)
	}
	return t, nil
}

// ---------- Tailscale Funnel ----------

var tailscaleURL = regexp.MustCompile(`https://[a-z0-9.-]+\.ts\.net`)

func startTailscale(ctx context.Context, cfg *config, target string) (*tunnel, error) {
	bin, err := exec.LookPath("tailscale")
	if err != nil {
		for _, p := range []string{
			`C:\Program Files\Tailscale\tailscale.exe`,
			"/Applications/Tailscale.app/Contents/MacOS/Tailscale",
		} {
			if _, serr := os.Stat(p); serr == nil {
				bin, err = p, nil
				break
			}
		}
	}
	if err != nil {
		return nil, errors.New("tailscale tunnel: tailscale is not installed (https://tailscale.com/download)")
	}
	t, err := launch(ctx, launchSpec{
		bin:     bin,
		args:    []string{"funnel", "http://" + target},
		verbose: cfg.verbose,
		timeout: 90 * time.Second,
		findURL: func(line string) string { return tailscaleURL.FindString(line) },
		// If Funnel isn't enabled for this tailnet, tailscale prints a link
		// to enable it and waits: show that to the user straight away.
		echo: func(line string) bool { return strings.Contains(line, "login.tailscale.com") },
	})
	if err != nil {
		return nil, fmt.Errorf("tailscale tunnel: %w", err)
	}
	return t, nil
}

// ---------- process handling ----------

type launchSpec struct {
	bin     string
	args    []string
	verbose bool
	timeout time.Duration
	findURL func(line string) string
	echo    func(line string) bool // print matching lines even when not verbose
}

func launch(ctx context.Context, spec launchSpec) (*tunnel, error) {
	cmd := exec.Command(spec.bin, spec.args...)
	setProcAttrs(cmd)
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		return nil, err
	}
	stderr, err := cmd.StderrPipe()
	if err != nil {
		return nil, err
	}
	if err := cmd.Start(); err != nil {
		return nil, fmt.Errorf("can't start %s: %w", filepath.Base(spec.bin), err)
	}
	bindToParent(cmd)
	t := &tunnel{cmd: cmd, logs: newRing(40), exited: make(chan struct{})}
	found := make(chan string, 1)

	var wg sync.WaitGroup
	scan := func(r io.Reader) {
		defer wg.Done()
		sc := bufio.NewScanner(r)
		sc.Buffer(make([]byte, 64*1024), 1024*1024)
		for sc.Scan() {
			line := sc.Text()
			t.logs.add(line)
			if spec.verbose {
				fmt.Println("  [tunnel]", line)
			} else if spec.echo != nil && spec.echo(line) {
				fmt.Println(" ", strings.TrimSpace(line))
			}
			if u := spec.findURL(line); u != "" {
				select {
				case found <- u:
				default:
					// Some services (localhost.run's free tier) move the
					// tunnel to a new address now and then.
					if t.setURL(u) {
						fmt.Printf("\n  The public address changed: %s\n\n", u)
					}
				}
			}
		}
	}
	wg.Add(2)
	go scan(stdout)
	go scan(stderr)
	go func() {
		wg.Wait()
		t.err = cmd.Wait()
		close(t.exited)
	}()

	select {
	case u := <-found:
		t.setURL(u)
		return t, nil
	case <-t.exited:
		return nil, fmt.Errorf("%s exited (%v) before giving a URL:\n%s", filepath.Base(spec.bin), t.err, t.logs.String())
	case <-time.After(spec.timeout):
		t.Stop()
		return nil, fmt.Errorf("no URL after %s:\n%s", spec.timeout, t.logs.String())
	case <-ctx.Done():
		t.Stop()
		return nil, errors.New("cancelled")
	}
}

// URL is the tunnel's current public address.
func (t *tunnel) URL() string {
	t.mu.Lock()
	defer t.mu.Unlock()
	return t.url
}

// setURL records the public URL and reports whether it changed.
func (t *tunnel) setURL(u string) bool {
	t.mu.Lock()
	defer t.mu.Unlock()
	if t.url == u {
		return false
	}
	changed := t.url != ""
	t.url = u
	return changed
}

// Stop asks the process to exit cleanly (so e.g. tailscale can remove its
// funnel config), and kills it if it hasn't after a few seconds.
func (t *tunnel) Stop() {
	t.once.Do(func() {
		if t.cmd.Process == nil {
			return
		}
		select {
		case <-t.exited:
			return
		default:
		}
		_ = interruptProcess(t.cmd)
		select {
		case <-t.exited:
		case <-time.After(4 * time.Second):
			_ = t.cmd.Process.Kill()
			select {
			case <-t.exited:
			case <-time.After(2 * time.Second):
			}
		}
	})
}

// ring keeps the last n log lines for error messages.
type ring struct {
	mu    sync.Mutex
	lines []string
	n     int
}

func newRing(n int) *ring { return &ring{n: n} }

func (r *ring) add(line string) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.lines = append(r.lines, line)
	if len(r.lines) > r.n {
		r.lines = r.lines[len(r.lines)-r.n:]
	}
}

func (r *ring) String() string {
	r.mu.Lock()
	defer r.mu.Unlock()
	if len(r.lines) == 0 {
		return "  (no output)"
	}
	return "  " + strings.Join(r.lines, "\n  ")
}
