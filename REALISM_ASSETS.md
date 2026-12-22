# Realism Assets & Status

All realism code and photo/audio assets are **installed, wired, and active**:
- **Section 1**: 21 CC0 photo-scanned PBR textures + 2K castle EXR (`web/textures/`, 21.7 MB).
- **Section 2**: Stylized low-poly KayKit models were removed because they looked less realistic than the built-in articulated marble statue warriors. The `GLTFLoader` + `SkeletonUtils` + `AnimationMixer` loader remains wired in `web/warriors.js` (`web/models/manifest.json` is `{}`) if you later add **realistic** rigged medieval `.glb` characters (e.g. from Mixamo or Sketchfab).
- **Section 3**: 30 curated real recorded Kenney CC0 `.ogg` stone, footstep, steel clash, plate armor, and cloth sound effects (`web/audio/`) **layered** with warm physically-modeled marble/steel acoustics in a stone-hall reverb. Mismatched bell/pot/glass/knife clips were removed.

## Current Status

| Feature | Status | Location |
|---|---|---|
| Photo-scanned PBR textures (7 materials, 20 JPGs) | **Installed & Active** | `web/textures/` + `web/textures/manifest.json` |
| Castle lighting environment (`IndoorEnvironmentHDRI008`, 2K EXR) | **Installed & Active** | `web/textures/env/castle.exr` |
| Articulated marble statue warriors (two-bone IK, mounted knight, weapon drops) | **Active** | `web/warriors.js`, `web/warriorduel.js` |
| Realistic rigged glTF warrior loader (`GLTFLoader` r170 + `AnimationMixer`) | **Ready (no realistic `.glb` installed)** | `web/warriors.js`, `web/models/manifest.json` |
| Curated real SFX (Kenney CC0, 30 `.ogg` files) layered with physical marble/steel synth | **Installed & Active** | `web/audio/` + `web/audio/manifest.json` |
| Layered window light shafts & hall ambient occlusion (quality-gated) | **Implemented** | `web/environment.js`, `web/scene3d.js` |
| Subtle weapon-swing motion blur & killing-blow slow-mo camera push-in | **Implemented** | `web/combat.js`, `web/marbleduel.js`, `web/warriorduel.js` |
| Distinct per-piece audio & Hidden Queen reveal profiles | **Implemented** | `web/app.js`, `web/marbleduel.js` |

Everything below is free and **CC0** (public domain: no licence, no credit needed) unless noted otherwise.

## 1. Installed PBR textures & castle HDRI (re-download reference)

These 8 sets (21 files, **21.7 MB** installed) are already populated in `web/textures/`. Keep this
list for re-downloading or updating them later.

| What it becomes | Asset page | Download option |
|---|---|---|
| White marble (board squares, white pieces) | https://ambientcg.com/view?id=Marble021 | **2K-JPG** |
| Black marble (board squares, black pieces) | https://ambientcg.com/view?id=Marble016 | **2K-JPG** |
| Board frame (brown marble) | https://ambientcg.com/view?id=Marble022 | **1K-JPG** |
| Gold surface relief | https://ambientcg.com/view?id=Metal048C | **1K-JPG** |
| Hall floor (medieval paving) | https://ambientcg.com/view?id=PavingStones131 | **2K-JPG** |
| Castle walls (medieval sandstone) | https://ambientcg.com/view?id=Bricks099 | **2K-JPG** |
| Banners (red wool) | https://ambientcg.com/view?id=Fabric016 | **1K-JPG** |
| Lighting photo: medieval castle tower interior | https://ambientcg.com/view?id=IndoorEnvironmentHDRI008 | **2K** |

One-line PowerShell re-download & install from the repo root:

```powershell
$d = Join-Path $env:TEMP "hqc_realism"; New-Item -ItemType Directory -Force -Path $d | Out-Null; @("Marble021_2K-JPG.zip","Marble016_2K-JPG.zip","Marble022_1K-JPG.zip","Metal048C_1K-JPG.zip","PavingStones131_2K-JPG.zip","Bricks099_2K-JPG.zip","Fabric016_1K-JPG.zip","IndoorEnvironmentHDRI008_2K.zip") | ForEach-Object { curl.exe -fSL "https://ambientcg.com/get?file=$_" -o (Join-Path $d $_) }; python tools/install_realism_assets.py $d; Remove-Item -Recurse -Force $d
```

## 2. Install them

Put all the downloaded files in one folder, then run, from the project folder:

```
python tools/install_realism_assets.py "C:\path\to\that\folder"
```

With no folder given, it looks in your Downloads folder. The script:
- takes the colour, surface-relief (NormalGL) and roughness images from each zip,
- copies them into `web/textures/` and writes `web/textures/manifest.json`,
- lists anything it could not find.

If you download on another laptop, either copy the zips here and run the script here, or run the
script there and copy the resulting `web/textures/` folder into this project.

Refresh the game page afterwards; no server restart is needed. To go back to the generated
textures, delete `web/textures/manifest.json`, or replace its contents with `{}`.

## 3. Optional tuning

