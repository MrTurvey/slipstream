package main

import (
	"archive/zip"
	"embed"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"log"
	"mime"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

//go:embed web
var webFiles embed.FS

// reservedDir holds partial uploads inside the shared folder (so finished
// files can be renamed into place on the same disk). It is hidden from the
// UI, can't be reached through the API, and is removed on exit.
const reservedDir = ".slipstream"

type server struct {
	root    *os.Root
	dir     string
	auth    *auth
	maxSize int64
	verbose bool
	web     fs.FS

	uploadMu    sync.Mutex
	uploadLocks map[string]*sync.Mutex
}

func newServer(root *os.Root, dir, password string, cfg *config) (*server, error) {
	web, err := fs.Sub(webFiles, "web")
	if err != nil {
		return nil, err
	}
	s := &server{
		root:        root,
		dir:         dir,
		auth:        newAuth(password),
		maxSize:     cfg.maxSize,
		verbose:     cfg.verbose,
		web:         web,
		uploadLocks: map[string]*sync.Mutex{},
	}
	// Leftovers from an earlier run can't be resumed: their uploads were
	// started by browser tabs that no longer exist.
	_ = root.RemoveAll(reservedDir)
	if err := root.MkdirAll(filepath.Join(reservedDir, "uploads"), 0o755); err != nil {
		return nil, fmt.Errorf("can't write to %s: %w", dir, err)
	}
	return s, nil
}

func (s *server) cleanup() { _ = s.root.RemoveAll(reservedDir) }

func (s *server) routes() http.Handler {
	app := http.NewServeMux()
	app.HandleFunc("GET /{$}", s.handleIndex)
	app.HandleFunc("GET /api/info", s.handleInfo)
	app.HandleFunc("GET /api/list", s.handleList)
	app.HandleFunc("GET /api/folders", s.handleFolders)
	app.HandleFunc("POST /api/mkdir", s.handleMkdir)
	app.HandleFunc("POST /api/rename", s.handleRename)
	app.HandleFunc("POST /api/move", s.handleMove)
	app.HandleFunc("POST /api/delete", s.handleDelete)
	app.HandleFunc("GET /api/zip", s.handleZip)
	app.HandleFunc("PUT /api/upload", s.handleUploadChunk)
	app.HandleFunc("GET /f/{path...}", s.handleDownload)
	app.HandleFunc("PUT /f/{path...}", s.handlePut)

	mux := http.NewServeMux()
	mux.Handle("GET /static/", http.StripPrefix("/static/", http.FileServerFS(s.web)))
	mux.HandleFunc("POST /login", s.handleLogin)
	mux.HandleFunc("POST /logout", s.handleLogout)
	mux.Handle("/", s.requireAuth(app))

	var h http.Handler = mux
	h = http.NewCrossOriginProtection().Handler(h) // rejects cross-site POST/PUT from browsers
	h = securityHeaders(h)
	if s.verbose {
		h = logRequests(h)
	}
	return h
}

// ---------- middleware ----------

func securityHeaders(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("Referrer-Policy", "no-referrer")
		h.Set("X-Frame-Options", "SAMEORIGIN")
		// no-store stops Cloudflare and browsers caching file lists or files.
		h.Set("Cache-Control", "no-store")
		h.Set("Content-Security-Policy", "default-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; frame-src 'self'; object-src 'self'; base-uri 'none'; form-action 'self'")
		next.ServeHTTP(w, r)
	})
}

type statusRecorder struct {
	http.ResponseWriter
	status int
}

func (r *statusRecorder) WriteHeader(code int) {
	r.status = code
	r.ResponseWriter.WriteHeader(code)
}

func (r *statusRecorder) Unwrap() http.ResponseWriter { return r.ResponseWriter }

func logRequests(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		rec := &statusRecorder{ResponseWriter: w, status: 200}
		next.ServeHTTP(rec, r)
		log.Printf("%d %s %s (%s)", rec.status, r.Method, r.URL.RequestURI(), time.Since(start).Round(time.Millisecond))
	})
}

func (s *server) requireAuth(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		// The login link: /?key=PASSWORD signs the browser in, then drops the
		// key from the address bar.
		if r.URL.Path == "/" && r.URL.Query().Has("key") {
			if s.auth.enabled() && s.auth.tryPassword(r.URL.Query().Get("key")) {
				s.auth.setCookie(w, r)
			}
			http.Redirect(w, r, "/", http.StatusSeeOther)
			return
		}
		if s.auth.signedIn(r) {
			next.ServeHTTP(w, r)
			return
		}
		switch {
		case r.URL.Path == "/":
			s.serveWebFile(w, "login.html")
		case strings.HasPrefix(r.URL.Path, "/api/"):
			writeError(w, http.StatusUnauthorized, "sign in first")
		case strings.Contains(r.Header.Get("Accept"), "text/html"):
			http.Redirect(w, r, "/", http.StatusSeeOther)
		default:
			// curl, wget and friends: ask for Basic auth.
			w.Header().Set("WWW-Authenticate", `Basic realm="slipstream", charset="UTF-8"`)
			http.Error(w, "password required: curl -u :PASSWORD ...", http.StatusUnauthorized)
		}
	})
}

