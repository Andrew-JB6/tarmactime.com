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
  var HOLD_MS = 2500;
  var BUFFER_WAIT_MS = 2500;
  var STALL_MS = 1500;
  var LEAVE_MS = 520;
  // Seconds into the clip when the nose lifts, and before its end when the empty runway fades to black.
  var ROTATE_AT = 1.15;
  var FADE_BEFORE_END = 0.55;
  var HURRY_RATE = 1.75;
  var ticking = false;
  var introStarted = false;
  var introComplete = false;
  var motionStartedAt = 0;
  var holdTimer = 0;
  var bufferTimer = 0;
  var stallTimer = 0;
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
    // Low Power Mode and similar can refuse playback; go straight to the jobs.
    if (playing && playing.catch) playing.catch(finishIntro);
    watchForStall();
    requestAnimationFrame(followClip);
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
      finishIntro();
    } else if (video.readyState >= 4) {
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
    if (!introComplete && !document.hidden) stallTimer = window.setTimeout(finishIntro, STALL_MS);
  }

  function followClip() {
    if (introComplete) return;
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
      if (introStarted) finishIntro();
    });
    document.addEventListener("visibilitychange", function () {
      if (!motionStartedAt || introComplete) return;
      watchForStall();
      if (!document.hidden && video.paused && !video.ended) video.play().catch(finishIntro);
    });
    video.src = upright.matches ? "/assets/takeoff-tall.mp4" : "/assets/takeoff-1080p.mp4";
    // The two clips are framed differently, so turning the phone mid-intro goes to the jobs.
    if (upright.addEventListener) upright.addEventListener("change", finishIntro);
    video.preload = "auto";
    video.load();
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
