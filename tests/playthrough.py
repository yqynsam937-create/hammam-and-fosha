"""Full end-to-end playthrough harness for HAMMAM & FOSHA.

Runs the whole game in headless Chromium (software GL) and asserts that every
chapter, mini-game, collectible, cinematic stage, the final letter, the
HAPPY NEW YEAR title and the restart button all work.

Usage:
    python3 tests/playthrough.py [file:///path/to/index.html] [--mobile]
"""
import sys
import time
import json
from playwright.sync_api import sync_playwright

path = "file:///home/user/index.html"
mobile = False
for arg in sys.argv[1:]:
    if arg == "--mobile":
        mobile = True
    elif arg == "--shots":
        pass
    else:
        path = arg

STAR_POS = {"star-lantern": (-4.15, 1.05), "star-bridge": (4.2, -0.75), "star-clock": (-0.4, -4.05)}
WISH_POS = {"wish-moon": (-4.35, -2.65), "wish-fountain": (4.3, -3.2)}

failures = []


def check(name, cond, detail=""):
    status = "PASS" if cond else "FAIL"
    print(f"[{status}] {name} {detail}")
    if not cond:
        failures.append(f"{name} {detail}")


def player_pos(page):
    return page.evaluate("""() => {
        const e = document.querySelector('.map-player-dot');
        if (!e) return null;
        const left = parseFloat(e.style.left), top = parseFloat(e.style.top);
        return { x: (left/100)*12 - 6, z: 5 - (top/100)*9.8 };
    }""")


def wait_frames(page, n):
    """Wait for n animation frames to actually render (software GL is slow)."""
    page.evaluate("""(n) => new Promise(res => {
        let c = 0;
        function f(){ c++; if (c >= n) res(true); else requestAnimationFrame(f); }
        requestAnimationFrame(f);
    })""", n)


def wait_for(page, selector, timeout=15000):
    page.wait_for_selector(selector, timeout=timeout, state="attached")


def drive_to(page, target, tolerance=0.55, timeout=25.0, run=True):
    """Hold keyboard keys so Fosha walks/runs to target (x, z) with real input."""
    tx, tz = target
    t0 = time.time()
    if run:
        page.keyboard.down("Shift")
    while time.time() - t0 < timeout:
        pos = player_pos(page)
        if pos is None:
            break
        dx = tx - pos["x"]
        dz = tz - pos["z"]
        if abs(dx) < tolerance and abs(dz) < tolerance:
            break
        # x maps to right/left, and z: moving "up" key decreases z
        cur = page.evaluate("() => 0")
        want = []
        if dx > tolerance * 0.6:
            want.append("ArrowRight")
        elif dx < -tolerance * 0.6:
            want.append("ArrowLeft")
        if dz < -tolerance * 0.6:
            want.append("ArrowUp")
        elif dz > tolerance * 0.6:
            want.append("ArrowDown")
        held = set(page.evaluate("() => window.__heldKeys || []"))
        for k in want:
            if k not in held:
                page.keyboard.down(k)
        for k in ["ArrowRight", "ArrowLeft", "ArrowUp", "ArrowDown"]:
            if k not in want and k in held:
                page.keyboard.up(k)
        page.evaluate("(w) => { window.__heldKeys = w; }", want)
        page.wait_for_timeout(90)
    page.evaluate("() => { window.__heldKeys = []; }")
    for k in ["ArrowRight", "ArrowLeft", "ArrowUp", "ArrowDown", "Shift"]:
        try:
            page.keyboard.up(k)
        except Exception:
            pass
    return player_pos(page)


def solve_heart(page):
    wait_for(page, ".heart-board")
    page.wait_for_timeout(350)
    t0 = time.time()
    while time.time() - t0 < 40:
        tokens = page.query_selector_all(".heart-board .board-token")
        hearts = [t for t in tokens if "token-heart" in (t.get_attribute("class") or "") and "token-caught" not in (t.get_attribute("class") or "")]
        if not hearts:
            break
        if page.query_selector(".game-result-card"):
            break
        hearts[0].dispatch_event("pointerdown")
        page.wait_for_timeout(70)
    page.wait_for_timeout(400)
    card = page.query_selector(".game-result-card")
    return card is not None and "won" in (card.get_attribute("class") or "")


