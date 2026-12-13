# History

## Purpose
A reverse-chronological list of recently read chapters, so the user can pick up where they left off, including in series outside the library.

## User stories
- I can see what I read recently, grouped by day.
- I can resume any entry with one tap.
- I can remove one entry, all entries for a series, or the whole history.
- I can search my history.

## Screen: History (tab)
- **HIS-01** The list shows **one row per series**: its most recently read chapter (the max `lastReadAt` across its chapters). Rows are sorted by that time, newest first, and grouped under day headers (*Today*, *Yesterday*, weekday names for the last 7 days, then dates in the device's locale format).
- Row: cover thumbnail, series title, "Ch. <number or name> · <time>", and a trailing *Resume* button.
  - Tapping the row → series details.
  - **HIS-02** *Resume* opens the reader at the chapter in that row if it is unread (at `lastPageRead`, per RDR-19). If that chapter is read, it opens the next chapter in reading order (DET-05 / RDR-17). If there is none, the button shows a toast "No next chapter" and opens the details page.
- A trash icon on each row opens a dialog: *Remove this entry* (deletes the history row for that chapter) or, through a checkbox "Remove all for this series", deletes the history rows for every chapter of the series.
- Overflow: *Clear history* (with confirmation). It deletes every `history` row and does **not** change read flags or `lastPageRead`.
- Search action: filters by series title (case-insensitive, ignores diacritics).
- Paging: loads in pages of 50 as the user scrolls.

### States
- **Empty:** "Nothing read yet". When incognito mode is on, it adds "Incognito mode is on — history isn't being recorded".
- History always works offline (it is local data). Covers come from the persistent store (DAT-10) or the image cache, with a placeholder when neither has it.

- **HIS-03** Removing history entries MUST NOT change `chapter.read`, `chapter.lastPageRead` or library membership.
- **HIS-04** History rows MUST remain for series that are not in the library and for sources that are missing (DAT-02). For a missing source, the row shows a "Source missing" label, and *Resume* works only when the chapter is downloaded.

## Data touched
`history`, `chapter`, `manga` (read only).
