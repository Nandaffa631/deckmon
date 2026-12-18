//go:build linux

package stats

import (
	"os"
	"path/filepath"
	"strconv"
	"strings"
)

func readString(path string) string {
	data, err := os.ReadFile(path)
	if err != nil {
		return ""
	}
	return strings.TrimSpace(string(data))
}

func readInt(path string) int {
	data, err := os.ReadFile(path)
	if err != nil {
		return 0
	}
	v, err := strconv.Atoi(strings.TrimSpace(string(data)))
	if err != nil {
		return 0
	}
	return v
}

func readMilli(path string) float64 {
	v := readInt(path)
	if v == 0 {
		return 0
	}
	return float64(v) / 1000
}

func hwmonDirs() []string {
	dirs, _ := filepath.Glob("/sys/class/hwmon/hwmon*")
	return dirs
}

func readTemps() []Temp {
	var out []Temp
	for _, dir := range hwmonDirs() {
		chip := readString(filepath.Join(dir, "name"))
		inputs, _ := filepath.Glob(filepath.Join(dir, "temp*_input"))
		for _, in := range inputs {
			base := strings.TrimSuffix(in, "_input")
			value := readMilli(in)
			if value <= 0 {
				continue
			}
			label := readString(base + "_label")
			if label == "" {
				label = filepath.Base(base)
			}
			out = append(out, Temp{
				Label: label,
				Value: value,
				Max:   readMilli(base + "_max"),
				Chip:  chip,
			})
		}
	}
	return out
}

func cpuTemp() float64 {
	temps := readTemps()
	for _, want := range []string{"Tctl", "Tdie"} {
		for _, t := range temps {
			if t.Chip == "k10temp" && t.Label == want {
				return t.Value
			}
		}
	}
	for _, t := range temps {
		if t.Chip == "k10temp" || t.Chip == "coretemp" || t.Chip == "zenpower" {
			return t.Value
		}
	}
	return 0
}

func hwmonForChip(chip string) string {
	for _, dir := range hwmonDirs() {
		if readString(filepath.Join(dir, "name")) == chip {
			return dir
		}
	}
	return ""
}

func fanRPM(dir string) int {
	if dir == "" {
		return 0
	}
	paths, _ := filepath.Glob(filepath.Join(dir, "fan*_input"))
	for _, p := range paths {
		if v := readInt(p); v > 0 {
			return v
		}
	}
	return 0
}

func powerW(dir string) float64 {
	if dir == "" {
		return 0
	}
	for _, name := range []string{"power1_average", "power1_input"} {
		if v := readInt(filepath.Join(dir, name)); v > 0 {
			return float64(v) / 1_000_000
		}
	}
	return 0
}