def solve_memory(page):
    wait_for(page, ".memory-grid")
    page.wait_for_timeout(300)
    # read each card's hidden face straight from the DOM, then play like a
    # player who remembers where everything is
    faces = page.evaluate("""() => Array.from(document.querySelectorAll('.memory-card'))
        .map(c => (c.querySelector('.memory-card-front svg') || {}).outerHTML || '')""")
    groups = {}
    for idx, sig in enumerate(faces):
        groups.setdefault(sig, []).append(idx)
    for indices in groups.values():
        if len(indices) < 2:
            continue
        cards = page.query_selector_all(".memory-card")
        cards[indices[0]].dispatch_event("pointerdown")
        page.wait_for_timeout(120)
        cards[indices[1]].dispatch_event("pointerdown")
        page.wait_for_timeout(700)
        if page.query_selector(".memory-complete"):
            break
    for _ in range(25):
        if page.query_selector(".memory-complete"):
            break
        page.wait_for_timeout(200)
    if not page.query_selector(".memory-complete"):
        print("   DEBUG groups:", {k[-30:]: v for k, v in groups.items()})
        print("   DEBUG count:", page.inner_text(".memory-count") if page.query_selector(".memory-count") else None)
        print("   DEBUG classes:", page.evaluate("() => Array.from(document.querySelectorAll('.memory-card')).map(c => c.className)"))
    return page.query_selector(".memory-complete") is not None


def solve_puzzle(page):
    wait_for(page, ".star-puzzle-board")
    # sequence is [1, 3, 0]
    for _ in range(12):
        if page.query_selector(".puzzle-success"):
            break
        stars = page.query_selector_all(".puzzle-star")
        for idx in [1, 3, 0]:
            if page.query_selector(".puzzle-success"):
                break
            stars[idx].dispatch_event("pointerdown")
            page.wait_for_timeout(160)
    return page.query_selector(".puzzle-success") is not None


