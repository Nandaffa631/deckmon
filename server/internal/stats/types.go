package stats

type Snapshot struct {
	TS        int64     `json:"ts"`
	Host      Host      `json:"host"`
	CPU       CPU       `json:"cpu"`
	Mem       Mem       `json:"mem"`
	GPU       *GPU      `json:"gpu,omitempty"`
	Temps     []Temp    `json:"temps"`
	Disks     []Disk    `json:"disks"`
	Net       Net       `json:"net"`
	Media     Media     `json:"media"`
	Weather   *Weather  `json:"weather,omitempty"`
	Processes []Process `json:"processes"`
	// Wallpaper is the backdrop revision; empty means use the built-in one.
	Wallpaper string `json:"wallpaper"`
}

type Host struct {
	Hostname string `json:"hostname"`
	Distro   string `json:"distro"`
	Kernel   string `json:"kernel"`
	OS       string `json:"os"`
	Uptime   uint64 `json:"uptime"`
}

type CPU struct {
	Model   string     `json:"model"`
	Cores   int        `json:"cores"`
	Threads int        `json:"threads"`
	Usage   float64    `json:"usage"`
	PerCore []float64  `json:"perCore"`
	Load    [3]float64 `json:"load"`
	FreqMHz int        `json:"freqMHz"`
	TempC   float64    `json:"tempC"`
}

type Mem struct {
	Total       uint64  `json:"total"`
	Used        uint64  `json:"used"`
	Available   uint64  `json:"available"`
	Percent     float64 `json:"percent"`
	SwapTotal   uint64  `json:"swapTotal"`
	SwapUsed    uint64  `json:"swapUsed"`
	SwapPercent float64 `json:"swapPercent"`
}

type GPU struct {
	Name      string  `json:"name"`
	Usage     float64 `json:"usage"`
	MemUsage  float64 `json:"memUsage"`
	VRAMUsed  uint64  `json:"vramUsed"`
	VRAMTotal uint64  `json:"vramTotal"`
	TempC     float64 `json:"tempC"`
	FanRPM    int     `json:"fanRPM"`
	PowerW    float64 `json:"powerW"`
	CoreMHz   int     `json:"coreMHz"`
	MemMHz    int     `json:"memMHz"`
}

type Temp struct {
	Label string  `json:"label"`
	Value float64 `json:"value"`
	Max   float64 `json:"max,omitempty"`
	Chip  string  `json:"chip"`
}

type Disk struct {
	Label   string  `json:"label"`
	Mount   string  `json:"mount"`
	Total   uint64  `json:"total"`
	Used    uint64  `json:"used"`
	Free    uint64  `json:"free"`
	Percent float64 `json:"percent"`
}

type Net struct {
	Interfaces []NetIface `json:"interfaces"`
	RxBps      float64    `json:"rxBps"`
	TxBps      float64    `json:"txBps"`
	RxTotal    uint64     `json:"rxTotal"`
	TxTotal    uint64     `json:"txTotal"`
}

type NetIface struct {
	Name      string  `json:"name"`
	Up        bool    `json:"up"`
	IP        string  `json:"ip"`
	RxBps     float64 `json:"rxBps"`
	TxBps     float64 `json:"txBps"`
	RxTotal   uint64  `json:"rxTotal"`
	TxTotal   uint64  `json:"txTotal"`
	SpeedMbps int     `json:"speedMbps"`
	Signal    int     `json:"signal"`
}

type Media struct {
	Available bool   `json:"available"`
	Status    string `json:"status"`
	Title     string `json:"title"`
	Artist    string `json:"artist"`
	Album     string `json:"album"`
	ArtURL    string `json:"artUrl"`
	Player    string `json:"player"`
}

type Weather struct {
	TempC    float64 `json:"tempC"`
	FeelsC   float64 `json:"feelsC"`
	Humidity int     `json:"humidity"`
	Code     int     `json:"code"`
	Label    string  `json:"label"`
	IsDay    bool    `json:"isDay"`
	WindKph  float64 `json:"windKph"`
	Sunrise  string  `json:"sunrise"`
	Sunset   string  `json:"sunset"`
	Updated  int64   `json:"updated"`
	Location string  `json:"location"`
}

type Process struct {
	PID   int     `json:"pid"`
	Name  string  `json:"name"`
	CPU   float64 `json:"cpu"`
	MemMB float64 `json:"memMB"`
}
