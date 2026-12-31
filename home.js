(function () {
  var root = document.documentElement;
  var reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var finePointer = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
  var header = document.querySelector(".site-header");
  var progressBar = document.querySelector(".scroll-progress span");
  var stage = document.querySelector(".takeoff-stage");
  var video = document.querySelector(".takeoff-video");
  var homeStart = document.getElementById("home-start");
  var upright = window.matchMedia("(orientation: portrait)");
  var HOLD_MS = 1500;
  var BUFFER_WAIT_MS = 2500;
  var START_MS = 3000;
  var BACKUP_WAIT_MS = 6000;
  var STALL_MS = 3000;
  var LEAVE_MS = 520;
  // Seconds into the clip when the nose lifts, and before its end when the empty runway fades to black.
  var ROTATE_AT = 1.15;
  var FADE_BEFORE_END = 0.55;
  var HURRY_RATE = 1.75;
  var BACKUP_FPS = 30;
  var ticking = false;
  var introStarted = false;
  var introComplete = false;
  var motionStartedAt = 0;
  var holdTimer = 0;
  var bufferTimer = 0;
  var stallTimer = 0;
  var backup = null;
  var backupPlaying = false;
  var pointerX = window.innerWidth / 2;
  var pointerY = window.innerHeight / 3;
  var pointerQueued = false;
  var touchStartY = 0;

  function revealAll() {
    document.querySelectorAll(".reveal, .hero-word").forEach(function (node) {
      node.classList.add("is-in");
    });
  }

  function lockIntroScroll() {
    root.classList.add("intro-playing");
    root.classList.add("intro-at-top");
    if (header) {
      header.setAttribute("aria-hidden", "true");
      header.setAttribute("inert", "");
    }
  }

  function finishIntro() {
    if (introComplete) return;
    introComplete = true;
    introStarted = true;
    window.clearTimeout(holdTimer);
    window.clearTimeout(bufferTimer);
    window.clearTimeout(stallTimer);
    // Free the page to scroll while the intro still covers it, so the scrollbar never shifts the layout in view.
    root.classList.remove("intro-playing");
    root.classList.remove("intro-at-top");
    root.classList.add("intro-leaving");
    if (header) {
      header.removeAttribute("aria-hidden");
      header.removeAttribute("inert");
    }
    window.scrollTo(0, 0);
    if (location.hash === "#join") {
      var join = document.getElementById("join");
      if (join) join.scrollIntoView();
    } else if (location.hash && location.hash !== "#main" && location.hash !== "#top") {
      history.replaceState(null, "", location.pathname + location.search);
    }
    window.setTimeout(function () {
      root.classList.remove("intro-leaving");
      root.classList.add("intro-complete");
      if (video) {
        video.pause();
        video.removeAttribute("src");
        video.load();
      }
      updateScroll();
    }, reduce ? 0 : LEAVE_MS);
  }

  function playTakeoff() {
    if (motionStartedAt || introComplete) return;
    window.clearTimeout(bufferTimer);
    motionStartedAt = Date.now();
    var playing = video.play();
    if (playing && playing.catch) playing.catch(playRefused);
    watchForStall();
    requestAnimationFrame(followClip);
  }

  // iPhones in Low Power Mode, and some autoplay settings, refuse to start any video. The same takeoff
  // then plays from a file of still frames, drawn by the clock so a slow phone skips frames instead of
  // falling behind.
  function loadBackup() {
    if (backup || introComplete) return;
    backup = fetch(upright.matches ? "/assets/takeoff-tall-frames.bin" : "/assets/takeoff-1080p-frames.bin")
      .then(function (response) {
        if (!response.ok) throw new Error("backup " + response.status);
        return response.arrayBuffer();
      })
      .then(function (data) {
        // The file is one WebP after another; each begins with "RIFF" and its own length.
        var view = new DataView(data);
        var frames = [];
        for (var at = 0; at < data.byteLength; ) {
          var size = view.getUint32(at + 4, true) + 8;
          frames.push(new Blob([new Uint8Array(data, at, size)], { type: "image/webp" }));
          at += size;
        }
        return frames;
      });
    backup.catch(function () {});
  }

  function playBackup() {
    if (introComplete || backupPlaying) return;
    backupPlaying = true;
    loadBackup();
    window.clearTimeout(stallTimer);
    stallTimer = window.setTimeout(finishIntro, BACKUP_WAIT_MS);
    backup.then(drawBackup).catch(finishIntro);
  }

  function drawBackup(frames) {
    var canvas = document.createElement("canvas");
    var paint = canvas.getContext("2d");
    var decoded = [];
    var asked = 0;
    var pending = 0;
    var startedAt = 0;
    canvas.className = "takeoff-video takeoff-backup";
    canvas.setAttribute("aria-hidden", "true");

    function wanted() {
      return startedAt ? Math.floor(((performance.now() - startedAt) / 1000) * BACKUP_FPS) : 0;
    }

    function decodeAhead() {
      // A few frames at a time: a whole takeoff of open bitmaps is too much for a phone's memory.
      while (!introComplete && pending < 3 && asked < frames.length && asked < wanted() + 8) {
        if (startedAt) asked = Math.min(Math.max(asked, wanted() + 1), frames.length - 1);
        decode(asked++);
      }
    }

    function decode(index) {
      pending += 1;
      createImageBitmap(frames[index]).then(function (bitmap) {
        pending -= 1;
        decoded.push({ index: index, bitmap: bitmap });
        if (!startedAt && decoded.length >= 6) start();
        decodeAhead();
      }, finishIntro);
    }

    function start() {
      if (introComplete) return;
      window.clearTimeout(stallTimer);
      canvas.width = decoded[0].bitmap.width;
      canvas.height = decoded[0].bitmap.height;
      stage.querySelector(".takeoff-media").appendChild(canvas);
      startedAt = performance.now();
      motionStartedAt = motionStartedAt || Date.now();
      draw();
      canvas.classList.add("is-on");
    }

    function draw() {
      if (introComplete) return;
      var due = null;
      decoded = decoded
        .sort(function (a, b) {
          return a.index - b.index;
        })
        .filter(function (frame) {
          if (frame.index > wanted()) return true;
          if (due) due.bitmap.close();
          due = frame;
          return false;
        });
      if (due) {
        paint.drawImage(due.bitmap, 0, 0);
        due.bitmap.close();
      }
      var at = (performance.now() - startedAt) / 1000;
      var length = frames.length / BACKUP_FPS;
      if (at >= ROTATE_AT) stage.classList.add("is-rotating");
      if (at >= length - FADE_BEFORE_END) stage.classList.add("is-fading");
      if (at >= length) {
        finishIntro();
        return;
      }
      decodeAhead();
      requestAnimationFrame(draw);
    }

    decodeAhead();
  }

  function playRefused(error) {
    // An interrupted start is retried when the page is back in view, and the stall timer covers the rest.
    if (error && error.name === "AbortError") return;
    playBackup();
  }

  function startIntroMotion() {
    if (introStarted || introComplete || reduce) return;
    if (document.hidden) {
      document.addEventListener("visibilitychange", startIntroMotion, { once: true });
      return;
    }
    introStarted = true;
    window.clearTimeout(holdTimer);
    if (!video || video.error) {
      playBackup();
    } else if (video.readyState >= 4 || video.networkState === 1) {
      // Ready, or the browser has stopped loading until it is asked to play (most phones).
      playTakeoff();
    } else {
      // Hold on the still until the clip can run without stopping. After the wait, try anyway
      // (some phones only buffer once asked to play); a stall then moves on to the jobs.
      video.addEventListener("canplaythrough", playTakeoff, { once: true });
      bufferTimer = window.setTimeout(playTakeoff, BUFFER_WAIT_MS);
    }
  }

  function watchForStall() {
    window.clearTimeout(stallTimer);
    if (introComplete || backupPlaying || document.hidden) return;
    // A clip that never starts gets the backup; one that stops partway moves on to the jobs.
    if (video.currentTime > 0) stallTimer = window.setTimeout(finishIntro, STALL_MS);
    else stallTimer = window.setTimeout(playBackup, START_MS);
  }

  function followClip() {
    if (introComplete || backupPlaying) return;
    if (video.currentTime >= ROTATE_AT) stage.classList.add("is-rotating");
    if (video.currentTime >= video.duration - FADE_BEFORE_END) stage.classList.add("is-fading");
    requestAnimationFrame(followClip);
  }

  function loadTakeoff() {
    if (!video) return;
    video.muted = true;
    video.addEventListener("playing", function () {
      stage.classList.add("is-video-ready");
    });
    video.addEventListener("timeupdate", watchForStall);
    video.addEventListener("ended", finishIntro);
    video.addEventListener("error", function () {
      if (video.currentTime > 0) finishIntro();
      else if (introStarted) playBackup();
    });
    document.addEventListener("visibilitychange", function () {
      if (!motionStartedAt || introComplete || backupPlaying) return;
      watchForStall();
      if (!document.hidden && video.paused && !video.ended) video.play().catch(playRefused);
    });
    video.src = upright.matches ? "/assets/takeoff-tall.mp4" : "/assets/takeoff-1080p.mp4";
    // The two clips are framed differently, so turning the phone mid-intro goes to the jobs.
    if (upright.addEventListener) upright.addEventListener("change", finishIntro);
    video.preload = "auto";
    video.load();
    // Ask early whether video may play at all, so a refusal has the backup loaded by takeoff time.
    var probe = document.createElement("video");
    probe.muted = true;
    probe.playsInline = true;
    var asked = probe.play();
    if (asked && asked.catch) {
      asked.catch(function (error) {
        if (error && error.name === "NotAllowedError") loadBackup();
      });
    }
  }

  function advanceFromUser() {
    if (introComplete || reduce) return;
    if (!introStarted) {
      startIntroMotion();
    } else if (motionStartedAt && Date.now() - motionStartedAt > 700) {
      // Still scrolling once the jet is rolling: hurry it along.
      video.playbackRate = HURRY_RATE;
    }
  }

  function updateIntroHeader() {
    if (!header || !homeStart) return;
    if (introComplete) {
      header.removeAttribute("aria-hidden");
      header.removeAttribute("inert");
      root.classList.remove("intro-at-top");
      return;
    }
    root.classList.add("intro-at-top");
    header.setAttribute("aria-hidden", "true");
    header.setAttribute("inert", "");
  }

  function updateScroll() {
    ticking = false;
    var y = window.scrollY || 0;
    var max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    var frost = homeStart ? homeStart.getBoundingClientRect().top <= 140 : y > 40;
    if (header) header.classList.toggle("is-frosted", frost && introComplete);
    updateIntroHeader();
    if (progressBar) progressBar.style.transform = "scaleX(" + Math.min(1, y / max) + ")";
  }

  function onScroll() {
    if (!introComplete) {
      window.scrollTo(0, 0);
      return;
    }
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(updateScroll);
  }

  function applyPointer() {
    pointerQueued = false;
    root.style.setProperty("--mx", pointerX + "px");
    root.style.setProperty("--my", pointerY + "px");
  }

  function onPointer(event) {
    pointerX = event.clientX;
    pointerY = event.clientY;
    if (pointerQueued) return;
    pointerQueued = true;
    requestAnimationFrame(applyPointer);
  }

  if (reduce) {
    root.classList.add("reduce-motion");
    finishIntro();
    revealAll();
  } else {
    root.classList.add("motion-ready");
    lockIntroScroll();
    document.querySelectorAll(".hero-word").forEach(function (word, index) {
      word.style.transitionDelay = index * 68 + "ms";
    });
    requestAnimationFrame(function () {
      root.classList.add("hero-in");
    });
    loadTakeoff();
    holdTimer = window.setTimeout(startIntroMotion, HOLD_MS);
  }

  if ("IntersectionObserver" in window && !reduce) {
    var observer = new IntersectionObserver(
      function (entries) {
        entries.forEach(function (entry) {
          if (!entry.isIntersecting) return;
          entry.target.classList.add("is-in");
          observer.unobserve(entry.target);
        });
      },
      { threshold: 0.18, rootMargin: "0px 0px -8% 0px" }
    );
    document.querySelectorAll(".home-page .job-card, .home-page .issue-link, .home-page .home-cta").forEach(function (node) {
      node.classList.add("reveal");
    });
    document.querySelectorAll(".reveal").forEach(function (node) {
      observer.observe(node);
    });
    window.setTimeout(function () {
      document.querySelectorAll(".reveal:not(.is-in)").forEach(function (node) {
        node.classList.add("is-in");
      });
    }, 2400);
  } else {
    revealAll();
  }

  window.addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener(
    "wheel",
    function (event) {
      if (introComplete) return;
      event.preventDefault();
      if (Math.abs(event.deltaY) > 2) advanceFromUser();
    },
    { passive: false }
  );
  window.addEventListener(
    "touchstart",
    function (event) {
      if (introComplete || !event.touches[0]) return;
      touchStartY = event.touches[0].clientY;
    },
    { passive: true }
  );
  window.addEventListener(
    "touchmove",
    function (event) {
      if (introComplete || !event.touches[0]) return;
      event.preventDefault();
      var dy = touchStartY - event.touches[0].clientY;
      if (Math.abs(dy) > 8) advanceFromUser();
    },
    { passive: false }
  );
  window.addEventListener("keydown", function (event) {
    if (introComplete) return;
    if (event.key === "ArrowDown" || event.key === "PageDown" || event.key === " " || event.key === "Enter") {
      event.preventDefault();
      advanceFromUser();
    }
  });
  window.addEventListener("resize", function () {
    updateScroll();
  });
  window.addEventListener("orientationchange", function () {
    updateScroll();
  });
  window.addEventListener("pageshow", function (event) {
    if (event.persisted) location.reload();
  });
  document.querySelectorAll('a.nav-brand[href="/"], a.footer-lockup[href="/"]').forEach(function (link) {
    link.addEventListener("click", function (event) {
      event.preventDefault();
      location.reload();
    });
  });
  updateScroll();

  if (finePointer && !reduce) {
    root.classList.add("has-pointer");
    window.addEventListener("pointermove", onPointer, { passive: true });
    applyPointer();
  }
})();
