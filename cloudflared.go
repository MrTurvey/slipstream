package main

import (
	"archive/tar"
	"compress/gzip"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"hash"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"strconv"
	"strings"
	"time"
)

// --allowed-mail (email PIN for quick tunnels) needs this cloudflared or newer.
const minCloudflaredForAllow = "2026.9.3"

func cacheDir() string {
	if d, err := os.UserCacheDir(); err == nil {
		return filepath.Join(d, "slipstream")
	}
	return filepath.Join(os.TempDir(), "slipstream")
}

func exeName(name string) string {
	if runtime.GOOS == "windows" {
		return name + ".exe"
	}
	return name
}

// ensureCloudflared finds a usable cloudflared (next to slipstream, on PATH,
// or in slipstream's cache), downloading the latest release on first use.
func ensureCloudflared(ctx context.Context, needAllow bool) (string, error) {
	cached := filepath.Join(cacheDir(), exeName("cloudflared"))
	var candidates []string
	if exe, err := os.Executable(); err == nil {
		candidates = append(candidates, filepath.Join(filepath.Dir(exe), exeName("cloudflared")))
	}
	if p, err := exec.LookPath("cloudflared"); err == nil {
		candidates = append(candidates, p)
	}
	candidates = append(candidates, cached)

	var tooOld []string
	for _, p := range candidates {
		if _, err := os.Stat(p); err != nil {
			continue
		}
		v := cloudflaredVersion(p)
		if v == "" {
			continue
		}
		if !needAllow || versionAtLeast(v, minCloudflaredForAllow) {
			return p, nil
		}
		tooOld = append(tooOld, fmt.Sprintf("%s (%s)", p, v))
	}
	if len(tooOld) > 0 {
		fmt.Printf("--allow needs cloudflared %s or newer; found %s.\n", minCloudflaredForAllow, strings.Join(tooOld, ", "))
	}
	if err := downloadCloudflared(ctx, cached); err != nil {
		return "", fmt.Errorf("couldn't download cloudflared: %w\n"+
			"Install it yourself from https://github.com/cloudflare/cloudflared/releases\n"+
			"and put it on your PATH or next to slipstream, or use --tunnel ssh", err)
	}
	if needAllow {
		if v := cloudflaredVersion(cached); !versionAtLeast(v, minCloudflaredForAllow) {
			return "", fmt.Errorf("the latest cloudflared (%s) doesn't support --allow yet", v)
		}
	}
	return cached, nil
}

var versionPattern = regexp.MustCompile(`(\d+)\.(\d+)\.(\d+)`)

func cloudflaredVersion(bin string) string {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	out, err := exec.CommandContext(ctx, bin, "--version").CombinedOutput()
	if err != nil {
		return ""
	}
	return versionPattern.FindString(string(out))
}

func versionAtLeast(have, want string) bool {
	h, w := versionPattern.FindStringSubmatch(have), versionPattern.FindStringSubmatch(want)
	if h == nil || w == nil {
		return false
	}
	for i := 1; i <= 3; i++ {
		a, _ := strconv.Atoi(h[i])
		b, _ := strconv.Atoi(w[i])
		if a != b {
			return a > b
		}
	}
	return true
}

// cloudflaredAsset names the release file for this platform.
func cloudflaredAsset() (string, error) {
	switch runtime.GOOS {
	case "windows":
		if runtime.GOARCH == "386" {
			return "cloudflared-windows-386.exe", nil
		}
		return "cloudflared-windows-amd64.exe", nil // arm64 Windows runs this under emulation
	case "linux":
		switch runtime.GOARCH {
		case "amd64", "arm64", "arm", "386":
			return "cloudflared-linux-" + runtime.GOARCH, nil
		}
	case "darwin":
		return "cloudflared-darwin-" + runtime.GOARCH + ".tgz", nil
	}
	return "", fmt.Errorf("no cloudflared build for %s/%s", runtime.GOOS, runtime.GOARCH)
}

