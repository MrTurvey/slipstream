// slipstream: share a folder through your browser, on your network or the internet.
package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"net"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"strconv"
	"strings"
	"syscall"
	"time"
)

// version is set at build time with -ldflags "-X main.version=v2.0.0".
var version = "dev"

const usageText = `slipstream - share a folder through your browser

Usage:
  slipstream [flags] [folder]

  folder defaults to ./slipstream-files (created if missing).

Examples:
  slipstream                        share on your local network
  slipstream --tunnel               also get a public https link (Cloudflare, no account)
  slipstream --tunnel --allow you@example.com
                                    public link, visitors must confirm their email first
  slipstream --tunnel ssh           public link over SSH (localhost.run, nothing to install)
  slipstream --tunnel tailscale     public link on your tailnet's ts.net name
  slipstream ~/Downloads -p 8080    share a specific folder on port 8080

Flags:
  -t, --tunnel [provider]  make the share reachable from the internet
                           providers: cloudflare (default), ssh, tailscale
      --allow emails       Cloudflare only: require an email PIN, e.g. a@x.com,*@corp.com
  -p, --port n             port to listen on (default 3000, next free port if busy)
      --bind addr          address to listen on (default 0.0.0.0; 127.0.0.1 = this machine only)
      --password text      use this password instead of a random one
                           (or set SLIPSTREAM_PASSWORD)
      --no-auth            no password at all (only on networks you trust)
      --max-size size      largest file accepted, e.g. 500MB or 4GB (default unlimited)
  -v, --verbose            log every request and the tunnel's output
      --version            print the version
`

type config struct {
	dir      string
	port     int
	portSet  bool
	bind     string
	tunnel   string
	allow    []string
	password string
	noAuth   bool
	maxSize  int64
	verbose  bool
}

func main() {
	cfg, err := parseArgs(os.Args[1:])
	if errors.Is(err, flag.ErrHelp) {
		return
	}
	if err != nil {
		fmt.Fprintln(os.Stderr, "error:", err)
		fmt.Fprintln(os.Stderr, "Run 'slipstream --help' for usage.")
		os.Exit(2)
	}
	if cfg == nil { // --version
		return
	}
	if err := run(cfg); err != nil {
		fmt.Fprintln(os.Stderr, "\nerror:", err)
		os.Exit(1)
	}
}

// tunnelNames maps what users may type to a provider name.
var tunnelNames = map[string]string{
	"cloudflare": "cloudflare", "cf": "cloudflare", "cloudflared": "cloudflare",
	"ssh": "ssh", "localhost.run": "ssh",
	"tailscale": "tailscale", "ts": "tailscale", "funnel": "tailscale",
	"none": "", "off": "",
}

func parseArgs(args []string) (*config, error) {
	cfg := &config{}
	fs := flag.NewFlagSet("slipstream", flag.ContinueOnError)
	fs.Usage = func() { fmt.Fprint(os.Stdout, usageText) }
	fs.SetOutput(os.Stderr)

	var allow string
	var maxSize string
	var showVersion bool
	fs.StringVar(&cfg.tunnel, "tunnel", "", "")
	fs.StringVar(&cfg.tunnel, "t", "", "")
	fs.StringVar(&allow, "allow", "", "")
	fs.IntVar(&cfg.port, "port", 3000, "")
	fs.IntVar(&cfg.port, "p", 3000, "")
	fs.StringVar(&cfg.bind, "bind", "0.0.0.0", "")
	fs.StringVar(&cfg.password, "password", os.Getenv("SLIPSTREAM_PASSWORD"), "")
	fs.BoolVar(&cfg.noAuth, "no-auth", false, "")
	fs.StringVar(&maxSize, "max-size", "", "")
	fs.BoolVar(&cfg.verbose, "verbose", false, "")
	fs.BoolVar(&cfg.verbose, "v", false, "")
	fs.BoolVar(&showVersion, "version", false, "")

	// Go's flag package stops at the first positional argument, so
	// "slipstream ./dir --tunnel" needs the remaining flags parsed in a loop.
	args = normalizeTunnelFlag(args)
	var positional []string
	for {
		if err := fs.Parse(args); err != nil {
			return nil, err
		}
		args = fs.Args()
		if len(args) == 0 {
			break
		}
		positional = append(positional, args[0])
		args = args[1:]
	}
	if showVersion {
		fmt.Println("slipstream", version)
		return nil, nil
	}
	fs.Visit(func(f *flag.Flag) {
		if f.Name == "port" || f.Name == "p" {
			cfg.portSet = true
		}
	})

	switch len(positional) {
	case 0:
		cfg.dir = "slipstream-files"
	case 1:
		cfg.dir = positional[0]
	default:
		return nil, fmt.Errorf("expected one folder, got %d: %s", len(positional), strings.Join(positional, " "))
	}

	name, ok := tunnelNames[strings.ToLower(cfg.tunnel)]
	if !ok && cfg.tunnel != "" {
		return nil, fmt.Errorf("unknown tunnel %q (choose cloudflare, ssh or tailscale)", cfg.tunnel)
	}
	cfg.tunnel = name

	for _, a := range strings.Split(allow, ",") {
		if a = strings.TrimSpace(a); a != "" {
			if !strings.Contains(a, "@") {
				return nil, fmt.Errorf("--allow expects email addresses or *@domain, got %q", a)
			}
			cfg.allow = append(cfg.allow, a)
		}
	}
	if len(cfg.allow) > 0 {
		if cfg.tunnel == "" {
			cfg.tunnel = "cloudflare"
		} else if cfg.tunnel != "cloudflare" {
			return nil, errors.New("--allow only works with the cloudflare tunnel")
		}
	}

	if maxSize != "" {
		n, err := parseSize(maxSize)
		if err != nil {
			return nil, err
		}
		cfg.maxSize = n
	}
	if cfg.port < 0 || cfg.port > 65535 {
		return nil, fmt.Errorf("invalid port %d", cfg.port)
	}
	if cfg.noAuth && cfg.password != "" {
		return nil, errors.New("--no-auth and --password can't be used together")
	}
	return cfg, nil
}

