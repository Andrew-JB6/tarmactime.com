(function () {
  var root = document.documentElement;
  var reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var finePointer = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
  var header = document.querySelector(".site-header");
  var progress = document.querySelector(".scroll-progress span");
  var hero = document.querySelector(".hero-cinematic");
  var media = document.querySelector(".hero-media");
  var video = document.querySelector(".hero-video");
  var ticking = false;
  var pointerX = window.innerWidth / 2;
  var pointerY = window.innerHeight / 3;
  var pointerQueued = false;

  function revealAll() {
    document.querySelectorAll(".reveal, .hero-word, .hero-fade").forEach(function (node) {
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
    var duration = 900;
    function frame(now) {
      var t = Math.min(1, (now - start) / duration);
      var eased = 1 - Math.pow(1 - t, 3);
      node.textContent = String(Math.round(target * eased)) + suffix;
      if (t < 1) requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }

  function updateScroll() {
    ticking = false;
    var y = window.scrollY || 0;
    var max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    if (header) header.classList.toggle("is-frosted", y > 40);
    if (progress) progress.style.transform = "scaleX(" + Math.min(1, y / max) + ")";
    if (media && !reduce && hero) {
      var heroHeight = hero.offsetHeight || 1;
      var p = Math.min(1, Math.max(0, y / heroHeight));
      media.style.transform = "translate3d(0," + (p * 48).toFixed(2) + "px,0) scale(" + (1 + p * 0.07).toFixed(4) + ")";
    }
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

  if (video) {
    video.muted = true;
    video.defaultMuted = true;
    video.setAttribute("muted", "");
    if (reduce) {
      video.pause();
      video.removeAttribute("autoplay");
    } else {
      var play = video.play();
      if (play && typeof play.catch === "function") play.catch(function () {});
    }
  }

  if (reduce) {
    root.classList.add("reduce-motion");
    revealAll();
    setFinalCounts();
  } else {
    root.classList.add("motion-ready");
    var words = document.querySelectorAll(".hero-word");
    words.forEach(function (word, index) {
      word.style.transitionDelay = index * 68 + "ms";
    });
    requestAnimationFrame(function () {
      root.classList.add("hero-in");
    });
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
    document.querySelectorAll(".reveal, .hero-kpi").forEach(function (node) {
      observer.observe(node);
    });
    window.setTimeout(function () {
      document.querySelectorAll(".reveal:not(.is-in)").forEach(function (node) {
        node.classList.add("is-in");
        node.querySelectorAll("[data-count]").forEach(countUp);
      });
      document.querySelectorAll(".hero-kpi [data-count]").forEach(countUp);
    }, 2400);
  } else {
    revealAll();
    setFinalCounts();
  }

  window.addEventListener("scroll", onScroll, { passive: true });
  updateScroll();

  if (finePointer && !reduce) {
    root.classList.add("has-pointer");
    window.addEventListener("pointermove", onPointer, { passive: true });
    applyPointer();
  }
})();
