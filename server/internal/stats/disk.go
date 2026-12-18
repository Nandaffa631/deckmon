//go:build linux

package stats

import (
	"syscall"

	"deckmon/internal/config"
)

func readDisks(mounts []config.Mount) []Disk {
	out := make([]Disk, 0, len(mounts))
	for _, m := range mounts {
		var st syscall.Statfs_t
		if err := syscall.Statfs(m.Path, &st); err != nil {
			continue
		}
		total := st.Blocks * uint64(st.Bsize)
		free := st.Bavail * uint64(st.Bsize)
		if free > total {
			free = total
		}
		used := total - free
		percent := 0.0
		if total > 0 {
			percent = float64(used) / float64(total) * 100
		}
		out = append(out, Disk{
			Label:   m.Label,
			Mount:   m.Path,
			Total:   total,
			Used:    used,
			Free:    free,
			Percent: percent,
		})
	}
	return out
}
