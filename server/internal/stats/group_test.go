package stats

import "testing"

func TestBusiestSumsByName(t *testing.T) {
	p := func(pid int, name string, cpu, mem, shared float64) procSample {
		return procSample{Process{PID: pid, Name: name, CPU: cpu, MemMB: mem}, shared}
	}
	got := busiest([]procSample{
		p(9, "cinnamon", 4, 300, 100),
		p(2, "code", 6, 900, 0),
		p(5, "cinnamon", 3, 150, 80),
		p(7, "idle", 0, 10, 0),
	}, 2)
	want := []Process{
		// 300 + 150, less the 80 the two share
		{PID: 5, Name: "cinnamon", CPU: 7, MemMB: 370},
		{PID: 2, Name: "code", CPU: 6, MemMB: 900},
	}
	if len(got) != len(want) {
		t.Fatalf("got %+v", got)
	}
	for i := range want {
		if got[i] != want[i] {
			t.Errorf("row %d: got %+v, want %+v", i, got[i], want[i])
		}
	}
}