// normalizeTunnelFlag lets --tunnel be used on its own (meaning cloudflare)
// as well as with a provider name: "--tunnel", "--tunnel ssh", "--tunnel=ssh".
func normalizeTunnelFlag(args []string) []string {
	out := make([]string, 0, len(args))
	for i := 0; i < len(args); i++ {
		a := args[i]
		switch a {
		case "-t", "--t", "-tunnel", "--tunnel":
			if i+1 < len(args) {
				if _, ok := tunnelNames[strings.ToLower(args[i+1])]; ok {
					out = append(out, "--tunnel="+args[i+1])
					i++
					continue
				}
			}
			out = append(out, "--tunnel=cloudflare")
		default:
			out = append(out, a)
		}
	}
	return out
}

func parseSize(s string) (int64, error) {
	t := strings.ToUpper(strings.TrimSpace(s))
	t = strings.TrimSuffix(t, "B")
	mult := int64(1)
	for _, u := range []struct {
		suffix string
		mult   int64
	}{{"K", 1 << 10}, {"M", 1 << 20}, {"G", 1 << 30}, {"T", 1 << 40}} {
		if strings.HasSuffix(t, u.suffix) {
			mult = u.mult
			t = strings.TrimSuffix(t, u.suffix)
			break
		}
	}
	n, err := strconv.ParseFloat(strings.TrimSpace(t), 64)
	if err != nil || n < 0 {
		return 0, fmt.Errorf("invalid size %q (try 500MB or 4GB)", s)
	}
	return int64(n * float64(mult)), nil
}

func run(cfg *config) error {
	dir, err := filepath.Abs(cfg.dir)
	if err != nil {
		return err
	}
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return fmt.Errorf("can't create %s: %w", dir, err)
	}
	root, err := os.OpenRoot(dir)
	if err != nil {
		return fmt.Errorf("can't open %s: %w", dir, err)
	}
	defer root.Close()

	password := cfg.password
	if !cfg.noAuth && password == "" {
		password = generatePassword()
	}
	srv, err := newServer(root, dir, password, cfg)
	if err != nil {
		return err
	}
	defer srv.cleanup()

	ln, err := net.Listen("tcp", net.JoinHostPort(cfg.bind, strconv.Itoa(cfg.port)))
	if err != nil && !cfg.portSet {
		ln, err = net.Listen("tcp", net.JoinHostPort(cfg.bind, "0"))
	}
	if err != nil {
		return fmt.Errorf("can't listen on port %d: %w", cfg.port, err)
	}
	port := ln.Addr().(*net.TCPAddr).Port

	httpSrv := &http.Server{
		Handler:           srv.routes(),
		ReadHeaderTimeout: 15 * time.Second,
		IdleTimeout:       2 * time.Minute,
	}
	serveErr := make(chan error, 1)
	go func() { serveErr <- httpSrv.Serve(ln) }()

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	var tun *tunnel
	if cfg.tunnel != "" {
		fmt.Printf("Starting %s tunnel...\n", tunnelLabel(cfg.tunnel))
		tun, err = startTunnel(ctx, cfg, tunnelTarget(cfg.bind, port))
		if err != nil {
			httpSrv.Close()
			return err
		}
		defer tun.Stop()
	}

	printBanner(cfg, dir, port, password, tun)

	var tunExited <-chan struct{}
	if tun != nil {
		tunExited = tun.exited
	}
	select {
	case <-ctx.Done():
	case err := <-serveErr:
		return err
	case <-tunExited:
		if ctx.Err() == nil {
			return fmt.Errorf("the tunnel stopped unexpectedly: %v\n%s", tun.err, tun.logs.String())
		}
	}

	fmt.Println("\nStopping...")
	if tun != nil {
		tun.Stop()
	}
	shutdownCtx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	_ = httpSrv.Shutdown(shutdownCtx)
	return nil
}

