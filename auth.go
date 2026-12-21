package main

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"net/http"
	"sync"
	"time"
)

const cookieName = "slipstream"

// auth checks a single shared password. A browser signs in once and gets a
// cookie; scripts (curl, wget) can send the password with HTTP Basic auth
// and any user name.
type auth struct {
	password string // empty means auth is off
	cookie   string // value of a valid session cookie for this run

	mu       sync.Mutex
	failures []time.Time
}

func newAuth(password string) *auth {
	a := &auth{password: password}
	if password != "" {
		secret := make([]byte, 32)
		rand.Read(secret)
		mac := hmac.New(sha256.New, secret)
		mac.Write([]byte(password))
		a.cookie = hex.EncodeToString(mac.Sum(nil))
	}
	return a
}

func (a *auth) enabled() bool { return a.password != "" }

func (a *auth) passwordOK(p string) bool {
	return subtle.ConstantTimeCompare([]byte(p), []byte(a.password)) == 1
}

// signedIn reports whether the request carries a valid cookie or Basic auth.
func (a *auth) signedIn(r *http.Request) bool {
	if !a.enabled() {
		return true
	}
	if c, err := r.Cookie(cookieName); err == nil &&
		subtle.ConstantTimeCompare([]byte(c.Value), []byte(a.cookie)) == 1 {
		return true
	}
	if _, p, ok := r.BasicAuth(); ok {
		if a.throttled() {
			return false
		}
		if a.passwordOK(p) {
			return true
		}
		a.fail()
	}
	return false
}

// tryPassword checks a password typed on the login page or passed as ?key=.
func (a *auth) tryPassword(p string) bool {
	if a.throttled() {
		return false
	}
	if a.passwordOK(p) {
		return true
	}
	a.fail()
	return false
}

func (a *auth) setCookie(w http.ResponseWriter, r *http.Request) {
	http.SetCookie(w, &http.Cookie{
		Name:     cookieName,
		Value:    a.cookie,
		Path:     "/",
		MaxAge:   30 * 24 * 3600,
		HttpOnly: true,
		Secure:   isHTTPS(r),
		SameSite: http.SameSiteLaxMode,
	})
}

// Brute-force guard: after 20 wrong passwords in a minute, all attempts are
// refused until the minute has passed. Random passwords make guessing
// hopeless anyway; this mainly protects user-chosen ones.
const maxFailuresPerMinute = 20

func (a *auth) fail() {
	// Count the failure before the delay, so many guesses sent at once are
	// all counted straight away.
	a.mu.Lock()
	a.failures = append(a.failures, time.Now())
	a.mu.Unlock()
	time.Sleep(300 * time.Millisecond)
}

func (a *auth) throttled() bool {
	a.mu.Lock()
	defer a.mu.Unlock()
	cutoff := time.Now().Add(-time.Minute)
	kept := a.failures[:0]
	for _, t := range a.failures {
		if t.After(cutoff) {
			kept = append(kept, t)
		}
	}
	a.failures = kept
	return len(a.failures) >= maxFailuresPerMinute
}

func isHTTPS(r *http.Request) bool {
	return r.TLS != nil || r.Header.Get("X-Forwarded-Proto") == "https"
}

// generatePassword returns something like "k7qm-29xd-p3tf": about 59 bits of
// randomness, without look-alike characters, easy to read out loud.
func generatePassword() string {
	const alphabet = "abcdefghjkmnpqrstuvwxyz23456789"
	b := make([]byte, 12)
	rand.Read(b)
	out := make([]byte, 0, 14)
	for i, v := range b {
		if i > 0 && i%4 == 0 {
			out = append(out, '-')
		}
		out = append(out, alphabet[int(v)%len(alphabet)])
	}
	return string(out)
}
