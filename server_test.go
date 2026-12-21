package main

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
)

func TestCleanRel(t *testing.T) {
	cases := map[string]string{
		"":              ".",
		"/":             ".",
		"a/b":           "a/b",
		"/a//b/":        "a/b",
		"../../etc":     "etc",
		`..\..\windows`: "windows",
		"a/../../b":     "b",
		"./a/./b":       "a/b",
	}
	for in, want := range cases {
		got, err := cleanRel(in)
		if err != nil || got != want {
			t.Errorf("cleanRel(%q) = %q, %v; want %q", in, got, err, want)
		}
	}
	for _, in := range []string{".slipstream", ".SlipStream/uploads", "/.slipstream/x"} {
		if _, err := cleanRel(in); err == nil {
			t.Errorf("cleanRel(%q) should be refused", in)
		}
	}
}

func TestSanitizeName(t *testing.T) {
	cases := map[string]string{
		"report.pdf":        "report.pdf",
		"a:b<c>.txt":        "a_b_c_.txt",
		"trailing dots...":  "trailing dots",
		"  spaced  ":        "spaced",
		"CON.txt":           "_CON.txt",
		"nul":               "_nul",
		"résumé 2026 ✓.doc": "résumé 2026 ✓.doc",
	}
	for in, want := range cases {
		got, err := sanitizeName(in)
		if err != nil || got != want {
			t.Errorf("sanitizeName(%q) = %q, %v; want %q", in, got, err, want)
		}
	}
	for _, in := range []string{"", ".", "..", "   ", ".slipstream"} {
		if _, err := sanitizeName(in); err == nil {
			t.Errorf("sanitizeName(%q) should fail", in)
		}
	}
	if _, err := sanitizePath("a/../b"); err == nil {
		t.Error("sanitizePath should refuse ..")
	}
}

func TestParseSize(t *testing.T) {
	cases := map[string]int64{"100": 100, "1KB": 1024, "500MB": 500 << 20, "4gb": 4 << 30, "1.5G": 3 << 29}
	for in, want := range cases {
		if got, err := parseSize(in); err != nil || got != want {
			t.Errorf("parseSize(%q) = %d, %v; want %d", in, got, err, want)
		}
	}
	if _, err := parseSize("lots"); err == nil {
		t.Error("parseSize(lots) should fail")
	}
}

func TestParseArgs(t *testing.T) {
	cases := []struct {
		args   []string
		dir    string
		tunnel string
	}{
		{nil, "slipstream-files", ""},
		{[]string{"--tunnel"}, "slipstream-files", "cloudflare"},
		{[]string{"--tunnel", "ssh"}, "slipstream-files", "ssh"},
		{[]string{"--tunnel", "./share"}, "./share", "cloudflare"},
		{[]string{"./share", "--tunnel"}, "./share", "cloudflare"},
		{[]string{"-t", "ts", "x"}, "x", "tailscale"},
		{[]string{"--allow", "a@b.com"}, "slipstream-files", "cloudflare"},
	}
	for _, c := range cases {
		cfg, err := parseArgs(c.args)
		if err != nil {
			t.Errorf("parseArgs(%v): %v", c.args, err)
			continue
		}
		if cfg.dir != c.dir || cfg.tunnel != c.tunnel {
			t.Errorf("parseArgs(%v) = dir %q tunnel %q; want %q %q", c.args, cfg.dir, cfg.tunnel, c.dir, c.tunnel)
		}
	}
	for _, bad := range [][]string{{"a", "b"}, {"--tunnel=bogus"}, {"--tunnel", "ssh", "--allow", "a@b.c"}, {"--no-auth", "--password", "x"}} {
		if _, err := parseArgs(bad); err == nil {
			t.Errorf("parseArgs(%v) should fail", bad)
		}
	}
}

func TestVersionAtLeast(t *testing.T) {
	if !versionAtLeast("2026.12.2", "2026.9.3") || versionAtLeast("2025.8.0", "2026.9.3") || !versionAtLeast("2026.9.3", "2026.9.3") {
		t.Error("versionAtLeast compares wrongly")
	}
}

// newTestServer starts slipstream on a temp folder with password "pw".
func newTestServer(t *testing.T) (*httptest.Server, string) {
	t.Helper()
	dir := t.TempDir()
	root, err := os.OpenRoot(dir)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { root.Close() })
	s, err := newServer(root, dir, "pw", &config{})
	if err != nil {
		t.Fatal(err)
	}
	ts := httptest.NewServer(s.routes())
	t.Cleanup(ts.Close)
	return ts, dir
}

func do(t *testing.T, method, url string, body io.Reader) *http.Response {
	t.Helper()
	req, _ := http.NewRequest(method, url, body)
	req.SetBasicAuth("", "pw")
	if method == "POST" {
		req.Header.Set("Content-Type", "application/json")
	}
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { res.Body.Close() })
	return res
}

