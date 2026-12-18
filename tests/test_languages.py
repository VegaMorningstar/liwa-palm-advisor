"""Every bot language is complete, fits WhatsApp's limits, and works from join to advice."""
import re

import pytest
from test_flows import con, join, say  # noqa: F401

from advisor.bot import parse, voice
from advisor.bot.flows import LANGS, Inbound, handle, strings

BUTTONS = ("yes", "no", "agree", "disagree", "fyes", "fno", "fprob", "listen", "methods_btn",
           "btn_language", "btn_units", "btn_help", "role_worker", "role_owner", "btn_alerts_on", "btn_alerts_off")
WORDS = ("STOP", "HELP", "UNITS", "CANCEL", "LANGUAGE", "FLOW", "EVEN", "SOIL", "MY FARM", "LAST", "ALERTS")


def flat(d, p=""):
    for k, v in d.items():
        if isinstance(v, dict):
            yield from flat(v, f"{p}{k}.")
        else:
            yield p + k, v


def size(s):
    return len(s.encode("utf-16-le")) // 2


@pytest.mark.parametrize("lang", LANGS)
def test_strings_match_english_and_fit_whatsapp(lang):
    en, S = dict(flat(strings("en"))), dict(flat(strings(lang)))
    assert S.keys() == en.keys()
    for k, v in en.items():
        assert sorted(re.findall(r"\{\w+\}", S[k])) == sorted(re.findall(r"\{\w+\}", v)), k
        assert [w for w in WORDS if w in v] == [w for w in WORDS if w in S[k]], k
    for k in BUTTONS + tuple(k for k in S if k.startswith("units.")):
        assert size(S[k]) <= 20, k
    for k in S:
        if k.startswith("methods.") or k == "lang_name":
            assert size(S[k]) <= 24, k
    assert size(S["intro"]) + 60 <= 1024
    assert lang in voice.NEURAL


def test_language_list_fits_whatsapp_and_reaches_every_language(con):  # noqa: F811
    rows = say(con, "hi")[0]["rows"]
    assert len(rows) <= 10 and all(size(t) <= 24 for _, t in rows)
    more = handle(con, "+971500000001", Inbound(kind="button", id="lang_more"))[0]["buttons"]
    assert len(more) <= 3
    assert {i for i, _ in rows + more} - {"lang_more"} == {f"lang_{l}" for l in LANGS}


@pytest.mark.parametrize("lang", LANGS)
def test_join_to_advice(con, lang):  # noqa: F811
    join(con, lang)
    say(con, "6.2")
    out = say(con, strings(lang)["yes"])[0]          # typed, not tapped
    assert "10%" in out["body"] and "44" in out["body"]


def test_tagalog_no_is_not_the_hindi_language(con):  # noqa: F811
    say(con, "hi")
    say(con, "Tagalog")
    assert say(con, "hindi")[0]["body"] == strings("fil")["declined"]


def test_local_digits():
    assert parse.first_number("৬.২") == 6.2
    assert parse.first_number("൬.൨") == 6.2
    assert parse.first_number("௬.௨") == 6.2
    assert parse.first_number("౬.౨") == 6.2


def test_numbers_and_units_keep_their_order_in_right_to_left_text():
    from advisor.bot.whatsapp import ltr
    assert ltr("وصلني: 5200 µS/cm = 5.2 dS/m. هل") == "وصلني: \u200e5200 µS/cm = 5.2 dS/m\u200e. هل"
    assert ltr("عمق 0–30 سم") == "عمق \u200e0–30\u200e سم"
    assert ltr("Got it: 5.2 dS/m") == "Got it: 5.2 dS/m"
