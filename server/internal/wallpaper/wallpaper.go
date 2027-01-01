// Package wallpaper serves one image to the phone: the PC's own desktop
// picture, downscaled once and cached. The client never names a file.
package wallpaper

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"hash/fnv"
	"image"
	"image/draw"
	"image/jpeg"
	_ "image/png" // registers the PNG decoder
	"io"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"runtime/debug"
	"strings"
	"sync"
	"time"
)

const (
	// Enough for a 1.25x canvas on the phone.
	maxW = 1135
	maxH = 530

	maxFileBytes = 40 << 20
	maxPixels    = 50_000_000

	maxStateBytes = 64 << 10

	// The dconf file and the live wallpaper's state file are the change signals;
	// these only cover what they miss.
	desktopRecheck = 60 * time.Second
	encodeRetry    = time.Minute // a failed conversion may only have timed out
	fileRecheck    = 5 * time.Second
)

var errNone = errors.New("no wallpaper")

// Provider resolves the configured backdrop. It is safe for concurrent use.
type Provider struct {
	setting string // "desktop", "none" or an image path
	query   func() (string, error)
	theme   func() (string, error)
	dconf   string
	live    string // state file of the desktop's live wallpaper

	mu       sync.Mutex
	path     string
	rev      string
	checked  time.Time
	dconfMod time.Time
	liveMod  time.Time

	encMu    sync.Mutex // decoding is slow; never hold mu across it
	cacheRev string
	cache    []byte
	cacheErr error
	cachedAt time.Time
}

// New returns a provider for the config value "backdrop".
func New(setting string) *Provider {
	if setting == "" {
		setting = "desktop"
	}
	p := &Provider{
		setting: setting,
		query:   func() (string, error) { return gsettings("org.cinnamon.desktop.background", "picture-uri") },
		theme:   func() (string, error) { return gsettings("org.cinnamon.theme", "name") },
	}
	base := os.Getenv("XDG_CONFIG_HOME")
	if base == "" {
		if home, err := os.UserHomeDir(); err == nil {
			base = filepath.Join(home, ".config")
		}
	}
	p.dconf = filepath.Join(base, "dconf", "user")
	p.live = filepath.Join(base, "glass-wallpaper", "state.json")
	return p
}

func gsettings(schema, key string) (string, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	out, err := exec.CommandContext(ctx, "gsettings", "get", schema, key).Output()
	return string(out), err
}

// liveScene returns the still of the scene the desktop is drawing live, by day
// for a light Cinnamon theme and by night otherwise. It is "" for an ordinary
// picture, or when the state file cannot be used.
//
// The live wallpaper makes its still the desktop's picture as well, so another
// picture there means that the scene is no longer shown, whatever the file says.
func (p *Provider) liveScene(picture string) string {
	if st, err := os.Stat(p.live); err != nil || !st.Mode().IsRegular() || st.Size() > maxStateBytes {
		return ""
	}
	data, err := os.ReadFile(p.live)
	if err != nil {
		return ""
	}
	var state struct {
		Kind    string
		Posters struct{ Night, Day string }
	}
	if json.Unmarshal(data, &state) != nil || state.Kind != "shader" {
		return ""
	}
	if picture != "" && !samePicture(picture, state.Posters.Night) && !samePicture(picture, state.Posters.Day) {
		return ""
	}
	if name, err := p.theme(); err == nil && strings.Contains(strings.ToLower(name), "light") {
		return state.Posters.Day
	}
	return state.Posters.Night
}

// desktopPicture finds the file that shows what is on the desktop now.
func (p *Provider) desktopPicture() (string, error) {
	uri, err := p.query()
	if err != nil {
		uri = "" // unknown: the state file is all there is to go by
	}
	if path, liveErr := Resolve(p.liveScene(uri)); liveErr == nil {
		return path, nil
	}
	if err != nil {
		return "", err
	}
	return Resolve(uri)
}

// samePicture says whether two settings name one usable picture file.
func samePicture(a, b string) bool {
	first, err := Resolve(a)
	if err != nil {
		return false
	}
	second, err := Resolve(b)
	return err == nil && first == second
}

