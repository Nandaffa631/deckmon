package api

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"runtime"
	"testing"
	"time"

	"deckmon/internal/config"
	"deckmon/internal/stats"
)

type fakeSource struct{}

func (fakeSource) Snapshot() stats.Snapshot { return stats.Snapshot{TS: 1} }
func (fakeSource) Latest() stats.Snapshot   { return stats.Snapshot{TS: 1} }
func (fakeSource) Subscribe() (<-chan struct{}, func()) {
	return make(chan struct{}), func() {}
}

func newAPI(t *testing.T) http.Handler {
	t.Helper()
	if runtime.GOOS == "windows" {
		t.Skip("uses POSIX commands")
	}
	cfg := config.Config{
		Listen:   "127.0.0.1:8080",
		Backdrop: "none",
		Buttons: []config.Button{
			{ID: "ok", Cmd: "true"},
			{ID: "fails", Cmd: "false"},
			{ID: "missing", Cmd: "deckmon-no-such-binary"},
			{ID: "slow", Cmd: "sleep", Args: []string{"3"}},
		},
	}
	return New(cfg, fakeSource{}).Handler()
}

func post(h http.Handler, path, host, header, origin string) *httptest.ResponseRecorder {
	r := httptest.NewRequest(http.MethodPost, path, nil)
	r.Host = host
	if header != "" {
		r.Header.Set("X-DeckMon", header)
	}
	if origin != "" {
		r.Header.Set("Origin", origin)
	}
	w := httptest.NewRecorder()
	h.ServeHTTP(w, r)
	return w
}

func TestHeaderAndOrigin(t *testing.T) {
	h := newAPI(t)
	const local = "localhost:8080"
	cases := []struct {
		name, host, header, origin string
		want                       int
	}{
		{"same origin", local, "1", "http://localhost:8080", 200},
		{"no origin", local, "1", "", 200},
		{"ip", "127.0.0.1:8080", "1", "http://127.0.0.1:8080", 200},
		{"no header", local, "", "", 403},
		{"wrong header", local, "yes", "", 403},
		{"other site", local, "1", "http://evil.example", 403},
		{"other port", local, "1", "http://localhost:3000", 403},
		{"opaque origin", local, "1", "null", 403},
		{"rebound host", "evil.example:8080", "1", "http://evil.example:8080", 403},
	}
	for _, c := range cases {
		for _, path := range []string{"/api/action/ok", "/api/media/bogus"} {
			got := post(h, path, c.host, c.header, c.origin).Code
			want := c.want
			if want == 200 && path == "/api/media/bogus" {
				want = 400 // passed the guard, rejected by the handler
			}
			if got != want {
				t.Errorf("%s %s: status %d, want %d", c.name, path, got, want)
			}
		}
	}
}

func TestMacroFailureIsReported(t *testing.T) {
	h := newAPI(t)
	for id, want := range map[string]int{"ok": 200, "fails": 500, "missing": 500, "nope": 404} {
		w := post(h, "/api/action/"+id, "localhost:8080", "1", "")
		if w.Code != want {
			t.Errorf("%s: status %d, want %d", id, w.Code, want)
		}
		var body struct {
			OK bool `json:"ok"`
		}
		if err := json.Unmarshal(w.Body.Bytes(), &body); err != nil || body.OK != (want == 200) {
			t.Errorf("%s: body %s", id, w.Body)
		}
	}
}

func TestLongRunningMacroCountsAsStarted(t *testing.T) {
	h := newAPI(t)
	start := time.Now()
	w := post(h, "/api/action/slow", "localhost:8080", "1", "")
	took := time.Since(start)
	if w.Code != 200 {
		t.Errorf("status %d", w.Code)
	}
	if took < actionWait || took > actionWait+500*time.Millisecond {
		t.Errorf("answered after %v, want about %v", took, actionWait)
	}
}

func TestWallpaperMissingIs404(t *testing.T) {
	h := newAPI(t)
	w := httptest.NewRecorder()
	h.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/api/wallpaper?path=/etc/passwd", nil))
	if w.Code != 404 {
		t.Errorf("status %d, want 404", w.Code)
	}
}
