# Usability tasks

Twelve things a visitor should be able to do on a phone, starting from the home page, in **3 taps or fewer**,
in every language (English, Hindi, Arabic, Urdu). Scrolling does not count as a tap.

`scripts/usability_test.py` runs every task in Chrome (390 x 844, touch, reduced motion) and fails if any task
takes more taps or does not reach its goal:

```
python scripts/build_site.py
python scripts/usability_test.py
```

| # | Task | Taps from the home page | Goal |
|---|------|-------------------------|------|
| 1 | Try a reading | "Try the demo" | The reading check (`/worker/#try`) is on screen |
| 2 | Find the weekly steps for workers | Farm workers → "Your steps" | `#steps` on screen |
| 3 | Find out what a reply means | Farm workers → "What replies mean" | `#replies` on screen |
| 4 | Find out how a farm joins | Farm owners → "Join the pilot" | `#join` on screen |
| 5 | Find out what data is kept | Farm owners → "Your data" | `#privacy` on screen |
| 6 | Watch the bot demo | How the bot works → "Bot demo" | `#bot` on screen |
| 7 | See the salt under a palm | See the proof → "3D journey" | `#journey` on screen |
| 8 | Find the data sources | Officers, researchers and partners → "Sources" | `#sources` on screen |
| 9 | Look up the word SAVI | Glossary link → "SAVI" | `#g-savi` on screen |
| 10 | Check what works today | Build status | The status page |
| 11 | Switch to Arabic | Language menu (🌐) → العربية | The page is in Arabic |
| 12 | Turn on the night theme | "Night theme" (top bar, or the footer on small phones) | Night theme on |

The labels above are the English ones; the test taps the same controls in every language.

## Last run

11 December 2026: 48 of 48 passed (12 tasks x 4 languages).

## What changed because of these tasks

- The glossary got a row of jump links at the top. Before, "SAVI" was too far down the list on a phone
  (task 9 failed in English and Urdu).
- Every door page starts with an "On this page" row, so each part of a page is one tap from its top.