func modTime(path string) time.Time {
	st, err := os.Stat(path)
	if err != nil {
		return time.Time{}
	}
	return st.ModTime()
}

// Resolve turns a gsettings value or a configured path into a file path. Only a
// local, regular JPEG, PNG or WebP file is accepted.
func Resolve(value string) (string, error) {
	s := strings.TrimSpace(value)
	// gsettings prints a quoted GVariant string.
	if len(s) >= 2 && (s[0] == '\'' || s[0] == '"') && s[len(s)-1] == s[0] {
		s = s[1 : len(s)-1]
		s = strings.ReplaceAll(s, `\'`, `'`)
	}
	if strings.HasPrefix(s, "file:") {
		u, err := url.Parse(s)
		if err != nil || (u.Host != "" && u.Host != "localhost") {
			return "", errNone
		}
		s = u.Path
	}
	if s == "" || !filepath.IsAbs(s) {
		return "", errNone
	}
	s = filepath.Clean(s)
	switch strings.ToLower(filepath.Ext(s)) {
	case ".jpg", ".jpeg", ".png", ".webp":
	default:
		return "", errNone
	}
	st, err := os.Stat(s)
	if err != nil || !st.Mode().IsRegular() || st.Size() > maxFileBytes {
		return "", errNone
	}
	if sniff(s) == "" {
		return "", errNone
	}
	return s, nil
}

// sniff checks the content, so a renamed file of another kind is refused.
func sniff(path string) string {
	f, err := os.Open(path)
	if err != nil {
		return ""
	}
	defer f.Close()
	var h [12]byte
	if _, err := io.ReadFull(f, h[:]); err != nil {
		return ""
	}
	switch {
	case h[0] == 0xff && h[1] == 0xd8 && h[2] == 0xff:
		return "jpeg"
	case string(h[:8]) == "\x89PNG\r\n\x1a\n":
		return "png"
	case string(h[:4]) == "RIFF" && string(h[8:]) == "WEBP":
		return "webp"
	}
	return ""
}

// Revision identifies the current picture, or "" when there is none. It is
// cheap: a stat or two, with gsettings only after the settings database or the
// live wallpaper's state moved.
func (p *Provider) Revision() string {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.refreshLocked()
	return p.rev
}

func (p *Provider) refreshLocked() {
	if p.setting == "none" {
		p.path, p.rev = "", ""
		return
	}
	now := time.Now()
	if p.setting == "desktop" {
		dconf, live := modTime(p.dconf), modTime(p.live)
		if !p.checked.IsZero() && dconf.Equal(p.dconfMod) && live.Equal(p.liveMod) &&
			now.Sub(p.checked) < desktopRecheck {
			return
		}
		p.dconfMod, p.liveMod = dconf, live
	} else if !p.checked.IsZero() && now.Sub(p.checked) < fileRecheck {
		return
	}
	p.checked = now

	var path string
	var err error
	if p.setting == "desktop" {
		path, err = p.desktopPicture()
	} else {
		path, err = Resolve(p.setting)
	}
	if err != nil {
		p.path, p.rev = "", ""
		return
	}
	st, err := os.Stat(path)
	if err != nil {
		p.path, p.rev = "", ""
		return
	}
	h := fnv.New64a()
	fmt.Fprintf(h, "%s|%d|%d", path, st.ModTime().UnixNano(), st.Size())
	p.path, p.rev = path, fmt.Sprintf("%x", h.Sum64())
}

// JPEG returns the downscaled picture and its revision.
func (p *Provider) JPEG() ([]byte, string, error) {
	p.mu.Lock()
	p.refreshLocked()
	path, rev := p.path, p.rev
	p.mu.Unlock()
	if rev == "" {
		return nil, "", errNone
	}

	p.encMu.Lock()
	defer p.encMu.Unlock()
	if p.cacheRev != rev || (p.cacheErr != nil && time.Since(p.cachedAt) >= encodeRetry) {
		p.cache, p.cacheErr = encode(path)
		p.cacheRev, p.cachedAt = rev, time.Now()
		// The decoded original is far larger than what we keep.
		debug.FreeOSMemory()
	}
	return p.cache, rev, p.cacheErr
}

