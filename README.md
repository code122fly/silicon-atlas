# SILICON ATLAS · 芯图

An interactive 3D CPU lab that takes 77 processors from package to die to nanoscale layout, backed by 194 vendor manuals.

一块硅片里的城市：把 77 种处理器按数据手册的真实尺寸建成 3D 模型，拆开封装、裸片与版图，看清核心、缓存、互连怎么排布，信号从哪里出发、停在哪里。

![SILICON ATLAS](docs/shot-hero.png)

---

## What it is

A static website built with Three.js and plain JavaScript. No build step, no backend, no dependencies to install — every chip, layout, silkscreen and datasheet index is generated in the browser or baked into data files.

The project is meant to be read as a learning tool rather than a gallery: you pick a processor, open it up, and move between five orders of magnitude — from a 45 mm package down to a few hundred nanometres of standard-cell rows.

## Highlights

**3D lab**
- 77 processors with real package outlines, pin pitches and die sizes
- Three views: assembled package, exploded stack, bare die
- Nanoscale layout where fin, gate and contact patterns follow each functional block's routing direction and pitch
- Hotspots with three depth levels (intro / classroom / professional)
- Fullscreen mode with a live magnification readout

**Learning path**
- Presentation mode with keyboard-driven camera steps
- Auto tour that stops as soon as you touch the model
- Local bookmarks that restore the last chip, view and camera on reload

**Comparison**
- A/B mode renders two chips side by side on independent canvases
- The right viewport mirrors the left camera, so both chips stay in the same orientation and scale

**Knowledge base**
- 77-entry processor lineage with overview, key specs, microarchitecture, layout and historical placement
- Microarchitecture anatomy and a five-stage pipeline walkthrough
- 194 vendor manuals indexed into a five-page reading view: pinout, timing, instruction encoding, electrical and package

**Ambience**
- A procedural circuit field behind the page: Manhattan routing with 45° chamfers, hover current that travels along the network, click pulses and a diffraction sheen

## Quick start

ES modules require an HTTP origin, so opening `index.html` directly from disk will not work.

**Windows**

```
双击 启动预览.bat
```

The script picks whichever runtime is available (Python or Node), serves the folder on port 8811 and opens the browser.

**Any platform**

```bash
python -m http.server 8811
# or
npx --yes http-server -p 8811 -c-1
```

Then open <http://127.0.0.1:8811/>.

## Project structure

```
cpu-lab/
├── index.html              page shell and content
├── 启动预览.bat             local preview launcher
├── assets/
│   ├── css/style.css       layout, typography, responsive rules
│   ├── js/
│   │   ├── main.js         app shell, routing between sections, compare mode
│   │   ├── viewer.js       Three.js viewer: package, die, layout, hotspots
│   │   ├── models.js       procedural package and die geometry
│   │   ├── die-layout.js   die floorplan and standard-cell map generation
│   │   ├── cpus.js         hand-authored chips with detailed blocks
│   │   ├── archive-data.js 77-processor archive dataset
│   │   ├── archive.js      archive list, sorting, filtering
│   │   ├── datasheets.js   194-manual index
│   │   ├── manual-reads.js five-page reading index per manual
│   │   ├── chip-preview.js list thumbnails
│   │   ├── layer-visuals.js exploded-view layer labels
│   │   └── circuit-bg.js   background circuit field
│   └── manuals/            page scans for scanned-only manuals
└── docs/                   screenshots used by the documentation
```

## Data

| Item | Count |
| --- | --- |
| Processors | 77 |
| Vendor manuals | 194 |
| Scanned manuals with page images | 12 |
| Hand-authored detailed layouts | 4 |
| Repository size | ~19.5 MB |

## Notes

- Package dimensions, pin counts and die sizes follow published datasheets; board-level parts (1959–1970 logic boards, PoP stacks) are modelled as their real assemblies rather than a die.
- Transistor-level and standard-cell patterns are rule-based reconstructions that respect each block's routing direction and pitch. They are not vendor floorplans, which are not public.
- Manuals and trademarks belong to their original vendors; the index links to titles and page positions for study purposes.
- Tested in current Chrome and Edge. WebGL2 is required for the 3D lab.

## Deploy

Any static host works. For GitHub Pages: Settings → Pages → Deploy from a branch → `main` / `(root)`. For a one-off upload, drag the folder onto <https://app.netlify.com/drop>.

## License

Code is released for learning and personal use. Documentation text and manual metadata are provided for study; referenced manuals remain the property of their vendors.
