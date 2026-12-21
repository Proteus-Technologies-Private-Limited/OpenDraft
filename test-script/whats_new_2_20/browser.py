"""Run the 2.20 What's New checks against the built web app.

    cd frontend && npm run build && cd ..
    venv/bin/python test-script/whats_new_2_20/browser.py [--only text] [--phone] [--browser chrome|chromium|webkit]

--only runs the checks whose name contains the text. --phone uses a phone-sized
touch viewport (the mobile browser layout). Exit code 1 if any check fails.
Output: test-script/output/whats-new-2.20/.
"""
import argparse
import importlib
import sys

from harness import Results, launch, sample_script

MODULES = ["checks_exports", "checks_editor", "checks_story", "checks_tools"]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--only", default="")
    parser.add_argument("--phone", action="store_true")
    parser.add_argument("--phone-width", type=int, default=402, help="phone viewport width (375 = the smallest current iPhone)")
    parser.add_argument("--browser", default="chrome")
    parser.add_argument("--modules", default=",".join(MODULES))
    args = parser.parse_args()

    checks = []
    for name in args.modules.split(","):
        try:
            checks += importlib.import_module(name).CHECKS
        except ModuleNotFoundError as err:
            print(f"(skipping {name}: {err})")
    if args.only:
        wanted = [t.strip().lower() for t in args.only.split("|") if t.strip()]  # "a|b" runs both
        checks = [c for c in checks if any(t in c[0].lower() for t in wanted)]

    extra = {}
    viewport = None
    label = args.browser
    if args.phone:
        viewport = {"width": args.phone_width, "height": 874 if args.phone_width >= 400 else 667}
        extra = {"has_touch": True, "is_mobile": True, "device_scale_factor": 2}
        label += f"-phone{args.phone_width}"
    p, browser, app = launch(args.browser, viewport=viewport, label=label, **extra)
    results = Results()
    try:
        app.open()
        app.set_doc(sample_script())
        for name, fn in checks:
            results.run(app, name, fn)
    finally:
        browser.close()
        p.stop()
    sys.exit(results.summary())


if __name__ == "__main__":
    main()