type ghRelease struct {
	TagName string `json:"tag_name"`
	Assets  []struct {
		Name   string `json:"name"`
		URL    string `json:"browser_download_url"`
		Digest string `json:"digest"` // "sha256:<hex>"
		Size   int64  `json:"size"`
	} `json:"assets"`
}

func downloadCloudflared(ctx context.Context, dest string) error {
	asset, err := cloudflaredAsset()
	if err != nil {
		return err
	}
	client := &http.Client{Timeout: 10 * time.Minute}

	// Ask GitHub for the latest release so the download can be checked
	// against its published SHA-256.
	url := "https://github.com/cloudflare/cloudflared/releases/latest/download/" + asset
	digest, tag, size := "", "latest", int64(0)
	req, _ := http.NewRequestWithContext(ctx, "GET", "https://api.github.com/repos/cloudflare/cloudflared/releases/latest", nil)
	req.Header.Set("Accept", "application/vnd.github+json")
	req.Header.Set("User-Agent", "slipstream")
	if resp, err := client.Do(req); err == nil {
		var rel ghRelease
		if resp.StatusCode == 200 && json.NewDecoder(resp.Body).Decode(&rel) == nil {
			tag = rel.TagName
			for _, a := range rel.Assets {
				if a.Name == asset {
					url, digest, size = a.URL, a.Digest, a.Size
				}
			}
		}
		resp.Body.Close()
	}

	sizeNote := ""
	if size > 0 {
		sizeNote = ", " + humanSize(size)
	}
	fmt.Printf("Downloading cloudflared %s (one time only%s)...\n", tag, sizeNote)

	req, _ = http.NewRequestWithContext(ctx, "GET", url, nil)
	req.Header.Set("User-Agent", "slipstream")
	resp, err := client.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		return fmt.Errorf("%s: %s", url, resp.Status)
	}
	if size == 0 {
		size = resp.ContentLength
	}

	if err := os.MkdirAll(filepath.Dir(dest), 0o755); err != nil {
		return err
	}
	tmp := dest + ".download"
	defer os.Remove(tmp)

	var h hash.Hash = sha256.New()
	body := io.TeeReader(&progressReader{r: resp.Body, total: size}, h)

	out, err := os.OpenFile(tmp, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o755)
	if err != nil {
		return err
	}
	if strings.HasSuffix(asset, ".tgz") {
		err = extractFromTgz(body, "cloudflared", out)
		io.Copy(io.Discard, body) // finish hashing the archive
	} else {
		_, err = io.Copy(out, body)
	}
	if cerr := out.Close(); err == nil {
		err = cerr
	}
	fmt.Println()
	if err != nil {
		return err
	}

	if want, ok := strings.CutPrefix(digest, "sha256:"); ok {
		if got := hex.EncodeToString(h.Sum(nil)); !strings.EqualFold(got, want) {
			return fmt.Errorf("checksum mismatch for %s (expected %s, got %s)", asset, want, got)
		}
	} else {
		fmt.Println("(GitHub didn't publish a checksum for this file; skipped verification)")
	}
	os.Remove(dest)
	return os.Rename(tmp, dest)
}

func extractFromTgz(r io.Reader, name string, w io.Writer) error {
	gz, err := gzip.NewReader(r)
	if err != nil {
		return err
	}
	tr := tar.NewReader(gz)
	for {
		hdr, err := tr.Next()
		if err == io.EOF {
			return errors.New(name + " not found in archive")
		}
		if err != nil {
			return err
		}
		if filepath.Base(hdr.Name) == name && hdr.Typeflag == tar.TypeReg {
			_, err = io.Copy(w, tr)
			return err
		}
	}
}

type progressReader struct {
	r            io.Reader
	total, done  int64
	lastReported int64
}

func (p *progressReader) Read(b []byte) (int, error) {
	n, err := p.r.Read(b)
	p.done += int64(n)
	if p.total > 0 {
		pct := p.done * 100 / p.total
		if pct >= p.lastReported+5 || (err == io.EOF && pct != p.lastReported) {
			p.lastReported = pct
			fmt.Printf("\r  %3d%%  %s of %s", pct, humanSize(p.done), humanSize(p.total))
		}
	}
	return n, err
}
