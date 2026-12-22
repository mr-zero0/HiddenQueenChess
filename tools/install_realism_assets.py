"""Installs the photo textures and HDRI listed in REALISM_ASSETS.md into web/textures/.

Usage:
    python tools/install_realism_assets.py [folder-with-downloads]

The folder (default: your Downloads folder) may hold the downloaded .zip files as they are, or
their extracted contents. Only the Python standard library is needed; if Pillow is installed,
oversized images are scaled down to the sizes below to save graphics memory.
"""
import json
import shutil
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "web" / "textures"
MODELS_OUT = ROOT / "web" / "models"
AUDIO_OUT = ROOT / "web" / "audio"
PIECE_TYPES = ("pawn", "knight", "bishop", "rook", "queen", "king")
AUDIO_EXT = (".ogg", ".wav", ".mp3")
MODEL_EXT = (".glb", ".gltf")

# material key in web/materials.js -> (ambientCG asset, max size in px, maps to use)
MATERIALS = {
    "whiteMarble": ("Marble021", 2048, ("map", "normalMap", "roughnessMap")),
    "blackMarble": ("Marble016", 2048, ("map", "normalMap", "roughnessMap")),
    "frameMarble": ("Marble022", 1024, ("map", "normalMap", "roughnessMap")),
    # gold keeps its own (themeable) colour: only the surface relief and polish are taken
    "gold": ("Metal048C", 1024, ("normalMap", "roughnessMap")),
    "floorStone": ("PavingStones131", 2048, ("map", "normalMap", "roughnessMap")),
    "wallStone": ("Bricks099", 2048, ("map", "normalMap", "roughnessMap")),
    "bannerFabric": ("Fabric016", 1024, ("map", "normalMap", "roughnessMap")),
}
HDRI = "IndoorEnvironmentHDRI008"
SUFFIX = {"map": "_color", "normalMap": "_normalgl", "roughnessMap": "_roughness"}
OUT_NAME = {"map": "color", "normalMap": "normal", "roughnessMap": "roughness"}
IMAGE_EXT = (".jpg", ".jpeg", ".png")


def _read_zip_member(zf_path: Path, name: str) -> bytes:
    with zipfile.ZipFile(zf_path) as zf:
        return zf.read(name)


def candidates(src: Path, asset: str):
    """Yield (name, reader) for every file belonging to the asset, inside zips or extracted."""
    for z in sorted(src.rglob(f"{asset}*.zip")):
        with zipfile.ZipFile(z) as zf:
            names = list(zf.namelist())
        for name in names:
            yield name, (lambda zf_path=z, n=name: _read_zip_member(zf_path, n))
    for f in sorted(src.rglob(f"{asset}*")):
        if f.is_file() and f.suffix.lower() != ".zip":
            yield f.name, (lambda p=f: p.read_bytes())


def save_image(data: bytes, dest: Path, max_size: int):
    dest.parent.mkdir(parents=True, exist_ok=True)
    try:
        from io import BytesIO
        from PIL import Image

        im = Image.open(BytesIO(data))
        if max(im.size) > max_size:
            im.thumbnail((max_size, max_size), Image.LANCZOS)
        im.convert("RGB").save(dest, quality=92)
    except ImportError:
        dest.write_bytes(data)


def main():
    src = Path(sys.argv[1]) if len(sys.argv) > 1 else Path.home() / "Downloads"
    if not src.is_dir():
        sys.exit(f"Folder not found: {src}")
    manifest_path = OUT / "manifest.json"
    manifest = json.loads(manifest_path.read_text()) if manifest_path.exists() else {}
    missing = []

    for key, (asset, max_size, slots) in MATERIALS.items():
        found = {}
        for name, read in candidates(src, asset):
            low = name.lower()
            if not low.endswith(IMAGE_EXT):
                continue
            for slot in slots:
                if slot not in found and SUFFIX[slot] in low:
                    dest = OUT / key / f"{OUT_NAME[slot]}.jpg"
                    save_image(read(), dest, max_size)
                    found[slot] = f"{key}/{dest.name}"
        if found:
            manifest[key] = found
            print(f"  ok  {key:13s} <- {asset}  ({', '.join(found)})")
        if len(found) < len(slots):
            missing.append(f"{asset} (for {key})")

    hdr = None
    for name, read in candidates(src, HDRI):
        if name.lower().endswith((".hdr", ".exr")):
            ext = Path(name).suffix.lower()
            dest = OUT / "env" / f"castle{ext}"
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(read())
            hdr = f"env/castle{ext}"
            break
    if hdr:
        manifest["environment"] = {"file": hdr, "intensity": 0.7}
        print(f"  ok  environment   <- {HDRI}")
    else:
        missing.append(f"{HDRI} (lighting photo, .hdr or .exr)")

    OUT.mkdir(parents=True, exist_ok=True)
    manifest_path.write_text(json.dumps(manifest, indent=2))
    print(f"\nWrote {manifest_path}")

    # Optional sculpted warrior glTF models placed in the source folder
    models_manifest_path = MODELS_OUT / "manifest.json"
    models_manifest = json.loads(models_manifest_path.read_text()) if models_manifest_path.exists() else {}
    models_added = []
    for piece in PIECE_TYPES:
        for f in sorted(src.glob(f"{piece}.*")):
            if f.is_file() and f.suffix.lower() in MODEL_EXT:
                MODELS_OUT.mkdir(parents=True, exist_ok=True)
                dest = MODELS_OUT / f.name
                shutil.copy2(f, dest)
                models_manifest[piece] = models_manifest.get(piece, {"file": f.name, "scale": 1.0, "yaw": 0, "keepMaterials": False})
                models_manifest[piece]["file"] = f.name
                models_added.append(f"{piece} -> {f.name}")
                break
    if models_added:
        models_manifest_path.write_text(json.dumps(models_manifest, indent=2))
        print(f"Installed models: {', '.join(models_added)}")

    # Optional recorded SFX & stone-hall IR placed in the source folder
    audio_manifest_path = AUDIO_OUT / "manifest.json"
    audio_manifest = json.loads(audio_manifest_path.read_text()) if audio_manifest_path.exists() else {}
    audio_added = []
    for f in sorted(src.iterdir()):
        if not f.is_file() or f.suffix.lower() not in AUDIO_EXT:
            continue
        stem = f.stem.lower()
        AUDIO_OUT.mkdir(parents=True, exist_ok=True)
        shutil.copy2(f, AUDIO_OUT / f.name)
        if stem in ("hall_ir", "hallir"):
            audio_manifest["hallIr"] = f.name
        else:
            key = stem.rstrip("0123456789_-") or stem
            existing = audio_manifest.get(key)
            if isinstance(existing, list):
                if f.name not in existing:
                    existing.append(f.name)
            elif isinstance(existing, str) and existing != f.name:
                audio_manifest[key] = [existing, f.name]
            else:
                audio_manifest[key] = f.name
        audio_added.append(f.name)
    if audio_added:
        audio_manifest_path.write_text(json.dumps(audio_manifest, indent=2))
        print(f"Installed audio: {', '.join(audio_added)}")

    if missing:
        print("Not found yet:\n  " + "\n  ".join(missing))
    else:
        print("All assets installed. Refresh the game page.")


if __name__ == "__main__":
    main()