// tunnelTarget is the address the tunnel client should forward to.
func tunnelTarget(bind string, port int) string {
	host := bind
	if host == "" || host == "0.0.0.0" || host == "::" || host == "[::]" {
		host = "127.0.0.1"
	}
	return net.JoinHostPort(host, strconv.Itoa(port))
}

// virtualAdapters are interface name fragments of VM, container and VPN
// adapters, whose addresses other devices on the network can't reach.
var virtualAdapters = []string{"vmware", "virtualbox", "vethernet", "hyper-v", "wsl", "docker", "veth", "br-", "virbr", "vmnet", "vboxnet", "utun", "tailscale", "zerotier"}

// lanAddresses lists this machine's private IPv4 addresses, starting with the
// one on the default route (the address other devices most likely reach).
func lanAddresses() []string {
	var out []string
	seen := map[string]bool{}
	// "Dialing" UDP sends no packets; it just asks the OS which local address
	// it would use for internet traffic.
	if c, err := net.Dial("udp4", "192.0.2.1:9"); err == nil {
		if a, ok := c.LocalAddr().(*net.UDPAddr); ok && a.IP.IsPrivate() {
			out = append(out, a.IP.String())
			seen[a.IP.String()] = true
		}
		c.Close()
	}
	ifaces, err := net.Interfaces()
	if err != nil {
		return out
	}
	for _, iface := range ifaces {
		if iface.Flags&net.FlagUp == 0 || iface.Flags&net.FlagLoopback != 0 {
			continue
		}
		name := strings.ToLower(iface.Name)
		virtual := false
		for _, v := range virtualAdapters {
			if strings.Contains(name, v) {
				virtual = true
			}
		}
		if virtual {
			continue
		}
		addrs, _ := iface.Addrs()
		for _, a := range addrs {
			ipnet, ok := a.(*net.IPNet)
			if !ok {
				continue
			}
			ip := ipnet.IP.To4()
			if ip == nil || !ip.IsPrivate() || seen[ip.String()] {
				continue
			}
			seen[ip.String()] = true
			out = append(out, ip.String())
		}
	}
	return out
}

func printBanner(cfg *config, dir string, port int, password string, tun *tunnel) {
	row := func(label, value string) { fmt.Printf("  %-11s %s\n", label, value) }
	fmt.Println()
	fmt.Println("  slipstream", version)
	fmt.Println()
	row("Folder", dir)
	var lan []string
	switch cfg.bind {
	case "0.0.0.0", "::", "":
		lan = lanAddresses()
		row("Local", fmt.Sprintf("http://localhost:%d", port))
		for _, ip := range lan {
			row("Network", fmt.Sprintf("http://%s:%d", ip, port))
		}
	default:
		row("Local", fmt.Sprintf("http://%s", net.JoinHostPort(cfg.bind, strconv.Itoa(port))))
	}

	// shareURL is what the login link and QR code point at: the public
	// address if there is one, otherwise the main network address.
	shareURL := ""
	if tun != nil {
		shareURL = tun.URL()
		row("Public", shareURL)
		if len(cfg.allow) > 0 {
			row("Access", "email PIN required for "+strings.Join(cfg.allow, ", "))
		}
	} else if len(lan) > 0 {
		shareURL = fmt.Sprintf("http://%s:%d", lan[0], port)
	}

	if password != "" {
		row("Password", password)
		if shareURL != "" {
			shareURL = strings.TrimRight(shareURL, "/") + "/?key=" + password
			row("Login link", shareURL)
		}
	} else {
		fmt.Println()
		fmt.Println("  WARNING: no password. Anyone who can reach this address can read, upload and delete files.")
		if tun != nil && len(cfg.allow) == 0 {
			fmt.Println("           The tunnel makes it reachable from the whole internet.")
		}
	}

	if shareURL != "" {
		fmt.Println()
		printQR(os.Stdout, shareURL)
		fmt.Println("  Scan to open on a phone.")
	}
	fmt.Println()
	fmt.Println("  Press Ctrl+C to stop.")
	fmt.Println()
}
