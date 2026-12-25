//go:build windows

package stats

import (
	"bufio"
	"context"
	"encoding/base64"
	"encoding/json"
	"io"
	"log"
	"os"
	"os/exec"
	"sync"
	"syscall"
	"time"
	"unicode/utf16"

	"deckmon/internal/config"
)

// PlayerctlPath is unused on Windows; the dashboard shows nothing playing.
func PlayerctlPath() string { return "" }

type Collector struct {
	cfg config.Config

	mu   sync.RWMutex
	snap Snapshot

	clients *demand

	weatherMu sync.RWMutex
	weather   *Weather

	procPrev   map[int]float64
	procPrevAt int64
}

func New(cfg config.Config) *Collector {
	return &Collector{
		cfg:      cfg,
		clients:  newDemand(),
		procPrev: map[int]float64{},
	}
}

// Run keeps PowerShell alive only while a client is connected: it is by far the
// heaviest thing this server does.
func (c *Collector) Run(ctx context.Context) {
	for c.clients.wait(ctx) {
		streamCtx, stop := context.WithCancel(ctx)
		go func() {
			t := time.NewTicker(5 * time.Second)
			defer t.Stop()
			for {
				select {
				case <-streamCtx.Done():
					return
				case <-t.C:
					if !c.clients.active() {
						stop()
						return
					}
				}
			}
		}()
		c.runStream(streamCtx)
		stop()
		c.reset()
	}
}

// reset drops the old sample so a returning client never sees stale numbers.
func (c *Collector) reset() {
	c.mu.Lock()
	c.snap = Snapshot{}
	c.mu.Unlock()
	c.procPrev = map[int]float64{}
	c.procPrevAt = 0
}

func (c *Collector) RunWeather(ctx context.Context) {
	if !c.cfg.Weather.Enabled {
		return
	}
	weatherLoop(ctx, c.clients, c.refreshWeather)
}

// Snapshot never blocks on PowerShell; TS is 0 until the first sample arrives.
func (c *Collector) Snapshot() Snapshot {
	c.clients.poll()
	return c.Latest()
}

// Subscribe keeps sampling alive and signals every new snapshot.
func (c *Collector) Subscribe() (<-chan struct{}, func()) {
	return c.clients.subscribe()
}

func (c *Collector) Latest() Snapshot {
	c.mu.RLock()
	defer c.mu.RUnlock()
	return c.snap
}

func (c *Collector) refreshWeather(ctx context.Context) {
	w, err := fetchWeather(ctx, c.cfg.Weather)
	if err != nil {
		log.Printf("weather: %v", err)
		return
	}
	c.weatherMu.Lock()
	c.weather = w
	c.weatherMu.Unlock()
}

func (c *Collector) runStream(ctx context.Context) {
	for {
		if ctx.Err() != nil {
			return
		}
		if err := c.stream(ctx); err != nil && ctx.Err() == nil {
			log.Printf("windows collector: %v", err)
		}
		if ctx.Err() != nil {
			return
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(4 * time.Second):
		}
	}
}

func (c *Collector) stream(ctx context.Context) error {
	bin := "powershell.exe"
	if p, err := exec.LookPath("powershell.exe"); err == nil {
		bin = p
	} else if p, err := exec.LookPath("pwsh.exe"); err == nil {
		bin = p
	} else if p, err := exec.LookPath("pwsh"); err == nil {
		bin = p
	}

	cmd := exec.CommandContext(ctx, bin,
		"-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass",
		"-EncodedCommand", encodePowerShell(winPS),
	)
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: 0x08000000}
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		return err
	}
	cmd.Stderr = io.Discard
	if err := cmd.Start(); err != nil {
		return err
	}
	defer func() {
		_ = cmd.Process.Kill()
		_ = cmd.Wait()
	}()

	sc := bufio.NewScanner(stdout)
	sc.Buffer(make([]byte, 64*1024), 1024*1024)
	for sc.Scan() {
		line := sc.Bytes()
		if len(line) == 0 {
			continue
		}
		c.ingest(line)
	}
	return sc.Err()
}

func encodePowerShell(script string) string {
	units := utf16.Encode([]rune(script))
	buf := make([]byte, len(units)*2)
	for i, v := range units {
		buf[i*2] = byte(v)
		buf[i*2+1] = byte(v >> 8)
	}
	return base64.StdEncoding.EncodeToString(buf)
}