// ---------- pages ----------

func (s *server) serveWebFile(w http.ResponseWriter, name string) {
	b, err := fs.ReadFile(s.web, name)
	if err != nil {
		http.Error(w, "missing "+name, http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Write(b)
}

func (s *server) handleIndex(w http.ResponseWriter, r *http.Request) {
	s.serveWebFile(w, "index.html")
}

func (s *server) handleLogin(w http.ResponseWriter, r *http.Request) {
	r.Body = http.MaxBytesReader(w, r.Body, 4096)
	if !s.auth.enabled() || s.auth.tryPassword(r.FormValue("password")) {
		s.auth.setCookie(w, r)
		writeJSON(w, map[string]bool{"ok": true})
		return
	}
	if s.auth.throttled() {
		writeError(w, http.StatusTooManyRequests, "too many wrong passwords, wait a minute")
		return
	}
	writeError(w, http.StatusUnauthorized, "wrong password")
}

func (s *server) handleLogout(w http.ResponseWriter, r *http.Request) {
	http.SetCookie(w, &http.Cookie{Name: cookieName, Value: "", Path: "/", MaxAge: -1})
	writeJSON(w, map[string]bool{"ok": true})
}

func (s *server) handleInfo(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, map[string]any{
		"version": version,
		"auth":    s.auth.enabled(),
		"maxSize": s.maxSize,
		"folder":  filepath.Base(s.dir),
	})
}

// ---------- paths ----------

var errReserved = errors.New("that name is reserved")

// cleanRel turns a path from the client into a clean, slash-separated path
// relative to the share root ("." for the root itself). Traversal outside the
// root is also blocked by os.Root; this keeps paths tidy and hides the
// reserved folder.
func cleanRel(p string) (string, error) {
	p = strings.ReplaceAll(p, "\\", "/")
	p = strings.TrimPrefix(path.Clean("/"+p), "/")
	if p == "" {
		return ".", nil
	}
	if first, _, _ := strings.Cut(p, "/"); strings.EqualFold(first, reservedDir) {
		return "", errReserved
	}
	return p, nil
}

func osPath(rel string) string { return filepath.FromSlash(rel) }

var windowsReserved = map[string]bool{
	"CON": true, "PRN": true, "AUX": true, "NUL": true,
	"COM1": true, "COM2": true, "COM3": true, "COM4": true, "COM5": true, "COM6": true, "COM7": true, "COM8": true, "COM9": true,
	"LPT1": true, "LPT2": true, "LPT3": true, "LPT4": true, "LPT5": true, "LPT6": true, "LPT7": true, "LPT8": true, "LPT9": true,
}

// sanitizeName makes one path component safe on every OS while keeping it
// readable: only characters Windows forbids are replaced.
func sanitizeName(name string) (string, error) {
	name = strings.Map(func(r rune) rune {
		if r < 32 || strings.ContainsRune(`<>:"/\|?*`, r) {
			return '_'
		}
		return r
	}, name)
	name = strings.TrimRight(strings.TrimSpace(name), ". ")
	if name == "" || name == "." || name == ".." {
		return "", errors.New("invalid name")
	}
	if strings.EqualFold(name, reservedDir) {
		return "", errReserved
	}
	stem, _, _ := strings.Cut(name, ".")
	if windowsReserved[strings.ToUpper(stem)] {
		name = "_" + name
	}
	if len(name) > 240 {
		ext := path.Ext(name)
		if len(ext) > 20 {
			ext = ""
		}
		name = name[:240-len(ext)] + ext
	}
	return name, nil
}

// sanitizePath sanitizes every component of a relative path from the client.
func sanitizePath(p string) (string, error) {
	p = strings.ReplaceAll(p, "\\", "/")
	var parts []string
	for _, part := range strings.Split(p, "/") {
		if part == "" || part == "." {
			continue
		}
		if part == ".." {
			return "", errors.New("invalid path")
		}
		clean, err := sanitizeName(part)
		if err != nil {
			return "", err
		}
		parts = append(parts, clean)
	}
	if len(parts) == 0 {
		return ".", nil
	}
	return strings.Join(parts, "/"), nil
}

func (s *server) exists(rel string) bool {
	_, err := s.root.Lstat(osPath(rel))
	return err == nil
}

func (s *server) sameFile(a, b string) bool {
	ia, err1 := s.root.Lstat(osPath(a))
	ib, err2 := s.root.Lstat(osPath(b))
	return err1 == nil && err2 == nil && os.SameFile(ia, ib)
}

// uniqueName returns rel, or "name (2).ext" style variants if rel is taken.
func (s *server) uniqueName(rel string) string {
	if !s.exists(rel) {
		return rel
	}
	dir, base := path.Split(rel)
	ext := path.Ext(base)
	stem := strings.TrimSuffix(base, ext)
	for i := 2; i < 10000; i++ {
		candidate := fmt.Sprintf("%s%s (%d)%s", dir, stem, i, ext)
		if !s.exists(candidate) {
			return candidate
		}
	}
	return fmt.Sprintf("%s%s-%d%s", dir, stem, time.Now().UnixNano(), ext)
}

// ---------- listing ----------

type entry struct {
	Name  string `json:"name"`
	Dir   bool   `json:"dir"`
	Size  int64  `json:"size"`
	Mtime int64  `json:"mtime"`
}

func (s *server) handleList(w http.ResponseWriter, r *http.Request) {
	rel, err := cleanRel(r.URL.Query().Get("path"))
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	f, err := s.root.Open(osPath(rel))
	if err != nil {
		writeError(w, http.StatusNotFound, "folder not found")
		return
	}
	defer f.Close()
	dirents, err := f.ReadDir(-1)
	if err != nil {
		writeError(w, http.StatusBadRequest, "not a folder")
		return
	}
	entries := make([]entry, 0, len(dirents))
	for _, de := range dirents {
		if rel == "." && strings.EqualFold(de.Name(), reservedDir) {
			continue
		}
		// Stat through the root so symlinks report their target, and links
		// pointing outside the share are left out.
		info, err := s.root.Stat(osPath(path.Join(rel, de.Name())))
		if err != nil {
			continue
		}
		e := entry{Name: de.Name(), Dir: info.IsDir(), Mtime: info.ModTime().UnixMilli()}
		if !e.Dir {
			e.Size = info.Size()
		}
		entries = append(entries, e)
	}
	out := rel
	if out == "." {
		out = ""
	}
	writeJSON(w, map[string]any{"path": out, "entries": entries})
}

// handleFolders lists every folder, for the "Move to" picker.
func (s *server) handleFolders(w http.ResponseWriter, r *http.Request) {
	folders := []string{""}
	const limit = 5000
	fs.WalkDir(s.root.FS(), ".", func(p string, d fs.DirEntry, err error) error {
		if err != nil {
			return nil
		}
		if p == "." || !d.IsDir() {
			return nil
		}
		if strings.EqualFold(p, reservedDir) {
			return fs.SkipDir
		}
		folders = append(folders, p)
		if len(folders) >= limit {
			return fs.SkipAll
		}
		return nil
	})
	sort.Slice(folders, func(i, j int) bool {
		a, b := strings.ToLower(folders[i]), strings.ToLower(folders[j])
		if a != b {
			return a < b
		}
		return folders[i] < folders[j]
	})
	writeJSON(w, map[string]any{"folders": folders})
}

// ---------- changes ----------

func readJSON(w http.ResponseWriter, r *http.Request, v any) bool {
	r.Body = http.MaxBytesReader(w, r.Body, 1<<20)
	if err := json.NewDecoder(r.Body).Decode(v); err != nil {
		writeError(w, http.StatusBadRequest, "invalid request")
		return false
	}
	return true
}

func (s *server) handleMkdir(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Path string `json:"path"`
	}
	if !readJSON(w, r, &req) {
		return
	}
	rel, err := sanitizePath(req.Path)
	if err != nil || rel == "." {
		writeError(w, http.StatusBadRequest, "invalid folder name")
		return
	}
	if err := s.root.MkdirAll(osPath(rel), 0o755); err != nil {
		writeError(w, http.StatusBadRequest, "can't create folder: "+friendly(err))
		return
	}
	s.event("folder", rel)
	writeJSON(w, map[string]string{"path": rel})
}

