import pytest

from advisor.engine import rootzone


@pytest.mark.parametrize("row", rootzone.table3()[:8])   # LF 0.05 to 0.50
def test_example2_method_reproduces_table3(row):
    # Table 3 prints X to one decimal; the Example 2 method must round to it.
    x = rootzone.average_ece_by_method(1.0, row["lf"])
    assert x == pytest.approx(row["x"], abs=0.051)


def test_applied_water_column():
    for row in rootzone.table3():
        assert 100 / (1 - row["lf"]) == pytest.approx(row["applied_pct_of_et"], abs=0.06)


def test_drainage_water_is_ecw_over_lf():
    assert rootzone.layer_ecsw(2.0, 0.2)[-1] == pytest.approx(10.0)


@pytest.mark.parametrize("ece,y", [(3, 100), (4.0, 100), (6.8, 90), (11, 75), (18, 50), (32, 0), (40, 0)])
def test_yield_table4(ece, y):
    assert rootzone.yield_potential(ece) == pytest.approx(y)


def test_linear_between_points():
    assert rootzone.yield_potential(5.4) == pytest.approx(95)
