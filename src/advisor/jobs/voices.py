"""Make the voice notes everybody hears, once, before anybody asks: python -m advisor.jobs.voices

The welcome, the consent, the questions, the example alerts and the demo farm's advice, in all languages. Run it after changing
any bot text. Advice with a farm's own numbers is still made when it is sent (bot/voice.py, prepare).
"""
from concurrent.futures import ThreadPoolExecutor

from advisor.bot import voice
from advisor.bot.flows import LANGS, render_advice, render_why, strings
from advisor.engine.advice import Advice

DEMO = {"usual_minutes": 40}


def texts(lang: str) -> list[str]:
    S = strings(lang)
    out = [S["intro"].format(url=""), S["consent"], S["ask_role"], S["ask_animals"], S["alert"].format(block="demo2"),
           S["w_animals"].format(day="18/7", v=46)]
    for pct in (10, 15, 20, 25, 30):
        a = Advice("LEACH", pct=pct, band=2, ec=5.2, minutes=round(40 * (1 + pct / 100)), litres_per_palm=round(0.13333333 * 4 * round(40 * (1 + pct / 100))), salt_pct=10)
        out.append(render_advice(a, S, DEMO, spoken=True) + "\n" + S["test_note"])
    return out + [render_why(Advice("LEACH", pct=10, band=2, ec=5.2, salt_pct=10), S).replace(" dS/m", "")]


if __name__ == "__main__":
    todo = [(t, l) for l in LANGS for t in texts(l)]
    with ThreadPoolExecutor(4) as ex:
        made = list(ex.map(lambda q: voice.speak(q[0], voice.voice_lang(q[1])), todo))
    missing = [l for (_, l), p in zip(todo, made) if p is None]
    print(f"{len(made) - len(missing)} of {len(made)} voice notes ready", f"missing: {missing}" if missing else "")
