# Screenbirds

An LG webOS TV app that shows the birds heard near you as a collage of
woodblock-style prints. The more a bird is heard, the bigger it is drawn.
A TV version of [Avian Visitors](https://theodore.net/projects/AvianVisitors/).

Detections come from public [BirdWeather](https://app.birdweather.com) stations
around your ZIP or postal code. There is no server and no key.

## Put it on the TV

Needs `npm install -g @webos-tools/cli`, and the TV on the same network.

1. Make a free account at https://webostv.developer.lge.com.
2. On the TV, install **Developer Mode** from the LG app store, sign in, and
   turn on Dev Mode Status. The TV restarts.
3. Open Developer Mode again, turn on **Key Server**, and note the IP address
   and passphrase.
4. On this computer:

       ares-setup-device --add tv -i "host=TV_IP" -i "port=9922" -i "username=prisoner"
       ares-novacom --device tv --getkey
       ./deploy.sh

Developer Mode expires. Press **EXTEND** in the Developer Mode app before the
remaining session runs out, or the TV removes the app and you must install again.

## On the web

The same `app/` folder is also the web version, for laptops and phones:
https://mofongo.github.io/screenbirds/. After committing a change, run
`./publish-web.sh` to put it online. To try it locally:
`python3 -m http.server -d app`, then open http://localhost:8000.

To share a place, add its code to the address:
https://mofongo.github.io/screenbirds/?zip=10001

The picture shown when a link is shared is `app/preview.jpg`. Edit
`card/card.html` and run `./card/make.sh` to change it. If the site moves, update
its address in the `og:image` tag in `app/index.html`.

## Remote

- Arrows: pick a bird. OK: play its latest nearby recording.
- Down past the last bird, or OK with no bird picked: go to Settings.
- Back: unpick, then leave the app.

After a minute without input, a slide show fades from one bird to the next. OK,
or a click on the bird, plays its call. Left and right change birds. Back, up,
down, or a click anywhere else returns to all the birds.

## Files

- `app/birds.js`: BirdWeather and postal code lookups. To use your own
  microphone later, replace `nearby` and `latest` here.
- `app/layout.js`: the silhouette packing.
- `app/main.js`: drawing, remote control, settings, screen care.
- `app/birds/`, `app/silhouettes.js`: artwork and its outlines.

To debug on the TV, run
`ares-inspect --device tv --app com.screenbirds.app --open`.

## Adding birds

A bird with no picture is left out of the collage and counted in the caption.
`art/draw.py` paints new ones with Google's Gemini, which costs a few cents each,
from the list in `art/birds.txt`. Set it up with
`python3 -m venv art/venv && art/venv/bin/pip install pillow numpy`, then see the
top of the script. Check every painting against the real bird before adding it.

## License

CC BY-NC-SA 4.0 (see `LICENSE`), so personal and non-commercial use only.
Illustrations and silhouettes are from
[AvianVisitors](https://github.com/Twarner491/AvianVisitors) by Teddy Warner;
the images were resized and converted to WebP. The 24 species in `art/birds.txt`
are not his: they were made for this project with Gemini, using his prints as the
style reference and Wikipedia photos for anatomy. Spanish names are from
[eBird](https://ebird.org), Puerto Rican where there is one; `art/spanish_names.py`
updates them. The Newsreader font is under the
SIL Open Font License (`app/fonts/OFL.txt`).
