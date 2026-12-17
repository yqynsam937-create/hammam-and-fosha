"""Landscape-phone layout checks (the lock card used to overflow off-screen)."""
import sys
from playwright.sync_api import sync_playwright
path = sys.argv[1] if len(sys.argv) > 1 else "file:///home/user/index.html"
fails = []
def check(n, c, d=""):
    print(f"[{'PASS' if c else 'FAIL'}] {n} {d}")
    if not c: fails.append(n)

with sync_playwright() as p:
    b = p.chromium.launch(args=["--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--no-sandbox"])
    for name, vp in [("landscape-phone", {"width": 900, "height": 420}), ("landscape-small", {"width": 800, "height": 360})]:
        ctx = b.new_context(viewport=vp, device_scale_factor=2, has_touch=True, is_mobile=True)
        page = ctx.new_page()
        errs = []
        page.on("pageerror", lambda e: errs.append(str(e)))
        page.goto(path); page.wait_for_timeout(1800)
        m = page.evaluate("""() => {
            const c = document.querySelector('.lock-content').getBoundingClientRect();
            const h1 = document.querySelector('.lock-content h1').getBoundingClientRect();
            const btn = document.querySelector('.unlock-button').getBoundingClientRect();
            return { cardW: Math.round(c.width), cardH: Math.round(c.height),
                     headW: Math.round(h1.width), headLines: Math.round(h1.height / parseFloat(getComputedStyle(document.querySelector('.lock-content h1')).lineHeight)),
                     btnBottom: Math.round(btn.bottom), vh: window.innerHeight,
                     btnW: Math.round(btn.width),
                     scrolls: document.querySelector('.lock-content').scrollHeight <= document.querySelector('.lock-content').clientHeight + 1 };
        }""")
        check(f"{name}: headline uses the wide column", m["headW"] > 240, f"w={m['headW']} lines={m['headLines']}")
        check(f"{name}: unlock button fully on screen", m["btnBottom"] <= m["vh"], f"btnBottom={m['btnBottom']} vh={m['vh']}")
        check(f"{name}: button is comfortably wide", m["btnW"] > 220, f"w={m['btnW']}")
        check(f"{name}: card does not overflow vertically", m["scrolls"], f"cardH={m['cardH']}")
        # password flow still works in landscape
        page.fill("#secret-key", "mylove")
        page.click(".unlock-button")
        page.wait_for_timeout(1100)
        check(f"{name}: unlocks", page.query_selector(".invitation-modal") is not None)
        page.click(".invitation-modal .modal-primary")
        page.wait_for_timeout(900)
        hud = page.evaluate("""() => {
            const h = document.querySelector('.hud-top').getBoundingClientRect();
            const pad = document.querySelector('.movement-pad').getBoundingClientRect();
            const run = document.querySelector('.action-controls').getBoundingClientRect();
            const mp = document.querySelector('.mission-panel').getBoundingClientRect();
            return { hudOn: h.top >= 0 && h.bottom > h.top, padOn: pad.bottom <= window.innerHeight + 1 && pad.left >= 0,
                     runOn: run.bottom <= window.innerHeight + 1 && run.right <= window.innerWidth + 1,
                     missionOn: mp.bottom <= window.innerHeight + 1 };
        }""")
        check(f"{name}: HUD on screen", hud["hudOn"])
        check(f"{name}: d-pad on screen", hud["padOn"])
        check(f"{name}: action buttons on screen", hud["runOn"])
        check(f"{name}: mission panel on screen", hud["missionOn"], str(hud))
        check(f"{name}: no JS errors", len(errs) == 0, str(errs[:2]))
        page.screenshot(path=f"/tmp/{name}.png")
        ctx.close()
    b.close()
print("\n=== SUMMARY ===")
print("FAILURES: " + ", ".join(fails) if fails else "All landscape checks passed.")
sys.exit(1 if fails else 0)
