//go:build linux

package stats

import (
	"bufio"
	"os"
	"path/filepath"
	"strconv"
	"strings"
)

type cpuCoreTimes struct {
	total uint64
	idle  uint64
}

type cpuTimes struct {
	total uint64
	idle  uint64
	cores []cpuCoreTimes
}

func readCPUTimes() (cpuTimes, error) {
	f, err := os.Open("/proc/stat")
	if err != nil {
		return cpuTimes{}, err
	}
	defer f.Close()

	var out cpuTimes
	sc := bufio.NewScanner(f)
	for sc.Scan() {
		fields := strings.Fields(sc.Text())
		if len(fields) < 5 || !strings.HasPrefix(fields[0], "cpu") {
			continue
		}
		vals := make([]uint64, 0, 10)
		for _, s := range fields[1:] {
			v, err := strconv.ParseUint(s, 10, 64)
			if err != nil {
				break
			}
			vals = append(vals, v)
		}
		if len(vals) < 4 {
			continue
		}
		var total uint64
		for i, v := range vals {
			// guest/guest_nice are already included in user/nice
			if i == 8 || i == 9 {
				continue
			}
			total += v
		}
		idle := vals[3]
		if len(vals) > 4 {
			idle += vals[4] // iowait
		}
		if fields[0] == "cpu" {
			out.total = total
			out.idle = idle
		} else {
			out.cores = append(out.cores, cpuCoreTimes{total: total, idle: idle})
		}
	}
	return out, sc.Err()
}

func pct(deltaTotal, deltaIdle uint64) float64 {
	if deltaTotal == 0 {
		return 0
	}
	v := (1 - float64(deltaIdle)/float64(deltaTotal)) * 100
	if v < 0 {
		return 0
	}
	if v > 100 {
		return 100
	}
	return v
}

func (c *Collector) readCPU() CPU {
	cur, err := readCPUTimes()
	if err != nil {
		return CPU{}
	}
	prev := c.cpuPrev
	c.cpuPrev = cur

	var out CPU
	out.Usage = pct(cur.total-prev.total, cur.idle-prev.idle)
	n := len(cur.cores)
	if len(prev.cores) < n {
		n = len(prev.cores)
	}
	out.PerCore = make([]float64, 0, n)
	for i := 0; i < n; i++ {
		out.PerCore = append(out.PerCore, pct(
			cur.cores[i].total-prev.cores[i].total,
			cur.cores[i].idle-prev.cores[i].idle,
		))
	}
	out.Model = cpuModel()
	out.Cores, out.Threads = cpuTopology(n)
	out.Load = readLoad()
	out.FreqMHz = cpuFreqMHz()
	out.TempC = cpuTemp()
	return out
}

func cpuModel() string {
	f, err := os.Open("/proc/cpuinfo")
	if err != nil {
		return "CPU"
	}
	defer f.Close()
	sc := bufio.NewScanner(f)
	for sc.Scan() {
		line := sc.Text()
		if strings.HasPrefix(line, "model name") {
			if i := strings.Index(line, ":"); i >= 0 {
				return strings.TrimSpace(line[i+1:])
			}
		}
	}
	return "CPU"
}

func cpuTopology(threads int) (int, int) {
	f, err := os.Open("/proc/cpuinfo")
	if err != nil {
		return threads / 2, threads
	}
	defer f.Close()

	cores, sibs := 0, 0
	sc := bufio.NewScanner(f)
	for sc.Scan() {
		line := sc.Text()
		if strings.HasPrefix(line, "cpu cores") && cores == 0 {
			if i := strings.Index(line, ":"); i >= 0 {
				cores, _ = strconv.Atoi(strings.TrimSpace(line[i+1:]))
			}
		}
		if strings.HasPrefix(line, "siblings") && sibs == 0 {
			if i := strings.Index(line, ":"); i >= 0 {
				sibs, _ = strconv.Atoi(strings.TrimSpace(line[i+1:]))
			}
		}
	}
	if threads == 0 {
		threads = sibs
	}
	if cores == 0 {
		cores = threads / 2
	}
	if cores == 0 {
		cores = threads
	}
	return cores, threads
}

func readLoad() [3]float64 {
	var out [3]float64
	data, err := os.ReadFile("/proc/loadavg")
	if err != nil {
		return out
	}
	fields := strings.Fields(string(data))
	for i := 0; i < 3 && i < len(fields); i++ {
		out[i], _ = strconv.ParseFloat(fields[i], 64)
	}
	return out
}

func cpuFreqMHz() int {
	paths, _ := filepath.Glob("/sys/devices/system/cpu/cpu[0-9]*/cpufreq/scaling_cur_freq")
	var sum, n int
	for _, p := range paths {
		data, err := os.ReadFile(p)
		if err != nil {
			continue
		}
		v, err := strconv.Atoi(strings.TrimSpace(string(data)))
		if err != nil || v <= 0 {
			continue
		}
		sum += v / 1000
		n++
	}
	if n > 0 {
		return sum / n
	}

	// fallback: /proc/cpuinfo cpu MHz
	f, err := os.Open("/proc/cpuinfo")
	if err != nil {
		return 0
	}
	defer f.Close()
	sc := bufio.NewScanner(f)
	for sc.Scan() {
		line := sc.Text()
		if strings.HasPrefix(line, "cpu MHz") {
			if i := strings.Index(line, ":"); i >= 0 {
				v, err := strconv.ParseFloat(strings.TrimSpace(line[i+1:]), 64)
				if err == nil {
					return int(v)
				}
			}
		}
	}
	return 0
}
