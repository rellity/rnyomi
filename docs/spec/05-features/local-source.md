# Local Source

## Purpose
Read comics that are already on the device (archives or image folders) with the same library, reader and history features as online sources.

## Folder convention
Scan root: `<downloadRoot>/rnyomi/local/` (created on first use). The user can also add extra SAF folders in *Settings › Local source › Folders*.

```
local/
  <Series A>/                    # one directory per series
    cover.jpg                    # optional; else first image of first chapter
    details.json                 # optional metadata (see below)
    ComicInfo.xml                # optional series-level metadata
    Chapter 01.cbz               # archive chapter
    Chapter 02/                  # folder chapter (images directly inside)
      001.png 002.png
    Vol 1 Ch 3.zip
```

- **LOC-01** Chapters are **direct children** of a series directory: `.cbz`/`.zip` archives, and folders that hold at least one supported image. Nested folders below a chapter folder are ignored. `.cbr`/`.rar`, `.cb7`/`.7z` and `.pdf` are **not** supported in v1. They are listed in the scan report as "Unsupported format" and skipped.
- **LOC-02** Images inside a chapter are sorted by **natural sort** of their path inside the archive or folder (so `2.jpg` comes before `10.jpg`), case-insensitive. Non-image entries are ignored. Hidden files (`.`-prefix, `__MACOSX/`) are ignored.

## Metadata
Precedence (highest first): `details.json` → series-level `ComicInfo.xml` → `ComicInfo.xml` in the first chapter archive → directory name.

`details.json` schema:
```json
{ "title": "…", "author": "…", "artist": "…", "description": "…",
  "genres": ["…"], "status": "ongoing|completed|hiatus|cancelled|unknown" }
```
- **LOC-03** Chapter number: taken from the `<Number>` element of the chapter's ComicInfo, otherwise parsed from the file or folder name using the DAT-06 regex set, otherwise -1. Chapter `uploadDate` = file modification time.
- `url` for series = the directory name relative to the scan root it was found under, prefixed with the root index (`0:Series A`). For chapters, it is the series url + `/` + the entry name. This keeps it stable across rescans.

## Behaviour
- The local source shows up in Browse as *Local files*. *Popular* = all series sorted alphabetically. *Latest* = sorted by directory mtime, descending. *Search* = title substring. Filters: *Sort by* (title / date modified).
- **LOC-04** The scan runs when the catalogue is opened (incrementally, comparing directory mtimes) and on pull-to-refresh. It runs off the UI thread. A scan of 1,000 series and 20,000 chapters MUST finish in 10 s or less on the reference device (NFR).
- Local series can be added to the library and refreshed like any other. A refresh rescans that series' directory and applies DAT-06.
- **LOC-05** Pages from archives are read straight from the ZIP central directory by entry. The archive MUST NOT be extracted to disk. Local chapters count as "downloaded" for reader purposes (RDR-07), offline indicators and badges. They cannot be queued for download or deleted through *Delete download*.
- An empty state for the local catalogue explains the folder convention and offers *Open folder location* (copies the path) and *Add folder*.

## Data touched
`source` (`local`), `manga`, `chapter`, `setting` (`local.folders`).
