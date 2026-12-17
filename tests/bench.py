"""FPS benchmark: original vs optimized build, same machine, same state."""
import sys, json
from playwright.sync_api import sync_playwright

FILES = {
    "original": "file:///tmp/orig_index.html",
    "optimized": "file:///home/user/index.html",
}


def measure(page, n=40):
    return page.evaluate("""(n) => new Promise(res => {
        let c = 0, t0 = 0, tPrev = 0, frames = [];
        function f(t){
            if (c === 0) { t0 = t; tPrev = t; }
            else { frames.push(t - tPrev); tPrev = t; }
            c++;
            if (c > n) {
                frames.sort((a,b)=>a-b);
                const total = t - t0;
                res({ fps: +(1000*n/total).toFixed(1), medianMs: +frames[Math.floor(frames.length/2)].toFixed(1),
                      p95Ms: +frames[Math.floor(frames.length*0.95)].toFixed(1) });
            } else requestAnimationFrame(f);
        }
        requestAnimationFrame(f);
    })""", n)


results = {}
with sync_playwright() as p:
    for name, path in FILES.items():
        browser = p.chromium.launch(args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--no-sandbox"])
        for label, vp, dsf, mobile in [("mobile", {"width": 412, "height": 900}, 2, True), ("desktop", {"width": 1280, "height": 800}, 1, False)]:
            ctx = browser.new_context(viewport=vp, device_scale_factor=dsf, has_touch=mobile, is_mobile=mobile)
            page = ctx.new_page()
            page.goto(path)
            page.wait_for_timeout(1500)
            locked = measure(page, 30)
            page.fill("#secret-key", "mylove")
            page.click(".unlock-button")
            page.wait_for_timeout(1300)
            page.click(".modal-primary")
            page.wait_for_timeout(1200)
            # hold a direction while measuring so movement + animation are included
            page.keyboard.down("ArrowRight")
            in_game = measure(page, 40)
            # let adaptive quality settle for a few seconds, then re-measure
            page.wait_for_timeout(6000)
            settled = measure(page, 40)
            page.keyboard.up("ArrowRight")
            results[f"{name}/{label}"] = {"locked": locked, "game": in_game, "settled": settled}
            ctx.close()
        browser.close()

print(json.dumps(results, indent=2))