type winRaw struct {
	TS   float64 `json:"ts"`
	Host struct {
		Hostname string `json:"hostname"`
		Distro   string `json:"distro"`
		Kernel   string `json:"kernel"`
		Uptime   uint64 `json:"uptime"`
	} `json:"host"`
	CPU struct {
		Model   string    `json:"model"`
		Cores   int       `json:"cores"`
		Threads int       `json:"threads"`
		Usage   float64   `json:"usage"`
		PerCore []float64 `json:"perCore"`
		FreqMHz int       `json:"freqMHz"`
		TempC   float64   `json:"tempC"`
	} `json:"cpu"`
	Mem struct {
		Total       float64 `json:"total"`
		Used        float64 `json:"used"`
		Available   float64 `json:"available"`
		Percent     float64 `json:"percent"`
		SwapTotal   float64 `json:"swapTotal"`
		SwapUsed    float64 `json:"swapUsed"`
		SwapPercent float64 `json:"swapPercent"`
	} `json:"mem"`
	GPU *struct {
		Name      string  `json:"name"`
		Usage     float64 `json:"usage"`
		VRAMTotal float64 `json:"vramTotal"`
	} `json:"gpu"`
	Disks []struct {
		Label string  `json:"label"`
		Mount string  `json:"mount"`
		Total float64 `json:"total"`
		Used  float64 `json:"used"`
		Free  float64 `json:"free"`
	} `json:"disks"`
	Net struct {
		Interfaces []struct {
			Name      string  `json:"name"`
			Up        bool    `json:"up"`
			IP        string  `json:"ip"`
			RxBps     float64 `json:"rxBps"`
			TxBps     float64 `json:"txBps"`
			SpeedMbps float64 `json:"speedMbps"`
			Signal    float64 `json:"signal"`
		} `json:"interfaces"`
	} `json:"net"`
	Processes []struct {
		PID    int     `json:"pid"`
		Name   string  `json:"name"`
		CPUSec float64 `json:"cpuSec"`
		MemMB  float64 `json:"memMB"`
	} `json:"processes"`
}

func (c *Collector) ingest(line []byte) {
	var raw winRaw
	if err := json.Unmarshal(line, &raw); err != nil {
		return
	}

	now := int64(raw.TS)
	if now == 0 {
		now = time.Now().Unix()
	}

	snap := Snapshot{TS: now}
	snap.Host = Host{
		Hostname: raw.Host.Hostname,
		Distro:   raw.Host.Distro,
		Kernel:   raw.Host.Kernel,
		OS:       "windows",
		Uptime:   raw.Host.Uptime,
	}
	if snap.Host.Hostname == "" {
		snap.Host.Hostname, _ = os.Hostname()
	}

	snap.CPU = CPU{
		Model:   raw.CPU.Model,
		Cores:   raw.CPU.Cores,
		Threads: raw.CPU.Threads,
		Usage:   clampPct(raw.CPU.Usage),
		PerCore: make([]float64, 0, len(raw.CPU.PerCore)),
		FreqMHz: raw.CPU.FreqMHz,
		TempC:   raw.CPU.TempC,
	}
	for _, v := range raw.CPU.PerCore {
		snap.CPU.PerCore = append(snap.CPU.PerCore, clampPct(v))
	}

	snap.Mem = Mem{
		Total:       uint64(raw.Mem.Total),
		Used:        uint64(raw.Mem.Used),
		Available:   uint64(raw.Mem.Available),
		Percent:     clampPct(raw.Mem.Percent),
		SwapTotal:   uint64(raw.Mem.SwapTotal),
		SwapUsed:    uint64(raw.Mem.SwapUsed),
		SwapPercent: clampPct(raw.Mem.SwapPercent),
	}

	if raw.GPU != nil && raw.GPU.Name != "" {
		snap.GPU = &GPU{
			Name:      raw.GPU.Name,
			Usage:     clampPct(raw.GPU.Usage),
			VRAMTotal: uint64(raw.GPU.VRAMTotal),
		}
	}

	if raw.CPU.TempC > 0 {
		snap.Temps = append(snap.Temps, Temp{Label: "CPU", Value: raw.CPU.TempC, Chip: "acpi"})
	}
	if snap.GPU != nil {
		snap.Temps = append(snap.Temps, Temp{Label: "GPU", Value: snap.GPU.TempC, Chip: "gpu"})
	}

	for _, d := range raw.Disks {
		total := uint64(d.Total)
		free := uint64(d.Free)
		if free > total {
			free = total
		}
		pct := 0.0
		if total > 0 {
			pct = float64(total-free) / float64(total) * 100
		}
		snap.Disks = append(snap.Disks, Disk{
			Label:   d.Label,
			Mount:   d.Mount,
			Total:   total,
			Used:    uint64(d.Used),
			Free:    free,
			Percent: pct,
		})
	}

	for _, n := range raw.Net.Interfaces {
		snap.Net.Interfaces = append(snap.Net.Interfaces, NetIface{
			Name:      n.Name,
			Up:        n.Up,
			IP:        n.IP,
			RxBps:     n.RxBps,
			TxBps:     n.TxBps,
			SpeedMbps: int(n.SpeedMbps),
			Signal:    int(n.Signal),
		})
		snap.Net.RxBps += n.RxBps
		snap.Net.TxBps += n.TxBps
	}

	snap.Processes = c.processes(raw.Processes, now, snap.CPU.Threads)

	snap.Media = Media{}

	c.weatherMu.RLock()
	snap.Weather = c.weather
	c.weatherMu.RUnlock()

	c.mu.Lock()
	c.snap = snap
	c.mu.Unlock()
	c.clients.publish()
}

