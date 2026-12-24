#!/usr/bin/env python3
"""Draw birds the app has no picture for, in the style of the ones it has.

    ./art/draw.py paint            paint every bird in birds.txt that has no raw picture
    ./art/draw.py paint SLUG...    repaint these
    ./art/draw.py fix SLUG "..."   have Gemini change one thing in a painting
    ./art/draw.py sheet            make art/raw/sheet.jpg, to look them over
    ./art/draw.py add SLUG...      cut these out and add them to the app

Painting uses Google's Gemini and costs money. Each picture is one request. The
key is read from the macOS Keychain; store it from your own terminal with:

    security add-generic-password -a "$USER" -s screenbirds-gemini -w
"""
import base64, io, json, os, re, subprocess, sys, time, urllib.error, urllib.parse, urllib.request
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

HERE = Path(__file__).resolve().parent
RAW, PHOTOS = HERE / "raw", HERE / "photos"
APP = Path(os.environ.get("SCREENBIRDS_APP", HERE.parent / "app"))
MODEL = os.environ.get("GEMINI_IMAGE_MODEL", "gemini-2.5-flash-image")
CREAM = (239, 228, 204)
STYLE = ["cyanocitta-cristata", "haemorhous-mexicanus"]  # finished prints shown to the model

PROMPT = """Paint one perched {com} ({sci}) as an Edo-period Japanese kacho-e woodblock print.

The first image is a photo of a {com}. Use it only for anatomy, proportions and colors.
The other images are finished prints from the set this one joins. Match their technique
exactly: crisp dark ink outline around the whole bird, a few flat color zones with soft
watercolor washes, simplified feather lines, earthy mineral pigments. Do not copy their species.

What must be right for this species: {note}

- Side view, whole bird in frame, filling about half of it, with wide empty margins.
- Exactly one head, one bill, two legs and two feet, one tail, wings folded.
- Only markings this species really has. Do not carry over wing bars, streaks or
  patches from the other prints.
- Small slim feet, toes lightly curled. Do not draw a perch.
- The background is one flat, even, warm cream paper color and nothing else: no branch,
  leaves, scenery, shadow, border, text or signature.
"""


def slugify(sci):
    return re.sub(r"[^a-z0-9]+", "-", sci.lower()).strip("-")


def birds():
    out = {}
    for line in (HERE / "birds.txt").read_text().splitlines():
        if line.strip() and not line.startswith("#"):
            sci, com, note = (part.strip() for part in line.split("|"))
            out[slugify(sci)] = (sci, com, note)
    return out


def get(url):
    req = urllib.request.Request(url, headers={"User-Agent": "bird-art-script/1.0"})
    with urllib.request.urlopen(req, timeout=60) as r:
        return r.read()


def photo(slug, com):
    path = PHOTOS / f"{slug}.jpg"
    if not path.exists():
        title = urllib.parse.quote(com.capitalize().replace(" ", "_"))
        for name in (urllib.parse.quote(com.replace(" ", "_")), title):
            try:
                page = json.loads(get("https://en.wikipedia.org/api/rest_v1/page/summary/" + name))
                source = page["thumbnail"]["source"]
                break
            except (urllib.error.HTTPError, KeyError):
                source = None
        if not source:
            raise RuntimeError("no Wikipedia photo")
        PHOTOS.mkdir(exist_ok=True)
        image = Image.open(io.BytesIO(get(source))).convert("RGB")
        image.thumbnail((384, 384))
        image.save(path, quality=90)
        time.sleep(1)
    return Image.open(path).convert("RGB")


