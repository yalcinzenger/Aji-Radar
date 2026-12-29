"""Copernicus Marine tahminlerini her mera için ayrı ayrı çekip marine.json üretir.

- Mera koordinatları index.html içindeki RAW_SPOTS listesinden okunur; tek kaynak orasıdır.
- Önce 500 m'lik Marmara/Boğaz modeli, meraya yakın hücresi yoksa 2,5 km'lik Karadeniz modeli kullanılır.
- Bir veri seti açılamazsa birkaç kez denenir; yine olmazsa önceki marine.json'daki
  hâlâ geçerli saatler korunur ve "status" alanında verinin gerçek yaşı yazılır.
"""
import json
import math
import re
import sys
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

import numpy as np
import xarray as xr

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "marine.json"

# Eski uygulama sürümleri için korunan 4 bölge ve yeni sürümün yedeği
ZONES = {
    "kuzey_bogaz": {"lat": 41.23, "lon": 29.11, "label": "Kuzey Boğaz / Karadeniz Çıkışı"},
    "orta_bogaz":  {"lat": 41.08, "lon": 29.06, "label": "Orta Boğaz (Emirgan - Kuleli)"},
    "guney_bogaz": {"lat": 41.02, "lon": 29.00, "label": "Güney Boğaz (Kabataş - Üsküdar)"},
    "marmara":     {"lat": 40.95, "lon": 28.88, "label": "Marmara Kıyıları (Bakırköy - Yenikapı)"},
}

# Her veri grubu için adaylar: (kaynak adı, veri seti kimlikleri, en fazla uzaklık km)
GROUPS = {
    "current": (["uo", "vo"], [
        ("mrm", ["cmems_mod_blk_phy-cur_anfc_mrm-500m_PT1H-i"], 1.5),
        ("blk", ["cmems_mod_blk_phy-cur_anfc_2.5km_PT1H-m"], 6.0),
    ]),
    "temperature": (["thetao"], [
        ("mrm", ["cmems_mod_blk_phy-temp_anfc_mrm-500m_PT1H-i",
                 "cmems_mod_blk_phy-tem_anfc_mrm-500m_PT1H-i"], 1.5),
        ("blk", ["cmems_mod_blk_phy-temp_anfc_2.5km_PT1H-m"], 6.0),
    ]),
    "salinity": (["so"], [
        ("mrm", ["cmems_mod_blk_phy-sal_anfc_mrm-500m_PT1H-i"], 1.5),
        ("blk", ["cmems_mod_blk_phy-sal_anfc_2.5km_PT1H-m"], 6.0),
    ]),
}
# Sıcak alt su için: meranın önünde 20 m derinliği olan en yakın hücrede üç derinlik
DEEP_LEVELS = {"t10_c": 10.0, "t15_c": 15.0, "t20_c": 20.0}
GROUPS["deep"] = (["t20_c", "t15_c", "t10_c"], [("mrm", GROUPS["temperature"][1][0][1], 1.5)])
CHL_ID = "cmems_obs-oc_blk_bgc-plankton_nrt_l4-gapfree-multi-1km_P1D"
FIELDS = {
    "current": ("cur_ms", "cur_deg", "cur_max_ms"),
    "temperature": ("sea_temp_c",),
    "salinity": ("salinity_psu",),
    "deep": ("t20_c", "t15_c", "t10_c"),
}


def load_spots(html):
    block = re.search(r"var RAW_SPOTS = \[(.*?)\n\];", html, re.S)
    rows = re.findall(r"\['(\w+)','[^']*','[^']*','\w+',([\d.]+),([\d.]+),", block.group(1)) if block else []
    if not rows:
        raise SystemExit("index.html içinde RAW_SPOTS okunamadı; mera koordinatları olmadan veri çekilemez.")
    return {sid: {"lat": float(lat), "lon": float(lon)} for sid, lat, lon in rows}


def open_loaded(ids, variables, start, end, depth=(0.0, 5.0), tries=3, wait=20, opener=None):
    """Veriyi açar ve belleğe indirir. (0, 5) aralığında en üst katmanı alır. Başarısızsa None döner."""
    if opener is None:
        import copernicusmarine
        opener = copernicusmarine.open_dataset
    kwargs = dict(
        variables=variables,
        minimum_longitude=28.65, maximum_longitude=29.35,
        minimum_latitude=40.80, maximum_latitude=41.35,
        start_datetime=start, end_datetime=end,
    )
    if depth:
        kwargs.update(minimum_depth=depth[0], maximum_depth=depth[1])
    for attempt in range(1, tries + 1):
        for dataset_id in ids:
            try:
                ds = opener(dataset_id=dataset_id, **kwargs)
                if "depth" in ds.dims and depth == (0.0, 5.0):
                    ds = ds.isel(depth=0)
                ds = ds.load()
                if ds.sizes.get("time", 0) > 0:
                    return ds
                print(f"[UYARI] {dataset_id}: zaman aralığında veri yok")
            except Exception as e:
                print(f"[UYARI] {dataset_id} açılamadı (deneme {attempt}/{tries}): {type(e).__name__}: {e}")
        if attempt < tries:
            time.sleep(wait * attempt)
    return None