func (c *Collector) processes(raw []struct {
	PID    int     `json:"pid"`
	Name   string  `json:"name"`
	CPUSec float64 `json:"cpuSec"`
	MemMB  float64 `json:"memMB"`
}, now int64, threads int) []Process {
	if threads <= 0 {
		threads = 1
	}
	dt := float64(now - c.procPrevAt)
	if c.procPrevAt == 0 || dt <= 0 || dt > 30 {
		dt = 1
	}

	out := make([]procSample, 0, len(raw))
	current := make(map[int]float64, len(raw))
	for _, p := range raw {
		current[p.PID] = p.CPUSec
		cpu := 0.0
		if prev, ok := c.procPrev[p.PID]; ok && p.CPUSec >= prev {
			cpu = (p.CPUSec - prev) / dt * 100 / float64(threads)
		}
		if cpu < 0.05 && p.MemMB < 1 {
			continue
		}
		out = append(out, procSample{Process: Process{
			PID:   p.PID,
			Name:  p.Name,
			CPU:   cpu,
			MemMB: p.MemMB,
		}})
	}
	c.procPrev = current
	c.procPrevAt = now

	return busiest(out, 5)
}

func clampPct(v float64) float64 {
	if v < 0 {
		return 0
	}
	if v > 100 {
		return 100
	}
	return v
}

