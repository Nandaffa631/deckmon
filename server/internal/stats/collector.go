//go:build linux

package stats

import (
	"context"
	"log"
	"sync"
	"time"

	"deckmon/internal/config"
)

type Collector struct {
	cfg config.Config

	mu   sync.RWMutex
	snap Snapshot

	lastAt     time.Time
	cpuPrev    cpuTimes
	netPrev    map[string]netCounters
	procPrev   map[int]uint64
	lastProcAt time.Time
	lastProc   []Process

	weatherMu sync.RWMutex
	weather   *Weather
	weatherAt time.Time

	gpu *gpuStatic
}

func New(cfg config.Config) *Collector {
	c := &Collector{
		cfg:      cfg,
		netPrev:  map[string]netCounters{},
		procPrev: map[int]uint64{},
	}
	c.gpu = findGPU()
	c.prime()
	return c
}

func (c *Collector) prime() {
	if v, err := readCPUTimes(); err == nil {
		c.cpuPrev = v
	}
	if v, err := readNetCounters(); err == nil {
		c.netPrev = v
	}
	c.procPrev = readProcTicks()
	c.lastAt = time.Now()
	c.lastProcAt = time.Now()
}

func (c *Collector) Run(ctx context.Context) {
	c.collect()
	t := time.NewTicker(time.Second)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
			c.collect()
		}
	}
}

func (c *Collector) RunWeather(ctx context.Context) {
	if !c.cfg.Weather.Enabled {
		return
	}
	c.refreshWeather(ctx)
	t := time.NewTicker(10 * time.Minute)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
			c.refreshWeather(ctx)
		}
	}
}

func (c *Collector) collect() {
	now := time.Now()
	dt := now.Sub(c.lastAt).Seconds()
	if dt <= 0 {
		dt = 1
	}
	c.lastAt = now

	snap := Snapshot{
		TS:    now.Unix(),
		Host:  readHost(),
		CPU:   c.readCPU(),
		Mem:   readMem(),
		GPU:   c.readGPU(),
		Temps: readTemps(),
		Disks: readDisks(c.cfg.Mounts),
		Net:   c.readNet(dt),
		Media: readMedia(),
	}

	c.weatherMu.RLock()
	snap.Weather = c.weather
	c.weatherMu.RUnlock()

	snap.Processes = c.lastProc
	if now.Sub(c.lastProcAt) >= 2*time.Second {
		procDt := now.Sub(c.lastProcAt).Seconds()
		if procDt <= 0 {
			procDt = 1
		}
		snap.Processes = c.readProcesses(procDt)
		c.lastProc = snap.Processes
		c.lastProcAt = now
	}

	c.mu.Lock()
	c.snap = snap
	c.mu.Unlock()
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
	c.weatherAt = time.Now()
	c.weatherMu.Unlock()
}
