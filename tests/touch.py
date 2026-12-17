"""Touch-control responsiveness test (real PointerEvents on the mobile d-pad)."""
import sys, time
from playwright.sync_api import sync_playwright

path = sys.argv[1] if len(sys.argv) > 1 else "file:///home/user/index.html"
fails = []


def check(name, cond, detail=""):
    print(f"[{'PASS' if cond else 'FAIL'}] {name} {detail}")
    if not cond:
        fails.append(name)


def player_pos(page):
    return page.evaluate("""() => {
        const e = document.querySelector('.map-player-dot');
        if (!e) return null;
        return { x: (parseFloat(e.style.left)/100)*12 - 6, z: 5 - (parseFloat(e.style.top)/100)*9.8 };
    }""")


def center(page, sel):
    box = page.query_selector(sel).bounding_box()
    return box["x"] + box["width"] / 2, box["y"] + box["height"] / 2


with sync_playwright() as p:
    b = p.chromium.launch(args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--no-sandbox"])
    ctx = b.new_context(viewport={"width": 412, "height": 900}, device_scale_factor=2, has_touch=True, is_mobile=True)
    page = ctx.new_page()
    errs = []
    page.on("pageerror", lambda e: errs.append(str(e)))
    page.goto(path)
    page.wait_for_timeout(1500)
    page.fill("#secret-key", "mylove")
    page.click(".unlock-button")
    page.wait_for_timeout(1000)
    page.click(".invitation-modal .modal-primary")
    page.wait_for_timeout(800)

    cdp = ctx.new_cdp_session(page)

    def touch_start(x, y, pid=1):
        cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": x, "y": y, "id": pid}]})

    def touch_end(x, y, pid=1):
        cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})

    # press and hold "right"
    x, y = center(page, ".pad-right")
    p0 = player_pos(page)
    touch_start(x, y, 1)
    page.wait_for_timeout(900)
    p1 = player_pos(page)
    check("holding a touch direction moves Fosha continuously", p1["x"] - p0["x"] > 0.5, f"dx={p1['x']-p0['x']:.2f}")

    # release -> must stop
    touch_end(x, y, 1)
    page.wait_for_timeout(500)
    p2 = player_pos(page)
    page.wait_for_timeout(400)
    p3 = player_pos(page)
    check("lifting the finger stops movement", abs(p3["x"] - p2["x"]) < 0.06, f"drift={abs(p3['x']-p2['x']):.3f}")

    # multi-touch: run toggle + hold left
    run_x, run_y = center(page, ".run-control")
    left_x, left_y = center(page, ".pad-left")
    p4 = player_pos(page)
    page.tap(".run-control")
    page.wait_for_timeout(120)
    touch_start(left_x, left_y, 2)
    page.wait_for_timeout(900)
    touch_end(left_x, left_y, 2)
    page.wait_for_timeout(350)
    p5 = player_pos(page)
    check("run toggle + direction moves fast", p4["x"] - p5["x"] > 0.8, f"dx={p4['x']-p5['x']:.2f}")
    page.tap(".run-control")
    page.wait_for_timeout(150)

    # jump button
    page.tap(".jump-control")
    page.wait_for_timeout(250)
    check("jump button does not break state", page.query_selector(".movement-pad") is not None)

    # no page scroll while swiping on the pad
    scroll_y = page.evaluate("() => window.scrollY")
    check("page does not scroll during touch play", scroll_y == 0, f"scrollY={scroll_y}")

    # dragging across two dpad buttons should not stick keys
    up_x, up_y = center(page, ".pad-up")
    right_x, right_y = center(page, ".pad-right")
    touch_start(up_x, up_y, 3)
    page.wait_for_timeout(300)
    cdp.send("Input.dispatchTouchEvent", {"type": "touchMove", "touchPoints": [{"x": right_x, "y": right_y, "id": 3}]})
    page.wait_for_timeout(300)
    touch_end(right_x, right_y, 3)
    page.wait_for_timeout(500)
    q0 = player_pos(page)
    page.wait_for_timeout(500)
    q1 = player_pos(page)
    check("sliding off a direction button never sticks", abs(q1["x"] - q0["x"]) < 0.06 and abs(q1["z"] - q0["z"]) < 0.06,
          f"drift=({abs(q1['x']-q0['x']):.3f},{abs(q1['z']-q0['z']):.3f})")

    check("no JS errors during touch play", len(errs) == 0, str(errs[:3]))
    b.close()

print("\n=== SUMMARY ===")
if fails:
    print("FAILURES:", fails)
    sys.exit(1)
print("All touch checks passed.")
