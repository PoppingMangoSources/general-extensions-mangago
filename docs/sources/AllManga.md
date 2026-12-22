---
title: AllManga
type: subsystem
created: 2026-12-22
updated: 2026-12-22
sources:
  - code: src/AllManga/
  - code: test/unit/AllManga.test.ts
  - ext: https://mkissa.to
verified_at: pending
---

The source is merged in inkdex; this copy is its `0.9/stable` version plus the reader fix below,
published here so the fix can be tried on a device before it goes upstream.

## Chapter pages (2026-12-22)

Checked against the live API on 2026-12-22:

- Up to alpha.4 the reader loaded `mkissa.to/manga/{id}/chapter-{n}-sub` and captured the pages in
  a WebView. That page now drops the connection: a device waited 71 seconds and timed out
  (chapter 353 of `gyybhSytWofr4wyGp`). The fallback signed `chapterPages` with a key that
  changes with every site build, and its key was out of date.
- `POST https://api.mkissa.net/api` with `chaptersForRead` returns the same servers and pages
  unsigned, with no page load, in under a second. `api.allanime.day` answers the same.
- ⚠️ Chapter reads are limited. Back to back, 6 to 15 went through before the API answered
  `Too many requests, please try again in N seconds.` or `NEED_CAPTCHA`, both as a 200 with
  `errors`. The captcha answer cleared after about 5 seconds without solving anything, and one
  chapter every 6 seconds never met it, so the source waits and retries. The lists and details do
  not share the limit.
- ⚠️ A chapter lists several servers. `YoutubeAnime` is the site's own
  (`ytimgf.youtube-anime.com`) and was on every sampled chapter. `AL` heads were unreachable, 403
  or 404, and `Manga Ho` paths 404, so the site's own server is taken first. `Weebcent` has
  absolute urls that load.
