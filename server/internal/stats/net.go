//go:build linux

package stats

import (
	"bufio"
	"net"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
)

type netCounters struct {
	rx uint64
	tx uint64
}

func readNetCounters() (map[string]netCounters, error) {
	f, err := os.Open("/proc/net/dev")
	if err != nil {
		return nil, err
	}
	defer f.Close()

	out := map[string]netCounters{}
	sc := bufio.NewScanner(f)
	line := 0
	for sc.Scan() {
		line++
		if line <= 2 {
			continue
		}
		text := sc.Text()
		parts := strings.SplitN(text, ":", 2)
		if len(parts) != 2 {
			continue
		}
		name := strings.TrimSpace(parts[0])
		fields := strings.Fields(parts[1])
		if len(fields) < 16 {
			continue
		}
		rx, _ := strconv.ParseUint(fields[0], 10, 64)
		tx, _ := strconv.ParseUint(fields[8], 10, 64)
		out[name] = netCounters{rx: rx, tx: tx}
	}
	return out, sc.Err()
}

type ifaceInfo struct {
	up bool
	ip string
}

func interfaceInfo() map[string]ifaceInfo {
	out := map[string]ifaceInfo{}
	ifaces, err := net.Interfaces()
	if err != nil {
		return out
	}
	for _, ifc := range ifaces {
		info := ifaceInfo{up: ifc.Flags&net.FlagUp != 0}
		addrs, _ := ifc.Addrs()
		for _, a := range addrs {
			ipnet, ok := a.(*net.IPNet)
			if !ok || ipnet.IP.IsLoopback() {
				continue
			}
			if v4 := ipnet.IP.To4(); v4 != nil {
				info.ip = v4.String()
				break
			}
		}
		out[ifc.Name] = info
	}
	return out
}

func wifiSignal(name string) int {
	f, err := os.Open("/proc/net/wireless")
	if err != nil {
		return 0
	}
	defer f.Close()
	sc := bufio.NewScanner(f)
	for sc.Scan() {
		line := strings.TrimSpace(sc.Text())
		if !strings.HasPrefix(line, name+":") {
			continue
		}
		fields := strings.Fields(line)
		if len(fields) >= 4 {
			v, err := strconv.ParseFloat(strings.TrimSuffix(fields[3], "."), 64)
			if err == nil {
				return plausibleSignal(int(v))
			}
		}
	}
	return 0
}

// plausibleSignal drops driver noise such as -246 dBm; 0 means unknown.
func plausibleSignal(dbm int) int {
	if dbm < -100 || dbm > -20 {
		return 0
	}
	return dbm
}

func (c *Collector) readNet(dt float64) Net {
	cur, err := readNetCounters()
	if err != nil {
		return Net{}
	}
	infos := interfaceInfo()

	out := Net{Interfaces: make([]NetIface, 0, len(cur))}
	for name, counters := range cur {
		if name == "lo" {
			continue
		}
		prev := c.netPrev[name]
		rxBps, txBps := 0.0, 0.0
		if counters.rx >= prev.rx {
			rxBps = float64(counters.rx-prev.rx) / dt
		}
		if counters.tx >= prev.tx {
			txBps = float64(counters.tx-prev.tx) / dt
		}

		info := infos[name]
		up := info.up
		if state := readString(filepath.Join("/sys/class/net", name, "operstate")); state == "up" {
			up = true
		}
		speed := readInt(filepath.Join("/sys/class/net", name, "speed"))

		out.Interfaces = append(out.Interfaces, NetIface{
			Name:      name,
			Up:        up,
			IP:        info.ip,
			RxBps:     rxBps,
			TxBps:     txBps,
			RxTotal:   counters.rx,
			TxTotal:   counters.tx,
			SpeedMbps: speed,
			Signal:    wifiSignal(name),
		})
		out.RxBps += rxBps
		out.TxBps += txBps
		out.RxTotal += counters.rx
		out.TxTotal += counters.tx
	}
	c.netPrev = cur

	sort.Slice(out.Interfaces, func(i, j int) bool {
		a, b := out.Interfaces[i], out.Interfaces[j]
		if a.Up != b.Up {
			return a.Up
		}
		return a.RxBps+a.TxBps > b.RxBps+b.TxBps
	})
	return out
}
