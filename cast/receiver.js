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
  var chime = new Audio('chime.mp3');

  var lang = pickLanguage();
  var playing = false;
  var identifyTimer = null;

  function showReady() {
    var s = STRINGS[lang];
    title.textContent = s.readyTitle;
    subtitle.textContent = s.readySubtitle;
    screen.classList.toggle('visible', !playing);
  }

  function showIdentify(name) {
    title.textContent = STRINGS[lang].identifyTitle;
    subtitle.textContent = name ? String(name) : '';
    screen.classList.add('visible');
    chime.currentTime = 0;
    chime.play().catch(function () {
      /* Autoplay can be refused; the screen alone still identifies the TV. */
    });
    clearTimeout(identifyTimer);
    identifyTimer = setTimeout(function () {
      identifyTimer = null;
      showReady();
    }, IDENTIFY_MS);
  }

  function setPlaying(value) {
    playing = value;
    if (!identifyTimer) showReady();
  }

  var context = cast.framework.CastReceiverContext.getInstance();
  var player = context.getPlayerManager();
  var Events = cast.framework.events.EventType;

  if (/[?&]debug=1\b/.test(location.search)) {
    context.setLoggerLevel(cast.framework.LoggerLevel.DEBUG);
  }

  player.addEventListener(Events.PLAYER_LOAD_COMPLETE, function () {
    setPlaying(true);
  });
  player.addEventListener(Events.MEDIA_FINISHED, function () {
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
