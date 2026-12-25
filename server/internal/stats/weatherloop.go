package stats

import (
	"context"
	"time"
)

const weatherEvery = 10 * time.Minute

// weatherLoop refreshes while a client is present, at most every ten minutes.
func weatherLoop(ctx context.Context, d *demand, refresh func(context.Context)) {
	var last time.Time
	for d.wait(ctx) {
		if last.IsZero() || time.Since(last) >= weatherEvery {
			last = time.Now()
			refresh(ctx)
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(time.Until(last.Add(weatherEvery))):
		}
	}
}
