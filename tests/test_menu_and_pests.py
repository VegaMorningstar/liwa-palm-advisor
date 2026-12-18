"""The tap menu, photos and sick-palm reports, in every language."""
import pytest
from test_flows import con, join, say  # noqa: F401

from advisor.bot.flows import CMD_IDS, LANGS, Inbound, handle, strings

ME = "+971500000001"


def tap(con, i):  # noqa: F811
    return [m for m in handle(con, ME, Inbound(kind="button", id=i)) if m["type"] != "sticker"]


@pytest.mark.parametrize("lang", LANGS)
def test_every_menu_row_works_and_fits(con, lang):  # noqa: F811
    join(con, lang)
    [m] = say(con, "help")
    S = strings(lang)
    assert m["type"] == "list" and len(m["rows"]) == 10 and "STOP" in m["body"]
    assert len(m["button"].encode("utf-16-le")) // 2 <= 20
    for i, title in m["rows"]:
        assert i in CMD_IDS and len(title.encode("utf-16-le")) // 2 <= 24, title
        out = tap(con, i)
        assert out and out[0]["body"] != S["old_button"], i
        say(con, "cancel")


def photo(con, caption=""):  # noqa: F811
    return [m for m in handle(con, ME, Inbound("photo", caption, "media-1")) if m["type"] != "sticker"]


def test_a_photo_is_asked_about_not_guessed(con):  # noqa: F811
    join(con)
    [m] = photo(con)
    assert [b[0] for b in m["buttons"]] == ["ph_meter", "ph_palm"]
    assert "number" in tap(con, "ph_meter")[0]["body"]
    photo(con)
    assert "800555" in tap(con, "ph_palm")[0]["body"]
    assert con.execute("SELECT photo FROM pest_reports").fetchall()[0][0] == "media-1"


def test_menu_then_photo_or_words(con):  # noqa: F811
    join(con)
    assert "weevil" in tap(con, "cmd_pest")[0]["body"]
    assert "not be the weevil" in photo(con)[0]["body"]
    say(con, "sick palm")
    say(con, "brown liquid on 2 palms")                     # the 2 here is not a meter reading
    assert [tuple(r) for r in con.execute("SELECT photo, note FROM pest_reports ORDER BY id")] == [("media-1", ""), ("", "brown liquid on 2 palms")]
    assert "6.2" in say(con, "6.2")[0]["body"]               # and the next number is a reading again


def test_a_photo_with_the_number_typed_under_it_is_a_reading(con):  # noqa: F811
    join(con)
    assert "6.2" in photo(con, "6.2")[0]["body"]
