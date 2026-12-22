# Realism assets: what to download (blocker)

The game is ready to use real photo-scanned textures and a real photographed lighting
environment. It picks them up automatically once they are installed. They could not be
downloaded from this laptop: the asset site (ambientCG) refuses automated downloads (HTTP 403),
and Poly Haven blocks automated access entirely. Downloading them in a normal web browser works.

Everything below is free and **CC0** (public domain: no licence, no credit needed).

## 1. Download these (in a browser)

Open each link, choose the format shown, and click download. Keep the `.zip` files as they are.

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

Total download: roughly 100 MB.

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

## Optional, bigger upgrade (not done)

A photo-scanned chess set would replace the hand-built pieces. Poly Haven
(https://polyhaven.com/models) lists free CC0 models; check whether a chess set is available
there. Using one needs extra code to load and map its pieces, so ask before relying on it.
