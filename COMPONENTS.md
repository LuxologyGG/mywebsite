# Components

Where third-party code, data, fonts and ideas in this repo come from, and under what terms.
Everything below is self-hosted under `public/assets/` unless noted; the site makes no CDN calls.

## Vendored code

| What | Version | Where | License | Notes |
|---|---|---|---|---|
| NumberFlow (vanilla `<number-flow>`) | 0.6.2 | `public/assets/vendor/number-flow/` | MIT | The live counters in the now room. `esm-env` is replaced by a three-line shim (`esm-env.js`) through an import map, so no bundler is needed. |

There is no animation library. Every spring, burst and transition is written by hand: CSS, the
Web Animations API, or the site's own frame loop.

## Fonts (SIL Open Font License 1.1)

| Font | Source |
|---|---|
| Redaction (35, 50, 100, regular, italic) | MCKL Inc., the Redaction project. License in `public/assets/fonts/Redaction-OFL.txt` |
| Schibsted Grotesk (variable weight) | The Schibsted Grotesk Project Authors. License in `public/assets/fonts/SchibstedGrotesk-OFL.txt` |
| Departure Mono | Helena Zhang. License in `public/assets/fonts/DepartureMono-OFL.txt` |

## Data

| What | Where | License |
|---|---|---|
| Natural Earth 1:50m land, lakes and admin-1 lines, simplified | `public/assets/data/world.json` | Public domain |
| The Great Lakes outlines (pin toss and the guestbook map), traced by hand for this site | `public/assets/js/rooms/guestbook/lakes.js` | Original |
| OpenStreetMap raster tiles (the `/tools` background only, fetched at runtime) | tile.openstreetmap.org | ODbL, © OpenStreetMap contributors, credited on the page |

CARTO basemaps, which the previous version used for its map background, now answer every
keyless request with an "API KEY REQUIRED" tile, so they are no longer used anywhere.

## Written for this site, with credit for the ideas

| Piece | Code | Idea credited to |
|---|---|---|
| Character-cell renderer (`field/engine.js`, `field/gl.js`) | Original | Technique (cells sampled against shapes, light skin gets sparse glyphs) from [ascii-koi](https://github.com/pursurer/ascii-koi) (MIT) and [pocketstudio's ascii animals](https://www.pocketstudio.design/ascii-animals-app) |
| The stage: one canvas under every room, morphing between scenes (`stage/*.js`) | Original | The same two references |
| 31 procedural specimens (`field/motifs-*.js`) | Original | Each one is a topic from Camron's own list |
| The Homa bird in characters (`content/homa-mark.js`, `stage/raster.js`) | Original rasterizer | Homa's own mark, from homa.bio |
| Liquid glass (`#liquid-glass` SVG filter used as `backdrop-filter`) | Original markup | The feTurbulence + feDisplacementMap recipe seen on pocketstudio |
| Live presence, cursors with each visitor's local time, reactions, guestbook | Original | [ewan.my](https://ewan.my) |
| Cursor that changes shape per room | Original | React Bits Crosshair / TargetCursor (MIT + Commons Clause, not copied) |
| Command palette | Original | Quartz search and popovers (MIT, not copied) |
| Springy presses and magnetic buttons (`ui/press.js`) | Original | Damped springs as in react-spring and Framer Motion (MIT, not copied) |
| Glyph bursts, confetti and the room-change ring (`ui/fx.js`) | Original | The site's own cell grid |
| Synthesized sounds, off until turned on (`ui/sfx.js`) | Original, Web Audio | None; no audio files ship |
| The arcade frame every game shares (`play/shell.js`) and the four games | Original | Keepy-uppy, stacking, paper planes and pin throwing are playground games, not any one product |
| The link preview (`og.png`): the portrait drawn in glyphs | Original, rendered once from `photos/pfp.png` | None |

No component source was copied verbatim; where a library's approach was used, the code above was
written for this site's vanilla, no-build setup. None of this is credited on the site itself.