def open_deep(ids, start, end, **kw):
    """10, 15 ve 20 metredeki sıcaklığı ayrı değişkenler olarak döndürür."""
    ds = open_loaded(ids, ["thetao"], start, end, depth=(9.0, 21.0), **kw)
    if ds is None or "depth" not in ds.dims:
        return None
    levels = {name: ds["thetao"].sel(depth=z, method="nearest") for name, z in DEEP_LEVELS.items()}
    if any(abs(float(a["depth"]) - DEEP_LEVELS[n]) > 1.0 for n, a in levels.items()):
        return None
    return xr.Dataset({name: a.drop_vars("depth") for name, a in levels.items()})


def cell_distances(ds, var, lat, lon):
    """Her hücrenin noktaya uzaklığı (km); verisi olmayan (kara) hücre sonsuz uzaktır."""
    valid = np.isfinite(ds[var].transpose("time", "latitude", "longitude").values).any(axis=0)
    lats, lons = ds["latitude"].values, ds["longitude"].values
    dy = (lats[:, None] - lat) * 111.2
    dx = (lons[None, :] - lon) * 111.2 * math.cos(math.radians(lat))
    return np.where(valid, np.hypot(dy, dx), np.inf)


def nearest_cell(ds, var, lat, lon, max_km):
    """Meraya en yakın, verisi olan deniz hücresi: (enlem sırası, boylam sırası, uzaklık km)."""
    dist = cell_distances(ds, var, lat, lon)
    i, j = np.unravel_index(np.argmin(dist), dist.shape)
    return (int(i), int(j), float(dist[i, j])) if dist[i, j] <= max_km else None


def hour_key(t):
    # Bazı setler saat ortası (xx:30) damgalar; başladığı saate yazılır
    return str(np.datetime64(t, "h")) + ":00"


def extract(ds, group, lat, lon, max_km):
    """{saat: {alan: değer}} ve hücre uzaklığını döndürür."""
    variables = GROUPS[group][0]
    cell = nearest_cell(ds, variables[0], lat, lon, max_km)
    if cell is None:
        return {}, None
    i, j, km = cell
    cols = [ds[v].transpose("time", "latitude", "longitude").values[:, i, j] for v in variables]
    main_flow = None
    if group == "current":
        # Kıyı hücresi iskele önündeki akıntıyı göstermeyebilir; 1 km içindeki en hızlı su da saklanır
        near = cell_distances(ds, variables[0], lat, lon) <= 1.0
        if near.sum() >= 3:  # 2,5 km'lik modelde bu kadar yakın hücre yoktur
            u, v = (ds[k].transpose("time", "latitude", "longitude").values[:, near] for k in variables)
            main_flow = dict(zip(ds["time"].values, np.nanmax(np.hypot(u, v), axis=1)))
    out = {}
    for t, *vals in zip(ds["time"].values, *cols):
        if not all(np.isfinite(v) for v in vals):
            continue
        if group == "current":
            uo, vo = map(float, vals)
            entry = {"cur_ms": round(math.hypot(uo, vo), 2),
                     "cur_deg": round((math.degrees(math.atan2(uo, vo)) + 360) % 360) % 360}
            if main_flow is not None:
                entry["cur_max_ms"] = round(float(main_flow[t]), 2)
        else:
            entry = {f: round(float(v), 2) for f, v in zip(FIELDS[group], vals)}
        out[hour_key(t)] = entry
    return out, round(km, 2)


def latest_chl(ds, lat, lon):
    if ds is None or "CHL" not in ds:
        return None
    for k in range(ds.sizes["time"] - 1, -1, -1):
        day = ds.isel(time=[k])
        cell = nearest_cell(day, "CHL", lat, lon, 6.0)
        if cell:
            return round(float(day["CHL"].transpose("time", "latitude", "longitude").values[0, cell[0], cell[1]]), 2)
    return None


