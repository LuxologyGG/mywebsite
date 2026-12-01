# Components

Where third-party code, data, fonts and ideas in this repo come from, and under what terms.
Everything below is self-hosted under `public/assets/` unless noted; the site makes no CDN calls.

## Vendored code

| What | Version | Where | License | Notes |
|---|---|---|---|---|
| GSAP core, ScrollTrigger, SplitText | 3.15.1 | `public/assets/vendor/` | GSAP Standard "no charge" license (https://gsap.com/standard-license) | Section headline reveals, counters, small entrances. |
| Lenis | 1.3.30 | `public/assets/vendor/lenis.min.js` | MIT | Smooth scroll, driven from the GSAP ticker. |
| NumberFlow (vanilla `<number-flow>`) | 0.6.2 | `public/assets/vendor/number-flow/` | MIT | Live counters. `esm-env` is replaced by a three-line shim (`esm-env.js`) through an import map, so no bundler is needed. |

## Fonts (SIL Open Font License 1.1)

| Font | Source |
|---|---|
| Geist, Geist Mono, Geist Pixel (Square) | `geist@1.9.2` npm package (Vercel) |
| Instrument Serif (regular, italic) | Google Fonts, downloaded once as woff2 |

## Data

| What | Where | License |
|---|---|---|
| Natural Earth 1:50m land, lakes and admin-1 lines, simplified | `public/assets/data/world.json` | Public domain |
| OpenStreetMap raster tiles (the `/tools` background only, fetched at runtime) | tile.openstreetmap.org | ODbL, © OpenStreetMap contributors, credited on the page |

CARTO basemaps, which the previous version used for its map background, now answer every
keyless request with an "API KEY REQUIRED" tile, so they are no longer used anywhere.

## Written for this site, with credit for the ideas

| Piece | Code | Idea credited to |
|---|---|---|
| Character-cell renderer (`field/engine.js`, `field/gl.js`) | Original | Technique (cells sampled against shapes, light skin gets sparse glyphs) from [ascii-koi](https://github.com/pursurer/ascii-koi) (MIT) and [pocketstudio's ascii animals](https://www.pocketstudio.design/ascii-animals-app) |
| 31 procedural specimens (`field/motifs-*.js`) | Original | Each one is a topic from Camron's own list |
| Liquid glass (`#liquid-glass` SVG filter used as `backdrop-filter`) | Original markup | The feTurbulence + feDisplacementMap recipe seen on pocketstudio |
| Presence chips with each visitor's local time, reactions, guestbook | Original | [ewan.my](https://ewan.my) |
| Progressive-blur header, live clocks | Original CSS | phantom.land |
| Cursor reticle that locks onto targets | Original | React Bits Crosshair / TargetCursor (MIT + Commons Clause, not copied) |
| Spotlight border on cards | Original | React Bits SpotlightCard (not copied) |
| Writing list preview that follows the pointer | Original | Smooth UI hover-image-list (MIT, not copied) |
| Sliding segmented thumb | Original | transitions.dev tabs (not copied) |
| Section rail | Original | Kokonut UI scroll-index (MIT, not copied) |
| Command palette, story links | Original | Quartz search and popovers (MIT, not copied) |

No component source was copied verbatim; where a library's approach was used, the code above was
written for this site's vanilla, no-build setup.
