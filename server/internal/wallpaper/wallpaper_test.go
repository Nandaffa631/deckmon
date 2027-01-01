package wallpaper

import (
	"bytes"
	"image"
	"image/color"
	"image/jpeg"
	"image/png"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func writePNG(t *testing.T, path string, w, h int) {
	t.Helper()
	img := image.NewRGBA(image.Rect(0, 0, w, h))
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			img.Set(x, y, color.RGBA{200, 100, 50, 255})
		}
	}
	f, err := os.Create(path)
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	if err := png.Encode(f, img); err != nil {
		t.Fatal(err)
	}
}

func TestResolve(t *testing.T) {
	dir := t.TempDir()
	good := filepath.Join(dir, "my wall's.png")
	writePNG(t, good, 4, 4)
	escaped := "file://" + filepath.ToSlash(dir) + "/my%20wall's.png"

	for _, value := range []string{good, escaped, "'" + good + "'\n", `"` + escaped + `"`} {
		got, err := Resolve(value)
		if err != nil || got != good {
			t.Errorf("Resolve(%q) = %q, %v; want %q", value, got, err, good)
		}
	}
}

func TestResolveRefusesEverythingElse(t *testing.T) {
	dir := t.TempDir()
	text := filepath.Join(dir, "notes.txt")
	os.WriteFile(text, []byte("secret secret secret"), 0o600)
	disguised := filepath.Join(dir, "disguised.jpg")
	os.WriteFile(disguised, []byte("secret secret secret"), 0o600)
	real := filepath.Join(dir, "real.png")
	writePNG(t, real, 4, 4)
	link := filepath.Join(dir, "link.png")
	if err := os.Symlink(text, link); err != nil {
		t.Skip("symlinks unavailable")
	}
	folder := filepath.Join(dir, "folder.png")
	os.Mkdir(folder, 0o700)

	for _, value := range []string{
		"", "''", "relative/real.png", text, disguised, link, folder,
		filepath.Join(dir, "missing.png"), "/etc/passwd",
		"http://example.com/a.png", "file://otherhost" + real,
	} {
		if got, err := Resolve(value); err == nil {
			t.Errorf("Resolve(%q) accepted %q", value, got)
		}
	}
}

func TestJPEGDownscalesAndFollowsChanges(t *testing.T) {
	dir := t.TempDir()
	first := filepath.Join(dir, "a.png")
	writePNG(t, first, 2400, 1350)
	current := "'file://" + first + "'"

	p := New("desktop")
	p.query = func() (string, error) { return current, nil }
	p.dconf = filepath.Join(dir, "dconf")
	p.live = filepath.Join(dir, "no-live-wallpaper")

	data, rev, err := p.JPEG()
	if err != nil || rev == "" {
		t.Fatalf("JPEG: rev=%q err=%v", rev, err)
	}
	img, err := jpeg.Decode(bytes.NewReader(data))
	if err != nil {
		t.Fatal(err)
	}
	if got := img.Bounds().Size(); got != image.Pt(maxW, maxH) {
		t.Errorf("size %v, want %dx%d", got, maxW, maxH)
	}
	r, g, b, _ := img.At(100, 100).RGBA()
	if diff(r>>8, 200) > 4 || diff(g>>8, 100) > 4 || diff(b>>8, 50) > 4 {
		t.Errorf("colour changed: %d %d %d", r>>8, g>>8, b>>8)
	}

	// A new settings database timestamp makes it ask again.
	second := filepath.Join(dir, "b.png")
	writePNG(t, second, 300, 200)
	current = "'file://" + second + "'"
	os.WriteFile(p.dconf, []byte("x"), 0o600)
	if next := p.Revision(); next == rev || next == "" {
		t.Errorf("revision did not change: %q", next)
	}
}

// desktop is a provider for a made-up desktop: an ordinary picture and a live
// scene with a still for each tone.
type desktop struct {
	*Provider
	dir, picture, night, day string
	uri                      string // the desktop's own picture setting
	themeName                string
	asked                    int // gsettings calls
}

func newDesktop(t *testing.T) *desktop {
	t.Helper()
	dir := t.TempDir()
	d := &desktop{Provider: New("desktop"), dir: dir, themeName: "'LiquidGlass-Dark'\n"}
	for name, path := range map[string]*string{"picture": &d.picture, "night": &d.night, "day": &d.day} {
		*path = filepath.Join(dir, name+".png")
		writePNG(t, *path, 40, 20)
	}
	d.dconf = filepath.Join(dir, "dconf")
	d.live = filepath.Join(dir, "state.json")
	d.uri = "file://" + d.picture
	d.query = func() (string, error) { d.asked++; return "'" + d.uri + "'\n", nil }
	d.theme = func() (string, error) { d.asked++; return d.themeName, nil }
	return d
}

