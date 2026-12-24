(function () {
  var root = document.documentElement;
  var reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var finePointer = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
  var header = document.querySelector(".site-header");
  var progressBar = document.querySelector(".scroll-progress span");
  var intro = document.querySelector(".takeoff-intro");
  var stage = document.querySelector(".takeoff-stage");
  var canvas = document.querySelector(".takeoff-canvas");
  var copy = document.querySelector(".takeoff-copy");
  var foot = document.querySelector(".takeoff-foot");
  var blackout = document.querySelector(".takeoff-blackout");
  var homeStart = document.getElementById("home-start");
  var FRAME_COUNT = 62;
  var TAXI_END = 27;
  var TAXI_MS = 1500;
  var DAMPING_MS = 75;
  var CATCH_UP_FPS = 60;
  var FADE_START = 0.65;
  // The whole frame drifts up evenly across the scrolled climb, scaled about the runway horizon.
  // Keep it linear: the footage already climbs at a constant rate, so easing here reads as a speed-up.
  var MOMENTUM_SCALE = 0.05;
  var MOMENTUM_LIFT = 0.025;
  var HORIZON_Y = 424 / 576;
  var frames = new Array(FRAME_COUNT);
  var displayedFrame = 0;
  var targetFrame = 0;
  var drawnFrame = -1;
  var drawing = false;
  var ticking = false;
  var taxiPlaying = false;
  var taxiElapsed = 0;
  var lastTick = 0;
  var scrollTakenOver = false;
  var pointerX = window.innerWidth / 2;
  var pointerY = window.innerHeight / 3;
  var pointerQueued = false;
  var ctx = canvas ? canvas.getContext("2d") : null;
  var INTRO_SEEN_KEY = "tarmac-intro-seen";
  var introSkipped = root.classList.contains("intro-skipped");

  function markIntroSeen() {
    try {
      sessionStorage.setItem(INTRO_SEEN_KEY, "1");
    } catch (e) {}
  }

  function introAlreadySeen() {
    try {
      return sessionStorage.getItem(INTRO_SEEN_KEY) === "1";
    } catch (e) {
      return false;
    }
  }

  function applyIntroSkip() {
    introSkipped = true;
    root.classList.add("intro-skipped");
    root.classList.remove("intro-at-top");
    markIntroSeen();
    if (header) {
      header.removeAttribute("aria-hidden");
      header.removeAttribute("inert");
    }
  }

  function skipIntroAndShowStart(keepJoinHash) {
    applyIntroSkip();
    if (keepJoinHash && location.hash === "#join") {
      var join = document.getElementById("join");
      if (join) join.scrollIntoView();
      updateScroll();
      return;
    }
    window.scrollTo(0, 0);
    if (location.hash) history.replaceState(null, "", location.pathname + location.search);
    updateScroll();
  }

  // Phones keep the lighter 1024x576 frames; screens wider than 768px get 1920x1080.
  // Decided once at load so a resize or rotation never downloads a second frame set.
  var desktopFrames = window.matchMedia("(min-width: 769px)").matches;
  function frameSrc(index) {
    var dir = desktopFrames ? "/assets/takeoff-1080p/f-" : "/assets/takeoff/f-";
    return dir + String(index + 1).padStart(3, "0") + ".webp";
  }

  function frameReady(index) {
    var image = frames[index];
    return Boolean(image && image.naturalWidth);
  }

  function revealAll() {
    document.querySelectorAll(".reveal, .hero-word").forEach(function (node) {
      node.classList.add("is-in");
    });
  }

  function setFinalCounts() {
    document.querySelectorAll("[data-count]").forEach(function (node) {
      var target = Number(node.getAttribute("data-count"));
      var suffix = node.getAttribute("data-suffix") || "";
      if (!Number.isFinite(target)) return;
      node.textContent = String(target) + suffix;
    });
  }

  function countUp(node) {
    if (node.dataset.counted === "1") return;
    node.dataset.counted = "1";
    var target = Number(node.getAttribute("data-count"));
    var suffix = node.getAttribute("data-suffix") || "";
    if (!Number.isFinite(target) || reduce) {
      node.textContent = String(target) + suffix;
      return;
    }
    var start = performance.now();
    function frame(now) {
      var t = Math.min(1, (now - start) / 900);
      var eased = 1 - Math.pow(1 - t, 3);
      node.textContent = String(Math.round(target * eased)) + suffix;
      if (t < 1) requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }

  function introProgress() {
    if (!intro || introSkipped) return 0;
    var max = Math.max(1, intro.offsetHeight - window.innerHeight);
    return Math.min(1, Math.max(0, (window.scrollY - intro.offsetTop) / max));
  }

  function resizeCanvas() {
    if (!canvas || !stage) return;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var width = stage.clientWidth;
    var height = stage.clientHeight;
    canvas.width = Math.max(1, Math.round(width * dpr));
    canvas.height = Math.max(1, Math.round(height * dpr));
    canvas.style.width = width + "px";
    canvas.style.height = height + "px";
    if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawnFrame = -1;
    drawFrame(displayedFrame);
  }

  function drawFrame(index) {
    if (!ctx || !canvas || !stage) return;
    var rounded = Math.max(0, Math.min(FRAME_COUNT - 1, Math.round(index)));
    var momentum = Math.max(0, Math.min(1, (index - TAXI_END) / (FRAME_COUNT - 1 - TAXI_END)));
    var key = momentum > 0 ? index : rounded;
    if (!frameReady(rounded) || key === drawnFrame) return;
    var image = frames[rounded];
    var width = stage.clientWidth;
    var height = stage.clientHeight;
    var cover = Math.max(width / image.naturalWidth, height / image.naturalHeight) * 1.16;
    var baseHeight = image.naturalHeight * cover;
    var zoom = 1 + MOMENTUM_SCALE * momentum;
    var drawWidth = image.naturalWidth * cover * zoom;
    var drawHeight = baseHeight * zoom;
    var dx = (width - drawWidth) * 0.5;
    var dy = -baseHeight * (HORIZON_Y * (zoom - 1) + MOMENTUM_LIFT * momentum);
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(image, dx, dy, drawWidth, drawHeight);
    drawnFrame = key;
    canvas.dataset.frame = String(rounded + 1);
    canvas.dataset.momentum = momentum.toFixed(3);
    canvas.classList.add("is-ready");
    stage.classList.add("is-canvas-ready");
  }

  function holdForDecode(next) {
    var from = Math.round(displayedFrame);
    var to = Math.round(next);
    if (to === from) return frameReady(from) ? next : displayedFrame;
    var step = to > from ? 1 : -1;
    var cursor = from;
    while (cursor !== to) {
      var candidate = cursor + step;
      if (!frameReady(candidate)) return cursor === from ? displayedFrame : cursor;
      cursor = candidate;
    }
    return next;
  }

  function taxiTarget(elapsed) {
    var t = Math.min(1, elapsed / TAXI_MS);
    return (1 - (1 - t) * (1 - t)) * TAXI_END;
  }

  function tickFrames(now) {
    var dt = lastTick ? Math.min(50, now - lastTick) : 1000 / 60;
    lastTick = now;
    if (taxiPlaying) targetFrame = taxiTarget(taxiElapsed + dt);
    var delta = targetFrame - displayedFrame;
    var step = delta * (1 - Math.exp(-dt / DAMPING_MS));
    // Scrolling mid-taxi leaves a long way to catch up; play those frames instead of skipping them.
    if (displayedFrame < TAXI_END) step = Math.min(step, (CATCH_UP_FPS * dt) / 1000);
    var next = Math.abs(delta) < 0.05 ? targetFrame : displayedFrame + step;
    displayedFrame = holdForDecode(next);
    // The taxi clock waits for frames that are still downloading, so a slow network never skips ahead.
    if (taxiPlaying && displayedFrame === next) taxiElapsed += dt;
    drawFrame(displayedFrame);
    if (taxiPlaying && taxiElapsed >= TAXI_MS && displayedFrame === TAXI_END) taxiPlaying = false;
    if (displayedFrame !== targetFrame || taxiPlaying) {
      requestAnimationFrame(tickFrames);
    } else {
      drawing = false;
      lastTick = 0;
    }
  }

  function requestDraw() {
    if (drawing || reduce) return;
    drawing = true;
    requestAnimationFrame(tickFrames);
  }

  function loadFrame(index) {
    return new Promise(function (resolve) {
      if (frameReady(index)) {
        resolve(frames[index]);
        return;
      }
      var image = new Image();
      image.decoding = "async";
      function store() {
        frames[index] = image;
        if (Math.round(displayedFrame) === index || Math.round(targetFrame) === index) drawFrame(displayedFrame);
        requestDraw();
        resolve(image);
      }
      image.onload = function () {
        if (image.decode) image.decode().then(store).catch(store);
        else store();
      };
      image.onerror = function () {
        resolve(null);
      };
      image.src = frameSrc(index);
    });
  }

  function preloadFrames() {
    if (reduce || !canvas) return;
    loadFrame(0)
      .then(function () {
        var taxi = [];
        for (var i = 1; i <= TAXI_END; i += 1) taxi.push(loadFrame(i));
        return Promise.all(taxi);
      })
      .then(function () {
        for (var j = TAXI_END + 1; j < FRAME_COUNT; j += 1) loadFrame(j);
      });
  }

  function updateIntro(progress) {
    if (!intro || reduce || introSkipped) return;
    if (progress > 0.001) {
      if (!scrollTakenOver) {
        // First scroll: start the 1.5 s taxi-up from frame 1 (it used to autoplay on load).
        scrollTakenOver = true;
        taxiPlaying = true;
        taxiElapsed = 0;
      }
      if (!taxiPlaying || progress * (FRAME_COUNT - 1 - TAXI_END) > 0.5) {
        // Once the taxi-up has finished, or the scroll is already past it, the scroll drives the climb.
        taxiPlaying = false;
        targetFrame = TAXI_END + progress * (FRAME_COUNT - 1 - TAXI_END);
      }
    } else if (scrollTakenOver && !taxiPlaying) {
      // Back at the top after the taxi-up finished: rest on the end of the taxi, as before.
      targetFrame = TAXI_END;
    } else if (!scrollTakenOver) {
      // Before any scroll the jet stays on frame 1.
      targetFrame = 0;
    }
    requestDraw();
    var copyFade = progress <= 0.04 ? 0 : Math.min(1, (progress - 0.04) / 0.22);
    if (copy) {
      copy.style.opacity = String(1 - copyFade);
      copy.style.transform = "translateY(" + (-28 * copyFade).toFixed(2) + "px)";
      copy.style.filter = "blur(" + (6 * copyFade).toFixed(2) + "px)";
    }
    if (foot) foot.style.opacity = String(1 - copyFade);
    var fade = Math.max(0, Math.min(1, (progress - FADE_START) / (1 - FADE_START)));
    var black = 0.5 - 0.5 * Math.cos(Math.PI * fade);
    if (blackout) blackout.style.opacity = String(black);
  }

  // The opening jet screen has no top bar. It fades back in once #home-start arrives
  // (scrolling through the takeoff, Skip intro, or a /#join link). The class lives on
  // <html>, which only gets "js" when scripts run, so without JS the bar stays visible.
  function updateIntroHeader() {
    if (!header || !homeStart) return;
    if (introSkipped) {
      applyIntroSkip();
      return;
    }
    var revealAt = (header.offsetHeight || 69) + 32;
    var onIntro = homeStart.getBoundingClientRect().top > revealAt;
    if (!onIntro) markIntroSeen();
    root.classList.toggle("intro-at-top", onIntro);
    if (onIntro) {
      header.setAttribute("aria-hidden", "true");
      header.setAttribute("inert", "");
    } else {
      header.removeAttribute("aria-hidden");
      header.removeAttribute("inert");
    }
  }

  function updateScroll() {
    ticking = false;
    var y = window.scrollY || 0;
    var max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    var frost = homeStart ? homeStart.getBoundingClientRect().top <= 140 : y > 40;
    if (header) header.classList.toggle("is-frosted", frost);
    updateIntroHeader();
    if (progressBar) progressBar.style.transform = "scaleX(" + Math.min(1, y / max) + ")";
    updateIntro(introProgress());
  }

  function onScroll() {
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

  if (introSkipped) {
    applyIntroSkip();
    revealAll();
    setFinalCounts();
  } else if (reduce) {
    root.classList.add("reduce-motion");
    revealAll();
    setFinalCounts();
  } else {
    root.classList.add("motion-ready");
    document.querySelectorAll(".hero-word").forEach(function (word, index) {
      word.style.transitionDelay = index * 68 + "ms";
    });
    requestAnimationFrame(function () {
      root.classList.add("hero-in");
    });
    // taxiPlaying stays false until the first scroll, so the jet holds on frame 1 when the page loads.
    preloadFrames();
    resizeCanvas();
    requestDraw();
  }

  if ("IntersectionObserver" in window && !reduce) {
    var observer = new IntersectionObserver(
      function (entries) {
        entries.forEach(function (entry) {
          if (!entry.isIntersecting) return;
          entry.target.classList.add("is-in");
          entry.target.querySelectorAll("[data-count]").forEach(countUp);
          if (entry.target.hasAttribute("data-count")) countUp(entry.target);
          observer.unobserve(entry.target);
        });
      },
      { threshold: 0.18, rootMargin: "0px 0px -8% 0px" }
    );
    document.querySelectorAll(".home-page .job-card, .home-page .issue-link, .home-page .home-cta").forEach(function (node) {
      node.classList.add("reveal");
    });
    document.querySelectorAll(".reveal, .kpi-strip").forEach(function (node) {
      observer.observe(node);
    });
    window.setTimeout(function () {
      document.querySelectorAll(".reveal:not(.is-in)").forEach(function (node) {
        node.classList.add("is-in");
        node.querySelectorAll("[data-count]").forEach(countUp);
      });
      document.querySelectorAll(".kpi-strip [data-count]").forEach(countUp);
    }, 2400);
  } else {
    revealAll();
    setFinalCounts();
  }

  window.addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener("resize", function () {
    if (!introSkipped) resizeCanvas();
    updateScroll();
  });
  window.addEventListener("orientationchange", function () {
    if (!introSkipped) resizeCanvas();
    updateScroll();
  });
  window.addEventListener("pageshow", function () {
    if (introAlreadySeen() || introSkipped) skipIntroAndShowStart(true);
  });
  document.querySelectorAll('a.nav-brand[href="/"], a.footer-lockup[href="/"]').forEach(function (link) {
    link.addEventListener("click", function (event) {
      if (!introAlreadySeen() && root.classList.contains("intro-at-top")) return;
      event.preventDefault();
      skipIntroAndShowStart();
    });
  });
  var skipIntroLink = document.querySelector(".skip-intro");
  if (skipIntroLink) {
    skipIntroLink.addEventListener("click", function () {
      markIntroSeen();
    });
  }
  var homeSearch = document.getElementById("home-jobs-search");
  if (homeSearch) {
    homeSearch.addEventListener("submit", function (event) {
      event.preventDefault();
      var params = new URLSearchParams();
      var query = String((homeSearch.elements.q && homeSearch.elements.q.value) || "").trim();
      var band = String((homeSearch.elements.band && homeSearch.elements.band.value) || "").trim();
      var aircraft = String((homeSearch.elements.aircraft && homeSearch.elements.aircraft.value) || "").trim();
      if (query) params.set("q", query);
      if (band) params.set("band", band);
      if (aircraft) params.set("aircraft", aircraft);
      markIntroSeen();
      location.href = "/jobs/" + (params.toString() ? "?" + params.toString() : "");
    });
  }
  updateScroll();

  if (finePointer && !reduce) {
    root.classList.add("has-pointer");
    window.addEventListener("pointermove", onPointer, { passive: true });
    applyPointer();
  }
})();
