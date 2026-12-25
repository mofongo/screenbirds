(function () {
  'use strict';

  var REFRESH = 5 * 60 * 1000;      // ask for new birds
  var REARRANGE = 60 * 60 * 1000;   // new layout even if nothing changed, for OLED panels
  var IDLE = 15 * 1000;             // hide the caption after this long
  var SHOW_AFTER = 60 * 1000;       // start the slide show after this long
  var SLIDE = 10 * 1000;            // time for each bird in it
  var KEY = { LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40, OK: 13, BACK: 461, ESC: 27 };
  var ON_TV = !!(window.PalmSystem || window.PalmServiceBridge);
  var AREA = {};      // where birds may go, set by fit()
  var fitted = '';

  var CHOICES = {
    hours: [[1, '1 hour'], [6, '6 hours'], [24, '24 hours'], [168, '7 days']],
    max: [[8, '8'], [16, '16'], [24, '24'], [36, '36']],
    names: [['en', 'English'], ['es', 'Spanish'], ['both', 'English and Spanish'], ['off', 'Off']],
    awake: [[true, 'On'], [false, 'Off']]
  };

  // Everything is designed for a 1080px-tall TV. Other screens get a page of
  // their own shape, scaled to match; tall phones get a narrower one so that
  // the text stays readable. Returns whether the shape really changed.
  function fit() {
    var iw = document.documentElement.clientWidth, ih = document.documentElement.clientHeight, tall = ih > iw;
    var scale = tall ? Math.min(iw / 640, ih / 1150) : Math.max(Math.min(ih / 1080, iw / 1300), 0.5);
    var w = Math.round(iw / scale), h = Math.round(ih / scale), body = document.body;
    body.style.width = w + 'px';
    body.style.height = h + 'px';
    body.style.transform = scale === 1 ? '' : 'scale(' + scale + ')';
    body.classList.toggle('tall', tall);
    AREA = tall ? { x: 24, y: 32, w: w - 48, h: h - 200, tall: true } : { x: 70, y: 40, w: w - 140, h: h - 150 };
    // Phone address bars change the height a little as they slide away.
    var shape = Math.round(w / 40) + 'x' + Math.round(h / 160), changed = shape !== fitted;
    fitted = shape;
    return changed;
  }

  function $(id) { return document.getElementById(id); }
  var stage = $('stage'), message = $('message'), caption = $('caption');
  var show = $('show'), panel = $('settings'), postal = $('postal'), note = $('settings-note');
  var gear = $('open-settings');

  function load(key, fallback) {
    try { return JSON.parse(localStorage.getItem(key)) || fallback; } catch (e) { return fallback; }
  }
  function save(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* storage full or off */ }
  }

  var settings = Object.assign({ place: null, hours: 24, max: 24, names: null, awake: true }, load('settings', {}));
  if (typeof settings.names === 'boolean') settings.names = settings.names ? null : 'off';  // older versions
  var found = load('found', null);  // last successful answer, shown at once on launch
  var tiles = [], picked = null, shownKey = '', shownAt = 0;
  var showing = null;               // the bird on screen in the slide show
  var request = 0, refreshTimer, idleTimer, showTimer, slideTimer, slideToken = 0, playToken = 0;
  var listening = false;  // a call is loading or playing

  // Browsers also send mouse events when the page changes under a pointer that
  // is lying still. Those must not pick a bird or cut off a call.
  var pointer = '', pointerEvent = null, pointerMoved = false;
  function moved(e) {
    if (e !== pointerEvent) {
      var at = e.screenX + ',' + e.screenY;
      pointerMoved = at !== pointer;
      pointer = at; pointerEvent = e;
    }
    return pointerMoved;
  }

  // ---- Sharing: ?zip=00901 opens the page on that place ----

  function linkedCode() {
    var m = /[?&]zip=([^&]*)/i.exec(location.search);
    return m ? m[1].replace(/[^a-z0-9]/gi, '').toUpperCase() : '';
  }
  // Keep the address bar ready to copy.
  function showInAddress() {
    if (!ON_TV) history.replaceState(null, '', '?zip=' + settings.place.code);
  }

  // ---- Collage ----

  var ruler = document.createElement('canvas').getContext('2d');
  function labelWidth(text) {
    ruler.font = 'italic 24px Newsreader';
    return Math.ceil(ruler.measureText(text).width) + 12;
  }

  // Until someone chooses, places in Puerto Rico get both languages.
  function nameMode() {
    return settings.names || (settings.place && /^00[679]/.test(settings.place.code) ? 'both' : 'en');
  }
  function namesOf(bird) {
    var mode = nameMode(), es = window.SPANISH[bird.slug];
    if (mode === 'off') return [];
    if (!es) return [bird.com];
    return mode === 'both' ? [bird.com, es] : [mode === 'es' ? es : bird.com];
  }

  function say(text) { message.textContent = text; message.hidden = !text; }

  function birdsToShow() {
    return found ? found.birds.slice(0, AREA.tall ? Math.min(16, settings.max) : settings.max) : [];
  }

  function draw(force) {
    var birds = birdsToShow();
    // Redraw when the birds, or their order, change. Counts alone tick constantly.
    var key = [nameMode()].concat(birds.map(function (b) { return b.slug; })).join();
    if (!force && key === shownKey && Date.now() - shownAt < REARRANGE) return;
    if (picked && !force) return;  // don't move birds while someone is browsing them
    shownKey = key; shownAt = Date.now();
    pick(null);

    tiles = packBirds(birds.map(function (b) {
      var flies = window.SILHOUETTES[b.slug + '-2'] && Math.random() < 0.15;
      var names = namesOf(b);
      return {
        bird: b, names: names, n: b.n, slug: flies ? b.slug + '-2' : b.slug,
        flip: Math.random() < 0.5, 
        labelW: Math.max.apply(null, [0].concat(names.map(labelWidth))), labelH: names.length * 30
      };
    }), AREA.w, AREA.h);

    var plate = document.createElement('div');
    plate.className = 'plate';
    var loads = tiles.map(function (t) {
      var el = document.createElement('div'), img = new Image();
      el.className = 'bird' + (t.flip ? ' flip' : '');
      el.style.cssText = 'left:' + (t.x + AREA.x) + 'px;top:' + (t.y + AREA.y) + 'px;width:' + t.w + 'px;height:' + t.h + 'px';
      img.alt = t.bird.com;
      img.src = 'birds/' + t.slug + '.webp';
      el.appendChild(img);
      if (t.names.length) {
        var label = el.appendChild(document.createElement('span'));
        t.names.forEach(function (name) { label.appendChild(document.createElement('em')).textContent = name; });
      }
      el.addEventListener('mousemove', function (e) { if (moved(e) && !listening) pick(t); });
      el.addEventListener('click', function (e) {
        e.stopPropagation(); pick(t); play(); });
      plate.appendChild(el);
      t.el = el;
      return img.decode().catch(function () { el.remove(); });
    });

    Promise.all(loads).then(function () {
      var old = Array.prototype.slice.call(stage.children);
      stage.appendChild(plate);
      plate.offsetWidth;  // start the fade from zero
      plate.classList.add('shown');
      old.forEach(function (p) {
        p.classList.remove('shown');
        setTimeout(function () { p.remove(); }, 2600);
      });
    });
    say(birds.length ? '' : 'No birds heard near ' + settings.place.name + ' in this time. Try a longer window in Settings.');
  }

  function refresh() {
    clearTimeout(refreshTimer);
    if (!settings.place) return Promise.resolve();
    var mine = ++request;
    refreshTimer = setTimeout(refresh, REFRESH);
    return Birds.nearby(settings.place, settings.hours).then(function (result) {
      if (mine !== request) return;
      found = result;
      found.at = Date.now();
      found.code = settings.place.code;
      save('found', found);
      draw();
      describe();
    }).catch(function () {
      if (mine !== request) return;
      clearTimeout(refreshTimer);
      refreshTimer = setTimeout(refresh, 60000);
      if (found) draw();  // still rearranges hourly while offline
      else say("Can't reach BirdWeather. Check the TV's internet connection. Trying again in a minute.");
      describe();
    });
  }

  // ---- Caption, picking a bird, playing its call ----

  function windowName() {
    return CHOICES.hours.filter(function (c) { return c[0] === settings.hours; })[0][1];
  }

  function describe(extra) {
    caption.textContent = '';
    function add(tag, text) { caption.appendChild(document.createElement(tag)).textContent = text; }
    if (showing) {
      if (nameMode() === 'off') add('b', showing.com);
      add('span', extra || (ON_TV ? 'Press OK to listen, or Back to see all the birds.' : 'Click the bird to listen, or anywhere else to see them all.'));
    } else if (picked) {
      var es = window.SPANISH[picked.bird.slug], spanishFirst = nameMode() === 'es' && es;
      add('b', spanishFirst ? es : picked.bird.com);
      if (es) add('span', spanishFirst ? picked.bird.com : es);
      add('i', picked.bird.sci);
      add('span', extra || picked.bird.n.toLocaleString() + (picked.bird.n === 1 ? ' call' : ' calls') + ' in ' + windowName() + (ON_TV ? '. Press OK to listen.' : '. Click or tap to listen.'));
    } else if (found && settings.place) {
      var stale = Date.now() - found.at > 3 * REFRESH;
      add('span', 'Heard within ' + found.miles + ' miles of ' + settings.place.name + ' in the last ' + windowName() +
        (found.undrawn ? '. ' + found.undrawn + ' more without a picture' : '') +
        (stale ? '. Offline since ' + new Date(found.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : ''));
    }
  }

  function pick(tile) {
    if (tile === picked) return;
    if (picked) picked.el.classList.remove('picked');
    picked = tile;
    stage.classList.toggle('picking', !!tile);
    if (tile) { tile.el.classList.add('picked'); gear.blur(); }
    stopCall();
    describe();
  }

  function stopCall() {
    playToken++;
    listening = false;
    Sound.stop();
  }

  function ago(date) {
    var min = Math.max(1, Math.round((Date.now() - date) / 60000));
    if (min < 60) return min + ' min ago';
    var h = Math.round(min / 60);
    return h < 48 ? h + (h === 1 ? ' hour ago' : ' hours ago') : Math.round(h / 24) + ' days ago';
  }

  function play() {
    var bird = showing || (picked && picked.bird);
    if (!bird) return;
    stopCall();
    Sound.unlock();
    var mine = playToken;
    listening = true;
    describe('Finding its latest call');
    Birds.latest(settings.place, found.miles, settings.hours, bird.id).then(function (d) {
      if (mine !== playToken) return;
      if (!d || !d.url) { listening = false; describe('No recording available.'); return; }
      return Sound.load(d.url, d.start, d.end).then(function (start) {
        if (mine !== playToken) return;
        describe('Recorded ' + ago(d.at));
        start(function () { listening = false; });
      });
    }).catch(function () {
      if (mine !== playToken) return;
      listening = false;
      describe("Couldn't play this recording.");
    });
  }

  // ---- Slide show, when nobody has touched anything for a while ----

  function startShow() {
    if (showing) return;
    // Not over the settings, a call, or an empty page: look again later.
    if (!panel.hidden || listening || document.hidden || !birdsToShow().length) { waitForShow(); return; }
    pick(null);
    slide(0);
  }

  function waitForShow() {
    clearTimeout(showTimer);
    showTimer = setTimeout(startShow, SHOW_AFTER);
  }

  function endShow() {
    slideToken++;
    clearTimeout(slideTimer);
    if (!showing) return;
    showing = null;
    document.body.classList.remove('showing');
    Array.prototype.forEach.call(show.children, retire);
    stopCall();
    describe();
    waitForShow();
  }

  function retire(el) {
    el.classList.remove('shown');
    setTimeout(function () { el.remove(); }, 2600);
  }

  // Fade to the bird that is `step` places after the current one.
  function slide(step, tries) {
    var birds = birdsToShow(), mine = ++slideToken;
    clearTimeout(slideTimer);
    if (!birds.length) { endShow(); return; }
    var at = showing ? birds.findIndex(function (b) { return b.slug === showing.slug; }) : 0;
    var bird = birds[(at + step + birds.length) % birds.length], img = new Image();
    img.alt = bird.com;
    img.src = 'birds/' + bird.slug + '.webp';
    img.decode().then(function () {
      if (mine !== slideToken) return;
      var size = Math.min(AREA.w * (AREA.tall ? 0.9 : 0.6) / img.naturalWidth, AREA.h * 0.62 / img.naturalHeight);
      var el = document.createElement('div');
      el.className = 'slide';
      img.style.width = Math.round(img.naturalWidth * size) + 'px';
      img.style.height = Math.round(img.naturalHeight * size) + 'px';
      img.addEventListener('click', function (e) { e.stopPropagation(); if (showing === bird) play(); });
      el.appendChild(img);
      namesOf(bird).forEach(function (name) {
        var p = el.appendChild(document.createElement('p'));
        p.className = 'name';
        p.textContent = name;
      });
      if (nameMode() !== 'off') el.appendChild(document.createElement('p')).textContent =
        bird.n.toLocaleString() + (bird.n === 1 ? ' call' : ' calls') + ' in ' + windowName();
      Array.prototype.forEach.call(show.children, retire);
      show.appendChild(el);
      el.offsetWidth;  // start the fade from zero
      el.classList.add('shown');
      stopCall();
      showing = bird;
      document.body.classList.add('showing');
      describe();
      slideTimer = setTimeout(nextSlide, SLIDE);
    }).catch(function () {
      if (mine !== slideToken) return;
      // Skip a picture that won't load, but don't go round forever.
      if ((tries || 0) < birds.length) slide(step + (step < 0 ? -1 : 1), (tries || 0) + 1);
      else if (showing) endShow();
      else waitForShow();
    });
  }

  function nextSlide() {
    if (listening) slideTimer = setTimeout(nextSlide, 3000);  // let the call finish
    else if (birdsToShow().length === 1) slideTimer = setTimeout(nextSlide, SLIDE);
    else slide(1);
  }

  // Nearest bird in the pressed direction, preferring ones straight ahead.
  function move(code) {
    if (!tiles.length) { gear.focus(); return; }
    if (document.activeElement === gear) {
      if (code === KEY.UP) { gear.blur(); pick(tiles[0]); }
      return;
    }
    if (!picked) { pick(tiles[0]); return; }
    var across = code === KEY.LEFT || code === KEY.RIGHT;
    var sign = code === KEY.RIGHT || code === KEY.DOWN ? 1 : -1;
    var cx = picked.x + picked.w / 2, cy = picked.y + picked.h / 2, best = null, bestCost = Infinity;
    tiles.forEach(function (t) {
      var dx = t.x + t.w / 2 - cx, dy = t.y + t.h / 2 - cy;
      var ahead = (across ? dx : dy) * sign, side = Math.abs(across ? dy : dx);
      if (t === picked || ahead <= 0 || side > ahead * 2) return;
      if (ahead + side * 1.5 < bestCost) { bestCost = ahead + side * 1.5; best = t; }
    });
    if (best) pick(best);
    else if (code === KEY.DOWN) { pick(null); gear.focus(); }
  }

  // ---- Settings ----

  function rows() { return [postal].concat(Array.prototype.slice.call(panel.querySelectorAll('button'))); }

  function current(name) { return name === 'names' ? nameMode() : settings[name]; }

  function showValues() {
    panel.querySelectorAll('[data-setting]').forEach(function (row) {
      var name = row.dataset.setting;
      row.querySelector('b').textContent = CHOICES[name].filter(function (c) { return c[0] === current(name); })[0][1];
    });
  }

  function change(row, step) {
    var name = row.dataset.setting, list = CHOICES[name];
    var at = list.findIndex(function (c) { return c[0] === current(name); });
    settings[name] = list[(at + step + list.length) % list.length][0];
    showValues();
  }

  function openSettings() {
    endShow();
    pick(null);
    say('');
    postal.value = settings.place ? settings.place.code : '';
    note.textContent = settings.place ? '' : 'Enter your ZIP code to see the birds heard around you.';
    showValues();
    panel.hidden = false;
    (settings.place ? panel.querySelector('[data-setting]') : postal).focus();
  }

  var saving = false;
  function closeSettings() {
    if (saving) return;
    var code = postal.value.toUpperCase().replace(/[\s-]/g, '');
    var known = settings.place && settings.place.code === code;
    saving = true;
    if (!known) note.textContent = 'Looking up ' + (code || 'your location');
    (known ? Promise.resolve(settings.place) : Birds.locate(code)).then(function (place) {
      if (!place) {
        note.textContent = 'That code was not found. Use a 5-digit US ZIP or a Canadian postal code.';
        postal.focus();
        return;
      }
      settings.place = place;
      save('settings', settings);
      showInAddress();
      panel.hidden = true;
      document.activeElement.blur();
      keepAwake();
      if (!known) { found = null; tiles = []; stage.textContent = ''; }
      shownKey = '';
      if (!found) say('Listening for birds near ' + place.name);
      wake();
      refresh();
    }, function () {
      note.textContent = "Can't look that up right now. Check the TV's internet connection and try again.";
    }).then(function () { saving = false; });
  }

  // ---- Remote ----

  function wake() {
    document.body.classList.add('awake');
    clearTimeout(idleTimer);
    if (!showing) waitForShow();
    idleTimer = setTimeout(function () {
      if (listening) { wake(); return; }
      document.body.classList.remove('awake');
      gear.blur();
      pick(null);
    }, IDLE);
  }

  function leaveApp() {
    if (window.PalmSystem && window.PalmSystem.platformBack) window.PalmSystem.platformBack();
  }

  document.addEventListener('keydown', function (e) {
    var code = e.keyCode, arrow = code >= KEY.LEFT && code <= KEY.DOWN;
    var back = code === KEY.BACK || code === KEY.ESC;
    wake();

    if (!panel.hidden) {
      var list = rows(), at = list.indexOf(document.activeElement);
      if (back) {
        e.preventDefault();
        if (settings.place) closeSettings(); else leaveApp();
      } else if (code === KEY.UP || code === KEY.DOWN) {
        e.preventDefault();
        list[Math.min(list.length - 1, Math.max(0, at + (code === KEY.DOWN ? 1 : -1)))].focus();
      } else if (at > 0 && list[at].dataset.setting && (code === KEY.LEFT || code === KEY.RIGHT)) {
        e.preventDefault();
        change(list[at], code === KEY.RIGHT ? 1 : -1);
      } else if (list[at] === postal && code === KEY.OK && postal.value) {
        e.preventDefault();
        $('done').focus();
      }
      return;
    }

    if (showing) {
      if (code === KEY.OK && document.activeElement === gear) return;  // opens Settings
      if (arrow || back || code === KEY.OK) e.preventDefault();
      if (code === KEY.OK) play();
      else if (code === KEY.LEFT || code === KEY.RIGHT) slide(code === KEY.RIGHT ? 1 : -1);
      else if (arrow || back) endShow();
      return;
    }

    if (arrow) { e.preventDefault(); move(code); }
    else if (code === KEY.OK && document.activeElement !== gear) {
      e.preventDefault();
      if (picked) play(); else gear.focus();
    } else if (back) {
      e.preventDefault();
      if (picked) pick(null); else leaveApp();
    }
  });

  document.addEventListener('mousemove', function (e) { if (moved(e)) wake(); });
  document.addEventListener('touchstart', wake, { passive: true });
  stage.addEventListener('click', function () { pick(null); });
  show.addEventListener('click', endShow);
  gear.addEventListener('click', openSettings);
  $('done').addEventListener('click', closeSettings);
  panel.querySelectorAll('[data-setting]').forEach(function (row) {
    row.addEventListener('click', function () { change(row, 1); });
  });

  // ---- Screen care ----

  // Ask webOS not to start its screensaver. LG doesn't document this service,
  // so if a TV refuses it the normal screensaver simply takes over.
  var saver = null;
  function luna(method, params, reply) {
    var bridge = new window.PalmServiceBridge();
    bridge.onservicecallback = function (text) {
      try { reply(JSON.parse(text)); } catch (e) { /* not JSON */ }
    };
    bridge.call('luna://com.webos.service.tvpower/power/' + method, JSON.stringify(params));
    return bridge;
  }
  function keepAwake() {
    if (saver || !window.PalmServiceBridge) return;
    saver = luna('registerScreenSaverRequest', { clientName: 'com.screenbirds.app', subscribe: true }, function (r) {
      if (r.state !== 'Active') return;
      saver.answer = luna('responseScreenSaverRequest', {
        clientName: 'com.screenbirds.app', ack: !settings.awake, timestamp: r.timestamp
      }, function () {});
    });
  }

  setInterval(function () {
    show.style.transform = stage.style.transform = 'translate(' + Math.round(Math.random() * 32 - 16) + 'px,' + Math.round(Math.random() * 24 - 12) + 'px)';
  }, 60000);

  document.addEventListener('visibilitychange', function () {
    if (document.hidden) { endShow(); stopCall(); clearTimeout(refreshTimer); } else { wake(); refresh(); }
  });

  // ---- Start ----

  if (ON_TV) {
    // A link would navigate the app away with no browser controls to return.
    document.querySelectorAll('.credit a').forEach(function (a) { a.removeAttribute('href'); });
  } else {
    panel.querySelector('[data-setting=awake]').remove();
  }
  fit();
  var resizeTimer;
  window.addEventListener('resize', function () {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(function () { if (fit() && found && settings.place) { draw(true); if (showing && !listening) slide(0); } }, 250);
  });

  function begin() {
    if (!settings.place) { openSettings(); return; }
    showInAddress();
    if (found && found.code !== settings.place.code) found = null;  // cached for another place
    if (found) { draw(); describe(); } else say('Listening for birds near ' + settings.place.name);
    refresh();
  }

  document.fonts.load('italic 24px Newsreader').catch(function () {}).then(function () {
    keepAwake();
    wake();
    var code = linkedCode();
    if (!code || (settings.place && settings.place.code === code)) { begin(); return; }
    // Someone else's link: show their place, but leave this viewer's saved one alone.
    say('Finding ' + code);
    Birds.locate(code).then(function (place) {
      if (place) { settings.place = place; begin(); return; }
      openSettings();
      note.textContent = 'The code in this link, ' + code + ', was not found. Enter a US ZIP or a Canadian postal code.';
    }, function () {
      openSettings();
      note.textContent = "Can't look up " + code + ' right now. Check your internet connection and reload.';
    });
  });
})();
