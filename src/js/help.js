/*
 * Handbuch: Sprache, Hell/Dunkel, Suche, Inhaltsverzeichnis, Download-Links.
 * Keine Cookies, kein Storage, kein innerHTML (CSP ohne unsafe-inline; Treffer werden per DOM markiert).
 */
(function () {
    "use strict";
    const root = document.documentElement;
    const params = new URLSearchParams(location.search);
    const embedded = params.get("embed") === "1" && window.parent !== window;

    /* ---------- Sprache ---------- */
    const FILES = { de: "Phantomcrew-WebDAW-Handbuch", en: "Phantomcrew-WebDAW-Manual" };
    const langSelect = document.getElementById("langSelect");
    const searchBar = document.getElementById("searchBar");

    function setLang(lang) {
        if (lang !== "en") lang = "de";
        root.lang = lang;
        langSelect.value = lang;
        searchBar.placeholder = lang === "en" ? "Search the manual …" : "Im Handbuch suchen …";
        document.title = lang === "en" ? "Phantomcrew Web DAW – Manual" : "Phantomcrew Web DAW – Handbuch";
        document.querySelectorAll("#dlList a[data-ext]").forEach(a => {
            a.href = "handbook/" + FILES[lang] + "." + a.dataset.ext;
        });
        if (searchBar.value.trim().length >= 2) runSearch();
    }
    const wanted = params.get("lang") || ((navigator.language || "de").toLowerCase().startsWith("de") ? "de" : "en");
    langSelect.addEventListener("change", () => setLang(langSelect.value));

    /* ---------- Hell/Dunkel ---------- */
    const btnTheme = document.getElementById("btnTheme");
    function setTheme(light) {
        root.classList.toggle("light", light);
        btnTheme.querySelector(".lang-de").textContent = light ? "Dunkel" : "Hell";
        btnTheme.querySelector(".lang-en").textContent = light ? "Dark" : "Light";
    }
    btnTheme.addEventListener("click", () => setTheme(!root.classList.contains("light")));
    setTheme(params.get("theme") === "light");

    /* ---------- Eingebettet in der DAW ---------- */
    if (embedded) {
        root.classList.add("embedded");
        document.addEventListener("keydown", e => {
            if (e.key === "Escape" && document.activeElement !== searchBar) {
                window.parent.postMessage({ type: "pc-help-close" }, location.origin === "null" ? "*" : location.origin);
            }
        });
    }

    /* ---------- Download-Menü schließt bei Klick daneben ---------- */
    const dlMenu = document.querySelector(".dl-menu");
    document.addEventListener("click", e => { if (dlMenu.open && !dlMenu.contains(e.target)) dlMenu.open = false; });

    /* ---------- Suche ---------- */
    const content = document.getElementById("content");
    const results = document.getElementById("searchResults");
    const count = document.getElementById("searchCount");
    let marks = [];

    function clearMarks() {
        marks.forEach(m => {
            const parent = m.parentNode;
            if (!parent) return;
            parent.replaceChild(document.createTextNode(m.textContent), m);
            parent.normalize();
        });
        marks = [];
        results.replaceChildren();
        count.textContent = "";
    }

    function visible(node) {
        for (let el = node.parentElement; el && el !== content; el = el.parentElement) {
            if (getComputedStyle(el).display === "none") return false;
        }
        return true;
    }

    function focusMark(m) {
        m.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "center" });
        marks.forEach(x => x.classList.remove("focus"));
        m.classList.add("focus");
    }

    function runSearch() {
        clearMarks();
        const q = searchBar.value.trim().toLowerCase();
        if (q.length < 2) return;

        const walker = document.createTreeWalker(content, NodeFilter.SHOW_TEXT);
        const hits = [];
        for (let n = walker.nextNode(); n; n = walker.nextNode()) {
            if (n.nodeValue.toLowerCase().includes(q) && visible(n)) hits.push(n);
        }
        hits.forEach(node => {
            let idx, cur = node;
            while ((idx = cur.nodeValue.toLowerCase().indexOf(q)) !== -1) {
                const hit = cur.splitText(idx);
                cur = hit.splitText(q.length);
                const mark = document.createElement("mark");
                hit.parentNode.replaceChild(mark, hit);
                mark.appendChild(hit);
                marks.push(mark);
            }
        });

        const en = root.lang === "en";
        count.textContent = marks.length
            ? (en ? `${marks.length} matches` : `${marks.length} Treffer`)
            : (en ? "No matches" : "Keine Treffer");

        const seen = new Set();
        marks.forEach(m => {
            const block = m.closest("li, p, h1, h2, h3, div");
            if (!block || seen.has(block) || seen.size >= 60) return;
            seen.add(block);
            const t = block.textContent.replace(/\s+/g, " ").trim();
            const btn = document.createElement("button");
            btn.type = "button";
            btn.textContent = t.length > 110 ? t.slice(0, 110) + " …" : t;
            btn.addEventListener("click", () => focusMark(m));
            results.appendChild(btn);
        });
        if (marks.length) focusMark(marks[0]);
    }

    let timer = 0;
    searchBar.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(runSearch, 180); });
    searchBar.addEventListener("keydown", e => {
        if (e.key === "Enter" && marks.length) {
            const i = marks.findIndex(m => m.classList.contains("focus"));
            focusMark(marks[(i + (e.shiftKey ? -1 : 1) + marks.length) % marks.length]);
        } else if (e.key === "Escape") {
            searchBar.value = "";
            clearMarks();
        }
    });

    /* ---------- Inhaltsverzeichnis: aktuellen Abschnitt markieren ---------- */
    const links = new Map();
    document.querySelectorAll(".toc a[href^='#']").forEach(a => links.set(a.getAttribute("href").slice(1), a));
    let active = null;
    if ("IntersectionObserver" in window) {
        const io = new IntersectionObserver(entries => {
            entries.forEach(en => {
                if (!en.isIntersecting) return;
                const a = links.get(en.target.id);
                if (!a || a === active) return;
                if (active) active.classList.remove("active");
                active = a;
                a.classList.add("active");
                const group = a.closest("details");
                if (group && !group.open && matchMedia("(min-width: 821px)").matches) group.open = true;
            });
        }, { rootMargin: "-70px 0px -70% 0px" });
        content.querySelectorAll("h1[id], h2[id], h3[id]").forEach(h => io.observe(h));
    }
    const wide = matchMedia("(min-width: 821px)");
    const first = document.querySelector(".toc-group");
    if (first && wide.matches) first.open = true;

    /* Mobil: Inhaltsverzeichnis einklappbar, nach Sprung wieder zu */
    const side = document.querySelector(".side");
    const btnToc = document.getElementById("btnToc");
    btnToc.addEventListener("click", () => {
        const open = side.classList.toggle("toc-open");
        btnToc.setAttribute("aria-expanded", String(open));
    });
    document.querySelectorAll(".toc a").forEach(a => a.addEventListener("click", () => {
        if (wide.matches) return;
        side.classList.remove("toc-open");
        btnToc.setAttribute("aria-expanded", "false");
    }));

    setLang(wanted);
})();
