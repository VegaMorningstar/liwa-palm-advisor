"""Map build helpers: tile maths, terrain encoding, vegetation/change colouring."""
import sys
from pathlib import Path

import numpy as np
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts" / "maps"))
rasterio = pytest.importorskip("rasterio")
import build_liwa_map as B  # noqa: E402
import s2  # noqa: E402


def test_tile_maths_round_trip():
    x, y = B.lonlat_to_tile(53.77, 23.12, 13)
    b = B.tile_bounds(int(x), int(y), 13)
    # The tile's mercator box contains the point.
    from rasterio.warp import transform
    mx, my = transform("EPSG:4326", "EPSG:3857", [53.77], [23.12])
    assert b[0] <= mx[0] <= b[2] and b[1] <= my[0] <= b[3]


def test_terrarium_matches_maplibre_decoding():
    h = np.array([[-12.5, 0.0], [143.25, 8848.0]])
    rgb = B.terrarium(h).astype(float)
    back = rgb[..., 0] * 256 + rgb[..., 1] + rgb[..., 2] / 256 - 32768
    assert np.allclose(back, h, atol=1 / 256)


def test_savi_reference_value():
    # SAVI = 1.5 (NIR - R) / (NIR + R + 0.5)
    assert s2.savi(np.float32(0.4), np.float32(0.1)) == pytest.approx(1.5 * 0.3 / 1.0)


def test_vegetation_transparent_below_threshold():
    sv = np.array([[B.VEG_MIN - 0.01, B.VEG_MIN, np.nan]])
    a = B.veg_rgba(sv)[..., 3]
    assert list(a[0]) == [0, 220, 0]


def test_change_only_where_vegetated_and_above_threshold():
    now = np.array([[0.40, 0.40, 0.05, 0.40]])
    then = np.array([[0.20, 0.36, 0.02, np.nan]])
    rgba, d, veg = B.change_rgba(now, then)
    shown = rgba[..., 3][0] > 0
    # big gain shown; small change hidden; bare sand hidden; missing 2018 look hidden (no difference to show)
    assert list(shown) == [True, False, False, False]
    # gain is blue (blue channel above red)
    assert rgba[0, 0, 2] > rgba[0, 0, 0]
    loss, _, _ = B.change_rgba(np.array([[0.1]]), np.array([[0.5]]))
    assert loss[0, 0, 0] > loss[0, 0, 2] and loss[0, 0, 3] > 0


def test_downsample_ignores_nan():
    a = np.array([[1.0, np.nan], [3.0, np.nan]])
    assert B.downsample(a)[0, 0] == pytest.approx(2.0)


def test_cut_handles_unaligned_origin():
    # A level array whose top-left is 40 px into tile 10: tile 10 gets NaN for the first 40 px, then data.
    arr = np.arange(300 * 300, dtype="float32").reshape(300, 300)
    part = B.cut(arr, gx0=10 * 256 + 40, gy0=0, tx=10, ty=0)
    assert np.isnan(part[0, :40]).all() and part[0, 40] == arr[0, 0] and part[0, 255] == arr[0, 215]
    nxt = B.cut(arr, gx0=10 * 256 + 40, gy0=0, tx=11, ty=0)
    assert nxt[0, 0] == arr[0, 216] and np.isnan(nxt[0, 84:]).all()
