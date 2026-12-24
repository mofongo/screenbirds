#!/usr/bin/env python3
"""Write app/spanish.js: the Spanish name of every bird that has a picture.

Uses eBird's Puerto Rico names, and its general Spanish names for birds that have
no Puerto Rican one. Run again after adding birds. Needs no key.
"""
import json, re, urllib.request
from pathlib import Path

APP = Path(__file__).resolve().parent.parent / "app"
URL = "https://api.ebird.org/v2/ref/taxonomy/ebird?fmt=json&cat=species&locale="
# Names of species eBird has since moved to another genus: ours -> theirs
MOVED = {"accipiter-cooperii": "astur-cooperii", "accipiter-gentilis": "astur-atricapillus",
         "bubulcus-ibis": "ardea-ibis", "leiothlypis-lucidae": "leiothlypis-luciae",
         "coccothraustes-vespertinus": "hesperiphona-vespertina", "dryobates-villosus": "leuconotopicus-villosus",
         "ixobrychus-exilis": "botaurus-exilis", "oreothlypis-ruficapilla": "leiothlypis-ruficapilla",
         "phalacrocorax-auritus": "nannopterum-auritum", "regulus-calendula": "corthylio-calendula",
         "troglodytes-hiemalis": "nannus-hiemalis", "troglodytes-pacificus": "nannus-pacificus"}


def names(locale):
    with urllib.request.urlopen(URL + locale, timeout=60) as r:
        return {re.sub(r"[^a-z0-9]+", "-", b["sciName"].lower()): b["comName"] for b in json.load(r)}


local, general, english = names("es_PR"), names("es"), names("en")

table = json.loads((APP / "silhouettes.js").read_text().split("SILHOUETTES=")[1].strip().rstrip(";"))
out, from_pr = {}, 0
for slug in sorted(s for s in table if not s.endswith("-2")):
    key = MOVED.get(slug, slug)
    if key not in general:
        print("No match, add it to MOVED:", slug)
        continue
    # eBird answers in English where a list has no name of its own.
    if local[key] != english[key]:
        out[slug] = local[key]
        from_pr += 1
    elif general[key] != english[key]:
        out[slug] = general[key]
(APP / "spanish.js").write_text("// Spanish bird names from eBird, Puerto Rican where there is one. Made by art/spanish_names.py\n"
                                "window.SPANISH=" + json.dumps(out, ensure_ascii=False, separators=(",", ":")) + ";\n")
print(len(out), "names,", from_pr, "of them Puerto Rican")
