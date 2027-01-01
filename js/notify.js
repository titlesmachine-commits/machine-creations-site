(function () {
  var CONSENT_DONE = "Thank you for your interest in Machine Creations. Check your email and tap the link to confirm. We will notify you when your selected application becomes available on your preferred platform.";

  function say(box, text, bad) {
    box.textContent = text;
    box.classList.toggle("bad", !!bad);
  }

  function call(el, data) {
    if (el.dataset.preview) {
      var sample = { ok: true, email: "sample@example.com", updates: true, apps: [{ slug: "darts-roi", name: "Darts ROI", platform: "both" }, { slug: "poker-roi", name: "Poker ROI", platform: "both" }] };
      return new Promise(function (done) { setTimeout(function () { done(sample); }, 400); });
    }
    return fetch(el.dataset.endpoint, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(data) })
      .then(function (res) { return res.json(); })
      .catch(function () { return { ok: false, message: "We couldn't connect. Check your connection and try again." }; });
  }

  function choices(form) {
    var picked = form.querySelector('[name="platform"]:checked') || form.querySelector('input[type="hidden"][name="platform"]');
    return {
      apps: Array.from(form.querySelectorAll('input[type="hidden"][name="apps"], [name="apps"]:checked')).map(function (i) { return i.value; }),
      platform: picked ? picked.value : "",
      beta: form.elements.beta.checked,
      updates: form.elements.updates.checked
    };
  }

  function source() {
    var campaign = new URLSearchParams(location.search);
    return [location.pathname, campaign.get("utm_source"), campaign.get("utm_campaign")].filter(Boolean).join(" ").slice(0, 120);
  }

  function signup(form) {
    var msg = form.querySelector(".nf-msg");
    var button = form.querySelector('button[type="submit"]');
    var widget = null;
    // The spam check loads only once someone starts filling in the form.
    function loadCheck() {
      if (form.dataset.preview || form.dataset.check) return;
      form.dataset.check = "1";
      var show = function () { widget = window.turnstile.render(form.querySelector(".nf-captcha"), { sitekey: form.dataset.sitekey, theme: "dark" }); };
      if (window.turnstile) return show();
      var tag = document.createElement("script");
      tag.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
      tag.onload = show;
      tag.onerror = function () { delete form.dataset.check; say(msg, "The spam check couldn't load. Turn off any blocker for this page and try again.", true); };
      document.head.appendChild(tag);
    }
    form.addEventListener("focusin", loadCheck);
    form.addEventListener("submit", function (event) {
      event.preventDefault();
      var data = choices(form);
      if (!data.apps.length) {
        say(msg, "Choose at least one app.", true);
        form.querySelector('[name="apps"]').focus();
        return;
      }
      data.action = "signup";
      data.email = form.elements.email.value;
      data.firstName = form.elements.firstName.value;
      data.website = form.elements.website.value;
      data.source = source();
      if (!form.dataset.preview) {
        data.captcha = widget !== null && window.turnstile ? window.turnstile.getResponse(widget) : "";
        if (!data.captcha) { loadCheck(); say(msg, "Finish the spam check above the button, then try again.", true); return; }
      }
      button.disabled = true;
      say(msg, "Sending.");
      call(form, data).then(function (res) {
        button.disabled = false;
        if (widget !== null && window.turnstile) window.turnstile.reset(widget);
        if (!res.ok) { say(msg, res.message, true); return; }
        form.reset();
        say(msg, CONSENT_DONE);
        form.dispatchEvent(new CustomEvent("notify:done", { bubbles: true }));
      });
    });
  }

  function confirmPage(el) {
    var msg = el.querySelector(".nf-msg");
    var button = el.querySelector("button");
    var next = el.querySelector(".nf-next");
    var token = location.hash.slice(1);
    if (!el.dataset.preview && !token) {
      button.hidden = true;
      say(msg, "Open this page from the link in your confirmation email.", true);
      return;
    }
    // A tap is required, because some email apps open links by themselves.
    button.addEventListener("click", function () {
      button.disabled = true;
      say(msg, "Confirming.");
      call(el, { action: "confirm", token: token }).then(function (res) {
        if (!res.ok) { button.disabled = false; say(msg, res.message, true); return; }
        button.hidden = true;
        var names = (res.apps || []).map(function (a) { return a.name; });
        say(msg, "You're on the list" + (names.length ? " for " + names.join(", ") : "") + ". We'll email you when there's news.");
        if (res.manage) next.querySelector("a").href = "/notify/manage/#" + res.manage;
        next.hidden = false;
      });
    });
  }

  function managePage(el) {
    var msg = el.querySelector(".nf-msg");
    var form = el.querySelector("form");
    var token = location.hash.slice(1);
    if (!el.dataset.preview && !token) {
      say(msg, "Open this page from the link in any email we've sent you.", true);
      return;
    }
    function fill(res) {
      form.querySelector(".nf-email").textContent = res.email;
      var on = {};
      (res.apps || []).forEach(function (a) { on[a.slug] = a; });
      form.querySelectorAll('[name="apps"]').forEach(function (box) { box.checked = !!on[box.value]; });
      var seen = (res.apps || []).map(function (a) { return a.platform; });
      var one = seen.every(function (p) { return p === seen[0]; }) ? seen[0] : "both";
      form.querySelectorAll('[name="platform"]').forEach(function (r) { r.checked = r.value === (one || "both"); });
      form.elements.beta.checked = (res.apps || []).some(function (a) { return a.beta; });
      form.elements.updates.checked = !!res.updates;
    }
    call(el, { action: "get", token: token }).then(function (res) {
      if (!res.ok) { say(msg, res.message, true); return; }
      fill(res);
      form.hidden = false;
      form.appendChild(msg);
      say(msg, "");
    });
    function send(data, done) {
      data.token = token;
      say(msg, "Saving.");
      call(el, data).then(function (res) {
        if (!res.ok) { say(msg, res.message, true); return; }
        done(res);
      });
    }
    form.addEventListener("submit", function (event) {
      event.preventDefault();
      var data = choices(form);
      data.action = "save";
      send(data, function () { say(msg, "Your choices are saved."); });
    });
    form.querySelectorAll("[data-do]").forEach(function (button) {
      var label = button.textContent;
      button.addEventListener("click", function () {
        if (button.dataset.do === "delete" && !button.dataset.sure) {
          button.dataset.sure = "1";
          button.textContent = "Tap again to delete for good";
          setTimeout(function () { delete button.dataset.sure; button.textContent = label; }, 5000);
          return;
        }
        send({ action: button.dataset.do }, function () {
          if (button.dataset.do === "delete") {
            el.insertBefore(msg, form);
            form.hidden = true;
            say(msg, "Your information is deleted.");
            return;
          }
          fill({ email: form.querySelector(".nf-email").textContent, apps: [], updates: false });
          say(msg, "You're unsubscribed from everything.");
        });
      });
    });
  }

  document.querySelectorAll("[data-notify]").forEach(function (el) {
    ({ signup: signup, confirm: confirmPage, manage: managePage })[el.dataset.notify](el);
  });
})();
