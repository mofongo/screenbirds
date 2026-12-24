// Packs birds by silhouette rather than bounding box, so they nest into each
// other. Same idea as the AvianVisitors collage: area follows count^0.65, the
// largest bird goes in the middle and the rest settle outward around it.
(function () {
  'use strict';

  var CELL = 6;          // px per occupancy cell
  var GAP = 2;           // empty cells kept around each bird
  var masks = {};

  function mask(slug) {
    if (masks[slug]) return masks[slug];
    var rec = window.SILHOUETTES[slug];
    var bytes = atob(rec[4]), w = rec[2], h = rec[3], on = [];
    for (var i = 0; i < w * h; i++) {
      if ((bytes.charCodeAt(i >> 3) >> (7 - (i & 7))) & 1) on.push([i % w, (i / w) | 0]);
    }
    return (masks[slug] = { w: w, h: h, on: on });
  }

  // The bird's footprint, in grid cells relative to its top-left corner.
  function footprint(tile, grow) {
    var m = mask(tile.slug), seen = {}, out = [];
    var sx = tile.w / m.w / CELL, sy = tile.h / m.h / CELL;
    function fill(x0, y0, x1, y1) {
      for (var y = Math.floor(y0) - grow; y <= Math.floor(y1) + grow; y++) {
        for (var x = Math.floor(x0) - grow; x <= Math.floor(x1) + grow; x++) {
          var key = (y + 500) * 4000 + x + 1000;
          if (!seen[key]) { seen[key] = 1; out.push(x, y); }
        }
      }
    }
    m.on.forEach(function (c) {
      var mx = tile.flip ? m.w - 1 - c[0] : c[0];
      fill(mx * sx, c[1] * sy, (mx + 1) * sx, (c[1] + 1) * sy);
    });
    if (tile.labelW) {
      var mid = tile.w / 2;
      fill((mid - tile.labelW / 2) / CELL, tile.h / CELL,
        (mid + tile.labelW / 2) / CELL, (tile.h + tile.labelH) / CELL);
    }
    return out;
  }

  // Every grid position, nearest the centre first.
  function positions(gw, gh) {
    var list = [], stretch = gw / gh;  // the cluster takes the screen's shape
    for (var y = 0; y < gh; y += 2) {
      for (var x = 0; x < gw; x += 2) {
        var dx = (x - gw / 2) / stretch, dy = y - gh / 2;
        list.push([x, y, dx * dx + dy * dy]);
      }
    }
    return list.sort(function (a, b) { return a[2] - b[2]; });
  }

  function tryPack(tiles, gw, gh, order) {
    var grid = new Uint8Array(gw * gh);
    return tiles.every(function (t) {
      var cells = footprint(t, 0), halfW = Math.round(t.w / CELL / 2), halfH = Math.round(t.h / CELL / 2);
      for (var p = 0; p < order.length; p++) {
        var ox = order[p][0] - halfW, oy = order[p][1] - halfH, ok = true;
        for (var i = 0; i < cells.length; i += 2) {
          var x = cells[i] + ox, y = cells[i + 1] + oy;
          if (x < 0 || y < 0 || x >= gw || y >= gh || grid[y * gw + x]) { ok = false; break; }
        }
        if (!ok) continue;
        t.x = ox * CELL; t.y = oy * CELL;
        var wide = footprint(t, GAP);
        for (var j = 0; j < wide.length; j += 2) {
          var gx = wide[j] + ox, gy = wide[j + 1] + oy;
          if (gx >= 0 && gy >= 0 && gx < gw && gy < gh) grid[gy * gw + gx] = 1;
        }
        return true;
      }
      return false;
    });
  }

  // tiles: [{slug, n, flip, labelW, labelH}]. Fills in x, y, w, h, in px within the area,
  // and removes the birds there is no room for.
  window.packBirds = function (tiles, width, height) {
    if (!tiles.length) return tiles;
    var gw = Math.floor(width / CELL), gh = Math.floor(height / CELL);
    var order = positions(gw, gh);
    var area = width * height;
    var scores = tiles.map(function (t) { return Math.pow(Math.max(1, t.n), 0.65); });
    var total = scores.reduce(function (a, b) { return a + b; }, 0);
    // Start larger than can fit and come down, so the plate is always well filled.
    tiles.forEach(function (t, i) {
      var rec = window.SILHOUETTES[t.slug], ratio = rec[0] / rec[1];
      var a = Math.min(area * 0.2, Math.max(area * 0.011, area * 0.75 * scores[i] / total));
      t.w = Math.sqrt(a * ratio);
      t.h = t.w / ratio;
    });
    tiles.sort(function (a, b) { return b.w * b.h - a.w * a.h; });
    // Names don't shrink with the birds, so on a small screen they may never all
    // fit. Rather than draw specks, leave out the least heard and start over.
    var full = tiles.map(function (t) { return [t.w, t.h]; }), scale = 1;
    while (tiles.length && !tryPack(tiles, gw, gh, order)) {
      scale *= 0.94;
      if (scale < 0.45) { tiles.pop(); scale = 0.8; }
      tiles.forEach(function (t, i) { t.w = full[i][0] * scale; t.h = full[i][1] * scale; });
    }
    // Centre the finished cluster.
    var l = Infinity, r = 0, top = Infinity, b = 0;
    tiles.forEach(function (t) {
      var over = Math.max(0, ((t.labelW || 0) - t.w) / 2);
      l = Math.min(l, t.x - over); r = Math.max(r, t.x + t.w + over);
      top = Math.min(top, t.y); b = Math.max(b, t.y + t.h + (t.labelH || 0));
    });
    tiles.forEach(function (t) { t.x += (width - l - r) / 2; t.y += (height - top - b) / 2; });
    return tiles;
  };
})();
