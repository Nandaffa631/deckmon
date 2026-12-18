//go:build linux

package stats

import (
	"os"
	"sort"
	"strconv"
	"strings"
)

const clockTicks = 100.0

func parseProcStat(data []byte) (string, uint64, bool) {
	s := string(data)
	open := strings.IndexByte(s, '(')
	close := strings.LastIndexByte(s, ')')
	if open < 0 || close <= open {
		return "", 0, false
	}
	name := s[open+1 : close]
	rest := strings.Fields(s[close+1:])
	if len(rest) < 13 {
		return name, 0, false
	}
	utime, err1 := strconv.ParseUint(rest[11], 10, 64)
	stime, err2 := strconv.ParseUint(rest[12], 10, 64)
	if err1 != nil || err2 != nil {
		return name, 0, false
	}
	return name, utime + stime, true
}

func readProcTicks() map[int]uint64 {
	out := map[int]uint64{}
	entries, err := os.ReadDir("/proc")
	if err != nil {
		return out
	}
	for _, e := range entries {
		if !e.IsDir() {
			continue
		}
		pid, err := strconv.Atoi(e.Name())
		if err != nil || pid <= 0 {
			continue
		}
		data, err := os.ReadFile("/proc/" + e.Name() + "/stat")
		if err != nil {
			continue
		}
		if _, ticks, ok := parseProcStat(data); ok {
			out[pid] = ticks
		}
	}
	return out
}

func (c *Collector) readProcesses(dt float64) []Process {
	if dt <= 0 {
		dt = 1
	}
	pageSize := uint64(os.Getpagesize())
	current := map[int]uint64{}
	list := make([]Process, 0, 64)

	entries, err := os.ReadDir("/proc")
	if err != nil {
		return c.lastProc
	}
	for _, e := range entries {
		if !e.IsDir() {
			continue
		}
		pid, err := strconv.Atoi(e.Name())
		if err != nil || pid <= 0 {
			continue
		}
		stat, err := os.ReadFile("/proc/" + e.Name() + "/stat")
		if err != nil {
			continue
		}
		name, ticks, ok := parseProcStat(stat)
		if !ok {
			continue
		}
		current[pid] = ticks

		delta := uint64(0)
		if prev, ok := c.procPrev[pid]; ok && ticks >= prev {
			delta = ticks - prev
		}
		cpu := (float64(delta) / clockTicks) / dt * 100

		var memMB float64
		if statm, err := os.ReadFile("/proc/" + e.Name() + "/statm"); err == nil {
			fields := strings.Fields(string(statm))
			if len(fields) > 1 {
				if pages, err := strconv.ParseUint(fields[1], 10, 64); err == nil {
					memMB = float64(pages*pageSize) / 1024 / 1024
				}
			}
		}
		if cpu < 0.05 && memMB < 1 {
			continue
		}
		list = append(list, Process{PID: pid, Name: name, CPU: cpu, MemMB: memMB})
	}
	c.procPrev = current

	sort.Slice(list, func(i, j int) bool {
		if list[i].CPU == list[j].CPU {
			return list[i].MemMB > list[j].MemMB
		}
		return list[i].CPU > list[j].CPU
	})
	if len(list) > 5 {
		list = list[:5]
	}
	return list
}
