import sys, time, json
from playwright.sync_api import sync_playwright

path = sys.argv[1] if len(sys.argv) > 1 else "file:///home/user/index.html"
vw = int(sys.argv[2]) if len(sys.argv) > 2 else 412
vh = int(sys.argv[3]) if len(sys.argv) > 3 else 900

with sync_playwright() as p:
    b = p.chromium.launch(args=["--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--disable-gpu-vsync","--no-sandbox"])
    page = b.new_page(viewport={"width": vw, "height": vh}, device_scale_factor=2, has_touch=True, is_mobile=True)
    errs = []
    page.on("pageerror", lambda e: errs.append(str(e)))
    page.on("console", lambda m: errs.append("console:"+m.type+":"+m.text) if m.type=="error" else None)
    page.goto(path)
    page.wait_for_timeout(1500)
    # FPS probe during locked screen
    def fps(ms=2000):
        return page.evaluate("""(ms) => new Promise(res => {
            let n=0; const t0=performance.now();
            function f(t){ n++; if(t-t0<ms) requestAnimationFrame(f); else res(n/((t-t0)/1000)); }
            requestAnimationFrame(f);
        })""", ms)
    print("fps_locked", round(fps(),1))
    # unlock
    page.fill("#secret-key", "wrong")
    page.click(".unlock-button")
    page.wait_for_timeout(200)
    print("error_text", page.inner_text(".password-error") if page.query_selector(".password-error") else None)
    page.fill("#secret-key", "mylove")
    page.click(".unlock-button")
    page.wait_for_timeout(1600)
    page.click(".modal-primary")  # enter adventure
    page.wait_for_timeout(900)
    print("fps_game", round(fps(),1))
    # movement measurement: hold ArrowRight 1.0s
    def dotpos():
        d = page.evaluate("""() => { const e=document.querySelector('.map-player-dot'); return e? [e.style.left, e.style.top]:null }""")
        return d
    print("dot0", dotpos())
    page.keyboard.down("ArrowRight")
    t0=time.time(); page.wait_for_timeout(1000); page.keyboard.up("ArrowRight")
    page.wait_for_timeout(250)
    print("dot_after_right_1s", dotpos())
    # run
    page.keyboard.down("Shift")
    page.keyboard.down("ArrowLeft")
    page.wait_for_timeout(1000)
    page.keyboard.up("ArrowLeft"); page.keyboard.up("Shift")
    page.wait_for_timeout(250)
    print("dot_after_run_left_1s", dotpos())
    # jump/inputs responsiveness: tap right for 120ms
    page.keyboard.down("ArrowUp"); page.wait_for_timeout(120); page.keyboard.up("ArrowUp")
    page.wait_for_timeout(200); print("dot_after_up_120ms", dotpos())
    page.screenshot(path="/tmp/shot_game.png")
    print("errors", json.dumps(errs[:10], ensure_ascii=False))
    b.close()
