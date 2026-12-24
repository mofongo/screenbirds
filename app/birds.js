// Where the birds come from: BirdWeather's public API, with zippopotam.us to
// turn a ZIP or postal code into coordinates. Neither needs a key.
(function () {
  'use strict';

  var API = 'https://app.birdweather.com/graphql';
  var RADII = [15, 30, 50, 100];  // miles; stop at the first with enough birds
  var ENOUGH = 10;

  function getJson(url, options) {
    var timer, abort = new AbortController();
    timer = setTimeout(function () { abort.abort(); }, 20000);
    return fetch(url, Object.assign({ signal: abort.signal }, options)).then(function (res) {
      if (!res.ok) { var e = new Error('HTTP ' + res.status); e.status = res.status; throw e; }
      return res.json();
    }).finally(function () { clearTimeout(timer); });
  }

  function query(text, variables) {
    return getJson(API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: text, variables: variables })
    }).then(function (reply) {
      if (reply.errors || !reply.data) throw new Error('BirdWeather error');
      return reply.data;
    });
  }

  function slugify(sci) {
    return sci.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  }

  function area(place, miles, hours) {
    var dLat = miles / 69, dLon = miles / (69 * Math.max(0.2, Math.cos(place.lat * Math.PI / 180)));
    return {
      period: { count: hours, unit: 'hour' },
      ne: { lat: place.lat + dLat, lon: place.lon + dLon },
      sw: { lat: place.lat - dLat, lon: place.lon - dLon }
    };
  }

  // Resolves to {code, name, lat, lon}, or null when there is no such code.
  function locate(text) {
    var code = text.toUpperCase().replace(/[\s-]/g, '');
    var url;
    // The lookup service files Puerto Rico and the US Virgin Islands separately.
    if (/^00[679]\d\d$/.test(code)) url = 'pr/' + code;
    else if (/^008\d\d$/.test(code)) url = 'vi/' + code;
    else if (/^\d{5}$/.test(code)) url = 'us/' + code;
    else if (/^[A-Z]\d[A-Z](\d[A-Z]\d)?$/.test(code)) url = 'ca/' + code.slice(0, 3);
    else return Promise.resolve(null);
    return getJson('https://api.zippopotam.us/' + url).then(function (reply) {
      var p = reply.places && reply.places[0];
      if (!p) return null;
      return {
        code: code,
        name: p['place name'].replace(/\s*\(.*$/, ''),
        lat: +p.latitude, lon: +p.longitude
      };
    }, function (e) {
      if (e.status === 404) return null;
      throw e;
    });
  }

  // Resolves to {miles, birds: [{id, sci, com, n, slug}], undrawn}, most heard
  // first. undrawn counts the species left out because they have no picture.
  function nearby(place, hours) {
    function attempt(i) {
      return query(
        'query($period: InputDuration, $ne: InputLocation, $sw: InputLocation) {' +
        ' topSpecies(period: $period, ne: $ne, sw: $sw, limit: 80) {' +
        ' count species { id commonName scientificName } } }',
        area(place, RADII[i], hours)
      ).then(function (data) {
        var birds = data.topSpecies.map(function (row) {
          return {
            id: row.species.id, n: row.count, slug: slugify(row.species.scientificName),
            sci: row.species.scientificName, com: row.species.commonName
          };
        }).filter(function (b) { return window.SILHOUETTES[b.slug]; });
        if (birds.length < ENOUGH && i + 1 < RADII.length) return attempt(i + 1);
        birds.sort(function (a, b) { return b.n - a.n; });
        return { miles: RADII[i], birds: birds, undrawn: data.topSpecies.length - birds.length };
      });
    }
    return attempt(0);
  }

  // The latest detection of one species: {at, url, start, end}, or null.
  function latest(place, miles, hours, id) {
    var v = area(place, miles, hours);
    v.ids = [id];
    return query(
      'query($period: InputDuration, $ne: InputLocation, $sw: InputLocation, $ids: [ID!]) {' +
      ' detections(first: 1, period: $period, ne: $ne, sw: $sw, speciesIds: $ids) {' +
      ' nodes { timestamp soundscape { url startTime endTime } } } }', v
    ).then(function (data) {
      var d = data.detections.nodes[0], s = d && d.soundscape;
      return d ? { at: new Date(d.timestamp), url: s && s.url, start: s ? s.startTime : 0, end: s ? s.endTime : 0 } : null;
    });
  }

  window.Birds = { locate: locate, nearby: nearby, latest: latest };
})();