func (s *server) handleRename(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Path string `json:"path"`
		Name string `json:"name"`
	}
	if !readJSON(w, r, &req) {
		return
	}
	from, err := cleanRel(req.Path)
	if err != nil || from == "." {
		writeError(w, http.StatusBadRequest, "invalid path")
		return
	}
	name, err := sanitizeName(req.Name)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	to := path.Join(path.Dir(from), name)
	if to == from {
		writeJSON(w, map[string]string{"path": to})
		return
	}
	// A case-only rename ("a.txt" -> "A.txt") finds the item itself on a
	// case-insensitive disk; anything else already there is a conflict.
	if s.exists(to) && !s.sameFile(from, to) {
		writeError(w, http.StatusConflict, name+" already exists")
		return
	}
	if err := s.root.Rename(osPath(from), osPath(to)); err != nil {
		writeError(w, http.StatusBadRequest, "can't rename: "+friendly(err))
		return
	}
	s.event("rename", from+" -> "+to)
	writeJSON(w, map[string]string{"path": to})
}

func (s *server) handleMove(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Items []string `json:"items"`
		Dest  string   `json:"dest"`
	}
	if !readJSON(w, r, &req) {
		return
	}
	dest, err := cleanRel(req.Dest)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	if info, err := s.root.Stat(osPath(dest)); err != nil || !info.IsDir() {
		writeError(w, http.StatusBadRequest, "destination folder not found")
		return
	}
	moved, failed := 0, []string{}
	for _, item := range req.Items {
		from, err := cleanRel(item)
		if err != nil || from == "." {
			failed = append(failed, item+": invalid path")
			continue
		}
		if path.Dir(from) == dest {
			continue // already there
		}
		if dest == from || strings.HasPrefix(dest+"/", from+"/") {
			failed = append(failed, path.Base(from)+": can't move a folder into itself")
			continue
		}
		to := s.uniqueName(path.Join(dest, path.Base(from)))
		if err := s.root.Rename(osPath(from), osPath(to)); err != nil {
			failed = append(failed, path.Base(from)+": "+friendly(err))
			continue
		}
		s.event("move", from+" -> "+to)
		moved++
	}
	writeJSON(w, map[string]any{"moved": moved, "errors": failed})
}

