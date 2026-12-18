# AI translation (TRN)

## Purpose
Translate a series' pages with a vision model while reading. Pages are sent a few at a time together with what the model needs to keep the translation consistent: the series, a glossary of names and terms, a running story summary and the dialogue just before. The translations are drawn over the original text.

## Requirements
- **TRN-01** *Per series.* The reader menu has a translate button that turns translation on or off for the series (`manga.translate`, migration 10). With it on, the page being read and the next 3 pages are translated in the background, one request at a time. A small chip shows "Translating…" while the current page is in progress, the error of the current page with *Retry*, or a stop reason (no key, key rejected) with a link to Settings → Translation (AI). Turning it on without an API key for the chosen provider offers that settings page instead. Leaving the reader cancels queued and running requests. The next chapter's preview past the transition card shows no translation.
- **TRN-02** *Requests carry context.* A request holds up to 4 consecutive pages. Each page image is labelled with its number and the pixel size the model sees it at, and the request includes:
  - the series title and description;
  - the chapter name;
  - the series' glossary and story summary for the target language (`translation_memory`);
  - the last 40 lines of this chapter already translated.

  The model returns, per page, the regions of text, each with a box, kind (`speech`, `thought`, `narration`, `sign`, `sfx`), original and translation. It also returns new or corrected glossary entries, which are merged by source (at most 200 kept), and an updated summary of at most 150 words. The reply is constrained by a JSON schema where the provider supports it. Sound effects are left out unless `translate.sfx` is on.
- **TRN-03** *Boxes land on the page.* Claude reads an image larger than its limits at a smaller size, and gives coordinates in that size. rnyomi computes that size with the API's documented rule (high-resolution tier: 2576 px long edge, 4784 visual tokens, 28 px patches, halves rounded to even), states it in each page's label, and scales the boxes back to the page. Other providers are given the page's own size. Boxes are clamped inside the page, and regions without a translation or with an empty box are dropped. Page sizes are read from the JPEG, PNG, GIF or WebP header. Other formats, scrambled tiles, and images over 7 MB are marked untranslatable.
- **TRN-04** *Overlay.* Each region is drawn over the image as a rounded, nearly opaque box with the translation centred in it. Narration and signs get a cream background, thoughts are in italics and sound effects in bold. The font is the largest from 22 down to 7 whose estimated wrapping fits the box. The overlay follows the page's layout: fit modes (contain, cover, original), fit width and smart fit scrolling, fit height scrolling sideways, cropped borders and split halves, and webtoon. It never takes touches. Sliced and tiled pages show no overlay.
- **TRN-05** *Providers and keys.* Settings → Translation (AI) chooses the provider:
  - **Anthropic (Claude):** Messages API `2026-10-21` over HTTP, because the official SDK doesn't support React Native. Models are Opus 5.5 (default), Sonnet 5.5 and Haiku 5.5, at `output_config.effort: medium`, with a cached system prompt and a JSON schema. Opus and Sonnet send `fallbacks: "default"` with the `server-side-fallback-2026-07-01` beta, so a declined request is re-run on Anthropic's choice of model. A refusal or a truncated reply is an error.
  - **OpenAI-compatible:** OpenRouter, NanoGPT, Arli AI, OpenAI, or a custom base URL, through `POST {base}/chat/completions` with `image_url` data URIs. The model id is entered by hand and must accept images. The reply shape is described in the system prompt, and `response_format: json_object` is sent where the provider is known to accept it.

  Each provider's API key is entered on that page and stored in the secure store. It is never shown again, and *Check key* lists the provider's models as a free test. A Claude.ai or Claude Code subscription can't be used: Anthropic allows those only in its own apps. Claude spending is estimated from each reply's token usage at list prices and shown on the page. Changing the provider, model, base URL, language or sound-effect setting starts fresh, keeping translations already stored for each language.
- **TRN-06** *Storage.* Translated pages are kept per chapter page and target language (`translation_page`, removed with the chapter), so re-reading costs nothing. A failed page stays failed until *Retry*. A rejected or missing key stops all translation until the key or provider changes.

## Notes
- The page images go to the chosen provider. Models may decline explicit images under their usage policies.
- Network destinations (NFR-20): `api.anthropic.com`, or the chosen provider's base URL, only while a series has translation on.
