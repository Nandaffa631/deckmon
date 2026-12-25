package stats

import (
	"context"
	"sync"
	"time"
)

// A client that only polls /api/stats counts as present for this long.
const pollLinger = 10 * time.Second

// demand tracks whether anyone is looking, so nothing is sampled for an empty
// room. Streams subscribe; pollers just leave a timestamp.
type demand struct {
	mu     sync.Mutex
	subs   map[chan struct{}]struct{}
	polled time.Time
	woke   chan struct{} // closed, then replaced, whenever a client shows up
}

func newDemand() *demand {
	return &demand{subs: map[chan struct{}]struct{}{}, woke: make(chan struct{})}
}

func (d *demand) signalLocked() {
	close(d.woke)
	d.woke = make(chan struct{})
}

// subscribe returns a channel that receives after each new sample.
func (d *demand) subscribe() (<-chan struct{}, func()) {
	ch := make(chan struct{}, 1)
	d.mu.Lock()
	defer d.mu.Unlock()
	d.subs[ch] = struct{}{}
	d.signalLocked()
	return ch, func() {
		d.mu.Lock()
		delete(d.subs, ch)
		d.mu.Unlock()
	}
}

func (d *demand) poll() {
	d.mu.Lock()
	defer d.mu.Unlock()
	d.polled = time.Now()
	d.signalLocked()
}

func (d *demand) activeLocked() bool {
	return len(d.subs) > 0 || (!d.polled.IsZero() && time.Since(d.polled) < pollLinger)
}

func (d *demand) active() bool {
	d.mu.Lock()
	defer d.mu.Unlock()
	return d.activeLocked()
}

// wait blocks until somebody is there. It returns false when ctx ends.
func (d *demand) wait(ctx context.Context) bool {
	for {
		d.mu.Lock()
		if d.activeLocked() {
			d.mu.Unlock()
			return ctx.Err() == nil
		}
		woke := d.woke
		d.mu.Unlock()
		select {
		case <-ctx.Done():
			return false
		case <-woke:
		}
	}
}

func (d *demand) publish() {
	d.mu.Lock()
	defer d.mu.Unlock()
	for ch := range d.subs {
		select {
		case ch <- struct{}{}:
		default:
		}
	}
}
