(() => {
  "use strict";

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));
  const readStore = (key, fallback) => {
    try { const value = localStorage.getItem(key); return value === null ? fallback : value; }
    catch (_) { return fallback; }
  };
  const writeStore = (key, value) => {
    try { localStorage.setItem(key, value); } catch (_) {}
  };
  const preferences = {
    theme: readStore("fp-theme", "system"),
    font: readStore("fp-font", "normal"),
    width: readStore("fp-width", "comfortable"),
    line: readStore("fp-line", "relaxed"),
    motion: readStore("fp-motion", "on")
  };

  function applyPreferences() {
    const root = document.documentElement;
    const dark = preferences.theme === "dark" ||
      (preferences.theme === "system" && window.matchMedia &&
       window.matchMedia("(prefers-color-scheme: dark)").matches);
    root.classList.toggle("dark", dark);
    root.dataset.fpFont = preferences.font;
    root.dataset.fpWidth = preferences.width;
    root.dataset.fpLine = preferences.line;
    root.dataset.fpMotion = preferences.motion;
    $$("[data-setting-theme]").forEach(button =>
      button.setAttribute("aria-pressed", String(button.dataset.settingTheme === preferences.theme)));
    $$("[data-setting-font]").forEach(button =>
      button.setAttribute("aria-pressed", String(button.dataset.settingFont === preferences.font)));
    $$("[data-setting-width]").forEach(button =>
      button.setAttribute("aria-pressed", String(button.dataset.settingWidth === preferences.width)));
    $$("[data-setting-line]").forEach(button =>
      button.setAttribute("aria-pressed", String(button.dataset.settingLine === preferences.line)));
    const motion = $("#fpMotionToggle");
    if (motion) motion.checked = preferences.motion === "off";
    const themeIcon = $("#fpThemeIcon");
    if (themeIcon) themeIcon.textContent = dark ? "☀" : "☾";
  }
  applyPreferences();

  const settings = $("#fpSettings");
  const searchOverlay = $("#fpSearchOverlay");
  function openPanel(panel) {
    if (!panel) return;
    panel.hidden = false;
    document.body.classList.add("fp-modal-open");
    const field = $("[data-fp-search]", panel);
    if (field) requestAnimationFrame(() => field.focus());
    const close = $("[data-close-panel]", panel);
    if (close) close.focus({ preventScroll: true });
  }
  function closePanel(panel) {
    if (!panel) return;
    panel.hidden = true;
    if (!$("#fpSettings:not([hidden]), #fpSearchOverlay:not([hidden])")) {
      document.body.classList.remove("fp-modal-open");
    }
  }
  $$("[data-open-settings]").forEach(button =>
    button.addEventListener("click", () => openPanel(settings)));
  $$("[data-open-search]").forEach(button => {
    button.addEventListener("click", () => {
      if (document.body.classList.contains("fp-home")) {
        const homeField = $("#fpHomeSearchInput");
        if (homeField) { homeField.focus(); homeField.scrollIntoView({ behavior: "smooth", block: "center" }); return; }
      }
      openPanel(searchOverlay);
    });
  });
  $$("[data-close-panel]").forEach(button =>
    button.addEventListener("click", () => closePanel(button.closest(".fp-overlay"))));
  $$(".fp-overlay").forEach(panel => panel.addEventListener("click", event => {
    if (event.target === panel) closePanel(panel);
  }));
  document.addEventListener("keydown", event => {
    if (event.key === "Escape") {
      closePanel(settings);
      closePanel(searchOverlay);
    }
    if (event.key === "/" && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) {
      event.preventDefault();
      if (document.body.classList.contains("fp-home")) {
        const input = $("#fpHomeSearchInput");
        if (input) input.focus();
      } else openPanel(searchOverlay);
    }
  });

  $$("[data-setting-theme]").forEach(button => button.addEventListener("click", () => {
    preferences.theme = button.dataset.settingTheme; writeStore("fp-theme", preferences.theme); applyPreferences();
  }));
  $$("[data-setting-font]").forEach(button => button.addEventListener("click", () => {
    preferences.font = button.dataset.settingFont; writeStore("fp-font", preferences.font); applyPreferences();
  }));
  $$("[data-setting-width]").forEach(button => button.addEventListener("click", () => {
    preferences.width = button.dataset.settingWidth; writeStore("fp-width", preferences.width); applyPreferences();
  }));
  $$("[data-setting-line]").forEach(button => button.addEventListener("click", () => {
    preferences.line = button.dataset.settingLine; writeStore("fp-line", preferences.line); applyPreferences();
  }));
  const motionToggle = $("#fpMotionToggle");
  if (motionToggle) motionToggle.addEventListener("change", () => {
    preferences.motion = motionToggle.checked ? "off" : "on";
    writeStore("fp-motion", preferences.motion); applyPreferences();
  });
  const themeButton = $("#fpThemeButton");
  if (themeButton) themeButton.addEventListener("click", () => {
    preferences.theme = document.documentElement.classList.contains("dark") ? "light" : "dark";
    writeStore("fp-theme", preferences.theme); applyPreferences();
  });

  const normalise = value => String(value || "").toLocaleLowerCase("en").normalize("NFKC")
    .replace(/[’']/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  const firstChars = (value, count) => Array.from(value).slice(0, count).join("");
  let searchIndexPromise = null;
  let searchEntries = [];
  let prefixIndex = new Map();
  let bodyIndex = new Map();
  let searchReady = false;
  const MAX_PREFIX = 10;

  function prepareSearchIndex(docs) {
    searchEntries = (Array.isArray(docs) ? docs : []).map(doc => {
      const title = normalise(doc.title);
      const aliases = normalise((doc.aliases || []).join(" "));
      const slug = normalise(String(doc.slug || "").replace(/-/g, " "));
      const description = normalise(doc.description);
      const text = normalise(doc.text);
      const headTokens = new Set((title + " " + aliases + " " + slug).split(" ").filter(Boolean));
      return { doc, title, aliases, slug, description, text, headTokens };
    });
    prefixIndex = new Map();
    bodyIndex = new Map();
    searchEntries.forEach((entry, index) => {
      entry.headTokens.forEach(token => {
        const length = Math.min(Array.from(token).length, MAX_PREFIX);
        for (let i = 1; i <= length; i++) {
          const key = firstChars(token, i);
          if (!prefixIndex.has(key)) prefixIndex.set(key, []);
          prefixIndex.get(key).push(index);
        }
      });
      const seen = new Set();
      entry.text.split(/\s+/).forEach(token => {
        const chars = Array.from(token);
        if (chars.length < 3) return;
        const key = chars.slice(0, 3).join("");
        if (seen.has(key)) return;
        seen.add(key);
        if (!bodyIndex.has(key)) bodyIndex.set(key, []);
        bodyIndex.get(key).push(index);
      });
    });
    searchReady = true;
  }

  function loadSearchIndex() {
    if (searchIndexPromise) return searchIndexPromise;
    searchIndexPromise = fetch("/search-index.json", { cache: "force-cache" })
      .then(response => { if (!response.ok) throw new Error("Search index unavailable"); return response.json(); })
      .then(data => { prepareSearchIndex(data); return searchEntries; })
      .catch(error => { searchIndexPromise = null; throw error; });
    return searchIndexPromise;
  }

  function rankSearch(query) {
    const q = normalise(query);
    if (!q || !searchReady) return [];
    const tokens = q.split(" ").filter(Boolean);
    const candidates = new Set();
    let found = false;
    tokens.forEach(token => {
      const head = prefixIndex.get(firstChars(token, MAX_PREFIX));
      const body = Array.from(token).length >= 3 ? bodyIndex.get(firstChars(token, 3)) : null;
      [head, body].forEach(bucket => {
        if (!bucket) return;
        found = true;
        bucket.forEach(index => candidates.add(index));
      });
    });
    const pool = found && candidates.size ? candidates : searchEntries.map((_, i) => i);
    const results = [];
    pool.forEach(index => {
      const entry = searchEntries[index];
      let score = 0;
      if (entry.title === q) score += 220;
      if (entry.title.startsWith(q)) score += 110;
      if (entry.title.includes(q)) score += 85;
      if (entry.aliases.includes(q)) score += 70;
      if (entry.slug.includes(q)) score += 50;
      if (entry.description.includes(q)) score += 28;
      if (entry.text.includes(q)) score += 14;
      let matched = 0;
      tokens.forEach(token => {
        if (entry.headTokens.has(token)) matched += 3;
        else if (entry.title.includes(token) || entry.aliases.includes(token) ||
                 entry.slug.includes(token) || entry.description.includes(token) || entry.text.includes(token)) matched += 1;
      });
      score += matched * 5;
      if (matched === tokens.length * 3) score += 35;
      if (score > 0) results.push({ doc: entry.doc, score, entry });
    });
    results.sort((a, b) => b.score - a.score ||
      String(a.doc.title).localeCompare(String(b.doc.title), "mr"));
    return results;
  }

  function makeElement(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  function getSentences(text) {
    return String(text || "").replace(/\s+/g, " ").split(/(?<=[।.!?])\s+/u)
      .map(value => value.trim()).filter(value => Array.from(value).length > 55 && Array.from(value).length < 280);
  }
  function renderOverview(container, results, query) {
    const top = results[0];
    if (!top) return;
    const card = makeElement("section", "fp-ai-overview");
    const head = makeElement("div", "fp-ai-overview-head");
    const mark = makeElement("span", "fp-ai-mark", "✦");
    const titleWrap = makeElement("div", "fp-ai-title");
    titleWrap.append(makeElement("strong", "", "AI Overview"));
    titleWrap.append(makeElement("span", "", "संदर्भाधारित झटपट आढावा"));
    head.append(mark, titleWrap, makeElement("span", "fp-ai-beta", "BETA"));
    card.append(head);
    const summaryParts = results.slice(0, 3)
      .map(result => result.doc.description)
      .filter(Boolean)
      .filter((value, index, values) => values.indexOf(value) === index)
      .slice(0, 2);
    const overviewSummary = summaryParts.length
      ? summaryParts.join(" ")
      : (top.doc.description || "या विषयावरील संबंधित लेखांमधील माहिती खाली दिली आहे.");
    card.append(makeElement("p", "fp-ai-summary", overviewSummary));
    const factCandidates = [];
    results.slice(0, 5).forEach(result => {
      const sentences = getSentences(result.doc.text || "");
      sentences.forEach(sentence => {
        const lower = normalise(sentence);
        const score = normalise(query).split(" ").filter(Boolean)
          .reduce((sum, token) => sum + (lower.includes(token) ? 1 : 0), 0);
        if (score > 0) factCandidates.push({ sentence, score, doc: result.doc });
      });
    });
    factCandidates.sort((a, b) => b.score - a.score);
    const unique = [];
    const seen = new Set();
    factCandidates.forEach(item => {
      const key = normalise(item.sentence).slice(0, 90);
      if (!seen.has(key) && unique.length < 3) { seen.add(key); unique.push(item); }
    });
    if (unique.length) {
      const facts = makeElement("div", "fp-ai-facts");
      facts.append(makeElement("h4", "", "महत्त्वाचे मुद्दे"));
      unique.forEach(item => {
        const fact = makeElement("div", "fp-ai-fact");
        fact.append(makeElement("span", "fp-ai-dot", "•"));
        const body = makeElement("div", "");
        body.append(makeElement("p", "", item.sentence));
        const source = makeElement("a", "fp-ai-source", "स्रोत: " + item.doc.title + " ↗");
        source.href = item.doc.url;
        body.append(source);
        fact.append(body);
        facts.append(fact);
      });
      card.append(facts);
    }
    const note = makeElement("p", "fp-ai-note",
      "हा आढावा " + Math.min(results.length, 5) + " संबंधित Factpedia लेखांतील परिचय व माहितीवर आधारित आहे. अचूक संदर्भासाठी स्रोत लेख उघडा.");
    card.append(note);
    container.append(card);
  }

  function renderResults(input, query, page = 1) {
    const selector = input.dataset.fpResults;
    const container = selector ? $(selector) : null;
    if (!container) return;
    container.replaceChildren();
    const cleanQuery = query.trim();
    container.classList.toggle("is-active", Boolean(cleanQuery));
    if (!cleanQuery) return;
    if (!searchReady) {
      container.append(makeElement("p", "fp-search-loading", "ज्ञानसंग्रह शोधत आहे…"));
      loadSearchIndex().then(() => renderResults(input, input.value)).catch(() => {
        container.replaceChildren(makeElement("p", "fp-search-empty", "शोध सध्या उपलब्ध नाही. कृपया पुन्हा प्रयत्न करा."));
      });
      return;
    }
    const results = rankSearch(cleanQuery);
    if (!results.length) {
      container.append(makeElement("p", "fp-search-empty", "या शब्दासाठी लेख सापडला नाही. दुसरा शब्द वापरून पाहा."));
      return;
    }
    const pageSize = 10;
    const pages = Math.ceil(results.length / pageSize);
    page = Math.max(1, Math.min(page, pages));
    const visible = results.slice((page - 1) * pageSize, page * pageSize);
    const meta = makeElement("div", "fp-search-meta",
      "“" + cleanQuery + "” साठी " + results.length + " संबंधित लेख");
    container.append(meta);

    const list = makeElement("div", "fp-search-list");
    visible.forEach((result, index) => {
      const link = makeElement("a", "fp-search-result");
      link.href = result.doc.url;
      const number = makeElement("span", "fp-result-number", String((page - 1) * pageSize + index + 1).padStart(2, "0"));
      const copy = makeElement("span", "fp-result-copy");
      copy.append(makeElement("strong", "", result.doc.title));
      copy.append(makeElement("span", "", result.doc.description || "Factpedia वरील माहितीपूर्ण लेख वाचा."));
      const arrow = makeElement("span", "fp-result-arrow", "↗");
      link.append(number, copy, arrow);
      list.append(link);
    });
    container.append(list);
    if (pages > 1) {
      const pager = makeElement("nav", "fp-pagination");
      pager.setAttribute("aria-label", "शोध परिणामांची पाने");
      const add = (label, target, disabled) => {
        const button = makeElement("button", "", label);
        button.type = "button"; button.disabled = disabled;
        button.addEventListener("click", () => {
          renderResults(input, input.value, target);
          container.scrollIntoView({block: "start", behavior: "auto"});
        });
        pager.append(button);
      };
      add("← मागील", page - 1, page === 1);
      pager.append(makeElement("span", "", page + " / " + pages));
      add("पुढील →", page + 1, page === pages);
      container.append(pager);
    }
  }

  const searchInputs = $$("[data-fp-search]");
  let searchFrame = 0;
  searchInputs.forEach(input => {
    input.addEventListener("focus", () => loadSearchIndex().catch(() => {}), { once: true });
    input.addEventListener("input", () => {
      if (searchFrame) cancelAnimationFrame(searchFrame);
      searchFrame = requestAnimationFrame(() => renderResults(input, input.value));
    });
    input.addEventListener("keydown", event => {
      if (event.key === "Enter" && input.value.trim()) {
        renderResults(input, input.value);
        const selector = input.dataset.fpResults;
        const first = selector && $(selector + " .fp-search-result");
        if (first && event.altKey) window.location.href = first.href;
      }
      if (event.key === "Escape") { input.value = ""; renderResults(input, ""); }
    });
  });
  const heroSearchFocus = $("#fpHeroSearchFocus");
  if (heroSearchFocus) heroSearchFocus.addEventListener("click", () => $("#fpHomeSearchInput")?.focus());
  const homeSubmit = $("#fpHomeSearchSubmit");
  if (homeSubmit) homeSubmit.addEventListener("click", () => {
    const field = $("#fpHomeSearchInput");
    if (field) {
      renderResults(field, field.value);
      if (field.value.trim()) $("#fpHomeSearchResults")?.scrollIntoView({ behavior: "smooth", block: "start" });
      else field.focus();
    }
  });
  $("[data-fp-query]").forEach(button => button.addEventListener("click", () => {
    const value = button.dataset.fpQuery || "";
    const field = $("#fpHomeSearchInput") || (searchOverlay && $("[data-fp-search]", searchOverlay));
    if (field) { field.value = value; field.dispatchEvent(new Event("input", { bubbles: true })); field.focus(); }
  }));
  const initialQuery = new URLSearchParams(window.location.search).get("q");
  if (initialQuery) {
    const homeField = $("#fpHomeSearchInput");
    if (homeField) { homeField.value = initialQuery; renderResults(homeField, initialQuery); }
    else if (searchOverlay) {
      const field = $("[data-fp-search]", searchOverlay);
      if (field) { field.value = initialQuery; openPanel(searchOverlay); renderResults(field, initialQuery); }
    }
  }

  const article = $("#mainContent");
  const tocNav = $("#fpTocNav");
  if (article) {
    const headings = $$("h2, h3", article);
    if (tocNav && headings.length) {
      headings.forEach((heading, index) => {
        if (!heading.id) heading.id = "fp-section-" + (index + 1);
        const link = makeElement("a", heading.tagName === "H3" ? "fp-toc-sub" : "fp-toc-link", heading.textContent.trim());
        link.href = "#" + heading.id;
        tocNav.append(link);
      });
    } else if (tocNav) {
      const outline = tocNav.closest(".fp-toc");
      if (outline) outline.hidden = true;
    }
    const text = article.innerText || "";
    const wordCount = (text.match(/[\p{L}\p{N}]+/gu) || []).length;
    const minutes = Math.max(1, Math.ceil(wordCount / 180));
    const readingMeta = $("#fpReadingMeta");
    if (readingMeta) readingMeta.textContent = minutes + " मिनिटे वाचन · " + wordCount.toLocaleString("mr-IN") + " शब्द";
    const title = $("h1", article);
    const shareTitle = title ? title.textContent.trim() : document.title;
    const copyButton = $("#fpCopyLink");
    if (copyButton) copyButton.addEventListener("click", async () => {
      const url = window.location.href;
      try { await navigator.clipboard.writeText(url); copyButton.textContent = "लिंक कॉपी झाली"; }
      catch (_) { copyButton.textContent = url; }
      window.setTimeout(() => { copyButton.textContent = "लिंक कॉपी"; }, 1800);
    });
    const shareButton = $("#fpShareArticle");
    if (shareButton) shareButton.addEventListener("click", async () => {
      const data = { title: shareTitle, text: document.querySelector('meta[name="description"]')?.content || shareTitle, url: window.location.href };
      if (navigator.share) {
        try { await navigator.share(data); } catch (_) {}
      } else if (navigator.clipboard) {
        try { await navigator.clipboard.writeText(data.url); shareButton.textContent = "लिंक कॉपी झाली"; } catch (_) {}
      }
    });
    const focusButton = $("#fpFocusMode");
    if (focusButton) focusButton.addEventListener("click", () => {
      document.body.classList.toggle("fp-focus-reading");
      focusButton.setAttribute("aria-pressed", String(document.body.classList.contains("fp-focus-reading")));
    });
    const speakButton = $("#fpReadAloud");
    if (speakButton && "speechSynthesis" in window) {
      speakButton.addEventListener("click", () => {
        if (window.speechSynthesis.speaking) {
          window.speechSynthesis.cancel();
          speakButton.textContent = "लेख ऐका";
          return;
        }
        const spokenText = article.innerText.trim().slice(0, 14000);
        const utterance = new SpeechSynthesisUtterance(spokenText);
        utterance.lang = "mr-IN";
        utterance.rate = 0.95;
        utterance.onend = () => { speakButton.textContent = "लेख ऐका"; };
        speakButton.textContent = "थांबवा";
        window.speechSynthesis.cancel();
        window.speechSynthesis.speak(utterance);
      });
    } else if (speakButton) speakButton.hidden = true;
  }

  const progressBar = $("#fpReadingProgress");
  if (progressBar) {
    let scheduled = false;
    const updateProgress = () => {
      const max = document.documentElement.scrollHeight - window.innerHeight;
      progressBar.style.width = (max > 0 ? Math.max(0, Math.min(100, window.scrollY / max * 100)) : 0) + "%";
      scheduled = false;
    };
    const scheduleProgress = () => { if (!scheduled) { scheduled = true; requestAnimationFrame(updateProgress); } };
    window.addEventListener("scroll", scheduleProgress, { passive: true });
    window.addEventListener("resize", scheduleProgress, { passive: true });
    updateProgress();
  }

  let deferredInstallPrompt = null;
  const installButton = $("#fpInstall");
  if (installButton) {
    window.addEventListener("beforeinstallprompt", event => {
      event.preventDefault(); deferredInstallPrompt = event; installButton.hidden = false;
    });
    installButton.addEventListener("click", async () => {
      if (!deferredInstallPrompt) {
        alert("Factpedia install करण्यासाठी ब्राउझर मेनूमधील 'Install app' किंवा 'Add to Home screen' पर्याय वापरा.");
        return;
      }
      deferredInstallPrompt.prompt();
      await deferredInstallPrompt.userChoice;
      deferredInstallPrompt = null;
      installButton.hidden = true;
    });
    window.addEventListener("appinstalled", () => { installButton.hidden = true; deferredInstallPrompt = null; });
  }

  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("/service-worker.js").catch(() => {});
    });
  }
})();