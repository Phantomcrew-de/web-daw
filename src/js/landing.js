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

    // Hero-Waveform: wirkt wie eine lange Live-Aufnahme (Intro, Steigerungen, ruhige Pause,
    // Spitzen, Ausklang). Deterministisch erzeugt, als Peak-Fläche + RMS-Fläche wie in einer DAW.
    var peakPath = document.getElementById("wavePeak");
    var rmsPath = document.getElementById("waveRms");
    if (peakPath && rmsPath) {
        var seed = 20251129;
        var rnd = function () {
            seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
            var t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
            t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
        // Glattes Rauschen: Stützpunkte mit Cosinus-Interpolation
        var smooth = function (points) {
            var v = [];
            for (var i = 0; i <= points; i++) v.push(rnd());
            return function (x) {
                var f = x * points, i0 = Math.floor(f), t = f - i0;
                var w = (1 - Math.cos(t * Math.PI)) / 2;
                return v[i0] * (1 - w) + v[Math.min(points, i0 + 1)] * w;
            };
        };
        var slow = smooth(9), mid = smooth(48), fast = smooth(220);
        // Grobe Dramaturgie (x = 0…1): Intro, Aufbau, Pause bei ~46 %, zweiter Teil, Ausklang
        var shape = function (x) {
            var e = 1;
            if (x < 0.06) e = 0.18 + 0.82 * (x / 0.06) * (x / 0.06);
            if (x > 0.43 && x < 0.49) e *= 0.12 + 0.88 * Math.abs((x - 0.46) / 0.03);
            if (x > 0.9) e *= Math.max(0.05, 1 - (x - 0.9) / 0.1);
            return e;
        };
        var N = 600, mid0 = 60, A = 54;
        var top = [], bot = [], rTop = [], rBot = [];
        for (var i = 0; i < N; i++) {
            var x = i / (N - 1);
            var env = shape(x) * (0.45 + 0.4 * slow(x) + 0.15 * mid(x));
            var peak = env * (0.72 + 0.28 * fast(x));
            if (rnd() < 0.035) peak = Math.min(1, peak + 0.25 * rnd() + 0.1);   // Transienten
            peak = Math.min(1, Math.max(0.015, peak));
            var rms = peak * (0.42 + 0.18 * mid((x + 0.37) % 1));
            var asym = 0.9 + 0.1 * fast((x + 0.5) % 1);
            var px = (x * 1200).toFixed(1);
            top.push(px + " " + (mid0 - A * peak).toFixed(1));
            bot.push(px + " " + (mid0 + A * peak * asym).toFixed(1));
            rTop.push(px + " " + (mid0 - A * rms).toFixed(1));
            rBot.push(px + " " + (mid0 + A * rms * asym).toFixed(1));
        }
        var area = function (up, down) { return "M" + up.join("L") + "L" + down.reverse().join("L") + "Z"; };
        peakPath.setAttribute("d", area(top, bot));
        rmsPath.setAttribute("d", area(rTop, rBot));
    }
})();
