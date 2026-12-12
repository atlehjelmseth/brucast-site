/* bru Cast receiver (Cast Application Framework v3). Registered as app ID E086E4F7.
 *
 * The sender talks to it on NAMESPACE with JSON messages:
 *   { type: 'hello', lang: 'nb' | 'en' }                 -> "bru er koblet til" screen
 *   { type: 'identify', lang: 'nb' | 'en', name: 'Stua' } -> "Dette er bru – Stua" + chime, 8 s
 *   { type: 'mirror', lang, url }  -> the phone's screen, a live MPEG-TS played with mpegts.js
 *   { type: 'mirror-stop' }        -> back to bru's own screen
 * and it answers mirror messages with { type: 'mirror-status', state, error? } (ADR 0025).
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
  var mirror = null; // { player, video, url, stalled }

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
    stopMirror(true);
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

  // --- The phone's screen (ADR 0025) ---------------------------------------------------
  // Not through the media player: CAF cannot play an endless MPEG-TS. mpegts.js feeds it to a
  // <video> of our own, close to live.

  /** Without new pictures for this long, the phone has stopped sending. */
  var MIRROR_STALL_MS = 15000;

  function mirrorStatus(state, error) {
    var msg = { type: 'mirror-status', state: state };
    if (error) msg.error = String(error);
    try {
      context.sendCustomMessage(NAMESPACE, undefined, msg);
    } catch (e) {
      /* Nobody to tell. */
    }
  }

  function stopMirror(say) {
    if (!mirror) return;
    var m = mirror;
    mirror = null;
    clearInterval(m.watch);
    try {
      m.player.pause();
      m.player.unload();
      m.player.detachMediaElement();
      m.player.destroy();
    } catch (e) {
      /* Already gone. */
    }
    m.video.remove();
    setPlaying(false);
    if (say) mirrorStatus('stopped');
  }

  function startMirror(url) {
    stopMirror(false);
    releaseChime();
    if (!window.mpegts || !mpegts.getFeatureList().mseLivePlayback) {
      mirrorStatus('failed', 'no-mse');
      return;
    }
    // One media element at a time on a Chromecast: end whatever the media player shows.
    if (player.getPlayerState() !== cast.framework.messages.PlayerState.IDLE) player.stop();
    screen.classList.add('loading');
    var video = document.createElement('video');
    video.className = 'mirror';
    video.autoplay = true;
    video.muted = false;
    document.body.appendChild(video);
    var p = mpegts.createPlayer(
      { type: 'mpegts', isLive: true, url: url, hasAudio: true, hasVideo: true },
      {
        enableStashBuffer: false,
        liveBufferLatencyChasing: true,
        liveBufferLatencyMaxLatency: 3,
        liveBufferLatencyMinRemain: 0.8,
        lazyLoad: false,
        autoCleanupSourceBuffer: true,
      },
    );
    var m = { player: p, video: video, url: url, lastTime: 0, lastMove: Date.now(), shown: false };
    mirror = m;
    p.on(mpegts.Events.ERROR, function (type, detail, info) {
      if (mirror !== m) return;
      var why = type + '/' + detail + (info && info.msg ? ': ' + info.msg : '');
      stopMirror(false);
      mirrorStatus('failed', why);
    });
    // The phone ended it (the user stopped, or iOS did).
    p.on(mpegts.Events.LOADING_COMPLETE, function () {
      if (mirror === m) stopMirror(true);
    });
    p.attachMediaElement(video);
    p.load();
    mirrorStatus('loading');
    var started = p.play();
    if (started && started.catch) {
      started.catch(function (e) {
        if (mirror === m) mirrorStatus('failed', 'play: ' + (e && e.name));
      });
    }
    m.watch = setInterval(function () {
      if (mirror !== m) return;
      if (video.currentTime > m.lastTime) {
        m.lastTime = video.currentTime;
        m.lastMove = Date.now();
        if (!m.shown) {
          m.shown = true;
          setPlaying(true);
          mirrorStatus('playing');
        }
      } else if (Date.now() - m.lastMove > MIRROR_STALL_MS) {
        stopMirror(false);
        mirrorStatus('failed', 'stalled');
      }
    }, 1000);
  }

  context.addCustomMessageListener(NAMESPACE, function (event) {
    var msg = event.data || {};
    if (msg.lang) lang = pickLanguage(msg.lang);
    if (msg.type === 'identify') showIdentify(msg.name);
    else if (msg.type === 'hello') showReady();
    else if (msg.type === 'mirror' && msg.url) startMirror(String(msg.url));
    else if (msg.type === 'mirror-stop') stopMirror(true);
  });

  // Nobody is connected any more (the phone app was closed), and nothing plays by itself: give
  // the TV its own screen back instead of a frozen picture.
  var ALONE_MS = 2 * 60 * 1000;
  var aloneSince = 0;
  setInterval(function () {
    var state = player.getPlayerState();
    // The phone's screen goes on while bru waits in the background, without a sender.
    if (
      mirror ||
      context.getSenders().length > 0 ||
      state === cast.framework.messages.PlayerState.PLAYING
    ) {
      aloneSince = 0;
      return;
    }
    if (!aloneSince) aloneSince = Date.now();
    else if (Date.now() - aloneSince >= ALONE_MS) context.stop();
  }, 15000);

  showReady();
  context.start({
    // CAF sees no media while the screen is shown, and would close itself; ours does instead.
    disableIdleTimeout: true,
    customNamespaces: (function () {
      var ns = {};
      ns[NAMESPACE] = cast.framework.system.MessageType.JSON;
      return ns;
    })(),
  });
})();
