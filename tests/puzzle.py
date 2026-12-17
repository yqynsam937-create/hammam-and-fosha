"""Mini-game input tests using REAL user interactions (Playwright click / tap / keyboard),
not synthetic dispatched events.

This is the regression test for the bug where every tap on a star was processed
twice (onPointerDown + onClick both bound), which made the 3-step sequence
unsolvable: one click advanced two steps.

Usage: python3 tests/puzzle.py [url] [--mobile]
"""
import sys
import time
from playwright.sync_api import sync_playwright

path = "file:///home/user/index.html"
mobile = False
for a in sys.argv[1:]:
    if a == "--mobile":
        mobile = True
    else:
        path = a

fails = []


def click_xy(page, locator, mobile=False):
    """Real user input at the element's centre: mouse click (desktop) or touch tap (mobile).
    Playwright's .click() waits for CSS animations to settle, which never happens for the
    floating hearts, so we send the same real events by coordinates instead."""
    box = locator.bounding_box()
    if box is None:
        raise RuntimeError("element has no box")
    x = box["x"] + box["width"] / 2
    y = box["y"] + box["height"] / 2
    if mobile:
        page.touchscreen.tap(x, y)
    else:
        page.mouse.click(x, y)


def check(name, cond, detail=""):
    print(f"[{'PASS' if cond else 'FAIL'}] {name} {detail}")
    if not cond:
        fails.append(f"{name} {detail}")


def dots(page):
    return page.evaluate("() => document.querySelectorAll('.sequence-dots span.complete').length")


def mode(page):
    h = page.inner_text(".puzzle-heading p") or ""
    if "راقبي" in h:
        return "show"
    if "وجدتِ" in h:
        return "done"
    return "play"


def wait_play(page, timeout=12):
    t0 = time.time()
    while time.time() - t0 < timeout:
        if page.query_selector(".puzzle-success"):
            return "done"
        if page.query_selector(".star-puzzle-board:not(.watching)") and mode(page) == "play":
            return "play"
        page.wait_for_timeout(80)
    return mode(page)


def run(page, label, mobile):
    """Assumes the puzzle modal is already open."""
    # ---------- 1. a single real click must advance exactly ONE step ----------
    m = wait_play(page)
    check(f"{label}: puzzle reaches playable phase after demo", m == "play", f"mode={m}")
    click_xy(page, page.locator(".puzzle-star").nth(1), mobile)   # first expected star = index 1
    page.wait_for_timeout(220)
    d = dots(page)
    check(f"{label}: ONE real click advances ONE step (bug: advanced 2)", d == 1, f"dots={d}")

    # ---------- 2. the wrong star must NOT advance / must not softlock ----------
    click_xy(page, page.locator(".puzzle-star").nth(2), mobile)   # expected is 3 -> wrong
    page.wait_for_timeout(140)
    fb = page.inner_text(".puzzle-feedback") or ""
    check(f"{label}: wrong star shows the gentle hint", "شاهدي اللمعات" in fb, f"feedback={fb[:28]}")
    d_after_wrong = dots(page)
    check(f"{label}: wrong star resets progress", d_after_wrong == 0, f"dots={d_after_wrong}")

    # ---------- 3. a tap during the demo replay is buffered, not lost ----------
    returned = wait_play(page, timeout=12)
    check(f"{label}: retry returns to a playable state", returned == "play", f"mode={returned}")
    # force one more replay, then tap while the stars are still flashing
    eyebrow_before = page.inner_text(".puzzle-heading .eyebrow") or ""
    click_xy(page, page.locator(".puzzle-star").nth(2), mobile)   # wrong on purpose -> replay
    t0 = time.time()
    while time.time() - t0 < 3000:
        if (page.inner_text(".puzzle-heading .eyebrow") or "") != eyebrow_before:
            break
        page.wait_for_timeout(60)
    page.wait_for_timeout(250)
    in_demo = page.query_selector(".star-puzzle-board.watching") is not None
    check(f"{label}: board visibly re-enters the demo phase after a mistake", in_demo)
    click_xy(page, page.locator(".puzzle-star").nth(1), mobile)   # tapped DURING the replay
    m = wait_play(page, timeout=12)
    page.wait_for_timeout(300)
    d_buffered = dots(page)
    check(f"{label}: a tap made during the demo is honoured once it starts", d_buffered == 1, f"dots={d_buffered} mode={m}")

    # ---------- 4. keyboard activation still works (accessibility) ----------
    click_xy(page, page.locator(".puzzle-star").nth(2), mobile)   # wrong -> replay
    m = wait_play(page, timeout=12)
    page.locator(".puzzle-star").nth(1).focus()
    page.keyboard.press("Enter")
    page.wait_for_timeout(260)
    d_kb = dots(page)
    check(f"{label}: keyboard Enter advances the puzzle (click path works)", d_kb == 1, f"dots={d_kb} mode={m}")

    # ---------- 5. rapid sequential taps are not dropped ----------
    for idx in [3, 0]:
        click_xy(page, page.locator(".puzzle-star").nth(idx), mobile)
        page.wait_for_timeout(90)          # faster than the 170ms flash
    page.wait_for_timeout(500)
    ok = page.query_selector(".puzzle-success") is not None
    check(f"{label}: correct 3-star sequence solves the puzzle (fast taps)", ok, f"dots={dots(page)} mode={mode(page)}")
    if ok:
        page.locator(".puzzle-success .primary-button").click()
        page.wait_for_timeout(500)