func TestEndToEnd(t *testing.T) {
	ts, dir := newTestServer(t)

	// Auth is required.
	res, _ := http.Get(ts.URL + "/api/list")
	if res.StatusCode != 401 {
		t.Fatalf("unauthenticated list: %d", res.StatusCode)
	}

	// PUT upload, twice: the second gets a new name.
	for _, want := range []string{"docs/a.txt", "docs/a (2).txt"} {
		res := do(t, "PUT", ts.URL+"/f/docs/a.txt", strings.NewReader("hello"))
		b, _ := io.ReadAll(res.Body)
		if res.StatusCode != 201 || !strings.Contains(string(b), want) {
			t.Fatalf("PUT: %d %s, want %s", res.StatusCode, b, want)
		}
	}

	// Chunked upload with a wrong offset in the middle.
	data := bytes.Repeat([]byte("0123456789"), 1000)
	url := ts.URL + "/api/upload?id=testupload01&path=big%2Fdata.bin&total=10000&offset="
	if res := do(t, "PUT", url+"0", bytes.NewReader(data[:4000])); res.StatusCode != 200 {
		t.Fatalf("chunk 1: %d", res.StatusCode)
	}
	if res := do(t, "PUT", url+"8000", bytes.NewReader(data[8000:])); res.StatusCode != 409 {
		t.Fatalf("wrong offset should be 409, got %d", res.StatusCode)
	}
	res = do(t, "PUT", url+"4000", bytes.NewReader(data[4000:]))
	var done struct {
		Done bool
		Path string
	}
	json.NewDecoder(res.Body).Decode(&done)
	if !done.Done || done.Path != "big/data.bin" {
		t.Fatalf("final chunk: %+v", done)
	}
	if got, _ := os.ReadFile(filepath.Join(dir, "big", "data.bin")); !bytes.Equal(got, data) {
		t.Fatal("chunked upload content differs")
	}

	// Listing hides the reserved folder.
	res = do(t, "GET", ts.URL+"/api/list", nil)
	var list struct{ Entries []entry }
	json.NewDecoder(res.Body).Decode(&list)
	var names []string
	for _, e := range list.Entries {
		names = append(names, e.Name)
	}
	if !reflect.DeepEqual(names, []string{"big", "docs"}) {
		t.Fatalf("listing = %v", names)
	}

	// Move, rename, delete.
	do(t, "POST", ts.URL+"/api/move", strings.NewReader(`{"items":["docs/a.txt"],"dest":"big"}`))
	do(t, "POST", ts.URL+"/api/rename", strings.NewReader(`{"path":"big/a.txt","name":"b.txt"}`))
	if _, err := os.Stat(filepath.Join(dir, "big", "b.txt")); err != nil {
		t.Fatal("move + rename failed")
	}
	// Renaming onto another file is refused; a case-only rename is not.
	do(t, "PUT", ts.URL+"/f/big/c.txt", strings.NewReader("keep me"))
	if res := do(t, "POST", ts.URL+"/api/rename", strings.NewReader(`{"path":"big/b.txt","name":"c.txt"}`)); res.StatusCode != 409 {
		t.Fatalf("rename onto an existing file: %d", res.StatusCode)
	}
	if res := do(t, "POST", ts.URL+"/api/rename", strings.NewReader(`{"path":"big/b.txt","name":"B.txt"}`)); res.StatusCode != 200 {
		t.Fatalf("case-only rename: %d", res.StatusCode)
	}
	do(t, "POST", ts.URL+"/api/delete", strings.NewReader(`{"items":["docs"]}`))
	if _, err := os.Stat(filepath.Join(dir, "docs")); !os.IsNotExist(err) {
		t.Fatal("delete failed")
	}

	// Cross-site browser requests are refused.
	req, _ := http.NewRequest("POST", ts.URL+"/api/delete", strings.NewReader(`{"items":["big"]}`))
	req.SetBasicAuth("", "pw")
	req.Header.Set("Sec-Fetch-Site", "cross-site")
	res, _ = http.DefaultClient.Do(req)
	if res.StatusCode != 403 {
		t.Fatalf("cross-site delete: %d", res.StatusCode)
	}

	// Nothing outside the root is reachable.
	for _, p := range []string{"/f/..%2fsecret", "/f/.slipstream/uploads", "/api/list?path=.slipstream"} {
		if res := do(t, "GET", ts.URL+p, nil); res.StatusCode == 200 {
			t.Errorf("GET %s should fail", p)
		}
	}

	// Uploaded HTML is never served as HTML.
	do(t, "PUT", ts.URL+"/f/x.html", strings.NewReader("<script>alert(1)</script>"))
	res = do(t, "GET", ts.URL+"/f/x.html?inline=1", nil)
	if ct := res.Header.Get("Content-Type"); !strings.HasPrefix(ct, "text/plain") {
		t.Errorf("inline html served as %q", ct)
	}
}