func encode(path string) ([]byte, error) {
	kind := sniff(path)
	switch kind {
	case "jpeg", "png":
	case "webp": // not in the standard library
		return ffmpegJPEG(path)
	default:
		return nil, errNone
	}
	f, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	cfg, _, err := image.DecodeConfig(f)
	if err != nil || cfg.Width <= 0 || cfg.Height <= 0 || cfg.Width*cfg.Height > maxPixels {
		return nil, errNone
	}
	if _, err := f.Seek(0, io.SeekStart); err != nil {
		return nil, err
	}
	img, _, err := image.Decode(f)
	if err != nil {
		return nil, err
	}
	var out bytes.Buffer
	if err := jpeg.Encode(&out, shrink(img, maxW, maxH), &jpeg.Options{Quality: 86}); err != nil {
		return nil, err
	}
	return out.Bytes(), nil
}

// shrink scales to cover w x h (never upscaling), crops the middle and averages
// each source block. Rows are converted one at a time to keep memory flat.
func shrink(src image.Image, w, h int) *image.RGBA {
	b := src.Bounds()
	sw, sh := b.Dx(), b.Dy()
	scale := min(1, max(float64(w)/float64(sw), float64(h)/float64(sh)))
	outW := max(1, min(w, int(float64(sw)*scale+0.5)))
	outH := max(1, min(h, int(float64(sh)*scale+0.5)))
	cropW := max(outW, min(sw, int(float64(outW)/scale+0.5)))
	cropH := max(outH, min(sh, int(float64(outH)/scale+0.5)))
	x0 := b.Min.X + (sw-cropW)/2
	y0 := b.Min.Y + (sh-cropH)/2

	dst := image.NewRGBA(image.Rect(0, 0, outW, outH))
	row := image.NewRGBA(image.Rect(0, 0, cropW, 1))
	sum := make([]uint32, outW*3)
	for y := 0; y < outH; y++ {
		top, bottom := y*cropH/outH, (y+1)*cropH/outH
		clear(sum)
		for sy := top; sy < bottom; sy++ {
			draw.Draw(row, row.Rect, src, image.Pt(x0, y0+sy), draw.Src)
			for x := 0; x < outW; x++ {
				for sx := x * cropW / outW; sx < (x+1)*cropW/outW; sx++ {
					sum[x*3] += uint32(row.Pix[sx*4])
					sum[x*3+1] += uint32(row.Pix[sx*4+1])
					sum[x*3+2] += uint32(row.Pix[sx*4+2])
				}
			}
		}
		for x := 0; x < outW; x++ {
			n := uint32((bottom - top) * ((x+1)*cropW/outW - x*cropW/outW))
			i := dst.PixOffset(x, y)
			dst.Pix[i] = uint8(sum[x*3] / n)
			dst.Pix[i+1] = uint8(sum[x*3+1] / n)
			dst.Pix[i+2] = uint8(sum[x*3+2] / n)
			dst.Pix[i+3] = 0xff
		}
	}
	return dst
}

func ffmpegJPEG(path string) ([]byte, error) {
	bin, err := exec.LookPath("ffmpeg")
	if err != nil {
		return nil, errNone
	}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	filter := fmt.Sprintf("scale=%d:%d:force_original_aspect_ratio=increase,crop=%d:%d", maxW, maxH, maxW, maxH)
	out, err := exec.CommandContext(ctx, bin, "-v", "error", "-nostdin",
		"-protocol_whitelist", "file,pipe", "-i", "file:"+path,
		"-frames:v", "1", "-vf", filter, "-f", "image2pipe", "-c:v", "mjpeg", "-q:v", "3", "pipe:1").Output()
	if err != nil || len(out) == 0 {
		return nil, errNone
	}
	return out, nil
}