def main():
    with sync_playwright() as p:
        b = p.chromium.launch(args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--no-sandbox"])
        ctx = b.new_context(
            viewport={"width": 412 if mobile else 1280, "height": 900 if mobile else 800},
            device_scale_factor=2 if mobile else 1, has_touch=mobile, is_mobile=mobile,
        )
        page = ctx.new_page()
        errs = []
        page.on("pageerror", lambda e: errs.append(str(e)))
        page.on("console", lambda m: errs.append("console:" + m.text) if m.type == "error" else None)

        # --- open the puzzle deterministically through the app's own flow ---
        # (walking to the 3 stars under software GL is slow, so the star/wish
        #  coordinates are driven by the same keyboard input as the player)
        page.goto(path)
        page.wait_for_timeout(1400)
        page.fill("#secret-key", "mylove")
        page.click(".unlock-button")
        page.wait_for_timeout(1100)
        page.locator(".invitation-modal .modal-primary").click()
        page.wait_for_timeout(700)

        # collect the 3 stars by holding keys toward each position, reading the map dot
        def pos():
            return page.evaluate("""() => {
                const e = document.querySelector('.map-player-dot'); if (!e) return null;
                return { x: (parseFloat(e.style.left)/100)*12 - 6, z: 5 - (parseFloat(e.style.top)/100)*9.8 };
            }""")

        def drive_to(tx, tz, tol=0.6, timeout=24, run=True, stop_on_prompt=False):
            """Walk to (tx, tz) with real held keys (the same input a player uses)."""
            t0 = time.time()
            held = set()
            if run:
                page.keyboard.down("Shift")
            while time.time() - t0 < timeout:
                if stop_on_prompt and page.query_selector(".interact-button"):
                    break
                p0 = pos()
                if not p0:
                    break
                dx, dz = tx - p0["x"], tz - p0["z"]
                if abs(dx) < tol and abs(dz) < tol:
                    break
                want = set()
                if dx > tol * 0.5: want.add("ArrowRight")
                if dx < -tol * 0.5: want.add("ArrowLeft")
                if dz > tol * 0.5: want.add("ArrowDown")
                if dz < -tol * 0.5: want.add("ArrowUp")
                for k in want - held: page.keyboard.down(k)
                for k in held - want: page.keyboard.up(k)
                held = want
                page.wait_for_timeout(100)
            for k in list(held):
                page.keyboard.up(k)
            if run:
                try:
                    page.keyboard.up("Shift")
                except Exception:
                    pass

        for target in [(-4.15, 1.05), (4.2, -0.75), (-0.4, -4.05)]:
            drive_to(*target)
        page.wait_for_selector(".collector-modal", timeout=15000)

        # --- heart collector: ONE real click = +1 heart (never +2) ---
        page.wait_for_timeout(300)
        tokens = page.locator(".heart-board .board-token.token-heart")
        before = page.inner_text(".collector-meter b") or "0"
        click_xy(page, tokens.nth(0), mobile)
        page.wait_for_timeout(200)
        after = page.inner_text(".collector-meter b") or "0"
        n_before = int("".join(ch for ch in before.split("/")[0] if ch.isdigit()) or 0)
        n_after = int("".join(ch for ch in after.split("/")[0] if ch.isdigit()) or 0)
        check("heart collector: ONE real click scores ONE heart", n_after - n_before == 1, f"{n_before} -> {n_after}")

        # finish it (real clicks on every heart)
        t0 = time.time()
        while time.time() - t0 < 40 and not page.query_selector(".game-result-card"):
            hearts = page.locator(".board-token.token-heart:not(.token-caught)")
            if hearts.count() == 0:
                break
            click_xy(page, hearts.first, mobile)
            page.wait_for_timeout(90)
        page.wait_for_timeout(400)
        card = page.query_selector(".game-result-card")
        check("heart collector: winnable with real clicks", card is not None and "won" in (card.get_attribute("class") or ""))
        page.locator(".game-result-card .primary-button").click()
        page.wait_for_timeout(600)

        # --- reach the two letters, then the memory game with REAL clicks ---
        for target in [(-4.35, -2.65), (4.3, -3.2)]:
            # approach at WALK speed: at low test frame rates a running step
            # overshoots the 1.3u interaction radius
            drive_to(*target, run=False, stop_on_prompt=True)
            for _ in range(8):
                if page.query_selector(".interact-button"):
                    break
                drive_to(*target, run=False, stop_on_prompt=True, timeout=8, tol=0.7)
                page.wait_for_timeout(300)
            page.locator(".interact-button").first.click(timeout=8000)
            page.wait_for_timeout(450)
            page.locator(".message-modal .modal-primary").click()
            page.wait_for_timeout(450)

        page.wait_for_selector(".memory-modal", timeout=12000)
        page.wait_for_timeout(350)
        # one real click reveals exactly one card
        click_xy(page, page.locator(".memory-card").nth(0), mobile)
        page.wait_for_timeout(200)
        revealed = page.evaluate("() => document.querySelectorAll('.memory-card.revealed').length")
        check("memory game: ONE real click reveals ONE card", revealed == 1, f"revealed={revealed}")
        page.wait_for_timeout(700)
        # solve with real clicks using the hidden faces
        faces = page.evaluate("""() => Array.from(document.querySelectorAll('.memory-card'))
            .map(c => (c.querySelector('.memory-card-front svg') || {}).outerHTML || '')""")
        groups = {}
        for i, sig in enumerate(faces):
            groups.setdefault(sig, []).append(i)
        for idxs in groups.values():
            if len(idxs) < 2:
                continue
            click_xy(page, page.locator(".memory-card").nth(idxs[0]), mobile)
            page.wait_for_timeout(160)
            click_xy(page, page.locator(".memory-card").nth(idxs[1]), mobile)
            page.wait_for_timeout(700)
        for _ in range(25):
            if page.query_selector(".memory-complete"):
                break
            page.wait_for_timeout(200)
        check("memory game: solvable with real clicks", page.query_selector(".memory-complete") is not None)
        page.locator(".memory-complete .primary-button").click()
        page.wait_for_timeout(700)

        # --- the star puzzle ---
        page.wait_for_selector(".puzzle-modal", timeout=12000)
        run(page, "desktop" if not mobile else "mobile", mobile)

        # --- after the puzzle: wish choice + finale still work ---
        page.wait_for_selector(".wish-modal", timeout=10000)
        click_xy(page, page.locator(".wish-option").nth(0), mobile)
        page.wait_for_timeout(300)
        page.locator(".wish-modal .modal-primary").click()
        page.wait_for_timeout(700)
        check(f"{'mobile' if mobile else 'desktop'}: wish choice leads into the cinematic", page.query_selector(".cinematic-caption") is not None)
        t0 = time.time()
        while time.time() - t0 < 26 and not page.query_selector(".final-modal"):
            page.wait_for_timeout(250)
        check(f"{'mobile' if mobile else 'desktop'}: finale reaches the final letter", page.query_selector(".final-modal") is not None)

        real = [e for e in errs if "favicon" not in e.lower() and "net::" not in e]
        check("no JS errors", len(real) == 0, str(real[:3]))
        b.close()

    print("\n=== SUMMARY ===")
    if fails:
        print(f"{len(fails)} FAILURES:")
        for f in fails:
            print(" -", f)
        sys.exit(1)
    print("All mini-game input checks passed.")


main()
