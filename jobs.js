(function () {
  var root = document.getElementById("jobs-board");
  if (!root) return;

  var state = {
    q: "",
    band: "",
    op: "",
    aircraft: "",
    seat: "",
    state: "",
    pay: false,
  };
  var jobs = [];
  var AIRCRAFT_LABELS = {
    "king-air": "King Air",
    citation: "Citation",
    challenger: "Challenger",
    gulfstream: "Gulfstream",
    "pc-12": "PC-12",
    "pc-24": "PC-24",
    caravan: "Caravan",
    learjet: "Learjet",
    hawker: "Hawker",
    phenom: "Phenom",
    "vision-jet": "Vision Jet",
    falcon: "Falcon",
    embraer: "Embraer",
    cessna: "Cessna",
    beaver: "Beaver",
    casa: "CASA",
    "dash-8": "Dash 8",
    crj: "CRJ",
    boeing: "Boeing",
    sabre: "Sabre",
    global: "Global",
    hondajet: "HondaJet",
  };
  var BAND_LABELS = {
    "low-time": "Low Time",
    "middle-time": "Middle Time",
    "high-time": "High Time",
  };

  function paramsFromUrl() {
    var p = new URLSearchParams(location.search);
    state.q = [p.get("q") || "", p.get("base") || "", p.get("aircraft_q") || ""].map(function (value) {
      return String(value).trim();
    }).filter(Boolean).join(" ");
    state.band = normalizeBand(p.get("band") || "");
    state.op = p.get("op") || "";
    state.aircraft = String(p.get("aircraft") || "").trim();
    state.seat = p.get("seat") || "";
    state.state = p.get("state") || "";
    state.pay = p.get("pay") === "1";
  }

  function normalizeBand(value) {
    var key = String(value).trim().toLowerCase().replace(/[\s_]+/g, "-");
    if (key === "low" || key === "low-time") return "low-time";
    if (key === "middle" || key === "mid" || key === "middle-time" || key === "mid-time") return "middle-time";
    if (key === "high" || key === "high-time") return "high-time";
    return key;
  }

  function writeUrl() {
    var p = new URLSearchParams();
    if (state.q) p.set("q", state.q);
    if (state.band) p.set("band", state.band);
    if (state.op) p.set("op", state.op);
    if (state.aircraft) p.set("aircraft", state.aircraft);
    if (state.seat) p.set("seat", state.seat);
    if (state.state) p.set("state", state.state);
    if (state.pay) p.set("pay", "1");
    var next = location.pathname + (p.toString() ? "?" + p.toString() : "");
    history.replaceState(null, "", next);
  }

  function haystack(job) {
    var parts = [
      job.title,
      job.location,
      job.state,
      job.icao,
      job.aircraftModel,
      (job.aircraftNames || []).join(" "),
      job.seat,
      job.operation,
      job.bandLabel,
    ];
    parts.push(job.employer);
    return parts.join(" ").toLowerCase();
  }

  function matches(job) {
    if (state.q && haystack(job).indexOf(state.q.toLowerCase()) === -1) return false;
    if (state.band && job.band !== state.band) return false;
    if (state.op && job.operation !== state.op) return false;
    if (state.aircraft && (job.aircraftFamilies || []).indexOf(state.aircraft) === -1) return false;
    if (state.seat && job.seat !== state.seat) return false;
    if (state.state && job.state !== state.state) return false;
    if (state.pay && !job.payText) return false;
    return true;
  }

  function formatDate(iso) {
    try {
      return new Date(iso).toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
        timeZone: "America/Phoenix",
      });
    } catch (e) {
      return "";
    }
  }

  function escapeHtml(value) {
    return String(value || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function card(job) {
    var icao = (job.location || "").indexOf(job.icao) === -1 ? job.icao : "";
    var loc = [job.location, icao].filter(Boolean).join(" · ") || "Base not listed";
    var badges = [job.bandLabel, job.operation]
      .concat(job.aircraftNames || [])
      .concat(job.seat ? [job.seat] : [])
      .filter(Boolean)
      .map(function (badge) {
        return '<span class="badge">' + escapeHtml(badge) + "</span>";
      })
      .join("");
    var employer = '<p class="job-employer">' + escapeHtml(job.employer) + "</p>";
    var apply = "";
    if (!job.applyUrl) {
      apply = '<span class="muted">Apply link not listed</span>';
    } else {
      apply =
        '<a class="btn btn-gold" href="' +
        escapeHtml(job.applyUrl) +
        '" target="_blank" rel="noopener noreferrer">Sourced</a>';
    }
    return (
      '<article class="job-card">' +
      '<div class="job-card-top"><h2 class="job-title">' +
      escapeHtml(job.title) +
      "</h2>" +
      employer +
      "</div>" +
      '<p class="job-meta">' +
      escapeHtml(loc) +
      "</p>" +
      '<div class="badge-row">' +
      badges +
      "</div>" +
      (job.hoursText ? '<p class="job-hours">' + escapeHtml(job.hoursText) + "</p>" : "") +
      '<p class="job-pay">' +
      escapeHtml(job.payText || "Pay not listed") +
      "</p>" +
      '<p class="job-fresh">Verify on employer site</p>' +
      '<div class="job-actions">' +
      apply +
      "</div></article>"
    );
  }

  function unique(values) {
    return Array.from(new Set(values.filter(Boolean))).sort();
  }

  function aircraftLabel(slug) {
    return AIRCRAFT_LABELS[slug] || slug;
  }

  function bandLabel(band) {
    return BAND_LABELS[band] || band;
  }

  function isSelectableState(value) {
    return /^[A-Z]{2}$/.test(String(value || ""));
  }

  function isSelectableSeat(value) {
    return Boolean(value) && !/^contract(?:\s+pilot)?$/i.test(String(value).trim());
  }

  function fillSelect(id, values, current, labelFor) {
    var el = document.getElementById(id);
    if (!el) return;
    var keep = el.querySelector("option") ? el.querySelector("option").outerHTML : "";
    el.innerHTML =
      keep +
      values
        .map(function (value) {
          var label = labelFor ? labelFor(value) : value;
          return '<option value="' + escapeHtml(value) + '">' + escapeHtml(label) + "</option>";
        })
        .join("");
    el.value = current || "";
  }

  function renderChips() {
    var chips = document.getElementById("active-filters");
    if (!chips) return;
    var items = [];
    if (state.q) items.push(["q", "Search: " + state.q]);
    if (state.band) items.push(["band", bandLabel(state.band)]);
    if (state.op) items.push(["op", state.op]);
    if (state.aircraft) items.push(["aircraft", aircraftLabel(state.aircraft)]);
    if (state.seat) items.push(["seat", state.seat]);
    if (state.state) items.push(["state", state.state]);
    if (state.pay) items.push(["pay", "Pay listed only"]);
    chips.innerHTML = items
      .map(function (item) {
        return (
          '<button type="button" class="chip" data-clear="' +
          item[0] +
          '">' +
          escapeHtml(item[1]) +
          " ×</button>"
        );
      })
      .join("");
  }

  function render() {
    var list = jobs.filter(matches);
    var count = document.getElementById("result-count");
    var grid = document.getElementById("job-results");
    var empty = document.getElementById("job-empty");
    if (count) count.textContent = list.length + (list.length === 1 ? " posting" : " postings");
    if (grid) grid.innerHTML = list.map(card).join("");
    if (empty) {
      empty.hidden = list.length !== 0;
      var emptyCopy = empty.querySelector("p");
      if (emptyCopy) emptyCopy.textContent = "No postings match those filters.";
    }
    renderChips();
    writeUrl();
  }

  function bind() {
    var form = document.getElementById("jobs-filters");
    if (!form) return;
    form.addEventListener("input", function () {
      state.q = document.getElementById("filter-q").value.trim();
      state.band = document.getElementById("filter-band").value;
      state.aircraft = document.getElementById("filter-aircraft").value;
      state.seat = document.getElementById("filter-seat").value;
      state.state = document.getElementById("filter-state").value;
      state.pay = document.getElementById("filter-pay").checked;
      render();
    });
    form.addEventListener("reset", function () {
      setTimeout(function () {
        state = { q: "", band: "", op: "", aircraft: "", seat: "", state: "", pay: false };
        render();
      }, 0);
    });
    document.getElementById("active-filters").addEventListener("click", function (event) {
      var key = event.target && event.target.getAttribute("data-clear");
      if (!key) return;
      if (key === "pay") state.pay = false;
      else state[key] = "";
      syncForm();
      render();
    });
    var drawer = document.getElementById("filter-toggle");
    if (drawer) {
      drawer.addEventListener("click", function () {
        document.getElementById("jobs-filters").classList.toggle("is-open");
      });
    }
  }

  function syncForm() {
    document.getElementById("filter-q").value = state.q;
    document.getElementById("filter-band").value = state.band;
    document.getElementById("filter-aircraft").value = state.aircraft;
    document.getElementById("filter-seat").value = state.seat;
    document.getElementById("filter-state").value = state.state;
    document.getElementById("filter-pay").checked = state.pay;
  }

  paramsFromUrl();
  fetch("/data/jobs.json", { headers: { Accept: "application/json" } })
    .then(function (r) {
      if (!r.ok) throw new Error("jobs");
      return r.json();
    })
    .then(function (data) {
      jobs = (data && data.jobs) || [];
      fillSelect(
        "filter-aircraft",
        unique(
          jobs.flatMap(function (job) {
            return job.aircraftFamilies || [];
          })
        ).sort(function (a, b) {
          return aircraftLabel(a).localeCompare(aircraftLabel(b));
        }),
        state.aircraft,
        aircraftLabel
      );
      fillSelect(
        "filter-seat",
        unique(
          jobs.map(function (job) {
            return job.seat;
          }).filter(isSelectableSeat)
        ),
        state.seat
      );
      fillSelect(
        "filter-state",
        unique(
          jobs.map(function (job) {
            return job.state;
          }).filter(isSelectableState)
        ),
        state.state
      );
      syncForm();
      bind();
      render();
    })
    .catch(function () {
      var empty = document.getElementById("job-empty");
      if (empty) {
        empty.hidden = false;
        empty.textContent = "The job list is unavailable right now. Please try again shortly.";
      }
    });
})();
