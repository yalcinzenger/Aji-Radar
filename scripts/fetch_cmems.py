import json
import math
from datetime import datetime, timedelta, timezone
import copernicusmarine
import numpy as np

ZONES = {
    "kuzey_bogaz": {"lat": 41.23, "lon": 29.11, "label": "Kuzey Boğaz / Karadeniz Çıkışı"},
    "orta_bogaz":  {"lat": 41.08, "lon": 29.06, "label": "Orta Boğaz (Emirgan - Kuleli)"},
    "guney_bogaz": {"lat": 41.02, "lon": 29.00, "label": "Güney Boğaz (Kabataş - Üsküdar)"},
    "marmara":     {"lat": 40.95, "lon": 28.88, "label": "Marmara Kıyıları (Bakırköy - Yenikapı)"}
}

def pick_nearest_sea(da, lat, lon, radius=0.05):
    sub = da.sel(
        latitude=slice(lat - radius, lat + radius),
        longitude=slice(lon - radius, lon + radius)
    )
    vals = sub.values
    if vals.size == 0 or np.all(np.isnan(vals)):
        return None
    lats = sub["latitude"].values
    lons = sub["longitude"].values
    best_val, best_dist = None, 999.0
    for i, la in enumerate(lats):
        for j, lo in enumerate(lons):
            v = vals[i, j]
            if not np.isnan(v):
                d = (la - lat) ** 2 + (lo - lon) ** 2
                if d < best_dist:
                    best_dist = d
                    best_val = float(v)
    return best_val

def open_safe(dataset_id, variables, start_iso, end_iso, min_depth=0.0, max_depth=5.0):
    try:
        kwargs = dict(
            dataset_id=dataset_id,
            variables=variables,
            minimum_longitude=28.65,
            maximum_longitude=29.35,
            minimum_latitude=40.80,
            maximum_latitude=41.35,
            start_datetime=start_iso,
            end_datetime=end_iso,
        )
        if min_depth is not None:
            kwargs["minimum_depth"] = min_depth
            kwargs["maximum_depth"] = max_depth
        return copernicusmarine.open_dataset(**kwargs)
    except Exception as e:
        print(f"[UYARI] {dataset_id} açılamadı: {e}")
        return None

def main():
    now_utc = datetime.now(timezone.utc).replace(minute=0, second=0, microsecond=0)
    start_iso = (now_utc - timedelta(hours=2)).strftime("%Y-%m-%dT%H:%M:%S")
    end_iso = (now_utc + timedelta(hours=24)).strftime("%Y-%m-%dT%H:%M:%S")

    ds_cur_mrm = open_safe("cmems_mod_blk_phy-cur_anfc_mrm-500m_PT1H-i", ["uo", "vo"], start_iso, end_iso)
    ds_cur_blk = open_safe("cmems_mod_blk_phy-cur_anfc_2.5km_PT1H-m", ["uo", "vo"], start_iso, end_iso)

    ds_tem_mrm = open_safe("cmems_mod_blk_phy-temp_anfc_mrm-500m_PT1H-i", ["thetao"], start_iso, end_iso)
    if ds_tem_mrm is None:
        ds_tem_mrm = open_safe("cmems_mod_blk_phy-tem_anfc_mrm-500m_PT1H-i", ["thetao"], start_iso, end_iso)
    ds_tem_blk = open_safe("cmems_mod_blk_phy-temp_anfc_2.5km_PT1H-m", ["thetao"], start_iso, end_iso)

    ds_sal_mrm = open_safe("cmems_mod_blk_phy-sal_anfc_mrm-500m_PT1H-i", ["so"], start_iso, end_iso)
    ds_sal_blk = open_safe("cmems_mod_blk_phy-sal_anfc_2.5km_PT1H-m", ["so"], start_iso, end_iso)

    chl_start = (now_utc - timedelta(days=4)).strftime("%Y-%m-%dT00:00:00")
    chl_end = now_utc.strftime("%Y-%m-%dT23:59:59")
    ds_chl = open_safe(
        "cmems_obs-oc_blk_bgc-plankton_nrt_l4-gapfree-multi-1km_P1D",
        ["CHL"], chl_start, chl_end, min_depth=None, max_depth=None
    )

    output = {
        "updated_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "source": "Copernicus Marine Service (CMEMS)",
        "zones": {}
    }

    for key, z in ZONES.items():
        lat, lon = z["lat"], z["lon"]
        zone_data = {"label": z["label"], "hourly": [], "chl_mg_m3": None}

        if ds_chl is not None and "CHL" in ds_chl:
            latest_chl = ds_chl["CHL"].isel(time=-1)
            val = pick_nearest_sea(latest_chl, lat, lon, radius=0.08)
            if val is not None:
                zone_data["chl_mg_m3"] = round(val, 2)

        cur_ds = ds_cur_blk if (key == "kuzey_bogaz" and ds_cur_blk is not None) else (ds_cur_mrm or ds_cur_blk)
        tem_ds = ds_tem_blk if (key == "kuzey_bogaz" and ds_tem_blk is not None) else (ds_tem_mrm or ds_tem_blk)
        sal_ds = ds_sal_blk if (key == "kuzey_bogaz" and ds_sal_blk is not None) else (ds_sal_mrm or ds_sal_blk)

        if cur_ds is not None and "time" in cur_ds.coords:
            times = cur_ds["time"].values
            for idx, t in enumerate(times[:26]):
                t_iso = str(t)[:16]
                entry = {"time": t_iso}

                uo = pick_nearest_sea(cur_ds["uo"].isel(time=idx, depth=0), lat, lon)
                vo = pick_nearest_sea(cur_ds["vo"].isel(time=idx, depth=0), lat, lon)
                if uo is not None and vo is not None:
                    speed = math.hypot(uo, vo)
                    direction = (math.degrees(math.atan2(uo, vo)) + 360) % 360
                    entry["cur_ms"] = round(speed, 2)
                    entry["cur_deg"] = round(direction)

                if tem_ds is not None and "thetao" in tem_ds:
                    t_idx = min(idx, len(tem_ds["time"]) - 1)
                    temp = pick_nearest_sea(tem_ds["thetao"].isel(time=t_idx, depth=0), lat, lon)
                    if temp is not None:
                        entry["sea_temp_c"] = round(temp, 2)

                if sal_ds is not None and "so" in sal_ds:
                    s_idx = min(idx, len(sal_ds["time"]) - 1)
                    sal = pick_nearest_sea(sal_ds["so"].isel(time=s_idx, depth=0), lat, lon)
                    if sal is not None:
                        entry["salinity_psu"] = round(sal, 2)

                zone_data["hourly"].append(entry)

        output["zones"][key] = zone_data

    with open("marine.json", "w", encoding="utf-8") as f:
        json.dump(output, f, ensure_ascii=False, indent=2)
    print("marine.json başarıyla oluşturuldu.")

if __name__ == "__main__":
    main()
