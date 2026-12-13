# AI tools used

A running list of every AI tool used in this project and what it was used for. This is a required submission item.

| Date | Tool | Used for | Human check |
|---|---|---|---|
| 2026-12-06 | Claude Code (Anthropic) | Repo scaffolding: folder layout, `pyproject.toml`, `.gitignore`, `.env.example`, `data/fao_constants.yaml` transcribed from the build spec, README draft | Constants checked against FAO Papers 29 and 56 by the author |
| 2026-12-10 | Claude Code (Anthropic) | Project website in `site/` (design, HTML/CSS/JS, interactive salt check, chat demo, satellite rule illustration) and the GitHub Pages workflow. First-draft Hindi and Arabic strings in the chat demo | Hindi and Arabic to be reviewed by native speakers before the pilot |
| 2026-12-10 | Claude Code (Anthropic) | Full Hindi and Arabic translations of the website (`site/i18n/hi.json`, `site/i18n/ar.json`), the three-language build script, the problem animation and the site imagery | Translations are drafts until checked by native speakers; marked as drafts on the site |
| 2026-12-10 | Claude Code (Anthropic) | Phone layout fixes, phone menu, and PWA support (manifests, service worker for offline use, app icons, install button) | Checked by the author on real phones |
| 2026-12-10 | Claude Code (Anthropic) | Fix for stale cached CSS/JS (versioned asset URLs), design polish, automated browser checks of the animation, calculator and chat | Author review on desktop and phone |
| 2026-12-10 | Claude Code (Anthropic) | Arabic "under review by a native speaker" notice, and the scripted WhatsApp bot walkthrough on the website (`#bot` section, en/hi/ar) | Bot wording checked against BUILD_SPEC.md section 5; Hindi/Arabic still drafts pending native-speaker review |
| 2026-12-10 | Claude Code (Anthropic) | Website upgrade: Urdu draft translation (`site/i18n/ur.json`, `/ur/`), "problem in numbers" block, awareness / community science / build status sections and their hi/ar/ur text, starting-setting labels, always-visible reveal fix, Open Graph images and tags, no-JS fallback, Playwright checks | Every figure checked against its linked source page; Hindi/Arabic/Urdu text still drafts pending native-speaker review |
| 2026-12-10 | Claude Code (Anthropic) | "Just enough, not more" callout and one-line summary on the website, with Hindi, Arabic and Urdu draft translations | English text supplied by the author; translations pending native-speaker review |
| 2026-12-11 | Claude Code (Anthropic) | Website audit fixes: one-screen layout for the animation and bot demo, new "with the advisor" animation story, plain-language wording with "Details" disclosures, band names, "Get involved" section, section order and Project menu, contrast, tap-target and keyboard fixes, hi/ar/ur drafts of the new text, and `scripts/audit_site.py` | Changes specified by the author; no new figures added; audit passes for 4 languages x 6 screen sizes; translations pending native-speaker review |
| 2026-12-11 | Claude Code (Anthropic) | Website restructure into a home page and door pages, search, glossary, night theme, wildlife drawings, the 3D journey on the proof page, the assistant preview, hi/ar/ur drafts of the new text, `scripts/usability_test.py`, audit and accessibility checks | Changes specified by the author; no new figures added; translations pending native-speaker review |
| 2026-12-13 | Claude Code (Anthropic) | Website design pass: wildlife redrawn from photographs (proportions only), Sadu and mashrabiya patterns, warmer night theme, the light tier of the 3D journey with a 2D root-zone fork, audio-description scripts and hi/ar/ur drafts of their linking sentences | Drawings compared with the reference photos by the author; translations pending native-speaker review |
| 2026-12-13 | edge-tts (Microsoft neural voices: en-IN Neerja, hi-IN Swara, ar-AE Fatima, ur-PK Uzma) | The spoken audio descriptions in `site/assets/audio/`, made by `scripts/audio_desc.py` from the site's own text | Machine voices, labelled "computer voice" on the site; pronunciation to be checked by native speakers |

## Planned

- Translation first drafts for `i18n/hi.json` and `i18n/ar.json`. A native speaker reviews them before the pilot.
- Whisper (OpenAI) for voice-note transcription (stretch goal), if built.
