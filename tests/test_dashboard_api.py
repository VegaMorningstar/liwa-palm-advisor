"""Dashboard data endpoints: the diagnosis rules and the guarantee that an unmonitored block never gets a cause."""
import json

import pytest

fastapi = pytest.importorskip("fastapi")
from fastapi import FastAPI  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from advisor import dashboard_api as D  # noqa: E402


def test_block_without_readings_never_gets_a_cause():
    d = D.diagnose(onboarded=False, band=None, flags=["ndvi_low", "ndmi_low", "ndre_low"], et0_anomaly=True)
    assert d["cause"] is None and d["basis"] == []


def test_salinity_needs_a_salty_reading_and_a_vigour_dip():
    assert D.diagnose(True, 2, ["ndvi_low"])["cause"] == "salinity"
    assert D.diagnose(True, 0, ["ndvi_low"])["cause"] == "unresolved_possible_pest"
    assert D.diagnose(True, 3, [])["cause"] == "none"


def test_drought_needs_weather_and_a_moisture_dip_together():
    assert D.diagnose(True, 0, ["ndvi_low", "ndmi_low"], et0_anomaly=True)["cause"] == "drought"
    assert D.diagnose(True, 0, ["ndvi_low"], et0_anomaly=True)["cause"] == "unresolved_possible_pest"   # weather alone is not enough
    assert D.diagnose(True, 0, ["ndvi_low", "ndmi_low"])["cause"] == "unresolved_possible_pest"


def test_nutrient_is_low_confidence_and_by_elimination():
    d = D.diagnose(True, 0, ["ndvi_low", "ndre_low"])
    assert d["cause"] == "nutrient_deficiency_low_confidence" and d["confidence"] == "low"


@pytest.fixture()
def client(tmp_path, monkeypatch):
    dash = tmp_path / "dash"
    (dash / "block").mkdir(parents=True)
    sq = {"type": "Polygon", "coordinates": [[[53.5, 23.0], [53.51, 23.0], [53.51, 23.01], [53.5, 23.01], [53.5, 23.0]]]}
    feat = {"type": "Feature", "geometry": sq, "properties": {"id": "p0001", "ha": 5.0, "status": "flag", "ndvi": 0.3, "flags": ["ndvi_low"], "pass": "2026-12-06"}}
    (dash / "blocks.json").write_text(json.dumps({"type": "FeatureCollection", "features": [feat]}))
    (dash / "soil.json").write_text(json.dumps({"type": "FeatureCollection", "features": [{"type": "Feature", "geometry": sq, "properties": {"c": "strong"}}]}))
    rec = {"id": "p0001", "area_ha": 5.0, "centroid": [53.505, 23.005], "series": [{"date": "2026-12-06", "ndvi": 0.3}],
           "current": {"ndvi": 0.3, "deviation_flags": ["ndvi_low"]}, "soil": {"category": "strong", "source": "EAD"}}
    (dash / "block" / "p0001.json").write_text(json.dumps(rec))
    monkeypatch.setattr(D, "DASH", dash)
    D._blocks.cache_clear(); D._soil.cache_clear()
    monkeypatch.setenv("ADVISOR_DB", str(tmp_path / "t.db"))
    app = FastAPI(); app.include_router(D.router)
    return TestClient(app)


def test_farms_in_view_and_outside(client):
    assert len(client.get("/farms?bbox=53.4,22.9,53.6,23.1").json()["blocks"]) == 1
    assert client.get("/farms?bbox=54.0,22.0,54.1,22.1").json()["blocks"] == []
    assert client.get("/farms?bbox=bad").status_code == 400


def test_block_record_is_unattributed_and_carries_source_dates(client):
    r = client.get("/farms/p0001").json()
    assert r["onboarded"] is False and r["diagnosis"]["cause"] is None and r["weekly_readings"] == []
    assert r["boundary_source_date"] == 2018 and "survey" in r["soil_salinity_survey"]["note"]
    assert "phone" not in json.dumps(r).lower()


def test_unknown_block_and_soil_layer(client):
    assert client.get("/farms/nope").status_code == 404
    assert client.get("/farms/../x").status_code in (404, 422)
    assert len(client.get("/layers/soil-salinity").json()["features"]) == 1
