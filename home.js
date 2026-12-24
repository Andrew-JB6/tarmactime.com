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
  var blackout = document.querySelector(".takeoff-blackout");
  var homeStart = document.getElementById("home-start");
  var FRAME_COUNT = 62;
  var TAXI_END = 27;
  var TAXI_MS = 1500;
  var HOLD_MS = 2500;
  var CLIMB_MS = 1700;
  var DAMPING_MS = 75;
  var CATCH_UP_FPS = 60;
  var FADE_START = 0.65;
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
  var introStarted = false;
  var introComplete = false;
  var climbPlaying = false;
  var climbElapsed = 0;
  var scrollBoost = 0;
  var holdTimer = 0;
  var pointerX = window.innerWidth / 2;
  var pointerY = window.innerHeight / 3;
  var pointerQueued = false;
  var ctx = canvas ? canvas.getContext("2d") : null;
  var touchStartY = 0;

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
    taxiPlaying = false;
    climbPlaying = false;
    if (holdTimer) {
      window.clearTimeout(holdTimer);
      holdTimer = 0;
    }
    root.classList.add("intro-leaving");
    root.classList.remove("intro-at-top");
    if (header) {
      header.removeAttribute("aria-hidden");
      header.removeAttribute("inert");
    }
    if (blackout) blackout.style.opacity = "0";
    window.setTimeout(function () {
      root.classList.remove("intro-playing");
      root.classList.remove("intro-leaving");
      root.classList.add("intro-complete");
      window.scrollTo(0, 0);
      if (location.hash === "#join") {
        var join = document.getElementById("join");
        if (join) join.scrollIntoView();
      } else if (location.hash && location.hash !== "#main" && location.hash !== "#top") {
        history.replaceState(null, "", location.pathname + location.search);
      }
      updateScroll();
    }, reduce ? 0 : 320);
  }

  function startIntroMotion() {
    if (introStarted || introComplete || reduce) return;
    introStarted = true;
    taxiPlaying = true;
    taxiElapsed = 0;
    climbPlaying = false;
    climbElapsed = 0;
    if (holdTimer) {
      window.clearTimeout(holdTimer);
      holdTimer = 0;
    }
    requestDraw();
  }

  function climbProgress() {
    var auto = Math.min(1, climbElapsed / CLIMB_MS);
    return Math.min(1, Math.max(auto, scrollBoost));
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
    var portrait = height > width;
    var cover = portrait
      ? Math.min((width * 0.98) / image.naturalWidth, (height * 0.62) / image.naturalHeight)
      : Math.max(width / image.naturalWidth, height / image.naturalHeight) * 1.16;
    var baseHeight = image.naturalHeight * cover;
    var zoom = portrait ? 1 : 1 + MOMENTUM_SCALE * momentum;
    var drawWidth = image.naturalWidth * cover * zoom;
    var drawHeight = baseHeight * zoom;
    var dx = (width - drawWidth) * 0.5;
    var dy = portrait
      ? (height - drawHeight) * 0.58
      : -baseHeight * (HORIZON_Y * (zoom - 1) + MOMENTUM_LIFT * momentum);
    ctx.fillStyle = "#0b0b0b";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(image, dx, dy, drawWidth, drawHeight);
    if (portrait) {
      var fade = Math.max(36, drawHeight * 0.22);
      var topFade = ctx.createLinearGradient(0, dy, 0, dy + fade);
      topFade.addColorStop(0, "rgba(11,11,11,1)");
      topFade.addColorStop(1, "rgba(11,11,11,0)");
      ctx.fillStyle = topFade;
      ctx.fillRect(0, dy, width, fade);
      var botFade = ctx.createLinearGradient(0, dy + drawHeight - fade, 0, dy + drawHeight);
      botFade.addColorStop(0, "rgba(11,11,11,0)");
      botFade.addColorStop(1, "rgba(11,11,11,1)");
      ctx.fillStyle = botFade;
      ctx.fillRect(0, dy + drawHeight - fade, width, fade);
    }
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
    else if (climbPlaying) targetFrame = TAXI_END + climbProgress() * (FRAME_COUNT - 1 - TAXI_END);
    var delta = targetFrame - displayedFrame;
    var step = delta * (1 - Math.exp(-dt / DAMPING_MS));
    if (displayedFrame < TAXI_END) step = Math.min(step, (CATCH_UP_FPS * dt) / 1000);
    var next = Math.abs(delta) < 0.05 ? targetFrame : displayedFrame + step;
    displayedFrame = holdForDecode(next);
    if (taxiPlaying && displayedFrame === next) taxiElapsed += dt;
    if (climbPlaying && displayedFrame === next) climbElapsed += dt;
    drawFrame(displayedFrame);
    if (taxiPlaying && taxiElapsed >= TAXI_MS && displayedFrame >= TAXI_END - 0.05) {
      taxiPlaying = false;
      climbPlaying = true;
    }
    if (climbPlaying && climbProgress() >= 1 && displayedFrame >= FRAME_COUNT - 1.05) {
      climbPlaying = false;
      finishIntro();
    }
    if (!introComplete && (displayedFrame !== targetFrame || taxiPlaying || climbPlaying)) {
      requestAnimationFrame(tickFrames);
    } else {
      drawing = false;
      lastTick = 0;
    }
  }

  function requestDraw() {
    if (drawing || reduce || introComplete) return;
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

  function updateIntroVisuals() {
    if (!intro || reduce || introComplete) return;
    var progress = 0;
    if (climbPlaying || displayedFrame > TAXI_END) {
      progress = Math.max(0, (displayedFrame - TAXI_END) / (FRAME_COUNT - 1 - TAXI_END));
    }
    var copyFade = progress <= 0.04 ? 0 : Math.min(1, (progress - 0.04) / 0.22);
    if (copy) {
      copy.style.opacity = String(1 - copyFade);
      copy.style.transform = "translateY(" + (-28 * copyFade).toFixed(2) + "px)";
      copy.style.filter = "blur(" + (6 * copyFade).toFixed(2) + "px)";
    }
    var fade = Math.max(0, Math.min(1, (progress - FADE_START) / (1 - FADE_START)));
    var black = 0.5 - 0.5 * Math.cos(Math.PI * fade);
    if (blackout) blackout.style.opacity = String(black);
  }

  function advanceFromUser(amount) {
    if (introComplete || reduce) return;
    if (!introStarted) startIntroMotion();
    if (climbPlaying || (!taxiPlaying && introStarted)) {
      scrollBoost = Math.min(1, scrollBoost + Math.max(0.04, amount));
      climbPlaying = true;
      requestDraw();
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
    updateIntroVisuals();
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
    preloadFrames();
    resizeCanvas();
    requestDraw();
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
      advanceFromUser(Math.min(0.18, Math.abs(event.deltaY) / 900));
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
      if (Math.abs(dy) > 8) advanceFromUser(Math.min(0.16, Math.abs(dy) / 700));
    },
    { passive: false }
  );
  window.addEventListener("keydown", function (event) {
    if (introComplete) return;
    if (event.key === "ArrowDown" || event.key === "PageDown" || event.key === " " || event.key === "Enter") {
      event.preventDefault();
      advanceFromUser(0.12);
    }
  });
  window.addEventListener("resize", function () {
    if (!introComplete) resizeCanvas();
    updateScroll();
  });
  window.addEventListener("orientationchange", function () {
    if (!introComplete) resizeCanvas();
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
