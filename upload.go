package main

import (
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path"
	"regexp"
	"strconv"
	"strings"
	"sync"
)

// Browsers upload in chunks (8 MB by default). That keeps every request well
// under Cloudflare's 100 MB request limit, and a dropped connection only
// costs the current chunk: the client asks where to resume and carries on.
const maxChunk = 64 << 20

var uploadIDPattern = regexp.MustCompile(`^[A-Za-z0-9_-]{8,64}$`)

func (s *server) lockUpload(id string) func() {
	s.uploadMu.Lock()
	m, ok := s.uploadLocks[id]
	if !ok {
		m = &sync.Mutex{}
		s.uploadLocks[id] = m
	}
	s.uploadMu.Unlock()
	m.Lock()
	return m.Unlock
}

func (s *server) forgetUpload(id string) {
	s.uploadMu.Lock()
	delete(s.uploadLocks, id)
	s.uploadMu.Unlock()
}

// PUT /api/upload?id=ID&path=dir/name.ext&offset=N&total=T
//
// The body is the chunk that starts at offset. If offset doesn't match what
// the server already has, it answers 409 with the right offset. When the
// last byte arrives the file is moved into place (renamed if the name is
// taken) and the final path is returned.
func (s *server) handleUploadChunk(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	id := q.Get("id")
	if !uploadIDPattern.MatchString(id) {
		writeError(w, http.StatusBadRequest, "invalid upload id")
		return
	}
	rel, err := sanitizePath(q.Get("path"))
	if err != nil || rel == "." {
		writeError(w, http.StatusBadRequest, "invalid file name")
		return
	}
	offset, err1 := strconv.ParseInt(q.Get("offset"), 10, 64)
	total, err2 := strconv.ParseInt(q.Get("total"), 10, 64)
	if err1 != nil || err2 != nil || offset < 0 || total < 0 || offset > total {
		writeError(w, http.StatusBadRequest, "invalid offset or size")
		return
	}
	if s.maxSize > 0 && total > s.maxSize {
		writeError(w, http.StatusRequestEntityTooLarge, "file is larger than the "+humanSize(s.maxSize)+" limit")
		return
	}

	unlock := s.lockUpload(id)
	defer unlock()

	tmp := path.Join(reservedDir, "uploads", id)
	f, err := s.root.OpenFile(osPath(tmp), os.O_CREATE|os.O_WRONLY, 0o644)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "can't write: "+friendly(err))
		return
	}
	st, err := f.Stat()
	if err != nil {
		f.Close()
		writeError(w, http.StatusInternalServerError, friendly(err))
		return
	}
	if st.Size() != offset {
		f.Close()
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusConflict)
		fmt.Fprintf(w, `{"offset":%d}`, st.Size())
		return
	}
	if _, err := f.Seek(offset, io.SeekStart); err != nil {
		f.Close()
		writeError(w, http.StatusInternalServerError, friendly(err))
		return
	}
	n, copyErr := io.Copy(f, io.LimitReader(http.MaxBytesReader(w, r.Body, maxChunk), total-offset+1))
	closeErr := f.Close()
	if copyErr != nil || closeErr != nil {
		// Whatever arrived is kept; the client resumes from the new offset.
		writeError(w, http.StatusBadRequest, "upload interrupted, retrying")
		return
	}
	got := offset + n
	if got > total {
		s.root.Remove(osPath(tmp))
		s.forgetUpload(id)
		writeError(w, http.StatusBadRequest, "received more data than expected")
		return
	}
	if got < total {
		writeJSON(w, map[string]any{"offset": got})
		return
	}

	final, err := s.place(tmp, rel)
	s.forgetUpload(id)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	s.event("upload", fmt.Sprintf("%s (%s)", final, humanSize(total)))
	writeJSON(w, map[string]any{"done": true, "path": final})
}

// place moves a finished temp file to rel, creating folders as needed and
// picking a new name if rel is already taken.
func (s *server) place(tmp, rel string) (string, error) {
	if dir := path.Dir(rel); dir != "." {
		if err := s.root.MkdirAll(osPath(dir), 0o755); err != nil {
			return "", errors.New("can't create folder: " + friendly(err))
		}
	}
	// Retry in case another upload takes the same name at the same moment.
	for range 5 {
		final := s.uniqueName(rel)
		err := s.root.Rename(osPath(tmp), osPath(final))
		if err == nil {
			return final, nil
		}
		if !s.exists(final) {
			return "", errors.New("can't save file: " + friendly(err))
		}
	}
	return "", errors.New("can't save file: name keeps changing")
}

// PUT /f/dir/name.ext uploads a whole file in one request, for scripts:
//
//	curl -u :PASSWORD -T report.pdf https://host/f/
//	curl -u :PASSWORD -T report.pdf https://host/f/some/folder/
//
// (curl adds the file name when the URL ends in a slash.)
func (s *server) handlePut(w http.ResponseWriter, r *http.Request) {
	raw := r.PathValue("path")
	if raw == "" || strings.HasSuffix(raw, "/") {
		http.Error(w, "add a file name to the URL, or end it with / and use curl -T", http.StatusBadRequest)
		return
	}
	rel, err := sanitizePath(raw)
	if err != nil || rel == "." {
		http.Error(w, "invalid file name", http.StatusBadRequest)
		return
	}
	if s.maxSize > 0 && r.ContentLength > s.maxSize {
		http.Error(w, "file is larger than the "+humanSize(s.maxSize)+" limit", http.StatusRequestEntityTooLarge)
		return
	}
	body := io.Reader(r.Body)
	if s.maxSize > 0 {
		body = http.MaxBytesReader(w, r.Body, s.maxSize)
	}

	tmp := path.Join(reservedDir, "uploads", "put-"+randomID())
	f, err := s.root.OpenFile(osPath(tmp), os.O_CREATE|os.O_WRONLY|os.O_EXCL, 0o644)
	if err != nil {
		http.Error(w, "can't write: "+friendly(err), http.StatusInternalServerError)
		return
	}
	n, copyErr := io.Copy(f, body)
	closeErr := f.Close()
	if copyErr != nil || closeErr != nil {
		s.root.Remove(osPath(tmp))
		http.Error(w, "upload failed", http.StatusBadRequest)
		return
	}
	final, err := s.place(tmp, rel)
	if err != nil {
		s.root.Remove(osPath(tmp))
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	s.event("upload", fmt.Sprintf("%s (%s)", final, humanSize(n)))
	w.WriteHeader(http.StatusCreated)
	fmt.Fprintf(w, "saved %s (%s)\n", final, humanSize(n))
}

func randomID() string {
	p := generatePassword() // 12 random characters is plenty for a temp name
	return strings.ReplaceAll(p, "-", "")
}
