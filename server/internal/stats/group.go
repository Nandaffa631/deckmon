package stats

import "sort"

// procSample is one process before rows with the same name are folded together.
type procSample struct {
	Process
	SharedMB float64 // part of MemMB that is shared; 0 when unknown
}

// busiest sums processes by name (a browser, or two called "cinnamon", would
// otherwise fill the list) and returns the top n by CPU, then memory. Shared
// memory is counted once per name, not once per process.
func busiest(list []procSample, n int) []Process {
	groups := map[string]*procSample{}
	for _, p := range list {
		g, ok := groups[p.Name]
		if !ok {
			first := p
			groups[p.Name] = &first
			continue
		}
		g.CPU += p.CPU
		g.MemMB += p.MemMB - min(g.SharedMB, p.SharedMB)
		g.SharedMB = max(g.SharedMB, p.SharedMB)
		g.PID = min(g.PID, p.PID)
	}
	out := make([]Process, 0, len(groups))
	for _, g := range groups {
		out = append(out, g.Process)
	}
	sort.Slice(out, func(i, j int) bool {
		a, b := out[i], out[j]
		if a.CPU != b.CPU {
			return a.CPU > b.CPU
		}
		if a.MemMB != b.MemMB {
			return a.MemMB > b.MemMB
		}
		return a.Name < b.Name
	})
	if len(out) > n {
		out = out[:n]
	}
	return out
}
