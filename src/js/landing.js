/**
 * Download-Seite: Links auf das neueste GitHub-Release setzen, Betriebssystem erkennen,
 * Hero-Waveform zeichnen. Keine Netzwerkanfragen, keine Cookies, kein Storage.
 * (Bewusst als klassisches Script ohne Module.)
 */
(function () {
    "use strict";
    var BASE = "https://github.com/Phantomcrew-de/web-daw/releases/latest/download/";

    // Links auf Release-Dateien
    document.querySelectorAll("[data-file]").forEach(function (a) {
        a.href = BASE + encodeURIComponent(a.getAttribute("data-file"));
        a.rel = "noopener noreferrer";
    });

    // Betriebssystem grob erkennen (nur lokal, nichts wird übertragen)
    var ua = navigator.userAgent || "";
    var plat = (navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || "";
    var os = null;
    if (/android/i.test(ua)) os = "android";
    else if (/iphone|ipad|ipod/i.test(ua) || (/mac/i.test(plat) && navigator.maxTouchPoints > 1)) os = "ios";
    else if (/win/i.test(plat) || /windows/i.test(ua)) os = "windows";
    else if (/mac/i.test(plat)) os = "mac";
    else if (/linux|x11/i.test(plat + ua)) os = "linux";

    var names = { windows: "Windows", mac: "macOS", linux: "Linux", android: "Android" };
    var primary = document.getElementById("primaryDownload");
    var hint = document.getElementById("primaryHint");

    if (os && names[os]) {
        var lane = document.querySelector('.lane[data-os="' + os + '"]');
        if (lane) {
            lane.classList.add("is-recommended");
            var first = lane.querySelector(".clip");
            primary.href = first.href;
            primary.textContent = "Für " + names[os] + " herunterladen";
            if (os === "mac") {
                // Chip-Erkennung nur, wo der Browser sie anbietet (Chromium); sonst Apple Silicon
                primary.textContent = "Für Mac mit Apple Silicon herunterladen";
                if (navigator.userAgentData && navigator.userAgentData.getHighEntropyValues) {
                    navigator.userAgentData.getHighEntropyValues(["architecture"]).then(function (v) {
                        if (v && v.architecture === "x86") {
                            primary.href = document.getElementById("macIntel").href;
                            primary.textContent = "Für Mac mit Intel herunterladen";
                        }
                    }).catch(function () {});
                }
            }
            hint.textContent = os === "mac" ? "Mac mit Intel-Prozessor? Die passende Datei findest du weiter unten." : "Andere Systeme findest du weiter unten.";
            hint.hidden = false;
        }
    } else if (os === "ios") {
        primary.href = "index.html";
        primary.textContent = "Im Browser starten";
        hint.textContent = "Für iPhone und iPad gibt es noch keine App – die Browser-Version läuft in Safari.";
        hint.hidden = false;
        var web = document.querySelector('.lane[data-os="web"]');
        if (web) web.classList.add("is-recommended");
    }

    // Hero-Waveform: deterministisch erzeugt (Sägezahn-Pegel mit Pausen, wie eine lange Aufnahme)
    var path = document.getElementById("wavePath");
    if (path) {
        var d = "", n = 600, mid = 60;
        var seed = 7;
        function rnd() { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }
        for (var i = 0; i < n; i++) {
            var x = (i / (n - 1)) * 1200;
            var phase = (i % 75) / 75;
            var gap = phase < 0.06;
            var amp = gap ? 1 : (12 + 40 * phase) * (0.6 + 0.4 * rnd());
            d += "M" + x.toFixed(1) + " " + (mid - amp).toFixed(1) + "V" + (mid + amp).toFixed(1);
        }
        path.setAttribute("d", d);
    }
})();
