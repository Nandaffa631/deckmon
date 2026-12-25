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
