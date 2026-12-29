"""Çalıştırma: pip install pytest numpy xarray && pytest tests"""
import sys
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import pytest
import xarray as xr

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
import fetch_cmems as f  # noqa: E402

NOW = datetime(2026, 12, 28, 13, 15, tzinfo=timezone.utc)
SPOTS = {"a": {"lat": 41.05, "lon": 29.05}, "b": {"lat": 40.95, "lon": 28.90}}


def grid(variables, step=0.005, hours=39, land=None):
    lat, lon = np.arange(40.8, 41.35, step), np.arange(28.65, 29.35, step)
    t = np.datetime64("2026-12-28T11:00") + np.arange(hours) * np.timedelta64(1, "h")
    out = {}
    for name, value in variables.items():
        a = np.full((hours, lat.size, lon.size), float(value))
        if land is not None:
            a[:, np.broadcast_to(land(lat[:, None], lon[None, :]), a.shape[1:])] = np.nan
        out[name] = (("time", "latitude", "longitude"), a)
    return xr.Dataset(out, {"time": t.astype("datetime64[ns]"), "latitude": lat, "longitude": lon})


def full():
    return {
        "current": {"mrm": grid({"uo": 0.0, "vo": -0.5}), "blk": grid({"uo": 0.3, "vo": 0.0}, 0.025)},
        "temperature": {"mrm": grid({"thetao": 11.0}), "blk": grid({"thetao": 9.0}, 0.025)},
        "salinity": {"mrm": grid({"so": 18.3}), "blk": grid({"so": 18.0}, 0.025)},
    }


def none():
    return {g: {"mrm": None, "blk": None} for g in f.GROUPS}


def test_reads_all_spots_from_app():
    spots = f.load_spots((ROOT / "index.html").read_text(encoding="utf-8"))
    assert len(spots) == 32
    assert spots["kuleli"] == {"lat": 41.0581, "lon": 29.0520}


def test_fresh_run_covers_next_24_hours_from_fine_model():
    out = f.build_output(SPOTS, full(), None, {}, NOW)
    a = out["spots"]["a"]
    assert a["src"]["current"]["model"] == "mrm"
    assert a["hourly"][2] == {"time": "2026-12-28T13:00", "cur_ms": 0.5, "cur_deg": 180, "cur_max_ms": 0.5, "sea_temp_c": 11.0, "salinity_psu": 18.3}
    assert a["hourly"][-1]["time"] >= "2026-12-29T19:00"
    assert out["status"]["current"] == {"ok": True, "updated_utc": "2026-12-28T13:15:00Z", "spots": 2}


def test_uses_coarse_model_where_fine_model_has_no_water_nearby():
    d = full()
    d["current"]["mrm"] = grid({"uo": 0.0, "vo": -0.5}, land=lambda la, lo: la < 41.0)
    out = f.build_output(SPOTS, d, None, {}, NOW)
    assert out["spots"]["a"]["src"]["current"]["model"] == "mrm"
    assert out["spots"]["b"]["src"]["current"]["model"] == "blk"


def test_failed_run_keeps_previous_forecast_and_its_real_age():
    first = f.build_output(SPOTS, full(), None, {}, NOW)
    later = datetime(2026, 12, 28, 19, 15, tzinfo=timezone.utc)
    out = f.build_output(SPOTS, none(), None, first, later)
    hours = out["spots"]["a"]["hourly"]
    assert hours[0]["time"] == "2026-12-28T18:00" and hours[0]["cur_ms"] == 0.5
    assert out["status"]["current"]["ok"] is False
    assert out["status"]["current"]["updated_utc"] == "2026-12-28T13:15:00Z"


def test_previous_fine_forecast_beats_new_coarse_one():
    first = f.build_output(SPOTS, full(), None, {}, NOW)
    d = full()
    d["current"]["mrm"] = None
    out = f.build_output(SPOTS, d, None, first, NOW)
    assert out["spots"]["a"]["src"]["current"]["carried"] is True
    assert out["spots"]["a"]["hourly"][3]["cur_deg"] == 180


def test_retries_then_succeeds():
    calls = []

    def flaky(**kw):
        calls.append(kw["dataset_id"])
        if len(calls) < 3:
            raise TimeoutError()
        return grid({"so": 18})

    assert f.open_loaded(["x"], ["so"], "a", "b", wait=0, opener=flaky) is not None
    assert len(calls) == 3


def test_total_failure_leaves_file_untouched(tmp_path, monkeypatch):
    target = tmp_path / "marine.json"
    target.write_text('{"zones":{}}')
    monkeypatch.setattr(f, "OUT", target)
    monkeypatch.setattr(f, "open_loaded", lambda *a, **k: None)
    with pytest.raises(SystemExit):
        f.main()
    assert target.read_text() == '{"zones":{}}'


def test_deep_temperature_by_level_only_where_water_is_deep():
    def opener(**kw):
        top = grid({"thetao": 0.0}, land=lambda la, lo: la < 41.0)
        z = np.array([9.0, 10.0, 12.0, 15.0, 18.0, 20.0, 21.0])
        return top.expand_dims(depth=z) + xr.DataArray(z / 2, dims="depth")

    d = full()
    d["deep"] = {"mrm": f.open_deep(["x"], "a", "b", wait=0, opener=opener)}
    out = f.build_output(SPOTS, d, None, {}, NOW)
    h = out["spots"]["a"]["hourly"][2]
    assert (h["t10_c"], h["t15_c"], h["t20_c"], h["sea_temp_c"]) == (5.0, 7.5, 10.0, 11.0)
    assert "deep" not in out["spots"]["b"]["src"] and "t20_c" not in out["spots"]["b"]["hourly"][2]
    assert out["status"]["deep"]["spots"] == 1


def test_main_flow_is_the_fastest_water_within_one_km():
    d = full()
    ds = d["current"]["mrm"]
    ds["vo"] = ds["vo"].where(abs(ds["latitude"] - 41.055) > 0.001, -1.2)  # meradan 0,55 km kuzeyde hızlı şerit
    ds["vo"] = ds["vo"].where(abs(ds["latitude"] - 41.07) > 0.001, -2.0)  # 2,2 km: sayılmaz
    h = f.build_output(SPOTS, d, None, {}, NOW)["spots"]["a"]["hourly"][2]
    assert h["cur_ms"] == 0.5 and h["cur_max_ms"] == 1.2
    d["current"]["mrm"] = None
    assert "cur_max_ms" not in f.build_output(SPOTS, d, None, {}, NOW)["spots"]["a"]["hourly"][2]
