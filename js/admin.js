(function () {
  var root = document.querySelector("[data-admin]");
  if (!root) return;
  if (!root.dataset.preview && window.top !== window.self) { root.textContent = "Open this page directly."; return; }
  var preview = !!root.dataset.preview, base = root.dataset.url, key = root.dataset.key;
  var apps = JSON.parse(root.dataset.apps);
  var main = root.querySelector(".ad-main"), msg = root.querySelector(".nf-msg"), tabs = root.querySelector(".ad-tabs"), out = root.querySelector("[data-out]");
  var session = null, timer = null, KEEP = "mc-admin";

  // Everything from the database is added as text, never as HTML.
  function el(tag, props, kids) {
    var node = document.createElement(tag);
    Object.keys(props || {}).forEach(function (k) {
      if (k === "on") Object.keys(props.on).forEach(function (e) { node.addEventListener(e, props.on[e]); });
      else if (k in node && k !== "list") node[k] = props[k];
      else node.setAttribute(k, props[k]);
    });
    (Array.isArray(kids) ? kids : kids === undefined ? [] : [kids]).forEach(function (kid) { if (kid !== null && kid !== undefined) node.append(kid); });
    return node;
  }
  function say(text, bad) { msg.textContent = text || ""; msg.classList.toggle("bad", !!bad); }
  function show() { main.replaceChildren.apply(main, arguments); }

  function save(data) {
    session = data ? { access: data.access_token, refresh: data.refresh_token, until: Date.now() + data.expires_in * 1000 } : null;
    try { if (session) sessionStorage.setItem(KEEP, JSON.stringify(session)); else sessionStorage.removeItem(KEEP); } catch (e) { /* memory only */ }
  }
  function auth(path, options) {
    options = options || {};
    var headers = { apikey: key, "content-type": "application/json" };
    if (session) headers.authorization = "Bearer " + session.access;
    return fetch(base + "/auth/v1" + path, { method: options.method || "POST", headers: headers, body: options.body ? JSON.stringify(options.body) : undefined })
      .then(function (r) { return r.text().then(function (t) { return { ok: r.ok, status: r.status, data: t ? JSON.parse(t) : {} }; }); });
  }
  function fresh() {
    if (!session || session.until - Date.now() > 60000) return Promise.resolve(!!session);
    var refresh = session.refresh;
    session = null;
    return auth("/token?grant_type=refresh_token", { body: { refresh_token: refresh } }).then(function (r) { save(r.ok ? r.data : null); return r.ok; });
  }
  function signOut(text) {
    var done = function () { save(null); clearTimeout(timer); tabs.hidden = out.hidden = true; signIn(); say(text || "You're signed out."); };
    if (preview || !session) return done();
    auth("/logout?scope=global").then(done, done);
  }
  function active() { clearTimeout(timer); timer = setTimeout(function () { signOut("You were signed out after 30 minutes without activity."); }, 1800000); }

  function api(action, data) {
    if (preview) return Promise.resolve(sample(action, data || {}));
    return fresh().then(function (ok) {
      if (!ok) { signOut("Please sign in again."); throw new Error("signed out"); }
      return fetch(base + "/rest/v1/rpc/admin_api", { method: "POST", headers: { apikey: key, authorization: "Bearer " + session.access, "content-type": "application/json" }, body: JSON.stringify({ p_action: action, p: data || {} }) });
    }).then(function (r) {
      if (r.status === 401 || r.status === 403) { signOut("That account doesn't have access."); throw new Error("signed out"); }
      if (!r.ok) throw new Error("server");
      return r.json();
    });
  }
  // Runs a change, then reports it.
  function act(action, data, done) {
    say("Working.");
    api(action, data).then(function (r) { if (r.result === "ok") { say(""); done(r); } else say(r.message, true); }, failed);
  }
  function failed(error) { if (error.message !== "signed out") say("That didn't work. Check your connection and try again.", true); }
  // Two taps for anything that can't be undone.
  function sure(label, again, run, kind) {
    var button = el("button", { type: "button", className: "btn " + (kind || "s"), textContent: label, on: { click: function () {
      if (!button.dataset.sure) {
        button.dataset.sure = "1"; button.textContent = again;
        setTimeout(function () { delete button.dataset.sure; button.textContent = label; }, 5000);
        return;
      }
      run();
    } } });
    return button;
  }

  /* Signing in */
  function signIn() {
    var email = el("input", { type: "email", autocomplete: "email", inputMode: "email", required: true });
    show(el("form", { className: "notify-form", on: { submit: function (event) {
      event.preventDefault();
      if (preview) { codeStep(); return; }
      say("Sending.");
      auth("/otp?redirect_to=" + encodeURIComponent(location.origin + "/admin/"), { body: { email: email.value.trim().toLowerCase(), create_user: true } }).then(function (r) {
        if (r.status === 429) say("Too many links were sent. Wait an hour and try again.", true);
        else say("If that address has access, a sign-in link is on its way. Open it on this device.");
      }, failed);
    } } }, [el("label", { className: "nf-field" }, ["Owner email address", email]), el("button", { className: "btn p", type: "submit", textContent: "Email me a sign-in link" })]));
    if (preview) email.value = "owner@example.com";
  }
  function codeStep() {
    if (preview) return askCode({ id: "sample" });
    auth("/user", { method: "GET" }).then(function (r) {
      if (!r.ok) { save(null); signIn(); say("That link has expired. Ask for a new one.", true); return; }
      var factors = (r.data.factors || []).filter(function (f) { return f.factor_type === "totp"; });
      var ready = factors.find(function (f) { return f.status === "verified"; });
      if (ready) { askCode(ready); return; }
      // Clear half-finished set-ups, then start a new one.
      Promise.all(factors.map(function (f) { return auth("/factors/" + f.id, { method: "DELETE" }); })).then(function () {
        return auth("/factors", { body: { friendly_name: "Dashboard " + Date.now(), factor_type: "totp", issuer: "Machine Creations" } });
      }).then(function (n) {
        if (!n.ok) { say("The authenticator set-up couldn't start. Try again in a minute.", true); return; }
        askCode(n.data, n.data.totp);
      }, failed);
    }, failed);
  }
  function askCode(factor, setup) {
    var code = el("input", { inputMode: "numeric", autocomplete: "one-time-code", maxLength: 6, pattern: "[0-9]{6}", required: true });
    show(setup ? el("div", { className: "ad-setup" }, [
      el("h2", { textContent: "Set up your authenticator" }),
      el("p", { textContent: "On this phone, tap the button to add it to your authenticator app. On a computer, scan the picture with your phone." }),
      el("p", {}, el("a", { className: "btn s", href: setup.uri, textContent: "Open my authenticator app" })),
      el("img", { src: "data:image/svg+xml;utf8," + encodeURIComponent(String(setup.qr_code).replace(/^data:image\/svg\+xml;utf-?8,/, "")), alt: "Authenticator picture code", width: 200, height: 200 }),
      el("p", { className: "nf-fine" }, ["Or type this key into the app: ", el("code", { textContent: setup.secret })])
    ]) : "", el("form", { className: "notify-form", on: { submit: function (event) {
      event.preventDefault();
      if (preview) { open(); return; }
      say("Checking.");
      auth("/factors/" + factor.id + "/challenge", { body: {} }).then(function (c) {
        return auth("/factors/" + factor.id + "/verify", { body: { challenge_id: c.data.id, code: code.value.trim() } });
      }).then(function (v) {
        if (!v.ok) { code.value = ""; say("That code didn't work. Try the next one your app shows.", true); return; }
        save(v.data); open();
      }, failed);
    } } }, [el("label", { className: "nf-field" }, ["6-digit code from your authenticator app", code]), el("button", { className: "btn p", type: "submit", textContent: "Open the dashboard" })]));
    if (preview) code.value = "123456";
    say("");
  }
  function open() { tabs.hidden = out.hidden = false; active(); go("home"); }

  /* Screens */
  function stat(number, label) { return el("div", { className: "ad-stat" }, [el("strong", { textContent: String(number) }), el("span", { textContent: label })]); }
  function table(head, rows) {
    return el("div", { className: "ad-scroll" }, el("table", {}, [el("thead", {}, el("tr", {}, head.map(function (h) { return el("th", { textContent: h }); }))),
      el("tbody", {}, rows.map(function (r) { return el("tr", {}, r.map(function (c) { return el("td", {}, c === null || c === undefined ? "" : c instanceof Node ? c : String(c)); })); }))]));
  }
  var PHONE = { ios: "iPhone", android: "Android", both: "Both" };
  function day(v) { return v ? new Date(v.length === 10 ? v + "T12:00" : v).toLocaleDateString() : ""; }
  function picker(options, value) {
    var box = el("select", {}, options.map(function (o) { return el("option", { value: o[0], textContent: o[1] }); }));
    if (value !== undefined) box.value = value;
    return box;
  }
  function field(label, input) { return el("label", { className: "nf-field" }, [label, input]); }

  var screens = {
    home: function (r) {
      return [el("div", { className: "ad-stats" }, [stat(r.people, "people signed up"), stat(r.week, "joined in the last 7 days"), stat(r.news, "want news"), stat(r.voters, "people voted"), stat(r.new_requests, "new app requests"), stat(r.new_suggestions, "new suggestions")]),
        el("h2", { textContent: "Waiting for each app" }), r.demand.length ? table(["App", "People", "iPhone", "Android", "Testers"], r.demand.map(function (d) { return [d.name, d.people, d.iphone, d.android, d.beta_testers]; })) : el("p", { textContent: "No sign-ups yet." }),
        el("h2", { textContent: "Votes" }), r.votes.length ? table(["App", "Votes", "iPhone", "Android"], r.votes.map(function (d) { return [d.name, d.votes, d.iphone, d.android]; })) : el("p", { textContent: "No votes yet." })];
    },
    requests: function (r) { return ideas("requests", r.rows, ["new", "reviewing", "approved", "declined", "grouped"]); },
    suggestions: function (r) { return ideas("suggestions", r.rows, ["new", "reviewing", "planned", "done", "declined"]); },
    people: function (r, filter) {
      filter = filter || {};
      var app = picker([["", "All apps"]].concat(apps.map(function (a) { return [a.slug, a.name]; })), filter.app || "");
      var who = picker([["", "Everyone"], ["beta", "Testers only"], ["news", "News sign-ups only"]], filter.beta ? "beta" : filter.news ? "news" : "");
      function wanted() { return { app: app.value, beta: who.value === "beta", news: who.value === "news" }; }
      function refresh() { go("people", wanted()); }
      app.addEventListener("change", refresh); who.addEventListener("change", refresh);
      var gone = el("input", { type: "email", autocomplete: "off" });
      return [el("div", { className: "nf-row" }, [field("App", app), field("Who", who)]),
        el("p", {}, el("button", { type: "button", className: "btn s", textContent: "Download this list", on: { click: function () {
          var ask = wanted(); ask.download = true;
          act("people", ask, function (all) { download(all.rows); });
        } } })),
        r.rows.length ? table(["Email", "Name", "App", "Phone", "Tester", "News", "Joined"], r.rows.map(function (p) { return [p.email, p.first_name, p.app, PHONE[p.platform], p.beta ? "Yes" : "", p.news ? "Yes" : "", day(p.joined)]; })) : el("p", { textContent: "No one matches." }),
        r.rows.length >= 200 ? el("p", { className: "nf-fine", textContent: "Showing the newest 200. Download the list to see everyone." }) : null,
        el("h2", { textContent: "Delete someone's information" }), el("p", { className: "nf-fine", textContent: "For when a person asks you to. This removes their sign-ups, votes, requests and suggestions for good." }),
        field("Their email address", gone), el("p", {}, sure("Delete", "Tap again to delete for good", function () { act("person-delete", { email: gone.value }, function () { go("people", wanted(), "Deleted."); }); }))];
    },
    emails: function (r) { return [composer(), el("h2", { textContent: "Your emails" })].concat(r.rows.length ? r.rows.map(emailCard) : [el("p", { textContent: "Nothing drafted yet." })]); }
  };

  function ideas(kind, rows, statuses) {
    if (!rows.length) return [el("p", { textContent: "Nothing here yet." })];
    return rows.map(function (x) {
      var status = picker(statuses.map(function (s) { return [s, s[0].toUpperCase() + s.slice(1)]; }), x.status);
      status.addEventListener("change", function () { act(kind + "-status", { id: x.id, status: status.value }, function () { say("Saved."); }); });
      var parts = kind === "requests" ? [["", x.description], ["Features", x.features], ["Tracking", x.tracking], ["AI coaching", x.coaching]] : [["", x.suggestion]];
      return el("article", { className: "ad-card" }, [el("h3", { textContent: kind === "requests" ? x.name || x.field : x.app }),
        el("p", { className: "nf-fine", textContent: (kind === "requests" && x.name ? x.field + " · " : "") + day(x.created_at) })]
        .concat(parts.filter(function (p) { return p[1]; }).map(function (p) { return el("p", { className: "ad-text", textContent: (p[0] ? p[0] + ": " : "") + p[1] }); }))
        .concat([x.email ? el("p", {}, ["Wants a reply: ", el("a", { href: "mailto:" + encodeURIComponent(x.email).replace("%40", "@"), textContent: x.email })]) : null,
          el("div", { className: "ad-row" }, [field("Status", status), sure("Delete", "Tap again to delete", function () { act(kind + "-delete", { id: x.id }, function () { go(kind, null, "Deleted."); }); })])]));
    });
  }

  function composer() {
    var kind = picker([["release", "App is available"], ["beta", "Tester invitation"], ["reminder", "Launch reminder"], ["news", "General news"]]);
    var app = picker(apps.map(function (a) { return [a.slug, a.name]; })), phone = picker([["ios", "iPhone"], ["android", "Android"]]);
    var link = el("input", { type: "url", required: true }), title = el("input", { type: "text", maxLength: 90 }), body = el("textarea", { rows: 6, maxLength: 3000 }), button = el("input", { type: "text", maxLength: 40, value: "Read more" });
    var forApp = el("div", { className: "nf-row" }, [field("App", app), field("Phone", phone)]);
    var forNews = el("div", { className: "ad-news" }, [field("Title", title), field("Message. Leave a blank line between paragraphs", body), field("Button words", button)]);
    var help = el("p", { className: "nf-fine" });
    function adapt() {
      var news = kind.value === "news";
      forApp.hidden = news; forNews.hidden = !news; title.required = body.required = button.required = news;
      help.textContent = { release: "Link: the app's App Store or Google Play page.", beta: "Link: the TestFlight or Google Play testing page. Goes only to people who offered to test.", reminder: "Link: the store page. Goes only to people who got the release email at least 6 days ago.", news: "Link: a page on machinecreationssoftware.com. Goes only to people who asked for news." }[kind.value];
    }
    kind.addEventListener("change", adapt);
    var form = el("form", { className: "notify-form", on: { submit: function (event) {
      event.preventDefault();
      act("draft", { kind: kind.value, app: app.value, platform: phone.value, link: link.value, title: title.value, body: body.value, button: button.value }, function (r) {
        go("emails", null, "Draft saved. It would reach " + r.people + (r.people === 1 ? " person." : " people.") + " Send yourself a test next.");
      });
    } } }, [field("Type", kind), forApp, forNews, field("Link", link), help, el("button", { className: "btn p", type: "submit", textContent: "Save draft" })]);
    adapt();
    return el("details", { className: "ad-card" }, [el("summary", { textContent: "Write a new email" }), form]);
  }
  function emailCard(x) {
    var names = { release: "is available", beta: "tester invitation", reminder: "launch reminder" };
    var people = x.reach + (x.reach === 1 ? " person" : " people"), status;
    if (x.status === "draft") status = (x.tested_at ? "Tested. Ready to send to " : "Draft. Would reach ") + people + ".";
    else if (x.status === "testing") status = "Your test copy is on its way. It can take 5 minutes.";
    else if (x.status === "approved") status = "Sending: " + x.sent + " of " + x.people + " sent.";
    else if (x.status === "done") status = "Finished: " + x.sent + " sent" + (x.failed ? ", " + x.failed + " failed" : "") + (x.skipped ? ", " + x.skipped + " skipped" : "") + ".";
    else status = "Stopped. " + x.sent + " sent.";
    var buttons = [];
    if (x.status === "draft") {
      buttons.push(el("button", { type: "button", className: "btn s", textContent: x.tested_at ? "Send me another test" : "Send me a test", on: { click: function () { act("test", { id: x.id }, function () { go("emails", null, "Test requested. It should arrive within about 5 minutes."); }); } } }));
      if (x.tested_at && x.reach) buttons.push(sure("Send to " + people, "Tap again to send to " + people, function () { act("approve", { id: x.id, people: x.reach }, function () { go("emails", null, "Approved. Sending starts within 5 minutes."); }); }, "p"));
    }
    if (/draft|testing|approved/.test(x.status)) buttons.push(sure(x.status === "approved" ? "Stop sending" : "Discard", "Tap again to confirm", function () { act("stop", { id: x.id }, function () { go("emails", null, "Stopped."); }); }));
    return el("article", { className: "ad-card" }, [el("h3", { textContent: x.kind === "news" ? x.title : x.app + " " + names[x.kind] + " (" + PHONE[x.platform] + ")" }),
      x.kind === "news" ? el("p", { className: "ad-text", textContent: x.body }) : null, el("p", { className: "nf-fine ad-text", textContent: x.link }), el("p", { textContent: status }), el("div", { className: "ad-row" }, buttons)]);
  }

  function download(rows) {
    // A leading = + - or @ would run as a formula in a spreadsheet, so it gets a quote mark.
    function cell(v) { v = v === null || v === undefined ? "" : v === true ? "Yes" : v === false ? "No" : String(v); if (/^[=+\-@\t\r]/.test(v)) v = "'" + v; return '"' + v.replace(/"/g, '""') + '"'; }
    var text = [["Email", "First name", "App", "Phone", "Tester", "News", "Joined"]].concat(rows.map(function (p) { return [p.email, p.first_name, p.app, PHONE[p.platform], p.beta, p.news, p.joined]; })).map(function (r) { return r.map(cell).join(","); }).join("\r\n");
    if (preview) { say("In the real dashboard this downloads a spreadsheet file with " + rows.length + " rows."); return; }
    var link = el("a", { href: URL.createObjectURL(new Blob(["\ufeff" + text], { type: "text/csv" })), download: "machine-creations-sign-ups.csv" });
    link.click();
    setTimeout(function () { URL.revokeObjectURL(link.href); }, 10000);
  }
  function go(name, filter, text) {
    tabs.querySelectorAll("button").forEach(function (b) { b.setAttribute("aria-pressed", String(b.dataset.tab === name)); });
    say(text || "Loading.");
    api(name, filter || {}).then(function (r) { if (r.result !== "ok") { say(r.message, true); return; } say(text || ""); show.apply(null, screens[name](r, filter).filter(Boolean)); }, failed);
  }
  tabs.addEventListener("click", function (event) { if (event.target.dataset.tab) go(event.target.dataset.tab); });
  out.addEventListener("click", function () { signOut(); });
  ["click", "keydown"].forEach(function (name) { root.addEventListener(name, function () { if (!tabs.hidden) active(); }); });

  // Made-up data for the private preview.
  function sample(action, data) {
    var rows = { requests: [{ id: 1, name: "Sample: Kayak ROI", field: "Kayak fishing", description: "Track trips, gear and winnings.", features: "Trip log", tracking: "", coaching: "", email: "sample@example.com", status: "new", created_at: "2027-01-01T12:00:00Z" }],
      suggestions: [{ id: 1, app: "Bowl ROI", suggestion: "Sample: add a practice timer.", email: null, status: "new", created_at: "2027-01-01T12:00:00Z" }],
      people: [{ email: "sample1@example.com", first_name: "Sam", app: "Darts ROI", platform: "ios", beta: true, news: true, joined: "2027-01-01" }, { email: "sample2@example.com", first_name: null, app: "Golf ROI", platform: "both", beta: false, news: false, joined: "2027-01-01" }],
      emails: [{ id: 2, kind: "release", app: "Darts ROI", platform: "ios", status: "draft", link: "https://apps.apple.com/", tested_at: "2027-01-01", reach: 12, sent: 0, people: 0 }, { id: 1, kind: "news", app: "Sample news", title: "Sample news", body: "Sample message.", platform: null, status: "done", link: "https://machinecreationssoftware.com/news/", reach: 40, sent: 39, people: 40, failed: 0, skipped: 1 }] }[action];
    if (action === "home") return { result: "ok", people: 128, week: 23, news: 61, voters: 47, new_requests: 1, new_suggestions: 1, demand: [{ name: "Darts ROI", people: 42, iphone: 30, android: 17, beta_testers: 12 }, { name: "Golf ROI", people: 31, iphone: 22, android: 12, beta_testers: 6 }], votes: [{ name: "Airbnb ROI", votes: 19, iphone: 12, android: 8 }, { name: "CNC ROI", votes: 11, iphone: 4, android: 7 }] };
    return rows ? { result: "ok", rows: rows } : { result: "ok", people: 12 };
  }

  if (preview) { signIn(); return; }
  // The sign-in link returns here with its keys after the #. Take them out of the address bar first.
  var hash = new URLSearchParams(location.hash.slice(1));
  if (location.hash) history.replaceState(null, "", location.pathname);
  if (hash.get("access_token")) {
    save({ access_token: hash.get("access_token"), refresh_token: hash.get("refresh_token"), expires_in: Number(hash.get("expires_in")) || 3600 });
    codeStep();
  } else if (hash.get("error")) { signIn(); say("That link has expired or was already used. Ask for a new one.", true); }
  else {
    try { session = JSON.parse(sessionStorage.getItem(KEEP)); } catch (e) { session = null; }
    if (!session) { signIn(); return; }
    var level = "";
    try { level = JSON.parse(atob(session.access.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))).aal; } catch (e) { /* handled below */ }
    if (level === "aal2") open(); else codeStep();
  }
})();
