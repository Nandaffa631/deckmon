package api

import (
	"encoding/json"
	"fmt"
	"io/fs"
	"log"
	"net/http"
	"os"
	"os/exec"
	"strings"
	"time"

	"deckmon/internal/config"
	"deckmon/internal/stats"
	"deckmon/web"
)

type API struct {
	cfg   config.Config
	col   *stats.Collector
	files http.Handler
}

func New(cfg config.Config, col *stats.Collector) *API {
	sub, err := fs.Sub(web.Dist, "dist")
	if err != nil {
		log.Printf("embed dist: %v", err)
	}
	return &API{
		cfg:   cfg,
		col:   col,
		files: http.FileServer(http.FS(sub)),
	}
}

func (a *API) Handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/health", a.handleHealth)
	mux.HandleFunc("GET /api/stats", a.handleStats)
	mux.HandleFunc("GET /api/stream", a.handleStream)
	mux.HandleFunc("GET /api/config", a.handleConfig)
	mux.HandleFunc("POST /api/action/{id}", a.handleAction)
	mux.HandleFunc("POST /api/media/{action}", a.handleMedia)
	mux.HandleFunc("GET /", a.handleStatic)
	return mux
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

func (a *API) handleStats(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, a.col.Latest())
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

	send := func() bool {
		data, err := json.Marshal(a.col.Latest())
		if err != nil {
			return true
		}
		if _, err := fmt.Fprintf(w, "data: %s\n\n", data); err != nil {
			return false
		}
		flusher.Flush()
		return true
	}

	if !send() {
		return
	}

	ticker := time.NewTicker(time.Second)
	defer ticker.Stop()
	for {
		select {
		case <-r.Context().Done():
			return
		case <-ticker.C:
			if !send() {
				return
			}
		}
	}
}

func (a *API) handleConfig(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{
		"hostname": a.cfg.Hostname,
		"theme":    a.cfg.Theme,
		"buttons":  a.cfg.PublicButtons(),
	})
}

func (a *API) handleAction(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	btn, ok := config.GetButton(id)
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
	if err := cmd.Start(); err != nil {
		log.Printf("action %s: %v", id, err)
		writeJSON(w, http.StatusInternalServerError, map[string]any{"ok": false, "error": err.Error()})
		return
	}
	_ = cmd.Process.Release()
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
	if err := cmd.Start(); err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]any{"ok": false, "error": err.Error()})
		return
	}
	_ = cmd.Process.Release()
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
