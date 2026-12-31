# Popmango Paperback sources: wiki

Per-source and operational knowledge. Rules for writing sources are in the root `AGENTS.md` /
`CLAUDE.md` and the paperback-extension skill (`references/standards.md`, `references/platform.md`);
this wiki's own rules are in [AGENTS.md](AGENTS.md).

## Start here

- Changing a source: its page under `sources/`, then the skill.
- Adding a check: [operations/source-checks.md](operations/source-checks.md).
- Bringing inkdex changes in: [operations/upstream-sync.md](operations/upstream-sync.md).

## sources

- [AllManga](sources/AllManga.md): unsigned chapter pages, the human check, read limits and exact tag names.
- [BunManga](sources/BunManga.md): canonical paths, ManhuaHot failover and password locks.
- [Chikari](sources/Chikari.md): shared comic/novel listings, separate reader routes and stable ids.
- [MGRead](sources/MGRead.md): ranking feeds, bulk taxonomy exclusions and protected readers.
- [MangaHere](sources/MangaHere.md): mobile roll reader, HTTPS image URLs and transport retries.
- [MangaHome](sources/MangaHome.md): HTTPS covers and legacy reader images.
- [MangaTown](sources/MangaTown.md): HTTPS covers, reader links and chapter images.
- [NovelArchive](sources/NovelArchive.md): native/mirror chapter IDs, genre filters and XML readers.
- [NovelCool](sources/NovelCool.md): mobile API reader and preserving encoded image URLs.
- [Ranobes](sources/Ranobes.md): verification responses, sequential chapter lists and novel XHTML.
- [ReiManga](sources/ReiManga.md): packed WebP readers, byte ranges and image delivery limits.
- [RinkoComics](sources/RinkoComics.md): encoded canvas image lists and legacy image readers.
- [RokariComics](sources/RokariComics.md): direct reader routes while preserving saved chapter IDs.
- [Swarm](sources/Swarm.md): period feeds, languages, upload versions and comic/novel reading.
- [TempleScan](sources/TempleScan.md): the templecomic.com rebuild, home sections, novels and image headers.
- [Toonkotsu](sources/Toonkotsu.md): the rebuilt site's API, legacy id redirects, tall SVG pages drawn with the app's own decoder.
- [ValirScans](sources/ValirScans.md): Flight reader props, access flags and chapter images.
- [VyManga](sources/VyManga.md): refreshing expiring chapter links without changing library IDs.
- [XCOMIC](sources/XCOMIC.md): edition merging, server deduplication and complete chapter lists.
- [YaoiMe](sources/YaoiMe.md): the signed reader API, one-request home, image addresses the limiter misses, sorts, single-value filters and chapter variants.

- [Cocomic](sources/Cocomic.md): redesigned home, details and reader.

## operations

- [source-checks](operations/source-checks.md): the offline checker, its calibration, and the backlog.
- [reader-audit](operations/reader-audit.md): comparison of all readers and verified limits of live tests.
- [upstream-sync](operations/upstream-sync.md): keeping our `0.9/stable` level with inkdex.

## history

- [log](log.md)
