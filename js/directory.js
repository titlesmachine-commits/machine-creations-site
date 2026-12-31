(function () {
  var form = document.getElementById("app-filters");
  var grid = document.getElementById("app-grid");
  if (!form || !grid) return;

  var search = document.getElementById("app-search");
  var category = document.getElementById("app-category");
  var status = document.getElementById("app-status");
  var platform = document.getElementById("app-platform");
  var ai = document.getElementById("app-ai");
  var count = document.getElementById("result-count");
  var empty = document.getElementById("empty-results");
  var toggle = document.getElementById("filter-toggle");
  var panel = document.getElementById("filter-panel");
  var cards = Array.prototype.slice.call(grid.querySelectorAll(".app-card"));

  function matchesPlatform(card, value) {
    if (!value) return true;
    if (value === "ios-available") return card.dataset.ios === "Available Now";
    if (value === "android-available") return card.dataset.android === "Available Now";
    if (value === "ios-coming") return card.dataset.ios === "Coming Soon";
    if (value === "android-coming") return card.dataset.android === "Coming Soon";
    return true;
  }

  function optionHasApps(select, value) {
    if (!value) return true;
    return cards.some(function (card) {
      if (select === category) return (card.dataset.categories || "").split("|").indexOf(value) !== -1;
      if (select === status) return card.dataset.status === value;
      if (select === platform) return matchesPlatform(card, value);
      if (select === ai) return card.dataset.ai === value;
      return true;
    });
  }

  function hideEmptyOptions() {
    [category, status, platform, ai].forEach(function (select) {
      Array.prototype.forEach.call(select.options, function (option) {
        var keep = optionHasApps(select, option.value);
        option.hidden = !keep;
        option.disabled = !keep;
      });
      if (select.value && !optionHasApps(select, select.value)) select.value = "";
    });
  }

  function apply() {
    var q = (search.value || "").trim().toLowerCase();
    var cat = category.value;
    var st = status.value;
    var plat = platform.value;
    var aiValue = ai.value;
    var shown = 0;

    cards.forEach(function (card) {
      var cats = (card.dataset.categories || "").split("|");
      var ok = true;
      if (q && (card.dataset.search || "").indexOf(q) === -1) ok = false;
      if (cat && cats.indexOf(cat) === -1) ok = false;
      if (st && card.dataset.status !== st) ok = false;
      if (!matchesPlatform(card, plat)) ok = false;
      if (aiValue && card.dataset.ai !== aiValue) ok = false;
      card.hidden = !ok;
      if (ok) shown += 1;
    });

    count.textContent = shown + (shown === 1 ? " app" : " apps");
    empty.hidden = shown !== 0;
  }

  function setFiltersOpen(open) {
    if (!toggle || !panel) return;
    panel.classList.toggle("is-open", open);
    toggle.setAttribute("aria-expanded", open ? "true" : "false");
  }

  form.addEventListener("input", apply);
  form.addEventListener("change", apply);
  form.addEventListener("reset", function () {
    window.setTimeout(apply, 0);
  });

  if (toggle) {
    toggle.addEventListener("click", function () {
      setFiltersOpen(!panel.classList.contains("is-open"));
    });
  }

  var params = new URLSearchParams(window.location.search);
  if (params.get("q")) search.value = params.get("q");
  if (params.get("category")) category.value = params.get("category");
  if (params.get("status")) status.value = params.get("status");
  if (params.get("platform")) platform.value = params.get("platform");
  if (params.get("ai")) ai.value = params.get("ai");
  hideEmptyOptions();
  if (params.get("category") || params.get("status") || params.get("platform") || params.get("ai")) {
    setFiltersOpen(true);
  }
  apply();
})();