In `web/textures/manifest.json`, the `environment` entry has:
- `"intensity"`: how strongly the lighting photo lights the scene (default `0.7`; lower it if
  marble and gold look too bright, raise it if too dark).
- `"rotation"`: turns the lighting photo around the hall, in radians (for example `1.57`).

## Optional, bigger upgrade: sculpted warrior models (glTF)

Replacing the procedurally built warrior bodies in `web/warriors.js` with real sculpted,
rigged medieval character models is the biggest visual leap left. Weapons, marble materials,
contact shadows and shattering physics can stay as they are.

Free sources (download in a normal browser, then place `.glb`/`.gltf` files in `web/models/`):

| Source | Page | Notes |
|---|---|---|
| Quaternius — Ultimate Animated Character / Medieval Pack | https://quaternius.com/packs/ultimatemodularwomen.html and https://quaternius.com/index.html | **CC0**, clean low/mid-poly rigged glTF models |
| KayKit — Medieval Hexagon / Adventurers | https://kaylousberg.itch.io/ | **CC0**, glTF medieval characters & props |
| Adobe Mixamo (free account required) | https://www.mixamo.com/ | Rigged medieval knights/paladins/warriors + ready-made sword/spear/shield animations (export `.fbx` and convert to `.glb` in Blender) |
| Sketchfab (filter: **Downloadable** + **CC0** / **CC-BY**) | https://sketchfab.com/search?features=downloadable&licenses=7c23a1ba438d4306920229c12afcb5f9&q=medieval+knight&type=models | Realistic sculpted knight/warrior armour in glTF |
| Poly Haven Models | https://polyhaven.com/models | **CC0** photo-scanned props (check for chess sets / statues) |

Recommended file targets once downloaded:
- `web/models/pawn.glb` (footman / spearman)
- `web/models/knight.glb` (mounted or armoured knight)
- `web/models/bishop.glb` (cleric / war priest)
- `web/models/rook.glb` (heavy tower guard)
- `web/models/queen.glb` (sword maiden / royal warrior)
- `web/models/king.glb` (crowned king)

Note: `GLTFLoader` (`web/vendor/loaders/GLTFLoader.js`) and `loadWarriorModels()` in
`web/warriors.js` are already wired up! After placing `.glb` files in `web/models/`, add them
to `web/models/manifest.json`, for example:

```json
{
  "pawn": { "file": "pawn.glb", "scale": 1.0, "yaw": 0, "keepMaterials": false },
  "knight": { "file": "knight.glb", "scale": 1.0, "yaw": 0, "keepMaterials": false }
}
```

Any piece omitted from `web/models/manifest.json` automatically keeps its built-in procedural
two-bone IK marble statue warrior.

## Optional: real recorded sound effects

The fight sounds in `web/app.js` (`CombatAudio`) are currently synthesised with Web Audio.
Adding real recorded SFX (CC0 / royalty-free) makes steel clashes, shattering marble, and
stone-hall footsteps much more convincing.

Free sources (download in a normal browser, convert to `.mp3`/`.ogg` and place in `web/audio/`):

| Sound category | Suggested target files | Free sources |
|---|---|---|
| Sword / steel clashes & parries | `parry_01.ogg`, `parry_02.ogg`, `slash_01.ogg` | https://freesound.org/search/?q=sword+clash&f=license%3A%22Creative+Commons+0%22 |
| Stone cracking / marble shatter / rubble | `crack.ogg`, `shatter.ogg`, `rubble.ogg` | https://freesound.org/search/?q=stone+shatter&f=license%3A%22Creative+Commons+0%22 |
| Heavy footsteps / armour clatter | `step_stone.ogg`, `armour_fall.ogg` | https://freesound.org/search/?q=armor+footsteps+stone&f=license%3A%22Creative+Commons+0%22 |
| Horse gallop on stone | `gallop.ogg` | https://freesound.org/search/?q=horse+gallop+stone&f=license%3A%22Creative+Commons+0%22 |
| Castle hall reverb impulse response (IR) | `hall_ir.wav` | https://freesound.org/search/?q=stone+hall+impulse+response&f=license%3A%22Creative+Commons+0%22 |
| General CC0 RPG / Impact SFX bundles | — | https://kenney.nl/assets/impact-sounds and https://kenney.nl/assets/rpg-audio |
| OpenGameArt CC0 SFX | — | https://opengameart.org/art-search-advanced?keys=sword+stone&field_art_licenses_tid%5B%5D=17981 |
| Sonniss GDC Game Audio Bundle (annual free pack) | — | https://sonniss.com/gameaudiogdc |

`CombatAudio` in `web/app.js` already loads optional recorded samples and a stone-hall reverb
impulse response from `web/audio/manifest.json` (falling back seamlessly to per-piece Web Audio
synthesis whenever a key is missing):

```json
{
  "hallIr": "hall_ir.wav",
  "parry": ["parry_01.ogg", "parry_02.ogg"],
  "parry_queen": "queen_parry.ogg",
  "shatter": "shatter.ogg",
  "move_knight": "gallop.ogg"
}
```
