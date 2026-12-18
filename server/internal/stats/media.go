//go:build linux

package stats

import (
	"context"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"
)

func PlayerctlPath() string {
	if p, err := exec.LookPath("playerctl"); err == nil {
		return p
	}
	if home, err := os.UserHomeDir(); err == nil {
		p := filepath.Join(home, ".local", "bin", "playerctl")
		if _, err := os.Stat(p); err == nil {
			return p
		}
	}
	return ""
}

func readMedia() Media {
	bin := PlayerctlPath()
	if bin == "" {
		return Media{}
	}
	ctx, cancel := context.WithTimeout(context.Background(), 700*time.Millisecond)
	defer cancel()

	cmd := exec.CommandContext(ctx, bin, "metadata", "--format",
		"{{status}}\t{{artist}}\t{{title}}\t{{album}}\t{{mpris:artUrl}}\t{{playerName}}")
	out, err := cmd.Output()
	if err != nil {
		return Media{}
	}
	parts := strings.Split(strings.TrimRight(string(out), "\n"), "\t")
	for len(parts) < 6 {
		parts = append(parts, "")
	}
	title := strings.TrimSpace(parts[2])
	artist := strings.TrimSpace(parts[1])
	if title == "" && artist == "" {
		return Media{}
	}
	return Media{
		Available: true,
		Status:    strings.TrimSpace(parts[0]),
		Artist:    artist,
		Title:     title,
		Album:     strings.TrimSpace(parts[3]),
		ArtURL:    strings.TrimSpace(parts[4]),
		Player:    strings.TrimSpace(parts[5]),
	}
}
