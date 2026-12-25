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

	clients   *demand
	collectMu sync.Mutex // one sampler at a time; guards the *Prev fields

	lastAt     time.Time
	cpuPrev    cpuTimes
	netPrev    map[string]netCounters
	procPrev   map[int]uint64
	lastProcAt time.Time
	lastProc   []Process

	weatherMu sync.RWMutex
	weather   *Weather

	gpu *gpuStatic
}

func New(cfg config.Config) *Collector {
	c := &Collector{
		cfg:      cfg,
		clients:  newDemand(),
		netPrev:  map[string]netCounters{},
		procPrev: map[int]uint64{},
	}
	c.gpu = findGPU()
	return c
}

// prime reads the counters that rates are measured against.
func (c *Collector) prime() {
	if v, err := readCPUTimes(); err == nil {
		c.cpuPrev = v
	}
	if v, err := readNetCounters(); err == nil {
		c.netPrev = v
	}
	c.procPrev = readProcTicks()
	c.lastAt = time.Now()
	c.lastProcAt = c.lastAt
	c.lastProc = nil
}

// Run samples once a second while a client is connected and sleeps otherwise.
// The second counts from the end of a sample, so a slow one on a busy PC is
// followed by a pause and not straight away by the next.
func (c *Collector) Run(ctx context.Context) {
	for c.clients.wait(ctx) {
		for c.clients.active() {
			c.sample()
			select {
			case <-ctx.Done():
				return
			case <-time.After(time.Second):
			}
		}
	}
}

// sample takes a new snapshot unless the current one is fresh. After an idle
// spell it measures over a short window so the first answer comes quickly.
func (c *Collector) sample() {
	c.collectMu.Lock()
	defer c.collectMu.Unlock()
	age := time.Since(c.lastAt)
	switch {
	case age < 900*time.Millisecond:
		return
	case age > 3*time.Second:
		c.prime()
		time.Sleep(150 * time.Millisecond)
		c.lastProcAt = c.lastProcAt.Add(-2 * time.Second) // forces a process scan now
	}
	c.collect()
	c.clients.publish()
}

// Snapshot returns a current sample for a one-off request.
func (c *Collector) Snapshot() Snapshot {
	c.clients.poll()
	c.sample()
	return c.latest()
}

// Subscribe keeps sampling alive and signals every new snapshot.
func (c *Collector) Subscribe() (<-chan struct{}, func()) {
	return c.clients.subscribe()
}

// Latest is the sample a subscriber was just told about. It never samples: only
// Run and one-off requests do.
func (c *Collector) Latest() Snapshot {
	return c.latest()
}

func (c *Collector) latest() Snapshot {
	c.mu.RLock()
	defer c.mu.RUnlock()
	return c.snap
}

func (c *Collector) RunWeather(ctx context.Context) {
	if !c.cfg.Weather.Enabled {
		return
	}
	weatherLoop(ctx, c.clients, c.refreshWeather)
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
		if c.lastProc == nil {
			procDt -= 2 // undo the forcing offset
		}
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
