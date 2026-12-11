/* bru Cast receiver (Cast Application Framework v3). Registered as app ID E086E4F7.
 *
 * The sender talks to it on NAMESPACE with JSON messages:
 *   { type: 'hello', lang: 'nb' | 'en' }                 -> "bru er koblet til" screen
 *   { type: 'identify', lang: 'nb' | 'en', name: 'Stua' } -> "Dette er bru – Stua" + chime, 8 s
 * Normal media (LOAD/PLAY/SEEK …) uses the standard media namespace and cast-media-player.
 */
(function () {
  'use strict';

  var NAMESPACE = 'urn:x-cast:app.brucast.bru';
  var IDENTIFY_MS = 8000;
  /** Length of the intro in receiver.css. */
  var INTRO_MS = 2600;

  var STRINGS = {
    nb: {
      readyTitle: 'bru er koblet til',
      readySubtitle: 'Send video, bilder eller musikk fra telefonen.',
      identifyTitle: 'Dette er bru',
    },
    en: {
      readyTitle: 'bru is connected',
      readySubtitle: 'Send videos, photos or music from your phone.',
      identifyTitle: 'This is bru',
    },
  };

  function pickLanguage(lang) {
    var l = String(lang || navigator.language || 'en').toLowerCase();
    return /^(nb|nn|no)\b/.test(l) ? 'nb' : 'en';
  }

  var screen = document.getElementById('bru-screen');
  var title = document.getElementById('bru-title');
  var subtitle = document.getElementById('bru-subtitle');
  var chime = null;

  var lang = pickLanguage();
  var playing = false;
  var identifyTimer = null;

  // A timer, not animation events: whatever happens to the animation, videos must start.
  var intro = new Promise(function (resolve) {
    var left = INTRO_MS - (Date.now() - (window.bruIntroStart || Date.now()));
    setTimeout(
      function () {
        screen.classList.remove('intro');
        resolve();
      },
      Math.max(0, left),
    );
  });

  function showReady() {
    var s = STRINGS[lang];
    title.textContent = s.readyTitle;
    subtitle.textContent = s.readySubtitle;
    screen.classList.toggle('visible', !playing);
  }

  // A Chromecast plays one media element at a time. The chime must exist only while it sounds:
  // an idle <audio> can keep the sound output, and then videos play without sound.
  function releaseChime() {
    if (!chime) return;
    chime.pause();
    chime.removeAttribute('src');
    chime.load();
    chime = null;
  }

  function playChime() {
    releaseChime();
    if (playing) return;
    chime = new Audio('chime.mp3');
    chime.addEventListener('ended', releaseChime);
    chime.play().catch(function () {
      /* Autoplay can be refused; the screen alone still identifies the TV. */
    });
  }

  function showIdentify(name) {
    screen.classList.remove('loading');
    title.textContent = STRINGS[lang].identifyTitle;
    subtitle.textContent = name ? String(name) : '';
    screen.classList.add('visible');
    playChime();
    clearTimeout(identifyTimer);
    identifyTimer = setTimeout(function () {
      identifyTimer = null;
      releaseChime();
      showReady();
    }, IDENTIFY_MS);
  }

  function setPlaying(value) {
    playing = value;
    screen.classList.remove('loading');
    if (!identifyTimer) showReady();
  }

  var context = cast.framework.CastReceiverContext.getInstance();
  var player = context.getPlayerManager();
  var Events = cast.framework.events.EventType;

  if (/[?&]debug=1\b/.test(location.search)) {
    context.setLoggerLevel(cast.framework.LoggerLevel.DEBUG);
  }

  player.setMessageInterceptor(cast.framework.messages.MessageType.LOAD, function (request) {
    releaseChime();
    if (!playing) screen.classList.add('loading');
    // Only the first video can come during the intro; it waits for the rest of it.
    return intro.then(function () {
      return request;
    });
  });
  player.addEventListener(Events.PLAYER_LOAD_COMPLETE, function () {
    setPlaying(true);
  });
  player.addEventListener(Events.MEDIA_FINISHED, function (event) {
    // Only making room for the next one (a slideshow): keep the screen as it is.
    if (event.endedReason === cast.framework.events.EndedReason.INTERRUPTED) return;
    setPlaying(false);
  });
  player.addEventListener(Events.ERROR, function () {
    setPlaying(false);
  });

  context.addCustomMessageListener(NAMESPACE, function (event) {
    var msg = event.data || {};
    if (msg.lang) lang = pickLanguage(msg.lang);
    if (msg.type === 'identify') showIdentify(msg.name);
    else if (msg.type === 'hello') showReady();
  });

  showReady();
  context.start({
    customNamespaces: (function () {
      var ns = {};
      ns[NAMESPACE] = cast.framework.system.MessageType.JSON;
      return ns;
    })(),
  });
})();
