package api

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"log"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"

	"deckmon/internal/config"
	"deckmon/internal/stats"
	"deckmon/internal/wallpaper"
	"deckmon/web"
)

// How long a macro is watched before it is assumed to be running fine.
const actionWait = 700 * time.Millisecond

// Source is what the API needs from the collector.
type Source interface {
	Snapshot() stats.Snapshot
	Latest() stats.Snapshot
	Subscribe() (<-chan struct{}, func())
}

type API struct {
	cfg   config.Config
	col   Source
	wall  *wallpaper.Provider
	files http.Handler
}

func New(cfg config.Config, col Source) *API {
	sub, err := fs.Sub(web.Dist, "dist")
	if err != nil {
		log.Printf("embed dist: %v", err)
	}
	return &API{
		cfg:   cfg,
		col:   col,
		wall:  wallpaper.New(cfg.Backdrop),
		files: http.FileServer(http.FS(sub)),
	}
}

func (a *API) Handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/health", a.handleHealth)
	mux.HandleFunc("GET /api/stats", a.handleStats)
	mux.HandleFunc("GET /api/stream", a.handleStream)
	mux.HandleFunc("GET /api/config", a.handleConfig)
	mux.HandleFunc("GET /api/wallpaper", a.handleWallpaper)
	mux.HandleFunc("POST /api/action/{id}", a.guard(a.handleAction))
	mux.HandleFunc("POST /api/media/{action}", a.guard(a.handleMedia))
	mux.HandleFunc("GET /", a.handleStatic)
	return mux
}

// guard rejects requests another web page could forge. The custom header forces
// a CORS preflight (which we never grant), and the Origin and Host checks cover
// browsers that skip it and DNS rebinding.
func (a *API) guard(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("X-DeckMon") != "1" || !sameOrigin(r) || !a.knownHost(r.Host) {
			writeJSON(w, http.StatusForbidden, map[string]any{"ok": false, "error": "forbidden"})
			return
		}
		next(w, r)
	}
}

func sameOrigin(r *http.Request) bool {
	origin := r.Header.Get("Origin")
	if origin == "" {
		return true
	}
	u, err := url.Parse(origin)
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") {
		return false
	}
	return strings.EqualFold(u.Host, r.Host)
}

func loopback(host string) bool {
	if strings.EqualFold(host, "localhost") {
		return true
	}
	ip := net.ParseIP(host)
	return ip != nil && ip.IsLoopback()
}

// knownHost limits a loopback-only server to loopback names. A server that was
// deliberately opened to the network accepts any name.
func (a *API) knownHost(hostport string) bool {
	listen, _, err := net.SplitHostPort(a.cfg.Listen)
	if err != nil || !loopback(listen) {
		return true
	}
	host, _, err := net.SplitHostPort(hostport)
	if err != nil {
		host = strings.Trim(hostport, "[]")
	}
	return loopback(host)
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

func (a *API) handleHealth(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{
		"ok": true,
		"ts": time.Now().Unix(),
	})
}

func (a *API) withWallpaper(s stats.Snapshot) stats.Snapshot {
	s.Wallpaper = a.wall.Revision()
	return s
}

func (a *API) handleStats(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, a.withWallpaper(a.col.Snapshot()))
}

func (a *API) handleStream(w http.ResponseWriter, r *http.Request) {
	flusher, ok := w.(http.Flusher)
	if !ok {
		http.Error(w, "streaming unsupported", http.StatusInternalServerError)
		return
	}

	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-cache, no-transform")
	w.Header().Set("Connection", "keep-alive")
	w.Header().Set("X-Accel-Buffering", "no")
	w.WriteHeader(http.StatusOK)
	flusher.Flush()

	fresh, release := a.col.Subscribe()
	defer release()

	// Nothing left over from before an idle spell: the collector wakes on
	// Subscribe and publishes a current sample within a moment.
	oldest := time.Now().Unix() - 3
	send := func() bool {
		snap := a.col.Latest()
		if snap.TS == 0 || snap.TS < oldest {
			return true // nothing current sampled yet
		}
		data, err := json.Marshal(a.withWallpaper(snap))
		if err != nil {
			return true
		}
		if _, err := fmt.Fprintf(w, "data: %s\n\n", data); err != nil {
			return false
		}
		flusher.Flush()
		return true
	}

	// Repeats the last sample if the collector is slow, so the client does not
	// mistake a busy PC for a lost link.
	const heartbeat = 3 * time.Second
	beat := time.NewTimer(heartbeat)
	defer beat.Stop()
	if !send() {
		return
	}
	for {
		select {
		case <-r.Context().Done():
			return
		case <-fresh:
		case <-beat.C:
		}
		if !send() {
			return
		}
		beat.Reset(heartbeat)
	}
}