// change writes a file the provider watches, with a time stamp of its own.
func (d *desktop) change(t *testing.T, path, content string) {
	t.Helper()
	next := modTime(path).Add(time.Second)
	if next.Before(time.Unix(1_000_000, 0)) {
		next = time.Unix(1_000_000, 0)
	}
	if err := os.WriteFile(path, []byte(content), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.Chtimes(path, next, next); err != nil {
		t.Fatal(err)
	}
}

func (d *desktop) state(kind, night, day string) string {
	return `{"kind":"` + kind + `","id":"iris","posters":{"night":"` + night + `","day":"` + day + `"},"version":1,"paused":false}`
}

func (d *desktop) shows(t *testing.T, want, when string) {
	t.Helper()
	if d.Revision(); d.path != want {
		t.Errorf("%s: shows %q, want %q", when, d.path, want)
	}
}

func TestLiveWallpaperShowsItsScene(t *testing.T) {
	d := newDesktop(t)
	d.shows(t, d.picture, "no state file")

	d.uri = "file://" + d.night // the live wallpaper sets its still as the picture
	d.change(t, d.live, d.state("shader", "file://"+d.night, "file://"+d.day))
	d.shows(t, d.night, "live scene, dark theme")
	night := d.rev

	// Nothing moved: no process is started, however often a client asks.
	asked := d.asked
	for range 50 {
		d.Revision()
	}
	if d.asked != asked {
		t.Errorf("asked gsettings %d more times without a change", d.asked-asked)
	}

	d.themeName = "'LiquidGlass-Light'\n"
	d.change(t, d.dconf, "theme changed")
	d.shows(t, d.day, "live scene, light theme")
	if d.rev == night || d.rev == "" {
		t.Errorf("revision did not follow the theme: %q", d.rev)
	}

	d.uri = "file://" + d.picture
	d.change(t, d.live, d.state("static", "file://"+d.night, "file://"+d.day))
	d.shows(t, d.picture, "back to an ordinary picture")
}

// With the live wallpaper switched off nobody corrects its state file.
func TestAnotherPictureEndsTheScene(t *testing.T) {
	d := newDesktop(t)
	d.uri = "file://" + d.day
	d.change(t, d.live, d.state("shader", "file://"+d.night, "file://"+d.day))
	d.shows(t, d.night, "the picture is the still of the other tone")
	d.uri = "file://" + d.picture
	d.change(t, d.dconf, "another picture was chosen")
	d.shows(t, d.picture, "another picture, old state file")

	d.query = func() (string, error) { return "", os.ErrNotExist }
	d.change(t, d.dconf, "no answer")
	d.shows(t, d.night, "the picture is unknown")
}

func TestUnusableLiveStateFallsBack(t *testing.T) {
	d := newDesktop(t)
	text := filepath.Join(d.dir, "secret.txt")
	os.WriteFile(text, []byte("secret secret secret"), 0o600)
	disguised := filepath.Join(d.dir, "secret.jpg")
	os.WriteFile(disguised, []byte("secret secret secret"), 0o600)

	// The day still is the desktop's picture, so only the flaw itself can turn the state down.
	for name, content := range map[string]string{
		"empty":          "",
		"not JSON":       "{kind",
		"wrong types":    `{"kind":7,"posters":[1,2]}`,
		"no posters":     `{"kind":"shader","id":"iris"}`,
		"missing file":   d.state("shader", "file://"+filepath.Join(d.dir, "gone.png"), "file://"+d.picture),
		"not a picture":  d.state("shader", "file://"+text, "file://"+d.picture),
		"disguised":      d.state("shader", "file://"+disguised, "file://"+d.picture),
		"another host":   d.state("shader", "file://elsewhere"+d.night, "file://"+d.picture),
		"web address":    d.state("shader", "https://example.com/a.png", "file://"+d.picture),
		"video":          d.state("frames", "file://"+d.night, "file://"+d.picture),
		"far too large":  d.state("shader", "file://"+d.night, "file://"+d.picture) + string(make([]byte, maxStateBytes)),
		"only the light": d.state("shader", "", "file://"+d.day),
	} {
		d.change(t, d.live, content)
		d.shows(t, d.picture, name)
	}

	os.Remove(d.live)
	os.Mkdir(d.live, 0o700)
	d.shows(t, d.picture, "a folder in its place")
}

func TestUnknownThemeMeansNight(t *testing.T) {
	d := newDesktop(t)
	d.theme = func() (string, error) { return "", os.ErrNotExist }
	d.uri = "file://" + d.night
	d.change(t, d.live, d.state("shader", "file://"+d.night, "file://"+d.day))
	d.shows(t, d.night, "theme unknown")
}

func TestSmallImageIsNotUpscaled(t *testing.T) {
	got := shrink(image.NewRGBA(image.Rect(0, 0, 300, 200)), maxW, maxH).Bounds().Size()
	if got != image.Pt(300, 200) {
		t.Errorf("size %v, want 300x200", got)
	}
}

func TestNone(t *testing.T) {
	p := New("none")
	if rev := p.Revision(); rev != "" {
		t.Errorf("revision %q, want empty", rev)
	}
	if _, _, err := p.JPEG(); err == nil {
		t.Error("want an error for backdrop none")
	}
}

func diff(a, b uint32) uint32 {
	if a > b {
		return a - b
	}
	return b - a
}

func TestFailedEncodeIsRetriedLater(t *testing.T) {
	path := filepath.Join(t.TempDir(), "a.png")
	writePNG(t, path, 30, 20)
	good, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	// Passes the content check but does not decode, like a conversion that failed.
	os.WriteFile(path, good[:20], 0o600)
	p := New(path)
	if _, _, err := p.JPEG(); err == nil {
		t.Fatal("want an error for a truncated file")
	}
	// The file is not looked at again for a few seconds, so the revision stays
	// and only the retry can recover.
	os.WriteFile(path, good, 0o600)
	if _, _, err := p.JPEG(); err == nil {
		t.Error("retried too soon")
	}
	p.cachedAt = time.Now().Add(-encodeRetry)
	if _, _, err := p.JPEG(); err != nil {
		t.Errorf("not retried after a minute: %v", err)
	}
}