def build_point(lat, lon, data, prev, now_key):
    """Bir nokta için saatlik listeyi kurar; eksik grupları önceki dosyadan tamamlar."""
    hours, src = {}, {}
    prev = prev or {}
    prev_hours = {h["time"]: h for h in prev.get("hourly", []) if h.get("time", "") >= now_key}
    for group, (_, sources) in GROUPS.items():
        found, info = {}, None
        for name, _, max_km in sources:
            ds = data.get(group, {}).get(name)
            if ds is None:
                continue
            found, km = extract(ds, group, lat, lon, max_km)
            if found:
                info = {"model": name, "km": km}
                break
        old = prev.get("src", {}).get(group)
        fine_failed = data.get(group, {}).get("mrm") is None
        keep_old = old and (not found or (fine_failed and old["model"] == "mrm" and info["model"] != "mrm"))
        if keep_old:
            old_vals = {t: {f: h[f] for f in FIELDS[group] if f in h} for t, h in prev_hours.items()}
            old_vals = {t: v for t, v in old_vals.items() if v}
            if old_vals:
                found, info = old_vals, dict(old, carried=True)
        for t, vals in found.items():
            hours.setdefault(t, {"time": t}).update(vals)
        if info:
            src[group] = info
    return {"src": src, "hourly": [hours[t] for t in sorted(hours)]}


def build_output(spots, data, chl_ds, prev, now):
    now_key = (now - timedelta(hours=1)).strftime("%Y-%m-%dT%H:00")
    stamp = now.strftime("%Y-%m-%dT%H:%M:%SZ")
    out = {"updated_utc": stamp, "source": "Copernicus Marine Service (CMEMS)", "status": {}, "zones": {}, "spots": {}}
    for section, points in (("zones", ZONES), ("spots", spots)):
        for key, p in points.items():
            old = prev.get(section, {}).get(key, {})
            point = build_point(p["lat"], p["lon"], data, old, now_key)
            chl = latest_chl(chl_ds, p["lat"], p["lon"])
            point["chl_mg_m3"] = chl if chl is not None else old.get("chl_mg_m3")
            if "label" in p:
                point = {"label": p["label"], **point}
            out[section][key] = point

    prev_status = prev.get("status", {})
    for group in GROUPS:
        infos = [s["src"].get(group) for s in out["spots"].values()]
        have = [i for i in infos if i]
        fresh = bool(have) and not any(i.get("carried") for i in have)
        out["status"][group] = {
            "ok": fresh,
            "updated_utc": stamp if fresh else (prev_status.get(group, {}).get("updated_utc") if have else None),
            "spots": len(have),
        }
    chl_ok = chl_ds is not None
    out["status"]["chlorophyll"] = {
        "ok": chl_ok,
        "updated_utc": stamp if chl_ok else prev_status.get("chlorophyll", {}).get("updated_utc"),
    }
    return out


def main():
    now = datetime.now(timezone.utc)
    start = (now - timedelta(hours=2)).strftime("%Y-%m-%dT%H:00:00")
    # 6 saatte bir çalışıyor; bir çalışma kaçsa da önümüzdeki 24 saat dolu kalsın
    end = (now + timedelta(hours=38)).strftime("%Y-%m-%dT%H:00:00")
    spots = load_spots((ROOT / "index.html").read_text(encoding="utf-8"))
    try:
        prev = json.loads(OUT.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        prev = {}

    data = {
        group: {name: open_loaded(ids, variables, start, end) for name, ids, _ in sources}
        for group, (variables, sources) in GROUPS.items() if group != "deep"
    }
    data["deep"] = {"mrm": open_deep(GROUPS["deep"][1][0][1], start, end)}
    chl_ds = open_loaded(
        [CHL_ID], ["CHL"],
        (now - timedelta(days=4)).strftime("%Y-%m-%dT00:00:00"), now.strftime("%Y-%m-%dT23:59:59"), depth=None,
    )

    out = build_output(spots, data, chl_ds, prev, now)
    if not any(p["hourly"] for p in out["spots"].values()):
        print("::error::Hiçbir mera için akıntı/sıcaklık verisi alınamadı; marine.json değiştirilmedi.")
        sys.exit(1)
    for group, st in out["status"].items():
        if not st["ok"]:
            print(f"::warning::{group} verisi yenilenemedi; elde kalan verinin tarihi: {st['updated_utc']}")
    OUT.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"marine.json yazıldı: {len(out['spots'])} mera, {OUT.stat().st_size // 1024} KB")


if __name__ == "__main__":
    main()
