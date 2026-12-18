package stats

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"time"

	"deckmon/internal/config"
)

type openMeteo struct {
	Current struct {
		Temperature2m       float64 `json:"temperature_2m"`
		RelativeHumidity2m  int     `json:"relative_humidity_2m"`
		ApparentTemperature float64 `json:"apparent_temperature"`
		IsDay               int     `json:"is_day"`
		WeatherCode         int     `json:"weather_code"`
		WindSpeed10m        float64 `json:"wind_speed_10m"`
	} `json:"current"`
	Daily struct {
		Sunrise []string `json:"sunrise"`
		Sunset  []string `json:"sunset"`
	} `json:"daily"`
}

func fetchWeather(ctx context.Context, cfg config.Weather) (*Weather, error) {
	if cfg.Label == "" {
		cfg.Label = "LOCAL"
	}
	u := fmt.Sprintf(
		"https://api.open-meteo.com/v1/forecast?latitude=%.4f&longitude=%.4f"+
			"&current=temperature_2m,relative_humidity_2m,apparent_temperature,is_day,weather_code,wind_speed_10m"+
			"&daily=sunrise,sunset&timezone=auto&forecast_days=1",
		cfg.Lat, cfg.Lon,
	)
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, u, nil)
	if err != nil {
		return nil, err
	}
	client := &http.Client{Timeout: 8 * time.Second}
	resp, err := client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("open-meteo status %s", resp.Status)
	}
	var om openMeteo
	if err := json.NewDecoder(resp.Body).Decode(&om); err != nil {
		return nil, err
	}

	w := &Weather{
		TempC:    om.Current.Temperature2m,
		FeelsC:   om.Current.ApparentTemperature,
		Humidity: om.Current.RelativeHumidity2m,
		Code:     om.Current.WeatherCode,
		Label:    weatherLabel(om.Current.WeatherCode),
		IsDay:    om.Current.IsDay == 1,
		WindKph:  om.Current.WindSpeed10m,
		Updated:  time.Now().Unix(),
		Location: cfg.Label,
	}
	if len(om.Daily.Sunrise) > 0 {
		w.Sunrise = clockPart(om.Daily.Sunrise[0])
	}
	if len(om.Daily.Sunset) > 0 {
		w.Sunset = clockPart(om.Daily.Sunset[0])
	}
	return w, nil
}

func clockPart(iso string) string {
	if i := strings.Index(iso, "T"); i >= 0 && len(iso) >= i+6 {
		return iso[i+1 : i+6]
	}
	return iso
}

func weatherLabel(code int) string {
	switch code {
	case 0:
		return "CLEAR"
	case 1:
		return "MAINLY CLEAR"
	case 2:
		return "PARTLY CLOUDY"
	case 3:
		return "OVERCAST"
	case 45, 48:
		return "FOG"
	case 51, 53, 55:
		return "DRIZZLE"
	case 56, 57:
		return "FREEZING DRIZZLE"
	case 61, 63, 65:
		return "RAIN"
	case 66, 67:
		return "FREEZING RAIN"
	case 71, 73, 75, 77:
		return "SNOW"
	case 80, 81, 82:
		return "RAIN SHOWERS"
	case 85, 86:
		return "SNOW SHOWERS"
	case 95:
		return "THUNDERSTORM"
	case 96, 99:
		return "THUNDERSTORM"
	default:
		return "UNKNOWN"
	}
}
