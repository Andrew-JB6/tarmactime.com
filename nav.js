(function () {
  var toggle = document.querySelector(".nav-toggle");
  var nav = document.getElementById("site-nav");
  if (toggle && nav) {
    toggle.addEventListener("click", function () {
      var open = toggle.getAttribute("aria-expanded") === "true";
      toggle.setAttribute("aria-expanded", open ? "false" : "true");
      nav.classList.toggle("is-open", !open);
    });
  }

  // Inner pages count as entering the site, so the homepage jet intro stays skipped.
  if (!document.body.classList.contains("home-page")) {
    try {
      sessionStorage.setItem("tarmac-intro-seen", "1");
    } catch (e) {}
  }
})();
