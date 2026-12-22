# Bot translation review

`bot_messages_all_languages.pdf` is the file sent to translators to validate the WhatsApp bot's wording.

- Every message and button the bot can send (147), in all 11 languages: English, Arabic, Hindi, Urdu, Bengali,
  Pashto, Malayalam, Nepali, Tamil, Telugu and Tagalog.
- Each language shows the message next to its English original, with when the bot sends it, fillable
  "Correct / Needs change" boxes and a line for a better wording. The English section is for reviewers who check
  the wording itself (the farm crew).
- The "thank you" sticker, which has words drawn in it, is included for each language.

Made with `scripts/translation_review.py` from `src/advisor/i18n/*.json` (22 December 2026). Run it again after the
corrections are in, to get fresh PDFs (one per language and one with all):

    .venv/bin/python scripts/translation_review.py [out_dir]