const winPS = `
[Console]::OutputEncoding=[Text.Encoding]::UTF8
$ErrorActionPreference='SilentlyContinue'
while ($true) {
  $now=[DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
  $os=Get-CimInstance Win32_OperatingSystem
  $cpuInfo=@(Get-CimInstance Win32_Processor)[0]
  $perf=@(Get-CimInstance Win32_PerfFormattedData_PerfOS_Processor)
  $total=$null
  $perCore=@()
  foreach ($p in $perf) {
    if ($p.Name -eq '_Total') { $total=$p.PercentProcessorTime }
    elseif ($p.Name -match '^[0-9]+$') { $perCore += [double]$p.PercentProcessorTime }
  }
  if ($null -eq $total) { $total=0 }
  $cpuTemp=0.0
  $thermal=@(Get-CimInstance -Namespace root/wmi -ClassName MSAcpi_ThermalZoneTemperature)
  if ($thermal.Count -gt 0) { $cpuTemp=[math]::Round(($thermal[0].CurrentTemperature/10.0)-273.15,1) }

  $totalKB=[double]$os.TotalVisibleMemorySize
  $freeKB=[double]$os.FreePhysicalMemory
  $memTotal=$totalKB*1024
  $memFree=$freeKB*1024
  $memUsed=$memTotal-$memFree
  $memPct=0.0
  if ($memTotal -gt 0) { $memPct=[math]::Round($memUsed/$memTotal*100,1) }
  $swapTotal=0.0
  $swapUsed=0.0
  foreach ($pf in @(Get-CimInstance Win32_PageFileUsage)) {
    $swapTotal += [double]$pf.AllocatedBaseSize*1MB
    $swapUsed += [double]$pf.CurrentUsage*1MB
  }
  $swapPct=0.0
  if ($swapTotal -gt 0) { $swapPct=[math]::Round($swapUsed/$swapTotal*100,1) }

  $gpuName=''
  $vram=0.0
  $gpuUse=0.0
  $vc=@(Get-CimInstance Win32_VideoController)
  foreach ($v in $vc) {
    if ($v.Name -notmatch 'Basic|Remote|Virtual|Parsec' -and $v.AdapterRAM -gt 0) { $gpuName=[string]$v.Name; $vram=[double]$v.AdapterRAM; break }
  }
  if ($gpuName -ne '') {
    $keys=@(Get-ItemProperty 'HKLM:\SYSTEM\CurrentControlSet\Control\Class\{4d36e968-e325-11ce-bfc1-08002be10318}\0*' -Name 'HardwareInformation.qwMemorySize')
    foreach ($k in $keys) {
      $m=[double]$k.'HardwareInformation.qwMemorySize'
      if ($m -gt $vram) { $vram=$m }
    }
    $eng=@(Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUEngine)
    $sum=0.0
    foreach ($e in $eng) {
      if ($e.Name -match 'engtype_3D') { $sum += [double]$e.UtilizationPercentage }
    }
    if ($sum -gt 100) { $sum=100 }
    $gpuUse=[math]::Round($sum,0)
  }

  $disks=@()
  foreach ($d in @(Get-CimInstance Win32_LogicalDisk -Filter 'DriveType=3')) {
    $label=[string]$d.VolumeName
    if ($label -eq '') { $label=[string]$d.DeviceID }
    $disks += [ordered]@{ label=$label; mount=[string]$d.DeviceID; total=[double]$d.Size; used=[double]($d.Size-$d.FreeSpace); free=[double]$d.FreeSpace }
  }

  $adapters=@(Get-NetAdapter)
  $ipList=@(Get-NetIPAddress -AddressFamily IPv4)
  $netStats=@(Get-CimInstance Win32_PerfFormattedData_Tcpip_NetworkInterface)
  $ifs=@()
  foreach ($s in $netStats) {
    $name=[string]$s.Name
    $rx=[double]$s.BytesReceivedPerSec
    $tx=[double]$s.BytesSentPerSec
    $ad=$null
    foreach ($a in $adapters) { if ($a.Name -eq $name) { $ad=$a; break } }
    if ($null -eq $ad -and $rx -le 0 -and $tx -le 0) { continue }
    $ip=''
    foreach ($i in $ipList) { if ($i.InterfaceAlias -eq $name) { $ip=[string]$i.IPAddress; break } }
    $up=$false
    if ($null -ne $ad -and $ad.Status -eq 'Up') { $up=$true }
    $ifs += [ordered]@{ name=$name; up=$up; ip=$ip; rxBps=$rx; txBps=$tx; speedMbps=0; signal=0 }
  }

  $procs=@()
  foreach ($p in @(Get-Process | Sort-Object CPU -Descending | Select-Object -First 10)) {
    $sec=0.0
    if ($null -ne $p.CPU) { $sec=[double]$p.CPU }
    $procs += [ordered]@{ pid=$p.Id; name=[string]$p.ProcessName; cpuSec=$sec; memMB=[math]::Round($p.WorkingSet64/1MB,1) }
  }

  $out=[ordered]@{
    ts=$now
    host=[ordered]@{ hostname=[string]$env:COMPUTERNAME; distro=[string]$os.Caption; kernel=[string]$os.Version; uptime=[uint64]((Get-Date)-$os.LastBootUpTime).TotalSeconds }
    cpu=[ordered]@{ model=([string]$cpuInfo.Name).Trim(); cores=[int]$cpuInfo.NumberOfCores; threads=[int]$cpuInfo.NumberOfLogicalProcessors; usage=[double]$total; perCore=$perCore; freqMHz=[int]$cpuInfo.CurrentClockSpeed; tempC=$cpuTemp }
    mem=[ordered]@{ total=$memTotal; used=$memUsed; available=$memFree; percent=$memPct; swapTotal=$swapTotal; swapUsed=$swapUsed; swapPercent=$swapPct }
    gpu=[ordered]@{ name=$gpuName; usage=$gpuUse; vramTotal=$vram }
    disks=$disks
    net=[ordered]@{ interfaces=$ifs }
    processes=$procs
  }
  $out | ConvertTo-Json -Compress -Depth 6
  Start-Sleep -Milliseconds 2000
}
`