func (s *server) handleDelete(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Items []string `json:"items"`
	}
	if !readJSON(w, r, &req) {
		return
	}
	deleted, failed := 0, []string{}
	for _, item := range req.Items {
		rel, err := cleanRel(item)
		if err != nil || rel == "." {
			failed = append(failed, item+": invalid path")
			continue
		}
		if err := s.root.RemoveAll(osPath(rel)); err != nil {
			failed = append(failed, path.Base(rel)+": "+friendly(err))
			continue
		}
		s.event("delete", rel)
		deleted++
	}
	writeJSON(w, map[string]any{"deleted": deleted, "errors": failed})
}

// ---------- downloads ----------

func contentDisposition(kind, name string) string {
	return mime.FormatMediaType(kind, map[string]string{"filename": name})
}

// GET /f/path downloads a file (with resume support) or a folder as a zip.
// ?inline=1 shows it in the browser instead, for previews.
func (s *server) handleDownload(w http.ResponseWriter, r *http.Request) {
	rel, err := cleanRel(r.PathValue("path"))
	if err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	info, err := s.root.Stat(osPath(rel))
	if err != nil {
		http.Error(w, "not found", http.StatusNotFound)
		return
	}
	if info.IsDir() {
		name := path.Base(rel)
		if rel == "." {
			name = filepath.Base(s.dir)
		}
		s.event("download", rel+"/ (zip)")
		s.writeZip(w, []string{rel}, name+".zip")
		return
	}
	f, err := s.root.Open(osPath(rel))
	if err != nil {
		http.Error(w, "can't open file", http.StatusForbidden)
		return
	}
	defer f.Close()

	name := path.Base(rel)
	if r.URL.Query().Has("inline") {
		ctype := mime.TypeByExtension(strings.ToLower(path.Ext(name)))
		media, _, _ := strings.Cut(ctype, ";")
		switch {
		case media == "application/pdf":
			// Browsers' PDF viewers don't run inside a sandboxed CSP.
		case strings.HasPrefix(media, "image/"), strings.HasPrefix(media, "video/"), strings.HasPrefix(media, "audio/"):
			w.Header().Set("Content-Security-Policy", "sandbox; default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'")
		default:
			// Everything else, HTML included, is shown as plain text so an
			// uploaded page can never run script on this origin.
			ctype = "text/plain; charset=utf-8"
			w.Header().Set("Content-Security-Policy", "sandbox; default-src 'none'")
		}
		w.Header().Set("Content-Type", ctype)
		w.Header().Set("Content-Disposition", contentDisposition("inline", name))
	} else {
		w.Header().Set("Content-Type", "application/octet-stream")
		w.Header().Set("Content-Disposition", contentDisposition("attachment", name))
		if r.Method == http.MethodGet && r.Header.Get("Range") == "" {
			s.event("download", fmt.Sprintf("%s (%s)", rel, humanSize(info.Size())))
		}
	}
	http.ServeContent(w, r, name, info.ModTime(), f)
}

