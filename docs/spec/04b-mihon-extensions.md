# 04b — Mihon Extensions

rnyomi runs Mihon/Tachiyomi extension APKs next to its own JS plugins ([04](04-plugin-system.md)), so that existing repos such as keiyoushi work. Extensions are compiled Android code. They run **in the app process**, not in a sandbox, so trust comes from the repo's signing key. See [01](01-provenance.md) for the code reused from Mihon.

## 1. Repos
- **MHN-01** The add-repo URL can be any of these:
  - a Mihon `repo.json` (`meta.signingKeyFingerprint`, optional `index_v2`);
  - a store index (`index.pb`: protobuf, gzipped or not, or the same message as JSON);
  - a legacy `index.min.json` (its `repo.json` sibling supplies the key).

  The kind is detected from the content. A repo that is neither kind is parsed as an rnyomi plugin index. Each extension is listed as a plugin with id `mihon:<package>`:
  - its version is the extension's `versionName`;
  - its API version is the extension lib version (only `1.6` is supported);
  - its language is the single language of its sources, or `multi`;
  - it is NSFW when the store's content warning is NSFW.

## 2. Install, load, uninstall
- **MHN-02** Install works like this:
  - The native host (`modules/rnyomi-mihon`) downloads the APK. It checks that the APK declares the `tachiyomi.extension` feature and lib 1.6. It also checks that one of its signing certificates has the SHA-256 fingerprint of the repo it came from.
  - An update must keep the installed signing key and must not lower `versionCode`.
  - The APK is stored read-only in `files/exts/<package>.ext`. Its sources are then loaded with a delegate-last class loader (Mihon's metadata keys `tachiyomi.extension.class`, `tachiyomix.*`).
  - Only after loading succeeds are the plugin and its sources written to the database, using the same rules as PLG-04/05. Source ids are `mihon:<package>/<64-bit source id>`.
  - On startup, an extension that no longer loads is shown as "Failed to load". Uninstalling deletes the APK and keeps library data (DAT-02).

## 3. Sources
- **MHN-03** A Mihon source works everywhere a plugin source does: browse, search, details, chapters, reader, downloads and library refresh. Calls run on a background thread. Failures map to the error codes in 04 §5:
  - HTTP status → `HTTP`;
  - I/O → `NETWORK`;
  - timeouts → `TIMEOUT`;
  - a missing host class or method → `UNSUPPORTED`;
  - anything else → `PLUGIN_ERROR`.
- **MHN-04** Mihon filters map to rnyomi filters as follows:
  - header, separator, text, checkbox, tri-state, select (options by index) and sort map directly;
  - a group of checkboxes or tri-states becomes a group;
  - any other group is flattened under a header.

  Values are sent back by filter path and applied to a fresh filter list before each search.
- **MHN-05** Page and cover images are fetched by the native host through the source's own HTTP client and request, so its headers, cookies and interceptors apply (for example, image descrambling). The images are cached as files, which the reader and downloader use like any other image.
- **MHN-06** The host provides what keiyoushi extensions are built against:
  - Mihon's source API (`eu.kanade.tachiyomi.source.*`) and network helpers;
  - through Injekt: `Application`, `Context`, `NetworkHelper`, `Json`, `ProtoBuf` and `JavaScriptEngine`;
  - OkHttp 5, Jsoup, kotlinx-serialization, coroutines, RxJava 1, QuickJS and androidx.preference.

  R8 keeps all of these by name, along with the generic signatures Injekt reads (`fullType<T>()`).

## 3b. Extensions installed on the device
- **MHN-09** Extensions installed on the device as apps (for example through Mihon) are found by their `tachiyomi.extension` feature. This needs the `QUERY_ALL_PACKAGES` permission, as in Mihon.
  - A shared extension loads when one of its signing certificates matches the key of a Mihon repo the user added, or a key the user trusted. It is then listed as installed, linked to the repo that lists its package when there is one.
  - Any other shared extension is listed under problems as "unknown signing key", with a **Trust** action. Trusting it remembers the key and loads every extension signed with it.
  - When rnyomi's own copy and a shared one both exist, the higher `versionCode` wins; on a tie, the shared one wins (Mihon's rule). Installing from a repo is refused if the shared app is newer or signed with a different key.
  - Uninstalling a shared extension opens Android's uninstall dialog. The extension disappears from rnyomi once it is gone (checked at startup, on pull-to-refresh and when repos change); library data is kept (DAT-02).

## 4. Not yet supported
- **MHN-07** Extension settings (`ConfigurableSource` preference screens) are not shown; such sources use their defaults. The WebView Cloudflare solver is not included: a challenge appears as an `HTTP` 403/503 error. Both are planned follow-ups.
- **MHN-08** When the native module is missing (tests, other platforms), Mihon listings are shown as incompatible ("not supported in this build"), and installed extensions as incompatible.
