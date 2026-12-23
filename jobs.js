(function () {
  var root = document.getElementById("jobs-board");
  if (!root) return;

  var API = "https://tarmactime-signup.tarmactime.workers.dev";
  var TOKEN_KEY = "tt_read_token";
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

  function getToken() {
    if (window.TarmacGate && typeof window.TarmacGate.getToken === "function") {
      return window.TarmacGate.getToken();
    }
    try {
      var token = localStorage.getItem(TOKEN_KEY) || "";
      if (!token) return "";
      var body = token.split(".")[0].replace(/-/g, "+").replace(/_/g, "/");
      var claims = JSON.parse(atob(body + "===".slice((body.length + 3) % 4)));
      if (!claims || !claims.exp || claims.exp * 1000 < Date.now()) {
        localStorage.removeItem(TOKEN_KEY);
        return "";
      }
      return token;
    } catch (e) {
      return "";
    }
  }

  function setToken(token) {
    if (window.TarmacGate && typeof window.TarmacGate.setToken === "function") {
      window.TarmacGate.setToken(token);
      return;
    }
    try {
      if (token) localStorage.setItem(TOKEN_KEY, token);
    } catch (e) {}
  }

  function clearToken() {
    if (window.TarmacGate && typeof window.TarmacGate.clearToken === "function") {
      window.TarmacGate.clearToken();
      return;
    }
    try {
      localStorage.removeItem(TOKEN_KEY);
    } catch (e) {}
  }

  function unlocked() {
    return !!getToken();
  }

  function paramsFromUrl() {
    var p = new URLSearchParams(location.search);
    state.q = [p.get("q") || "", p.get("base") || "", p.get("aircraft_q") || ""].filter(Boolean).join(" ");
    state.band = p.get("band") || "";
    state.op = p.get("op") || "";
    state.aircraft = p.get("aircraft") || "";
    state.seat = p.get("seat") || "";
    state.state = p.get("state") || "";
    state.pay = p.get("pay") === "1";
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
    if (unlocked()) parts.push(job.employer);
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
    var open = unlocked();
    var loc = [job.location, job.icao].filter(Boolean).join(" · ") || "Base not listed";
    var badges = [job.bandLabel, job.operation]
      .concat(job.aircraftNames || [])
      .concat(job.seat ? [job.seat] : [])
      .filter(Boolean)
      .map(function (badge) {
        return '<span class="badge">' + escapeHtml(badge) + "</span>";
      })
      .join("");
    var employer = open
      ? '<p class="job-employer">' + escapeHtml(job.employer) + "</p>"
      : '<button type="button" class="job-employer is-locked" data-unlock="1" title="Subscribe free to reveal">' +
        '<span class="employer-blur">' +
        escapeHtml(job.employer) +
        "</span>" +
        '<span class="employer-hint">Subscribe free to reveal</span>' +
        "</button>";
    var apply = "";
    if (!job.applyUrl) {
      apply = '<span class="muted">Apply link not listed</span>';
    } else if (open) {
      apply =
        '<a class="btn btn-gold" href="' +
        escapeHtml(job.applyUrl) +
        '" target="_blank" rel="noopener noreferrer">Sourced</a>';
    } else {
      apply = '<button type="button" class="btn btn-gold" data-unlock="1">Unlock to apply</button>';
    }
    var banner = open
      ? ""
      : '<button type="button" class="job-lock-banner" data-unlock="1">Reveal employer &amp; apply</button>';
    return (
      '<article class="job-card' +
      (open ? "" : " is-locked") +
      '">' +
      banner +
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
      '<p class="job-fresh">From ' +
      escapeHtml(formatDate(job.issueDate)) +
      " issue · Verify on employer site</p>" +
      '<div class="job-actions">' +
      apply +
      '<a class="text-link" href="/issue/' +
      encodeURIComponent(job.issueSlug) +
      '/">Source issue</a>' +
      "</div></article>"
    );
  }

  function unique(values) {
    return Array.from(new Set(values.filter(Boolean))).sort();
  }

  function fillSelect(id, values, current) {
    var el = document.getElementById(id);
    if (!el) return;
    var keep = el.querySelector("option") ? el.querySelector("option").outerHTML : "";
    el.innerHTML =
      keep +
      values
        .map(function (value) {
          return '<option value="' + escapeHtml(value) + '">' + escapeHtml(value) + "</option>";
        })
        .join("");
    el.value = current || "";
  }

  function renderChips() {
    var chips = document.getElementById("active-filters");
    if (!chips) return;
    var items = [];
    if (state.q) items.push(["q", "Search: " + state.q]);
    if (state.band) items.push(["band", state.band]);
    if (state.op) items.push(["op", state.op]);
    if (state.aircraft) items.push(["aircraft", state.aircraft]);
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

  function renderGateChrome() {
    var notice = document.getElementById("jobs-lock-notice");
    var status = document.getElementById("jobs-unlock-status");
    var open = unlocked();
    if (notice) notice.hidden = open;
    if (status) {
      status.hidden = !open;
      status.innerHTML = open
        ? 'Signed in as subscriber <button type="button" id="jobs-lock">Lock</button>'
        : "";
    }
    var keyword = document.getElementById("filter-q");
    if (keyword) keyword.placeholder = open ? "Title, employer, ICAO" : "Title, aircraft, ICAO";
  }

  function render() {
    var list = jobs.filter(matches);
    var count = document.getElementById("result-count");
    var grid = document.getElementById("job-results");
    var empty = document.getElementById("job-empty");
    renderGateChrome();
    if (count) count.textContent = list.length + (list.length === 1 ? " posting" : " postings");
    if (grid) grid.innerHTML = list.map(card).join("");
    if (empty) {
      empty.hidden = list.length !== 0;
      var emptyUnlock = document.getElementById("jobs-empty-unlock");
      var emptyCopy = empty.querySelector("p");
      if (emptyUnlock) emptyUnlock.hidden = unlocked();
      if (emptyCopy) {
        emptyCopy.textContent = unlocked()
          ? "No postings match those filters."
          : "No postings match those filters. Employer names are searchable once the board is unlocked.";
      }
    }
    renderChips();
    writeUrl();
  }

  function emailLooksValid(value) {
    var email = value.trim().toLowerCase();
    if (email.length < 3 || email.length > 254 || email.indexOf("..") !== -1) return false;
    return /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/.test(
      email
    );
  }

  function openModal() {
    var modal = document.getElementById("jobs-unlock-modal");
    if (!modal) return;
    if (typeof modal.showModal === "function") modal.showModal();
    else modal.setAttribute("open", "");
    modal.scrollTop = 0;
    var email = document.getElementById("jobs-unlock-email");
    // Focusing the email field otherwise scrolls a tall mobile dialog past its heading.
    if (email) email.focus({ preventScroll: true });
    modal.scrollTop = 0;
  }

  function closeModal() {
    var modal = document.getElementById("jobs-unlock-modal");
    if (!modal) return;
    if (typeof modal.close === "function") modal.close();
    else modal.removeAttribute("open");
  }

  function setMemberMode(member) {
    var joinForm = document.getElementById("jobs-join-form");
    var memberForm = document.getElementById("jobs-member-form");
    var toggle = document.getElementById("jobs-unlock-toggle");
    if (!joinForm || !memberForm || !toggle) return;
    joinForm.hidden = member;
    memberForm.hidden = !member;
    toggle.textContent = member ? "New here? Join free" : "Already a subscriber? Enter your email";
  }

  function showModalStatus(message, isError) {
    var status = document.getElementById("jobs-unlock-form-status");
    if (!status) return;
    status.hidden = !message;
    status.textContent = message || "";
    status.classList.toggle("is-error", !!isError);
  }

  function submitUnlock(form, path, payload) {
    var emailInput = form.querySelector("input[type=email]");
    var button = form.querySelector("button[type=submit]");
    var label = button.textContent;
    if (!emailLooksValid(emailInput.value)) {
      showModalStatus("Check the email address and try again.", true);
      emailInput.focus();
      return;
    }
    button.disabled = true;
    button.textContent = path === "/access" ? "Checking" : "Joining";
    showModalStatus("");
    fetch(API + path, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(payload),
    })
      .then(function (response) {
        return response.json().then(
          function (data) {
            return { ok: response.ok, data: data || {} };
          },
          function () {
            return { ok: false, data: {} };
          }
        );
      })
      .then(function (result) {
        button.disabled = false;
        button.textContent = label;
        if (result.ok && result.data.ok && result.data.token) {
          setToken(result.data.token);
          closeModal();
          render();
          return;
        }
        if (result.ok && result.data.ok) {
          showModalStatus("You're on the list. Check your inbox, then enter the same email to unlock.", false);
          return;
        }
        showModalStatus(result.data.error || "Something went wrong. Please try again.", true);
      })
      .catch(function () {
        button.disabled = false;
        button.textContent = label;
        showModalStatus("Something went wrong. Please try again.", true);
      });
  }

  function bind() {
    var form = document.getElementById("jobs-filters");
    if (!form) return;
    form.addEventListener("input", function () {
      state.q = document.getElementById("filter-q").value.trim();
      state.band = document.getElementById("filter-band").value;
      state.op = document.getElementById("filter-op").value;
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
    document.getElementById("job-results").addEventListener("click", function (event) {
      var trigger = event.target.closest("[data-unlock]");
      if (!trigger || unlocked()) return;
      event.preventDefault();
      openModal();
    });
    document.getElementById("job-empty").addEventListener("click", function (event) {
      var trigger = event.target.closest("[data-unlock]");
      if (!trigger || unlocked()) return;
      event.preventDefault();
      openModal();
    });
    document.getElementById("jobs-board").addEventListener("click", function (event) {
      if (event.target && event.target.id === "jobs-lock") {
        clearToken();
        render();
      }
    });
    var modal = document.getElementById("jobs-unlock-modal");
    if (modal) {
      modal.querySelector(".gate-close").addEventListener("click", closeModal);
      modal.addEventListener("click", function (event) {
        if (event.target === modal) closeModal();
      });
    }
    document.getElementById("jobs-unlock-toggle").addEventListener("click", function () {
      setMemberMode(document.getElementById("jobs-member-form").hidden);
    });
    document.getElementById("jobs-join-form").addEventListener("submit", function (event) {
      event.preventDefault();
      var formEl = event.currentTarget;
      submitUnlock(formEl, "/", {
        email: document.getElementById("jobs-unlock-email").value.trim(),
        first_name: document.getElementById("jobs-unlock-name").value,
        company: formEl.querySelector("input[name=company]").value,
      });
    });
    document.getElementById("jobs-member-form").addEventListener("submit", function (event) {
      event.preventDefault();
      submitUnlock(event.currentTarget, "/access", {
        email: document.getElementById("jobs-member-email").value.trim(),
      });
    });
  }

  function syncForm() {
    document.getElementById("filter-q").value = state.q;
    document.getElementById("filter-band").value = state.band;
    document.getElementById("filter-op").value = state.op;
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
        ),
        state.aircraft
      );
      fillSelect(
        "filter-seat",
        unique(
          jobs.map(function (job) {
            return job.seat;
          })
        ),
        state.seat
      );
      fillSelect(
        "filter-state",
        unique(
          jobs.map(function (job) {
            return job.state;
          })
        ),
        state.state
      );
      fillSelect(
        "filter-op",
        unique(
          jobs.map(function (job) {
            return job.operation;
          })
        ),
        state.op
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
