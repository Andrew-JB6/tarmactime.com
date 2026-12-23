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
  var TAXI_MS = 2200;
  var frames = new Array(FRAME_COUNT);
  var displayedFrame = 0;
  var targetFrame = 0;
  var drawnFrame = -1;
  var drawing = false;
  var ticking = false;
  var taxiPlaying = false;
  var taxiStartedAt = 0;
  var scrollTakenOver = false;
  var pointerX = window.innerWidth / 2;
  var pointerY = window.innerHeight / 3;
  var pointerQueued = false;
  var ctx = canvas ? canvas.getContext("2d") : null;

  function frameSrc(index) {
    return "/assets/takeoff/f-" + String(index + 1).padStart(3, "0") + ".webp";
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
    if (!intro) return 0;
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
    if (!frameReady(rounded) || rounded === drawnFrame) return;
    var image = frames[rounded];
    var width = stage.clientWidth;
    var height = stage.clientHeight;
    var scale = Math.max(width / image.naturalWidth, height / image.naturalHeight) * 1.16;
    var drawWidth = image.naturalWidth * scale;
    var drawHeight = image.naturalHeight * scale;
    var dx = (width - drawWidth) * 0.5;
    var dy = 0;
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(image, dx, dy, drawWidth, drawHeight);
    drawnFrame = rounded;
    canvas.dataset.frame = String(rounded + 1);
    canvas.classList.add("is-ready");
  }

  function holdForDecode(next) {
    var from = Math.round(displayedFrame);
    var to = Math.round(next);
    if (to === from) return frameReady(from) ? next : displayedFrame;
    var step = to > from ? 1 : -1;
    var cursor = from;
    while (cursor !== to) {
      var candidate = cursor + step;
      if (!frameReady(candidate)) return cursor;
      cursor = candidate;
    }
    return next;
  }

  function taxiTarget(now) {
    if (!taxiStartedAt) taxiStartedAt = now;
    var t = Math.min(1, (now - taxiStartedAt) / TAXI_MS);
    var eased = 1 - Math.pow(1 - t, 3);
    return eased * TAXI_END;
  }

  function tickFrames(now) {
    if (taxiPlaying && !scrollTakenOver) targetFrame = taxiTarget(now);
    var delta = targetFrame - displayedFrame;
    var next = Math.abs(delta) < 0.05 ? targetFrame : displayedFrame + delta * 0.2;
    displayedFrame = holdForDecode(next);
    drawFrame(displayedFrame);
    var taxiDone = !taxiPlaying || scrollTakenOver || (targetFrame >= TAXI_END && displayedFrame >= TAXI_END - 0.05 && frameReady(TAXI_END));
    if (taxiPlaying && taxiDone && !scrollTakenOver) {
      taxiPlaying = false;
      displayedFrame = TAXI_END;
      targetFrame = TAXI_END;
      drawFrame(displayedFrame);
    }
    if (displayedFrame !== targetFrame || taxiPlaying) requestAnimationFrame(tickFrames);
    else drawing = false;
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
    var chain = Promise.resolve();
    for (var i = 0; i <= TAXI_END; i += 1) {
      chain = chain.then(loadFrame.bind(null, i));
    }
    chain.then(function () {
      for (var j = TAXI_END + 1; j < FRAME_COUNT; j += 1) loadFrame(j);
    });
  }

  function updateIntro(progress) {
    if (!intro || reduce) return;
    if (progress > 0.001) {
      scrollTakenOver = true;
      taxiPlaying = false;
      targetFrame = TAXI_END + progress * (FRAME_COUNT - 1 - TAXI_END);
    } else if (scrollTakenOver || !taxiPlaying) {
      targetFrame = TAXI_END;
    }
    requestDraw();
    var copyFade = progress <= 0.04 ? 0 : Math.min(1, (progress - 0.04) / 0.22);
    if (copy) {
      copy.style.opacity = String(1 - copyFade);
      copy.style.transform = "translateY(" + (-28 * copyFade).toFixed(2) + "px)";
      copy.style.filter = "blur(" + (6 * copyFade).toFixed(2) + "px)";
    }
    if (foot) foot.style.opacity = String(1 - copyFade);
    var black = progress <= 0.78 ? 0 : Math.min(1, (progress - 0.78) / 0.22);
    if (blackout) blackout.style.opacity = String(black);
    if (canvas) canvas.style.opacity = String(1 - black * 0.92);
  }

  function updateScroll() {
    ticking = false;
    var y = window.scrollY || 0;
    var max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    var frost = homeStart ? homeStart.getBoundingClientRect().top <= 140 : y > 40;
    if (header) header.classList.toggle("is-frosted", frost);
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

  if (reduce) {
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
    taxiPlaying = true;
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
    resizeCanvas();
    updateScroll();
  });
  window.addEventListener("orientationchange", function () {
    resizeCanvas();
    updateScroll();
  });
  updateScroll();

  if (finePointer && !reduce) {
    root.classList.add("has-pointer");
    window.addEventListener("pointermove", onPointer, { passive: true });
    applyPointer();
  }
})();