def style_print(slug):
    bird = Image.open(APP / "birds" / f"{slug}.webp").convert("RGBA")
    side = int(max(bird.size) * 1.6)
    page = Image.new("RGB", (side, side), CREAM)
    page.paste(bird, ((side - bird.width) // 2, (side - bird.height) // 2), bird)
    return page


def key():
    found = subprocess.run(["security", "find-generic-password", "-s", "screenbirds-gemini", "-w"],
                           capture_output=True, text=True)
    if found.returncode:
        sys.exit("No Gemini key in the Keychain. See the top of this file.")
    return found.stdout.strip()


def paint(slug, sci, com, note, api_key):
    ask(slug, PROMPT.format(sci=sci, com=com, note=note),
        [photo(slug, com)] + [style_print(s) for s in STYLE], api_key)


def fix(slug, change, api_key):
    ask(slug, f"Edit this woodblock print of a bird. {change} Keep everything else exactly as it is: "
        "the same bird, pose, outline, colors, size and plain cream background.",
        [Image.open(RAW / f"{slug}.png")], api_key)


def ask(slug, text, images, api_key):
    def part(image):
        buf = io.BytesIO()
        image.save(buf, "PNG")
        return {"inline_data": {"mime_type": "image/png", "data": base64.b64encode(buf.getvalue()).decode()}}

    parts = [{"text": text}] + [part(i) for i in images]
    body = {"contents": [{"parts": parts}], "generationConfig": {"responseModalities": ["TEXT", "IMAGE"]}}
    req = urllib.request.Request(
        f"https://generativelanguage.googleapis.com/v1beta/models/{MODEL}:generateContent",
        json.dumps(body).encode(), {"Content-Type": "application/json", "x-goog-api-key": api_key})
    for wait in (10, 30, 60, None):
        try:
            with urllib.request.urlopen(req, timeout=180) as r:
                reply = json.load(r)
            break
        except urllib.error.HTTPError as e:
            if e.code not in (429, 500, 503) or wait is None:
                raise RuntimeError(f"Gemini said {e.code}: {e.read()[:300].decode(errors='replace')}")
            time.sleep(wait)
    for candidate in reply.get("candidates", []):
        for p in candidate.get("content", {}).get("parts", []):
            if "inlineData" in p:
                RAW.mkdir(exist_ok=True)
                old = RAW / f"{slug}.png"
                if old.exists():
                    (RAW / "old").mkdir(exist_ok=True)
                    old.rename(RAW / "old" / f"{slug}-{int(time.time())}.png")
                Image.open(io.BytesIO(base64.b64decode(p["inlineData"]["data"]))).convert("RGB").save(RAW / f"{slug}.png")
                return
    raise RuntimeError("Gemini returned no picture")


def cut_out(image):
    """Make the paper around the bird transparent. Pale plumage inside the ink
    outline can't be reached from the border, so it survives."""
    rgb = np.asarray(image.convert("RGB")).astype(int)
    h, w, _ = rgb.shape
    edge = np.concatenate([rgb[:12].reshape(-1, 3), rgb[-12:].reshape(-1, 3),
                           rgb[:, :12].reshape(-1, 3), rgb[:, -12:].reshape(-1, 3)])
    paper = np.median(edge, axis=0)
    far = np.sqrt(((rgb - paper) ** 2).sum(2))
    limit = min(40, max(14, 2.5 * np.percentile(np.sqrt(((edge - paper) ** 2).sum(1)), 99)))
    flood = Image.fromarray(np.where(far < limit, 128, 0).astype(np.uint8)).copy()
    for x in range(0, w, 16):
        for y in (0, h - 1):
            if flood.getpixel((x, y)) == 128:
                ImageDraw.floodfill(flood, (x, y), 255)
    for y in range(0, h, 16):
        for x in (0, w - 1):
            if flood.getpixel((x, y)) == 128:
                ImageDraw.floodfill(flood, (x, y), 255)
    alpha = Image.fromarray(np.where(np.asarray(flood) == 255, 0, 255).astype(np.uint8))
    alpha = alpha.filter(ImageFilter.MinFilter(3)).filter(ImageFilter.MaxFilter(3))
    share = np.asarray(alpha).mean() / 255
    if not 0.03 < share < 0.6:
        raise RuntimeError(f"cutout looks wrong: the bird covers {share:.0%} of the picture")
    out = image.convert("RGBA")
    out.putalpha(alpha.filter(ImageFilter.GaussianBlur(0.7)))
    return out.crop(alpha.getbbox())


def add(slug):
    bird = cut_out(Image.open(RAW / f"{slug}.png"))
    bird.thumbnail((640, 640), Image.LANCZOS)
    bird.save(APP / "birds" / f"{slug}.webp", quality=82, method=6)
    small = bird.getchannel("A")
    small.thumbnail((93, 93), Image.LANCZOS)
    bits = np.packbits(np.asarray(small).ravel() > 40).tobytes()

    path = APP / "silhouettes.js"
    head, _, rest = path.read_text().partition("window.SILHOUETTES=")
    table = json.loads(rest.strip().rstrip(";"))
    table[slug] = [bird.width, bird.height, small.width, small.height, base64.b64encode(bits).decode()]
    path.write_text(head + "window.SILHOUETTES=" + json.dumps(dict(sorted(table.items())), separators=(",", ":")) + ";\n")


def sheet():
    files = sorted(p for p in RAW.glob("*.png"))
    page = Image.new("RGB", (6 * 340, -(-len(files) // 6) * 370), "white")
    for i, p in enumerate(files):
        x, y = i % 6 * 340, i // 6 * 370
        image = Image.open(p)
        image.thumbnail((330, 330))
        page.paste(image, (x, y))
        ImageDraw.Draw(page).text((x + 6, y + 340), p.stem, fill="black", font_size=20)
    page.save(RAW / "sheet.jpg", quality=88)
    print(RAW / "sheet.jpg")


def main():
    command, names, known = (sys.argv[1:2] or [""])[0], sys.argv[2:], birds()
    if command == "fix" and len(names) == 2 and names[0] in known:
        fix(names[0], names[1], key())
        print("ok    ", names[0])
        return
    unknown = [n for n in names if n not in known]
    if unknown:
        sys.exit("Not in birds.txt: " + ", ".join(unknown))
    if command == "sheet":
        sheet()
    elif command in ("paint", "add") and (names or command == "paint"):
        api_key = key() if command == "paint" else None
        failed = 0
        for slug in names or [s for s in known if not (RAW / f"{s}.png").exists()]:
            try:
                paint(slug, *known[slug], api_key) if command == "paint" else add(slug)
                print("ok    ", slug, flush=True)
            except Exception as e:
                failed += 1
                print("FAILED", slug, e, flush=True)
        sys.exit(bool(failed))
    else:
        sys.exit(__doc__)


if __name__ == "__main__":
    main()
