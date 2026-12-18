//go:build linux

package stats

import (
	"bufio"
	"os"
	"strconv"
	"strings"
)

func readHost() Host {
	h := Host{OS: "linux"}
	h.Hostname, _ = os.Hostname()

	if data, err := os.ReadFile("/etc/os-release"); err == nil {
		for _, line := range strings.Split(string(data), "\n") {
			if strings.HasPrefix(line, "PRETTY_NAME=") {
				h.Distro = strings.Trim(strings.TrimPrefix(line, "PRETTY_NAME="), `"`)
			}
		}
	}
	if data, err := os.ReadFile("/proc/sys/kernel/osrelease"); err == nil {
		h.Kernel = strings.TrimSpace(string(data))
	}
	if data, err := os.ReadFile("/proc/uptime"); err == nil {
		fields := strings.Fields(string(data))
		if len(fields) > 0 {
			if v, err := strconv.ParseFloat(fields[0], 64); err == nil {
				h.Uptime = uint64(v)
			}
		}
	}
	return h
}

func meminfo() map[string]uint64 {
	out := map[string]uint64{}
	f, err := os.Open("/proc/meminfo")
	if err != nil {
		return out
	}
	defer f.Close()

	sc := bufio.NewScanner(f)
	for sc.Scan() {
		fields := strings.Fields(sc.Text())
		if len(fields) < 2 {
			continue
		}
		key := strings.TrimSuffix(fields[0], ":")
		v, err := strconv.ParseUint(fields[1], 10, 64)
		if err != nil {
			continue
		}
		out[key] = v * 1024 // kB -> bytes
	}
	return out
}

func readMem() Mem {
	m := meminfo()
	var out Mem
	out.Total = m["MemTotal"]
	out.Available = m["MemAvailable"]
	if out.Available == 0 {
		out.Available = m["MemFree"] + m["Buffers"] + m["Cached"]
	}
	if out.Available > out.Total {
		out.Available = out.Total
	}
	out.Used = out.Total - out.Available
	if out.Total > 0 {
		out.Percent = float64(out.Used) / float64(out.Total) * 100
	}
	out.SwapTotal = m["SwapTotal"]
	swapFree := m["SwapFree"]
	if out.SwapTotal > 0 && swapFree <= out.SwapTotal {
		out.SwapUsed = out.SwapTotal - swapFree
		out.SwapPercent = float64(out.SwapUsed) / float64(out.SwapTotal) * 100
	}
	return out
}