func (a *API) handleConfig(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{
		"hostname": a.cfg.Hostname,
		"theme":    a.cfg.Theme,
		"dock":     a.cfg.Dock,
		"buttons":  a.cfg.PublicButtons(),
	})
}

func (a *API) handleWallpaper(w http.ResponseWriter, r *http.Request) {
	data, rev, err := a.wall.JPEG()
	if err != nil {
		http.NotFound(w, r)
		return
	}
	h := w.Header()
	h.Set("Content-Type", "image/jpeg")
	h.Set("Cache-Control", "no-cache")
	h.Set("ETag", `"`+rev+`"`)
	h.Set("X-Content-Type-Options", "nosniff")
	h.Set("Cross-Origin-Resource-Policy", "same-origin")
	http.ServeContent(w, r, "", time.Time{}, bytes.NewReader(data))
}

// run starts a command and watches it briefly: programs that open a window stay
// alive, broken ones exit at once. Waiting also reaps the child.
func run(cmd *exec.Cmd) error {
	if err := cmd.Start(); err != nil {
		return err
	}
	done := make(chan error, 1)
	go func() { done <- cmd.Wait() }()
	select {
	case err := <-done:
		return err
	case <-time.After(actionWait):
		return nil
	}
}

// explorer.exe exits with 1 even when it did what it was asked.
func harmlessExit(name string, err error) bool {
	var exit *exec.ExitError
	return strings.EqualFold(filepath.Base(name), "explorer.exe") &&
		errors.As(err, &exit) && exit.ExitCode() == 1
}

func (a *API) handleAction(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	btn, ok := a.cfg.Button(id)
	if !ok {
		writeJSON(w, http.StatusNotFound, map[string]any{"ok": false, "error": "unknown action"})
		return
	}
	if strings.TrimSpace(btn.Cmd) == "" {
		writeJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "error": "empty command"})
		return
	}

	cmd := exec.Command(btn.Cmd, btn.Args...)
	cmd.Env = os.Environ()
	if err := run(cmd); err != nil && !harmlessExit(btn.Cmd, err) {
		log.Printf("action %s: %v", id, err)
		writeJSON(w, http.StatusInternalServerError, map[string]any{"ok": false, "error": err.Error()})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "action": id})
}

func (a *API) handleMedia(w http.ResponseWriter, r *http.Request) {
	action := r.PathValue("action")
	switch action {
	case "play-pause", "play", "pause", "next", "previous", "stop":
	default:
		writeJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "error": "unknown media action"})
		return
	}

	bin := stats.PlayerctlPath()
	if bin == "" {
		writeJSON(w, http.StatusServiceUnavailable, map[string]any{"ok": false, "error": "playerctl not found"})
		return
	}
	cmd := exec.Command(bin, action)
	cmd.Env = os.Environ()
	if err := run(cmd); err != nil {
		log.Printf("media %s: %v", action, err)
		writeJSON(w, http.StatusInternalServerError, map[string]any{"ok": false, "error": err.Error()})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "action": action})
}

func (a *API) handleStatic(w http.ResponseWriter, r *http.Request) {
	if strings.HasPrefix(r.URL.Path, "/assets/") {
		w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
	} else {
		w.Header().Set("Cache-Control", "no-store")
	}
	w.Header().Set("X-Content-Type-Options", "nosniff")
	a.files.ServeHTTP(w, r)
}
