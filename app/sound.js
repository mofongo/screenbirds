// Plays a stretch of a recording at a comfortable level. Some stations record a
// thousand times quieter than others, so every clip is measured and boosted.
(function () {
  'use strict';

  var TARGET = 0.5;        // loudness to bring the call up to (1 is full scale)
  var MOST_BOOST = 3000;   // about 70 dB
  var context = null, source = null;

  // Browsers only allow sound that starts from a click or key press, so call
  // this from the handler itself, before anything asynchronous.
  function unlock() {
    if (!context) context = new (window.AudioContext || window.webkitAudioContext)();
    if (context.state === 'suspended') context.resume();
  }

  function stop() {
    if (!source) return;
    source.onended = null;
    try { source.stop(); } catch (e) { /* had already ended */ }
    source = null;
  }

  function decode(bytes) {
    return new Promise(function (done, fail) { context.decodeAudioData(bytes, done, fail); });
  }

  // Cut out the stretch, remove rumble, and level it.
  function prepare(audio, from, to) {
    var rate = audio.sampleRate, length = Math.max(1, Math.floor((to - from) * rate));
    var offline = new OfflineAudioContext(1, length, rate);
    var clip = offline.createBufferSource(), filter = offline.createBiquadFilter();
    clip.buffer = audio;
    filter.type = 'highpass';
    filter.frequency.value = 250;
    clip.connect(filter);
    filter.connect(offline.destination);
    clip.start(0, from);
    return offline.startRendering().then(function (out) {
      var data = out.getChannelData(0), i, sizes = [], fade = Math.floor(rate * 0.05);
      // Near-peak level, so one click or knock doesn't decide the volume.
      for (i = fade; i < data.length; i += 7) sizes.push(Math.abs(data[i]));
      sizes.sort(function (a, b) { return a - b; });
      var level = sizes[Math.floor(sizes.length * 0.995)] || 0;
      var boost = level ? Math.min(MOST_BOOST, TARGET / level) : 1;
      for (i = 0; i < data.length; i++) {
        var edge = Math.min(1, i / fade, (data.length - i) / fade);
        data[i] = Math.max(-0.95, Math.min(0.95, data[i] * boost)) * edge;
      }
      return out;
    });
  }

  // Resolves to a function that starts playing and calls back at the end.
  function load(url, start, end) {
    return fetch(url).then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.arrayBuffer();
    }).then(decode).then(function (audio) {
      var from = Math.max(0, Math.min(start - 1, audio.duration - 5));
      return prepare(audio, from, Math.min(audio.duration, Math.max(end + 2, from + 5)));
    }).then(function (clip) {
      return function (ended) {
        stop();
        source = context.createBufferSource();
        source.buffer = clip;
        source.connect(context.destination);
        source.onended = function () { source = null; ended(); };
        source.start();
      };
    });
  }

  window.Sound = { unlock: unlock, load: load, stop: stop };
})();
