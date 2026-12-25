package config

import (
	"encoding/json"
	"os"
	"path/filepath"
	"sync"
)

type Weather struct {
	Enabled bool    `json:"enabled"`
	Lat     float64 `json:"lat"`
	Lon     float64 `json:"lon"`
	Label   string  `json:"label"`
}

type Calendar struct {
	Enabled   bool   `json:"enabled"`
	ICSURL    string `json:"ics_url"`
	MaxEvents int    `json:"max_events"`
}

type Mount struct {
	Label string `json:"label"`
	Path  string `json:"path"`
}

type Button struct {
	ID      string   `json:"id"`
	Label   string   `json:"label"`
	Icon    string   `json:"icon"`
	Color   string   `json:"color"`
	Cmd     string   `json:"cmd"`
	Args    []string `json:"args"`
	Confirm bool     `json:"confirm,omitempty"`
}

type Config struct {
	Listen   string   `json:"listen"`
	Hostname string   `json:"hostname"`
	Theme    string   `json:"theme"`
	Weather  Weather  `json:"weather"`
	Calendar Calendar `json:"calendar"`
	Mounts   []Mount  `json:"mounts"`
	Buttons  []Button `json:"buttons"`
	// Backdrop is "desktop" (default), "none" or an image path.
	Backdrop string `json:"backdrop,omitempty"`
	// Dock "left" moves the keys to the other hand.
	Dock string `json:"dock,omitempty"`
}

var (
	mu      sync.RWMutex
	current Config
)

// Load reads config from $DECKMON_CONFIG, then the XDG config path, then ./config.json.
func Load() error {
	var paths []string
	if p := os.Getenv("DECKMON_CONFIG"); p != "" {
		paths = append(paths, p)
	}
	if xdg := os.Getenv("XDG_CONFIG_HOME"); xdg != "" {
		paths = append(paths, filepath.Join(xdg, "deckmon", "config.json"))
	} else if home, err := os.UserHomeDir(); err == nil {
		paths = append(paths, filepath.Join(home, ".config", "deckmon", "config.json"))
	}
	paths = append(paths, "config.json")

	var data []byte
	var err error
	for _, p := range paths {
		data, err = os.ReadFile(p)
		if err == nil {
			break
		}
	}
	if err != nil {
		return err
	}

	var c Config
	if err := json.Unmarshal(data, &c); err != nil {
		return err
	}
	if c.Listen == "" {
		c.Listen = "127.0.0.1:8080"
	}
	if c.Hostname == "" {
		c.Hostname, _ = os.Hostname()
	}
	if len(c.Mounts) == 0 {
		c.Mounts = []Mount{{Label: "Main disk", Path: "/"}}
	}

	mu.Lock()
	current = c
	mu.Unlock()
	return nil
}

func Get() Config {
	mu.RLock()
	defer mu.RUnlock()
	return current
}

// PublicButtons returns the button list without commands, safe to send to the client.
func (c Config) PublicButtons() []Button {
	out := make([]Button, 0, len(c.Buttons))
	for _, b := range c.Buttons {
		b.Cmd = ""
		b.Args = nil
		out = append(out, b)
	}
	return out
}

// Button finds a configured macro by id.
func (c Config) Button(id string) (Button, bool) {
	for _, b := range c.Buttons {
		if b.ID == id {
			return b, true
		}
	}
	return Button{}, false
}
