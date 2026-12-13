// Startup safety net (item 66, iPhone test 13 Dec 2026: the test copy sometimes opened as a blank black
// screen on iOS until "Reload page"). Runs before the app. If the app hasn't drawn anything after a few
// seconds, or a script fails to load or throws while starting, the person sees a plain message and a
// Reload button instead of a black screen, and the message says what failed so it can be fixed.
(function () {
    var started = Date.now();
    var shown = false;
    // React replaces the "Opening Twinseal…" placeholder when the app draws, so while it is
    // still there, the app has not started.
    function rootEmpty() { return !!document.getElementById('boot'); }
    function show(reason) {
        if (shown || !rootEmpty()) return;
        shown = true;
        var box = document.getElementById('boot');
        if (!box) return;
        box.innerHTML = '';
        var h = document.createElement('div');
        h.textContent = "Twinseal didn't open properly.";
        h.style.cssText = 'font-weight:600;margin-bottom:6px';
        var p = document.createElement('div');
        p.textContent = 'Tap Reload. If it keeps happening, send us a screenshot of this screen.';
        var code = document.createElement('div');
        code.textContent = String(reason || '').slice(0, 160);
        code.style.cssText = 'opacity:.6;font-size:12px;margin-top:8px;word-break:break-all';
        var b = document.createElement('button');
        b.textContent = 'Reload';
        b.style.cssText = 'margin-top:12px;padding:10px 18px;border-radius:10px;border:0;background:#3a8ee6;color:#fff;font:inherit';
        b.onclick = function () { location.reload(); };
        box.appendChild(h); box.appendChild(p); box.appendChild(b); box.appendChild(code);
    }
    window.addEventListener('error', function (e) {
        var t = e && e.target;
        if (t && t !== window && (t.src || t.href)) show('Could not load ' + String(t.src || t.href).split('/').pop());
        else if (Date.now() - started < 15000) show((e && e.message) || 'start-up error');
    }, true);
    window.addEventListener('unhandledrejection', function (e) {
        if (Date.now() - started < 15000) show('start-up: ' + String((e && e.reason && e.reason.message) || (e && e.reason) || ''));
    });
    setTimeout(function () { show('still loading after 12 s'); }, 12000);
})();
