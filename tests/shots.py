from playwright.sync_api import sync_playwright
import sys
path = sys.argv[1] if len(sys.argv)>1 else "file:///home/user/index.html"
with sync_playwright() as p:
    b = p.chromium.launch(args=["--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--no-sandbox"])
    for name, vp, dsf, mob in [("desktop",{"width":1280,"height":800},1,False),("mobile",{"width":412,"height":900},2,True)]:
        ctx = b.new_context(viewport=vp, device_scale_factor=dsf, has_touch=mob, is_mobile=mob)
        page = ctx.new_page()
        page.goto(path); page.wait_for_timeout(2500)
        page.screenshot(path=f"/tmp/shot_{name}_locked.png")
        page.fill("#secret-key","mylove"); page.click(".unlock-button"); page.wait_for_timeout(1400)
        page.screenshot(path=f"/tmp/shot_{name}_invite.png")
        page.click(".modal-primary"); page.wait_for_timeout(2500)
        page.keyboard.down("ArrowUp"); page.wait_for_timeout(900); page.keyboard.up("ArrowUp")
        page.wait_for_timeout(600)
        page.screenshot(path=f"/tmp/shot_{name}_game.png")
        ctx.close()
    b.close()
