# Jamal sticker set 2: image prompt

Done 24 Dec: the sheet is `jamal_sheet_2.png`. The stickers in use are rain, locust, weak (fields to check), drip, flow, soil, language, bye (STOP), unsure (old buttons), voice, photo and expert (REFER). Sandstorm, cold, harvest and thinking are cut and kept for later. The next prompt is `prompt-set-3.md`.

Set 1 is `jamal_sheet_1.png`; `scripts/jamal_stickers.py` cuts a sheet into 512 × 512 WhatsApp stickers.
Paste the prompt below into the image generator. A square sheet of 2048 px or more cuts best.

---

A sticker sheet of 16 die-cut stickers in a 4 × 4 grid. All 16 show the same character as before: Jamal, a young, fluffy cartoon camel with warm tan fur, big glossy brown eyes, a cream muzzle and small round ears. He wears a white ghutra held by a black agal. The look is a soft 3D plush render, like an animated film, with warm daylight and gentle shadows. Each sticker has a thick white die-cut outline and a faint drop shadow. The background is plain flat dark grey.

Space the stickers evenly and keep wide gaps between them. Each one sits fully inside its own cell; none touch or overlap. No text, letters or numbers anywhere, and no logos, flags or brand names. Desert-date-farm setting, kept simple: at most one or two props per sticker.

Row 1
1. Rain: Jamal under a small umbrella, holding out a hoof to catch raindrops, pleasantly surprised.
2. Sandstorm: Jamal shielding his eyes with the end of his ghutra, with swirls of sand and dust around him.
3. Cold night: Jamal wrapped in a woolly blanket with a crescent moon and a few stars, shivering but smiling.
4. Locusts: Jamal looking worried and pointing at a single desert locust on a palm frond.

Row 2
5. Weak palm: Jamal gently touching a small date palm with drooping, yellowing fronds, looking concerned.
6. Drip check: Jamal kneeling by a black drip line, looking closely at a dripper with one water drop.
7. Flow test: Jamal holding a small bucket under a dripper and looking at a stopwatch in his other hoof.
8. Soil check: Jamal holding a handful of sandy soil next to a small garden trowel, curious.

Row 3
9. Languages: Jamal hugging a small globe with three empty speech bubbles in different colours around it.
10. Goodbye: Jamal waving goodbye over his shoulder as he walks toward palms at sunset.
11. Didn't understand: Jamal tilting his head and shrugging, with a speech bubble that holds only a squiggle.
12. Voice note: Jamal holding a phone near his mouth, with soft sound-wave arcs coming from it.

Row 4
13. Photo: Jamal holding up a phone to photograph a palm trunk, with a small flash sparkle.
14. Harvest: Jamal proudly holding a woven basket full of ripe golden-brown dates, beaming.
15. Call an expert: Jamal holding a phone to his ear, with a small headset icon beside him, attentive and calm.
16. Thinking: Jamal with a hoof on his chin and a small hourglass beside him, thoughtful.

---

## Notes

- Image generators often garble writing, so this prompt asks for no text. The "thank you" stickers keep using set 1's heart sticker under every language name.
- What each sticker is for in the bot:
  - rain and locusts: the matching warnings (`WEATHER_STICKER` in `flows.py`)
  - sandstorm and cold night: for dust and cold warnings, which are not built yet
  - weak palm: a field to check
  - drip check, flow test and soil check: the EVEN, FLOW and SOIL guides
  - languages: LANGUAGE
  - goodbye: STOP
  - didn't understand: unknown input
  - voice note: the reply to a voice note
  - photo: the photo step and pest report
  - harvest: the season panel
  - call an expert: REFER advice (call 800555)
  - thinking: while a reading is checked
- Keep the setting halal and family-friendly: no drinks other than water, and no alcohol imagery.