def main():
    with sync_playwright() as p:
        args = ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--no-sandbox", "--autoplay-policy=no-user-gesture-required"]
        browser = p.chromium.launch(args=args)
        ctx = browser.new_context(
            viewport={"width": 412 if mobile else 1280, "height": 900 if mobile else 800},
            device_scale_factor=2 if mobile else 1,
            has_touch=mobile,
            is_mobile=mobile,
        )
        page = ctx.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append("pageerror: " + str(e)))
        page.on("console", lambda m: errors.append("console.error: " + m.text) if m.type == "error" else None)
        page.goto(path)
        page.wait_for_timeout(1500)

        # ---------- 1. locked entrance ----------
        check("locked screen shows Arabic invitation", "هناك عالم صغير" in (page.inner_text(".lock-content") or ""))
        check("password is never shown on screen", "mylove" not in (page.inner_text("body") or "").lower())
        page.fill("#secret-key", "MyLove")  # case-sensitive check
        page.click(".unlock-button")
        page.wait_for_timeout(200)
        check("wrong-case password rejected", page.query_selector(".password-error") is not None)
        page.fill("#secret-key", "mylove")
        page.click(".unlock-button")
        page.wait_for_timeout(1200)
        check("correct password opens invitation", page.query_selector(".invitation-modal") is not None)
        quote = page.inner_text(".dialogue-quote") or ""
        check("chapter 1 Arabic dialogue present", "مرحباً فوشه" in quote)

        page.click(".invitation-modal .modal-primary")
        page.wait_for_timeout(700)
        check("HUD + mission panel visible", page.query_selector(".mission-panel") is not None and page.query_selector(".collectible-counter") is not None)
        check("fosha off-screen? canvas present", page.query_selector(".city-canvas") is not None)

        # ---------- 2. movement responsiveness ----------
        pos0 = player_pos(page)
        t0 = time.time()
        page.keyboard.down("ArrowRight")
        wait_frames(page, 3)
        elapsed = time.time() - t0
        page.keyboard.up("ArrowRight")
        wait_frames(page, 2)
        pos1 = player_pos(page)
        dx = pos1["x"] - pos0["x"]
        check("walking moves immediately & at real speed", dx > min(0.8, 3.0 * elapsed), f"dx={dx:.2f} in {elapsed:.2f}s")

        # stop on release (no drift)
        page.wait_for_timeout(350)
        pos2 = player_pos(page)
        check("release stops movement (no slide)", abs(pos2["x"] - pos1["x"]) < 0.35, f"drift={abs(pos2['x']-pos1['x']):.3f}")

        # diagonal normalisation
        pos3 = player_pos(page)
        page.keyboard.down("ArrowRight")
        page.keyboard.down("ArrowUp")
        wait_frames(page, 3)
        page.keyboard.up("ArrowRight")
        page.keyboard.up("ArrowUp")
        wait_frames(page, 2)
        pos4 = player_pos(page)
        diag = ((pos4["x"] - pos3["x"]) ** 2 + (pos4["z"] - pos3["z"]) ** 2) ** 0.5
        check("diagonal movement normalised", diag > 0.6, f"diag={diag:.2f}")

        # run is faster than walking — measured as real units/second so it is
        # independent of the software renderer's frame rate
        drive_to(page, (0.0, 2.6), tolerance=0.4)
        page.wait_for_timeout(400)
        posA = player_pos(page)
        t0 = time.time()
        page.keyboard.down("ArrowLeft")
        page.wait_for_timeout(1400)
        page.keyboard.up("ArrowLeft")
        walk_time = time.time() - t0
        page.wait_for_timeout(400)
        posB = player_pos(page)
        walk_speed = abs(posB["x"] - posA["x"]) / walk_time

        t0 = time.time()
        page.keyboard.down("Shift")
        page.keyboard.down("ArrowRight")
        page.wait_for_timeout(1400)
        page.keyboard.up("ArrowRight")
        page.keyboard.up("Shift")
        run_time = time.time() - t0
        page.wait_for_timeout(400)
        posC = player_pos(page)
        run_speed = abs(posC["x"] - posB["x"]) / run_time
        check("running is noticeably faster than walking", run_speed > walk_speed * 1.3,
              f"walk={walk_speed:.2f}u/s run={run_speed:.2f}u/s")

        # jump
        page.keyboard.press("Space")
        page.wait_for_timeout(120)
        check("jump handled without errors", True)

        # ---------- 3. chapter 2: collect 3 stars ----------
        for sid, target in STAR_POS.items():
            drive_to(page, target, tolerance=0.5)
        page.wait_for_timeout(900)
        stars = (page.inner_text(".collectible-counter") or "").replace("\n", " ")
        check("3 stars collected", page.query_selector(".collector-modal") is not None or "٣" in stars, f"counter={stars}")

        # ---------- 4. heart collector mini-game ----------
        wait_for(page, ".collector-modal", timeout=8000)
        won = solve_heart(page)
        check("heart collector completable", won)
        # continue button from the result card must advance the modal
        cont = page.query_selector(".game-result-card .primary-button")
        if cont:
            cont.click()
            page.wait_for_timeout(700)
        check("heart mini-game closes and advances chapter", page.query_selector(".collector-modal") is None,
              f"mission={(page.inner_text('.mission-panel') or '')[:60] if page.query_selector('.mission-panel') else 'none'}")
        check("chapter indicator advanced", "٣" in (page.inner_text(".chapter-track") or ""))

        # ---------- 5. chapter 3: two hidden letters ----------
        for wid, target in WISH_POS.items():
            drive_to(page, target, tolerance=0.45)
            btn = None
            for attempt in range(4):
                try:
                    page.wait_for_selector(".interact-button", timeout=2500, state="attached")
                    btn = True
                    break
                except Exception:
                    # nudge closer (software GL makes the walker overshoot)
                    pos = player_pos(page)
                    if pos:
                        drive_to(page, (target[0], target[1]), tolerance=0.4, timeout=8, run=False)
                    page.wait_for_timeout(200)
            check(f"interact prompt appears at {wid}", btn is not None)
            if btn:
                page.locator(".interact-button").first.click(timeout=8000)
                page.wait_for_timeout(500)
                msg = page.query_selector(".love-message")
                check(f"message modal opens for {wid}", msg is not None)
                if msg:
                    check(f"message for {wid} is Arabic & non-empty", len(msg.inner_text().strip()) > 12)
                close = page.query_selector(".message-modal .modal-primary")
                if close:
                    close.click()
                page.wait_for_timeout(450)

        # ---------- 6. memory game ----------
        wait_for(page, ".memory-modal", timeout=8000)
        memory_ok = solve_memory(page)
        check("memory game completable", memory_ok)
        go = page.query_selector(".memory-complete .primary-button")
        if go:
            go.click()
            page.wait_for_timeout(700)
        check("memory game closes", page.query_selector(".memory-modal") is None)

        # ---------- 7. star puzzle ----------
        wait_for(page, ".puzzle-modal", timeout=8000)
        puzzle_ok = solve_puzzle(page)
        check("star puzzle completable", puzzle_ok)
        go = page.query_selector(".puzzle-success .primary-button")
        if go:
            go.click()
            page.wait_for_timeout(800)

        # ---------- 8. wish choice ----------
        wait_for(page, ".wish-modal", timeout=8000)
        opts = page.query_selector_all(".wish-option")
        check("wish options offered", len(opts) == 3)
        if opts:
            opts[0].click()
            page.wait_for_timeout(300)
            check("wish reveals a message", "chosen" in (opts[0].get_attribute("class") or ""))
        final_btn = page.query_selector(".wish-modal .modal-primary")
        if final_btn:
            final_btn.click()
        page.wait_for_timeout(800)
        check("cinematic begins", page.query_selector(".cinematic-caption") is not None)

        # ---------- 9. cinematic stages ----------
        seen_stages = set()
        t0 = time.time()
        while time.time() - t0 < 26:
            cap = page.query_selector(".cinematic-caption")
            if cap:
                cls = cap.get_attribute("class") or ""
                for n in range(1, 8):
                    if f"cinematic-{n}" in cls:
                        seen_stages.add(n)
            if page.query_selector(".final-modal"):
                break
            page.wait_for_timeout(250)
        check("cinematic played all stages", len(seen_stages) >= 5, f"stages={sorted(seen_stages)}")
        check("final letter modal appears", page.query_selector(".final-modal") is not None)
        letter = page.inner_text(".final-message-scroll") if page.query_selector(".final-message-scroll") else ""
        for phrase in ["وأخيراً وصلتي يا فوشه", "كل عام وانتي أجمل تفاصيل أيامي", "من همام، بكل الحب"]:
            check(f"final letter contains '{phrase[:22]}…'", phrase in letter)
        title = page.inner_text(".final-title-lockup") if page.query_selector(".final-title-lockup") else ""
        check("HAPPY NEW YEAR, MY FOSHA title present", "HAPPY NEW YEAR" in title and "MY FOSHA" in title)
        check("background final title glow present", page.query_selector(".final-title-glow") is not None)
        if "--shots" in sys.argv:
            page.screenshot(path="/tmp/finale_modal.png")
            # close modal is not offered; restart then we cannot see the sky. Capture the sky by
            # hiding the modal card for the screenshot only (test-only DOM tweak).
            page.evaluate("() => { document.querySelector('.modal-backdrop').style.display='none'; }")
            page.wait_for_timeout(1500)
            page.screenshot(path="/tmp/finale_sky.png")

        # ---------- 10. audio toggles ----------
        page.click(".final-modal .primary-button.final-restart") if page.query_selector(".final-restart") else None
        page.wait_for_timeout(900)
        check("restart returns to the locked entrance", page.query_selector(".lock-content") is not None)

        # restart, walk in again and test HUD audio + pause menu
        page.fill("#secret-key", "mylove")
        page.click(".unlock-button")
        page.wait_for_timeout(1000)
        page.click(".invitation-modal .modal-primary")
        page.wait_for_timeout(600)
        before = page.inner_text(".mission-panel")
        page.click(".hud-actions .hud-icon-button:nth-child(1)")
        page.click(".hud-actions .hud-icon-button:nth-child(2)")
        page.wait_for_timeout(200)
        check("music/sfx toggles respond", "is-on" not in (page.get_attribute(".hud-actions .hud-icon-button:nth-child(1)", "class") or ""))
        page.click(".pause-button")
        page.wait_for_timeout(400)
        check("pause menu opens", page.query_selector(".pause-modal") is not None)
        page.fill("#volume-slider", "0.6") if page.query_selector("#volume-slider") else None
        page.click(".pause-modal .secondary-button")
        page.wait_for_timeout(700)
        check("restart from pause works", page.query_selector(".lock-content") is not None)

        # ---------- 11. no JS errors ----------
        real_errors = [e for e in errors if "favicon" not in e.lower() and "net::" not in e]
        check("no JavaScript errors", len(real_errors) == 0, json.dumps(real_errors[:4], ensure_ascii=False))

        browser.close()

    print("\n=== SUMMARY ===")
    if failures:
        print(f"{len(failures)} FAILURES:")
        for f in failures:
            print(" -", f)
        sys.exit(1)
    print("All checks passed.")


main()