// GET /api/zip?p=a&p=b/c downloads several items as one zip.
func (s *server) handleZip(w http.ResponseWriter, r *http.Request) {
	var rels []string
	for _, p := range r.URL.Query()["p"] {
		rel, err := cleanRel(p)
		if err != nil {
			continue
		}
		rels = append(rels, rel)
	}
	if len(rels) == 0 {
		writeError(w, http.StatusBadRequest, "nothing selected")
		return
	}
	name := "slipstream-" + time.Now().Format("2006-01-02-150405") + ".zip"
	if len(rels) == 1 && rels[0] != "." {
		name = path.Base(rels[0]) + ".zip"
	}
	s.event("download", fmt.Sprintf("%d item(s) as %s", len(rels), name))
	s.writeZip(w, rels, name)
}

// Already-compressed formats are stored as-is: deflating them again wastes
// CPU for no gain.
var storedExts = map[string]bool{
	".zip": true, ".gz": true, ".tgz": true, ".bz2": true, ".xz": true, ".7z": true, ".rar": true, ".zst": true,
	".jpg": true, ".jpeg": true, ".png": true, ".gif": true, ".webp": true, ".heic": true, ".avif": true,
	".mp4": true, ".mkv": true, ".mov": true, ".webm": true, ".mp3": true, ".m4a": true, ".ogg": true, ".flac": true,
	".pdf": true, ".docx": true, ".xlsx": true, ".pptx": true, ".apk": true, ".jar": true,
}

func (s *server) writeZip(w http.ResponseWriter, rels []string, name string) {
	w.Header().Set("Content-Type", "application/zip")
	w.Header().Set("Content-Disposition", contentDisposition("attachment", name))
	zw := zip.NewWriter(w)
	defer zw.Close()
	fsys := s.root.FS()
	for _, rel := range rels {
		parent := path.Dir(rel)
		fs.WalkDir(fsys, rel, func(p string, d fs.DirEntry, err error) error {
			if err != nil {
				return nil // skip anything unreadable
			}
			if strings.EqualFold(p, reservedDir) {
				return fs.SkipDir
			}
			if p == "." {
				return nil
			}
			name := p
			if parent != "." {
				name = strings.TrimPrefix(p, parent+"/")
			}
			info, err := d.Info()
			if err != nil {
				return nil
			}
			hdr, err := zip.FileInfoHeader(info)
			if err != nil {
				return nil
			}
			hdr.Name = name
			if d.IsDir() {
				hdr.Name += "/"
				_, err := zw.CreateHeader(hdr)
				return err
			}
			if !info.Mode().IsRegular() {
				return nil
			}
			hdr.Method = zip.Deflate
			if storedExts[strings.ToLower(path.Ext(name))] {
				hdr.Method = zip.Store
			}
			out, err := zw.CreateHeader(hdr)
			if err != nil {
				return err // client went away
			}
			f, err := fsys.Open(p)
			if err != nil {
				return nil
			}
			defer f.Close()
			_, err = io.Copy(out, f)
			return err
		})
	}
}

// ---------- helpers ----------

func writeJSON(w http.ResponseWriter, v any) {
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(v)
}

func writeError(w http.ResponseWriter, status int, msg string) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(map[string]string{"error": msg})
}

// friendly strips the "openat path:" noise from filesystem errors.
func friendly(err error) string {
	var pe *fs.PathError
	if errors.As(err, &pe) {
		err = pe.Err
	}
	var le *os.LinkError
	if errors.As(err, &le) {
		err = le.Err
	}
	switch {
	case errors.Is(err, fs.ErrNotExist):
		return "not found"
	case errors.Is(err, fs.ErrPermission):
		return "permission denied"
	case errors.Is(err, fs.ErrExist):
		return "already exists"
	}
	return err.Error()
}

func humanSize(n int64) string {
	const unit = 1024
	if n < unit {
		return strconv.FormatInt(n, 10) + " B"
	}
	div, exp := int64(unit), 0
	for m := n / unit; m >= unit; m /= unit {
		div *= unit
		exp++
	}
	return fmt.Sprintf("%.1f %cB", float64(n)/float64(div), "KMGTPE"[exp])
}

// event prints a one-line activity log so whoever runs slipstream can see
// what is happening without --verbose.
func (s *server) event(kind, detail string) {
	fmt.Printf("  %s  %-9s %s\n", time.Now().Format("15:04:05"), kind, detail)
}
