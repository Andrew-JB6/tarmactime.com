(function () {
  var form = document.getElementById("operator-filters");
  var grid = document.getElementById("operator-grid");
  if (!form || !grid) return;

  var input = document.getElementById("operator-q");
  var sort = document.getElementById("operator-sort");
  var count = document.getElementById("operator-count");
  var empty = document.getElementById("operator-empty");
  var chips = Array.from(form.querySelectorAll("[data-filter]"));
  var cards = Array.from(grid.children);
  var filter = "all";

  function byName(a, b) {
    return a.dataset.name.localeCompare(b.dataset.name, "en", { sensitivity: "base" });
  }

  function byRecent(a, b) {
    return Date.parse(b.dataset.seen) - Date.parse(a.dataset.seen);
  }

  function byPostings(a, b) {
    return Number(b.dataset.count) - Number(a.dataset.count);
  }

  var orders = {
    postings: function (a, b) {
      return byPostings(a, b) || byRecent(a, b) || byName(a, b);
    },
    recent: function (a, b) {
      return byRecent(a, b) || byPostings(a, b) || byName(a, b);
    },
    name: byName,
  };

  function passesFilter(card) {
    if (filter === "part-135") return card.dataset.ops.split("|").indexOf("Part 135") !== -1;
    if (filter === "pay") return card.dataset.pay === "1";
    if (filter.indexOf("aircraft:") === 0) return card.dataset.aircraft.split("|").indexOf(filter.slice(9)) !== -1;
    return true;
  }

  function writeUrl() {
    var params = new URLSearchParams();
    if (input.value.trim()) params.set("q", input.value.trim());
    if (filter !== "all") params.set("filter", filter);
    if (sort.value !== "postings") params.set("sort", sort.value);
    var query = params.toString();
    history.replaceState(null, "", location.pathname + (query ? "?" + query : "") + location.hash);
  }

  function render() {
    var words = input.value.toLowerCase().split(/\s+/).filter(Boolean);
    var shown = 0;
    cards.sort(orders[sort.value] || orders.postings).forEach(function (card) {
      var visible =
        passesFilter(card) &&
        words.every(function (word) {
          return card.dataset.search.indexOf(word) !== -1;
        });
      card.hidden = !visible;
      if (visible) shown += 1;
      grid.appendChild(card);
    });
    count.textContent = shown + (shown === 1 ? " operator" : " operators");
    empty.hidden = shown !== 0;
    chips.forEach(function (chip) {
      chip.setAttribute("aria-pressed", String(chip.dataset.filter === filter));
    });
  }

  function update() {
    render();
    writeUrl();
  }

  var params = new URLSearchParams(location.search);
  input.value = params.get("q") || "";
  if (orders[params.get("sort")]) sort.value = params.get("sort");
  if (
    chips.some(function (chip) {
      return chip.dataset.filter === params.get("filter");
    })
  ) {
    filter = params.get("filter");
  }

  form.addEventListener("submit", function (event) {
    event.preventDefault();
  });
  input.addEventListener("input", update);
  sort.addEventListener("change", update);
  chips.forEach(function (chip) {
    chip.addEventListener("click", function () {
      filter = chip.dataset.filter;
      update();
    });
  });
  document.getElementById("operator-clear").addEventListener("click", function () {
    input.value = "";
    filter = "all";
    update();
    input.focus();
  });

  form.hidden = false;
  if (location.search) render();
})();
