//go:build linux

package stats

import (
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
)

type gpuStatic struct {
	dev   string
	hwmon string
	slot  string
	name  string
}

func findGPU() *gpuStatic {
	cards, _ := filepath.Glob("/sys/class/drm/card[0-9]*/device")
	for _, dev := range cards {
		vendor := readString(filepath.Join(dev, "vendor"))
		if vendor != "0x1002" && vendor != "0x10de" && vendor != "0x8086" {
			continue
		}
		if _, err := os.Stat(filepath.Join(dev, "gpu_busy_percent")); err != nil {
			continue
		}
		g := &gpuStatic{dev: dev}
		g.slot = pciSlot(dev)
		g.name = gpuName(g.slot, vendor)
		if hwmons, _ := filepath.Glob(filepath.Join(dev, "hwmon", "hwmon*")); len(hwmons) > 0 {
			g.hwmon = hwmons[0]
		}
		return g
	}
	return nil
}

func pciSlot(dev string) string {
	uevent := readString(filepath.Join(dev, "uevent"))
	for _, line := range strings.Split(uevent, "\n") {
		if strings.HasPrefix(line, "PCI_SLOT_NAME=") {
			return strings.TrimPrefix(line, "PCI_SLOT_NAME=")
		}
	}
	return ""
}

func gpuName(slot, vendor string) string {
	if slot != "" {
		short := strings.TrimPrefix(slot, "0000:")
		out, err := exec.Command("lspci", "-s", short, "-mm").Output()
		if err == nil {
			re := regexp.MustCompile(`"([^"]*)"`)
			matches := re.FindAllStringSubmatch(string(out), -1)
			if len(matches) >= 3 {
				name := matches[2][1]
				if strings.Contains(name, "Ellesmere") {
					return "AMD Radeon RX 580"
				}
				if vendor == "0x1002" && !strings.HasPrefix(name, "AMD") {
					return "AMD " + name
				}
				return name
			}
		}
	}
	switch vendor {
	case "0x1002":
		return "AMD GPU"
	case "0x10de":
		return "NVIDIA GPU"
	case "0x8086":
		return "Intel GPU"
	}
	return "GPU"
}

func readUint(path string) uint64 {
	data, err := os.ReadFile(path)
	if err != nil {
		return 0
	}
	v, err := strconv.ParseUint(strings.TrimSpace(string(data)), 10, 64)
	if err != nil {
		return 0
	}
	return v
}

func readDPMClock(path string) int {
	data, err := os.ReadFile(path)
	if err != nil {
		return 0
	}
	for _, line := range strings.Split(string(data), "\n") {
		if !strings.Contains(line, "*") {
			continue
		}
		for _, f := range strings.Fields(line) {
			if !strings.HasSuffix(strings.ToLower(f), "mhz") {
				continue
			}
			f = strings.TrimSuffix(strings.TrimSuffix(f, "Mhz"), "MHz")
			f = strings.TrimSuffix(f, "mhz")
			if v, err := strconv.Atoi(f); err == nil {
				return v
			}
		}
	}
	return 0
}

func (c *Collector) readGPU() *GPU {
	if c.gpu == nil {
		return nil
	}
	dev := c.gpu.dev
	g := &GPU{
		Name:      c.gpu.name,
		Usage:     float64(readInt(filepath.Join(dev, "gpu_busy_percent"))),
		MemUsage:  float64(readInt(filepath.Join(dev, "mem_busy_percent"))),
		VRAMUsed:  readUint(filepath.Join(dev, "mem_info_vram_used")),
		VRAMTotal: readUint(filepath.Join(dev, "mem_info_vram_total")),
		CoreMHz:   readDPMClock(filepath.Join(dev, "pp_dpm_sclk")),
		MemMHz:    readDPMClock(filepath.Join(dev, "pp_dpm_mclk")),
	}
	if c.gpu.hwmon != "" {
		g.TempC = readMilli(filepath.Join(c.gpu.hwmon, "temp1_input"))
		g.FanRPM = fanRPM(c.gpu.hwmon)
		g.PowerW = powerW(c.gpu.hwmon)
	}
	return g
}
