"""Keyboard menu regressions against Vite, using Python Playwright + Chromium.

Run: OPENDRAFT_TEST_URL=http://127.0.0.1:5173 python test-script/menu-keyboard/regressions.py
OPENDRAFT_CHROMIUM overrides the system Chromium executable. No native devices
or screen readers are simulated; the fixture uses only synthetic script text.
"""

import json
import os
import re
import unittest
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright, expect


def launch_browser(playwright):
    """Share browser selection without collecting another suite's test methods."""
    engine = os.environ.get("OPENDRAFT_BROWSER", "chromium")
    if engine == "webkit":
        if os.environ.get("OPENDRAFT_MENU_FOLDABLE") == "1":
            raise ValueError("Foldable CDP emulation requires Chromium")
        return playwright.webkit.launch()
    if engine != "chromium":
        raise ValueError(f"Unsupported OPENDRAFT_BROWSER: {engine}")
    return playwright.chromium.launch(
        executable_path=os.environ.get("OPENDRAFT_CHROMIUM")
        or ("/usr/bin/chromium" if Path("/usr/bin/chromium").exists() else None),
        args=["--no-sandbox", "--enable-experimental-web-platform-features"],
    )


# The foldable run pins the window with a device-metrics override, which
# set_viewport_size() cannot change; tests that need a given window size
# (a long menu that scrolls, flyouts that must overlap) run in the plain
# Chromium and WebKit jobs instead.
needs_window_size = unittest.skipIf(
    os.environ.get("OPENDRAFT_MENU_FOLDABLE") == "1",
    "the foldable run fixes the window size",
)


class MenuKeyboard(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.playwright = sync_playwright().start()
        cls.browser = launch_browser(cls.playwright)

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.playwright.stop()

    def setUp(self):
        self.start_page()

    def start_page(self, *, missing_segmenter=False, platform=None):
        self.page = self.browser.new_page(viewport={"width": 1440, "height": 1000})
        self.errors = []
        self.page.on("pageerror", lambda error: self.errors.append(str(error)))
        # These signed-out startup reads need no backend for browser UI tests.
        # Fulfil them rather than hiding WebKit's network page errors in CI.
        self.page.route(
            "http://127.0.0.1:8008/api/demo-info",
            lambda route: route.fulfill(json={"demo": False, "message": None}),
        )
        self.page.route(
            "http://127.0.0.1:8008/api/formatting-templates/",
            lambda route: route.fulfill(json=[]),
        )
        self.page.route(
            "http://127.0.0.1:8008/api/auth/config",
            lambda route: route.fulfill(
                json={
                    "googleEnabled": False,
                    "emailVerificationRequired": False,
                    "smtpConfigured": False,
                }
            ),
        )
        if missing_segmenter:
            self.page.add_init_script("delete Intl.Segmenter")
        if platform:
            self.page.add_init_script(
                'Object.defineProperty(navigator,"platform",{configurable:true,value:'
                + json.dumps(platform)
                + "})"
            )
        self.page.add_init_script("""
            performance.setResourceTimingBufferSize(5000);
            localStorage.setItem('opendraft:viewState', JSON.stringify({navigatorOpen:false,toolbarMode:'compact'}));
            localStorage.setItem('opendraft:hiddenModeIntroShown','1');
            localStorage.setItem('opendraft:whatMoved3Shown','1');
        """)
        if os.environ.get("OPENDRAFT_MENU_FOLDABLE") == "1":
            cdp = self.page.context.new_cdp_session(self.page)
            cdp.send(
                "Emulation.setDeviceMetricsOverride",
                {
                    "width": 1440,
                    "height": 1000,
                    "screenWidth": 1440,
                    "screenHeight": 1000,
                    "deviceScaleFactor": 1,
                    "mobile": True,
                    "displayFeature": {
                        "orientation": "vertical",
                        "offset": 710,
                        "maskLength": 20,
                    },
                },
            )
            cdp.send("Emulation.setTouchEmulationEnabled", {"enabled": True})
            cdp.send(
                "Emulation.setDevicePostureOverride",
                {"posture": {"type": "continuous"}},
            )
        self.page.goto(os.environ.get("OPENDRAFT_TEST_URL", "http://127.0.0.1:5173/"))
        self.page.locator(".editor-main").wait_for()
        blank = self.page.get_by_role("button", name="Blank Document", exact=False)
        if blank.count():
            blank.click()
        self.page.locator(".ProseMirror").wait_for()
        # Blank Document leaves the pointer where keyboard flyouts later open.
        # WebKit sends pointerenter as they move under that stationary pointer;
        # keep keyboard-only checks separate from the explicit hover tests.
        viewport = self.page.viewport_size
        self.page.mouse.move(viewport["width"] - 2, viewport["height"] - 2)
        if os.environ.get("OPENDRAFT_MENU_FOLDABLE") == "1":
            self.page.wait_for_function(
                "document.documentElement.classList.contains('foldable')"
            )
        self.page.evaluate("""async () => {
            let element=document.querySelector('.ProseMirror');
            while (element && !window.testEditor) {
                const key=Object.keys(element).find(key=>key.startsWith('__reactFiber$'));
                let fiber=key && element[key];
                while (fiber) {
                    const editor=fiber.memoizedProps?.editor;
                    if (editor?.commands && editor.state) {window.testEditor=editor;break;}
                    fiber=fiber.return;
                }
                element=element.parentElement;
            }
            const url=path=>performance.getEntriesByType('resource').find(entry=>new URL(entry.name).pathname===path).name;
            window.testStore=(await import(url('/src/stores/editorStore.ts'))).useEditorStore;
            window.testRegistry=(await import(url('/src/plugins/registry.ts'))).pluginRegistry;
            window.testI18n=await import(url('/src/i18n/index.ts'));
            window.activations=0;
            testRegistry.register({id:'keyboard-fixture',name:'Keyboard fixture',version:'1',menuItems:[{
                id:'root',section:'Tools',label:'Keyboard fixture',children:[
                    {id:'disabled',label:'Disabled action',disabled:true,action:()=>window.activations+=100},
                    {id:'sep',label:'',separator:true},
                    {id:'alpha',label:'Alpha action',action:()=>window.activations++},
                    {id:'another',label:'Another action',action:()=>window.activations++},
                    {id:'deep',label:'Deeper menu',children:[
                        {id:'more',label:'Further menu',children:[
                            {id:'final',label:'Final action',action:()=>window.activations++},
                            {id:'check',label:'Checked fixture',checked:()=>true,action:()=>window.activations++},
                        ]},
                    ]},
                ],
            },{id:'typeahead',section:'Tools',label:'Typeahead fixture',children:[
                {id:'karma',label:'कर्म',action:()=>window.activations++},
                {id:'kiran',label:'किरण',action:()=>window.activations++},
                {id:'kitab',label:'किताब',action:()=>window.activations++},
                {id:'kshama',label:'क्षमा',action:()=>window.activations++},
                {id:'kshetra',label:'क्षेत्र',action:()=>window.activations++},
                {id:'slow',label:'Slow dialog',action:()=>{
                    window.openSlowMenuDialog=()=>{
                        // A custom dialog whose mounting code has not moved focus.
                        const dialog=document.createElement('div');dialog.id='async-menu-dialog';
                        dialog.className='dialog-overlay';dialog.setAttribute('role','dialog');
                        dialog.setAttribute('aria-modal','true');dialog.setAttribute('aria-label','Delayed fixture');
                        dialog.innerHTML='<button>Async dialog button</button>';
                        document.body.append(dialog);
                        testStore.getState().setZoomLevel(110);
                    };
                    if(!window.holdSlowMenuDialog) setTimeout(window.openSlowMenuDialog,100);
                }},
            ]}]});
            testEditor.commands.setContent({type:'doc',content:[{type:'action',content:[{type:'text',text:'Synthetic keyboard selection'}]}]});
            testEditor.commands.setTextSelection({from:1,to:10});
            // Finish setup focus synchronously; no queued focus may steal a popup.
            testEditor.view.focus();
        }""")

    def tearDown(self):
        self.page.close()
        self.assertEqual(self.errors, [])

    def row(self, label, role="menuitem"):
        return self.page.get_by_role(role, name=label, exact=True)

    def press(self, key):
        self.page.keyboard.press(key)

    def classic(self):
        """The 2.x bars and panels, for the controls the 3.0 default leaves out."""
        self.page.evaluate("""() => {
            testStore.getState().applyToolbarPreset('classic');
            testStore.getState().applyWorkspacePreset('classic');
            testEditor.view.focus();
        }""")

    def open(self, label):
        self.page.locator("[role=menubar]").get_by_role(
            "menuitem", name=label, exact=True
        ).focus()
        self.press("ArrowDown")

    def fixture(self):
        self.open("Story")
        self.press("k")
        expect(self.row("Keyboard fixture")).to_be_focused()
        self.press("ArrowRight")
        expect(self.row("Disabled action")).to_be_focused()

    def test_entry_roving_wrap_home_end_and_f10_return(self):
        self.press("F10")
        expect(self.row("File")).to_be_focused()
        self.assertEqual(
            self.page.locator('[role=menubar] > [tabindex="0"]').count(), 1
        )
        self.press("ArrowLeft")
        expect(self.row("Help")).to_be_focused()
        self.press("Home")
        expect(self.row("File")).to_be_focused()
        self.press("End")
        expect(self.row("Help")).to_be_focused()
        self.press("F10")
        expect(self.page.locator(".ProseMirror")).to_be_focused()
        self.open("File")
        self.press("End")
        last = self.page.locator(":focus").get_attribute("aria-label")
        self.press("ArrowDown")
        expect(self.row("New Script")).to_be_focused()
        self.press("ArrowUp")
        expect(self.row(last)).to_be_focused()
        self.press("Home")
        expect(self.row("New Script")).to_be_focused()

    def test_nested_focus_disabled_typeahead_and_escape(self):
        self.fixture()
        disabled = self.row("Disabled action")
        expect(disabled).to_be_focused()
        expect(disabled).to_have_attribute("aria-disabled", "true")
        self.press("Enter")
        self.press("Space")
        self.assertEqual(self.page.evaluate("activations"), 0)
        expect(disabled).to_be_focused()
        self.press("ArrowDown")
        expect(self.row("Alpha action")).to_be_focused()
        self.press("a")
        expect(self.row("Another action")).to_be_focused()
        self.press("a")
        expect(self.row("Alpha action")).to_be_focused()
        self.press("d")
        expect(self.row("Deeper menu")).to_be_focused()
        self.press("Enter")
        expect(self.row("Further menu")).to_be_focused()
        self.press("ArrowRight")
        expect(self.row("Final action")).to_be_focused()
        self.press("Escape")
        expect(self.row("Further menu")).to_be_focused()
        expect(self.row("Further menu")).to_have_attribute("aria-expanded", "false")
        self.press("ArrowLeft")
        expect(self.row("Deeper menu")).to_be_focused()
        # Focus returns synchronously; WebKit can still be committing the
        # submenu close. Require that state before testing Escape one level up.
        expect(self.row("Deeper menu")).to_have_attribute("aria-expanded", "false")
        self.press("Escape")
        expect(self.row("Keyboard fixture")).to_be_focused()
        expect(self.row("Keyboard fixture")).to_have_attribute("aria-expanded", "false")
        self.press("Escape")
        expect(self.row("Story")).to_be_focused()
        self.assertEqual(self.page.locator(".menu-dropdown").count(), 0)

    def test_action_once_and_checkbox_radio_semantics(self):
        self.fixture()
        self.press("ArrowDown")
        self.press("Space")
        self.assertEqual(self.page.evaluate("activations"), 1)
        expect(self.page.locator(".ProseMirror")).to_be_focused()
        self.open("View")
        self.press("t")
        expect(self.row("Theme")).to_be_focused()
        self.press("ArrowRight")
        self.assertEqual(
            self.page.locator(
                "[role=menuitemradio][aria-checked=true]:visible"
            ).count(),
            1,
        )
        self.assertGreater(
            self.page.locator(
                "[role=menuitemradio][aria-checked=false]:visible"
            ).count(),
            0,
        )
        self.press("Escape")
        self.press("Escape")
        self.fixture()
        self.press("End")
        expect(self.row("Deeper menu")).to_be_focused()
        self.press("ArrowRight")
        expect(self.row("Further menu")).to_be_focused()
        self.press("ArrowRight")
        expect(self.row("Final action")).to_be_focused()
        expect(self.row("Checked fixture", "menuitemcheckbox")).to_have_attribute(
            "aria-checked", "true"
        )

    def test_panel_theme_layout_and_zoom_commands_return_to_the_script(self):
        self.open("View")
        self.row("Navigator", "menuitemcheckbox").focus()
        self.press("Enter")
        expect(self.page.locator(".ProseMirror")).to_be_focused()
        self.assertEqual(
            self.page.evaluate(
                "({from:testEditor.state.selection.from,to:testEditor.state.selection.to})"
            ),
            {"from": 1, "to": 10},
        )
        self.page.keyboard.type("x")
        self.assertEqual(
            self.page.locator(".ProseMirror").inner_text(), "x keyboard selection"
        )
        for submenu, choice in [("Theme", "Light"), ("Layout", "Phone")]:
            self.open("View")
            self.row(submenu).focus()
            self.press("ArrowRight")
            self.row(choice, "menuitemradio").focus()
            self.press("Enter")
            expect(self.page.locator(".ProseMirror")).to_be_focused()
        self.open("View")
        self.press("z")
        self.press("ArrowRight")
        expect(self.row("Zoom In")).to_be_focused()
        self.press("ArrowDown")
        self.press("ArrowDown")
        expect(self.row("50%", "menuitemradio")).to_be_focused()
        self.press("ArrowUp")
        expect(self.row("Zoom Out")).to_be_focused()
        self.row("125%", "menuitemradio").focus()
        self.press("Enter")
        expect(self.page.locator(".ProseMirror")).to_be_focused()

    def test_shortcuts_and_radio_groups_have_accessible_metadata(self):
        self.assert_shortcuts_and_radio_metadata()

    def test_mac_shortcuts_have_accessible_metadata(self):
        self.page.close()
        self.start_page(platform="MacIntel")
        self.assert_shortcuts_and_radio_metadata()

    def assert_shortcuts_and_radio_metadata(self):
        modifier = (
            "Meta"
            if self.page.evaluate(
                "/mac|iphone|ipad|ipod/i.test(navigator.platform || navigator.userAgent)"
            )
            else "Control"
        )
        self.open("File")
        expect(self.row("Save Script")).to_have_attribute(
            "aria-keyshortcuts", f"{modifier}+S"
        )
        # Menu labels follow each platform's own order (⇧⌘S, Ctrl+Shift+S);
        # ARIA does not care about the order of the modifiers.
        expect(self.row("Save Script As…")).to_have_attribute(
            "aria-keyshortcuts",
            "Shift+Meta+S" if modifier == "Meta" else "Control+Shift+S",
        )
        # Chromium exposes its native AX shortcut property through CDP. WebKit
        # has no CDP endpoint; the role/name/ARIA checks above still run there.
        if self.browser.browser_type.name == "chromium":
            ax = self.page.context.new_cdp_session(self.page).send(
                "Accessibility.getFullAXTree"
            )["nodes"]
            save = next(
                node
                for node in ax
                if node.get("role", {}).get("value") == "menuitem"
                and node.get("name", {}).get("value") == "Save Script"
            )
            self.assertIn(
                {
                    "name": "keyshortcuts",
                    "value": {"type": "string", "value": f"{modifier}+S"},
                },
                save["properties"],
            )
        self.press("Escape")
        self.open("View")
        self.press("z")
        self.press("ArrowRight")
        group = self.page.get_by_role("group", name="Zoom (100%)", exact=True)
        expect(group).to_be_visible()
        self.assertEqual(group.get_by_role("menuitemradio").count(), 7)
        self.assertEqual(group.get_by_role("menuitem").count(), 0)
        self.assertEqual(group.locator("[aria-checked=true]").count(), 1)
        self.press("End")
        expect(self.row("300%", "menuitemradio")).to_be_focused()
        self.press("ArrowDown")
        expect(self.row("Zoom In")).to_be_focused()
        shots = os.environ.get("OPENDRAFT_SCREENSHOTS")
        if shots:
            Path(shots).mkdir(parents=True, exist_ok=True)
            self.page.screenshot(path=str(Path(shots) / "keyboard-radio-group.png"))

    def test_typeahead_without_intl_segmenter(self):
        self.page.close()
        self.start_page(missing_segmenter=True)
        self.assertTrue(self.page.evaluate("typeof Intl.Segmenter==='undefined'"))
        self.fixture()
        self.press("a")
        expect(self.row("Alpha action")).to_be_focused()
        self.press("a")
        expect(self.row("Another action")).to_be_focused()
        self.press("Escape")
        self.press("Escape")
        self.page.evaluate("testI18n.setLanguage('hi')")
        self.page.wait_for_function("document.documentElement.lang==='hi'")
        self.page.locator("[data-menu-top=Story]").focus()
        self.press("ArrowDown")
        self.row("Typeahead fixture").focus()
        self.press("ArrowRight")
        self.page.locator(":focus").dispatch_event(
            "keydown", {"key": "क", "bubbles": True}
        )
        expect(self.row("किरण")).to_be_focused()
        self.page.locator(":focus").dispatch_event(
            "keydown", {"key": "ि", "bubbles": True}
        )
        self.page.locator(":focus").dispatch_event(
            "keydown", {"key": "त", "bubbles": True}
        )
        expect(self.row("किताब")).to_be_focused()
        self.press("Escape")
        expect(self.row("Typeahead fixture")).to_be_focused()
        self.assertEqual(self.page.evaluate("activations"), 0)

    def test_indic_typeahead_keeps_vowel_signs_and_ignores_an_isolated_mark(self):
        self.page.evaluate("testI18n.setLanguage('hi')")
        self.page.wait_for_function("document.documentElement.lang==='hi'")
        self.page.locator("[data-menu-top=Story]").focus()
        self.press("ArrowDown")
        self.row("Typeahead fixture").focus()
        self.press("ArrowRight")
        expect(self.row("कर्म")).to_be_focused()
        self.page.locator(":focus").dispatch_event(
            "keydown", {"key": "ि", "bubbles": True}
        )
        expect(self.row("कर्म")).to_be_focused()
        self.page.locator(":focus").dispatch_event(
            "keydown", {"key": "क", "bubbles": True}
        )
        expect(self.row("किरण")).to_be_focused()
        self.page.locator(":focus").dispatch_event(
            "keydown", {"key": "ि", "bubbles": True}
        )
        expect(self.row("किरण")).to_be_focused()
        self.page.locator(":focus").dispatch_event(
            "keydown", {"key": "त", "bubbles": True}
        )
        expect(self.row("किताब")).to_be_focused()
        self.page.locator(":focus").dispatch_event(
            "keydown", {"key": "क्ष", "bubbles": True}
        )
        expect(self.row("क्षमा")).to_be_focused()
        self.page.locator(":focus").dispatch_event(
            "keydown", {"key": "क्ष", "bubbles": True}
        )
        expect(self.row("क्षेत्र")).to_be_focused()
        self.page.locator(":focus").dispatch_event(
            "keydown", {"key": "क", "bubbles": True, "isComposing": True}
        )
        expect(self.row("क्षेत्र")).to_be_focused()
        self.assertEqual(self.page.evaluate("activations"), 0)

    def test_non_dialog_command_returns_to_its_originating_input(self):
        self.page.evaluate(
            "const input=document.createElement('input');input.id='menu-origin';document.body.append(input);input.focus()"
        )
        self.fixture()
        self.press("ArrowDown")
        self.press("Enter")
        expect(self.page.locator("#menu-origin")).to_be_focused()
        self.page.keyboard.type("x")
        expect(self.page.locator("#menu-origin")).to_have_value("x")
        self.assertEqual(self.page.evaluate("activations"), 1)
        self.page.evaluate("testStore.getState().setToolbarMode('hidden')")
        self.press("F10")
        self.fixture()
        self.press("ArrowDown")
        self.press("Enter")
        expect(self.page.locator("#menu-origin")).to_be_focused()
        self.assertEqual(self.page.evaluate("activations"), 2)

    def test_async_dialog_takes_focus_after_command_returns_to_origin(self):
        self.page.evaluate("window.holdSlowMenuDialog=true")
        self.open("Story")
        self.row("Typeahead fixture").focus()
        self.press("ArrowRight")
        self.press("End")
        self.press("Enter")
        expect(self.page.locator(".ProseMirror")).to_be_focused()
        self.page.evaluate("openSlowMenuDialog()")
        expect(
            self.page.get_by_role("button", name="Async dialog button")
        ).to_be_focused()

    def test_tab_and_shift_tab_leave_menu(self):
        for key in ["Tab", "Shift+Tab"]:
            self.fixture()
            self.press(key)
            self.assertEqual(self.page.locator(".menu-dropdown").count(), 0)
            self.assertFalse(
                self.page.evaluate(
                    "!!document.activeElement.closest('[role=menu], [role=menubar]')"
                )
            )

    def test_editor_selection_formatting_and_pointer_behavior(self):
        self.open("Format")
        self.press("s")
        expect(self.row("Style")).to_be_focused()
        self.press("ArrowRight")
        expect(self.row("Bold")).to_be_focused()
        self.press("Enter")
        self.page.wait_for_function("testEditor.isActive('bold')")
        self.assertEqual(
            self.page.evaluate(
                "({from:testEditor.state.selection.from,to:testEditor.state.selection.to})"
            ),
            {"from": 1, "to": 10},
        )
        self.assertEqual(
            self.page.locator(".ProseMirror strong").inner_text(), "Synthetic"
        )
        self.page.evaluate("testEditor.commands.undo()")
        self.assertEqual(self.page.locator(".ProseMirror strong").count(), 0)
        self.row("Format").click()
        self.row("Style").hover()
        self.row("Bold").click()
        self.assertEqual(
            self.page.locator(".ProseMirror strong").inner_text(), "Synthetic"
        )

    @needs_window_size
    def test_long_menu_submenus_show_and_stay_open(self):
        # Comfortable density on a laptop-height window: Format is taller than
        # the window, so its list scrolls. WebKit does not paint a fixed
        # flyout inside a scrolling box (it hit-tests it, so a click test
        # alone would pass), which left every submenu of a long menu blank in
        # the Mac and iPad apps. The flyout must be drawn outside the list.
        self.page.set_viewport_size({"width": 1200, "height": 520})
        self.page.evaluate("testStore.getState().setToolbarMode('comfortable')")
        self.row("Format").click()
        list_box = self.page.locator(".menu-dropdown-list")
        self.assertTrue(list_box.evaluate("el => el.scrollHeight > el.clientHeight"))
        self.row("Style").hover()
        style = self.page.locator(".menu-submenu.submenu-visible")
        expect(style).to_have_count(1)
        expect(style).to_be_visible()
        self.assertEqual(
            style.evaluate(
                "el => [!!el.closest('.menu-dropdown'), !!el.closest('.menu-dropdown-list')]"
            ),
            [True, False],
        )
        # The flyout sits beside its row, and is announced as its child.
        row_box = self.row("Style").bounding_box()
        box = style.bounding_box()
        self.assertLessEqual(abs(box["x"] - (row_box["x"] + row_box["width"])), 2)
        self.assertEqual(
            self.row("Style").get_attribute("aria-owns"), style.get_attribute("id")
        )
        # Clicking the row the hover opened leaves it open.
        self.row("Style").click()
        expect(style).to_be_visible()
        expect(self.row("Style")).to_have_attribute("aria-expanded", "true")
        # Heading for the flyout across the next row with a submenu does not
        # swap it for that row's submenu.
        alignment = self.row("Alignment").bounding_box()
        bold = self.row("Bold").bounding_box()
        self.page.mouse.move(
            alignment["x"] + alignment["width"] - 6,
            alignment["y"] + alignment["height"] / 2,
        )
        self.page.mouse.move(bold["x"] + 20, bold["y"] + bold["height"] / 2)
        self.page.wait_for_timeout(400)
        expect(self.row("Style")).to_have_attribute("aria-expanded", "true")
        expect(self.row("Alignment")).to_have_attribute("aria-expanded", "false")
        # Resting on another row does switch, after the pause.
        self.row("Alignment").hover()
        expect(self.row("Alignment")).to_have_attribute("aria-expanded", "true")
        expect(self.row("Style")).to_have_attribute("aria-expanded", "false")
        # The submenu's commands still run.
        self.row("Style").hover()
        self.row("Bold").click()
        self.assertEqual(
            self.page.locator(".ProseMirror strong").inner_text(), "Synthetic"
        )

    @needs_window_size
    def test_deeper_flyout_is_drawn_over_the_one_it_came_from(self):
        # A short, narrow window (a phone on its side): the third level has
        # to overlap the levels it came from. Flyouts are siblings in the
        # dropdown's frame, so the deeper one must still be drawn on top, or
        # its rows sit under its parent and a tap opens the parent's rows.
        self.page.set_viewport_size({"width": 914, "height": 411})
        self.row("Format").click()
        for label in ("AV Script", "Columns", "Column Width"):
            self.row(label).click()
            expect(self.row(label)).to_have_attribute("aria-expanded", "true")
        stack = self.page.evaluate("""() => {
            const open = [...document.querySelectorAll('.menu-submenu.submenu-visible')];
            const depth = (s) => { let d = 0; for (let o = s; o; d++) {
              const row = document.getElementById(o.dataset.menuOwner);
              o = row && row.closest('.menu-submenu'); } return d; };
            open.sort((a, b) => depth(a) - depth(b));
            const deepest = open[open.length - 1], r = deepest.getBoundingClientRect();
            const covered = [];
            for (const fy of [0.1, 0.5, 0.9]) for (const fx of [0.1, 0.5, 0.9]) {
              const x = r.left + r.width * fx, y = r.top + r.height * fy;
              const hit = document.elementFromPoint(x, y);
              if (!hit || !deepest.contains(hit)) covered.push([Math.round(x), Math.round(y)]);
            }
            return {levels: open.length, covered};
        }""")
        self.assertEqual(stack, {"levels": 3, "covered": []})

    def test_pointer_switches_menus_and_escape_closes_them(self):
        dropdown = self.page.locator(".menu-dropdown")
        # With File open, the pointer reaches Help over its trigger: the hover
        # opens Help and the click must not close it again.
        self.row("File").click()
        expect(dropdown).to_contain_text("New Script")
        self.row("Help").click()
        expect(dropdown).to_have_count(1)
        expect(dropdown).to_contain_text("User Manual")
        # A second click on the open menu's trigger still closes it.
        self.row("Help").click()
        expect(dropdown).to_have_count(0)
        # Leaving a trigger opened by hover and coming back is a fresh click.
        self.row("File").click()
        self.row("Help").hover()
        expect(dropdown).to_contain_text("User Manual")
        self.page.mouse.move(700, 600)
        self.row("Help").click()
        expect(dropdown).to_have_count(0)
        # Escape closes a menu the pointer opened, leaving the script's
        # selection and focus where they were.
        self.row("Edit").click()
        expect(dropdown).to_have_count(1)
        self.press("Escape")
        expect(dropdown).to_have_count(0)
        self.assertEqual(
            self.page.evaluate(
                "({from:testEditor.state.selection.from,to:testEditor.state.selection.to})"
            ),
            {"from": 1, "to": 10},
        )
        self.row("Help").click()
        expect(dropdown).to_contain_text("User Manual")

    def test_hidden_toolbar_fab_and_layout_changes(self):
        self.page.evaluate("testStore.getState().setToolbarMode('hidden')")
        fab = self.page.get_by_role("button", name="Application menu", exact=True)
        fab.wait_for()
        self.press("F10")
        expect(self.row("File")).to_be_focused()
        self.press("ArrowDown")
        self.press("Escape")
        expect(self.row("File")).to_be_focused()
        self.press("Escape")
        expect(fab).to_be_focused()
        expect(fab).to_have_attribute("aria-expanded", "false")
        self.press("Space")
        expect(self.row("File")).to_be_focused()
        self.press("ArrowDown")
        self.press("Tab")
        expect(fab).to_have_attribute("aria-expanded", "false")
        self.assertEqual(self.page.locator(".menu-dropdown").count(), 0)
        fab.focus()
        self.press("Enter")
        expect(self.row("File")).to_be_focused()
        self.page.evaluate("testStore.getState().setToolbarMode('compact')")
        expect(self.row("File")).to_be_focused()

    def test_dialog_focus_and_return(self):
        self.open("File")
        self.press("p")
        expect(self.row("Page Setup…")).to_be_focused()
        self.press("Enter")
        self.page.wait_for_function(
            "!!document.activeElement.closest('.dialog-overlay')"
        )
        self.page.get_by_role("button", name="Cancel", exact=True).focus()
        self.press("Enter")
        expect(self.row("File")).to_be_focused()

    def test_locale_change_and_removed_plugin_recover_focus(self):
        self.fixture()
        self.page.evaluate("testRegistry.unregister('keyboard-fixture')")
        # Registry notifications schedule a React commit. Escape sent before
        # removal closes the old child menu, rather than the remaining root.
        expect(self.row("Keyboard fixture")).to_have_count(0)
        expect(
            self.page.locator('[role="menu"]:visible [role="menuitem"]:focus')
        ).to_have_count(1)
        self.press("Escape")
        expect(self.row("Story")).to_be_focused()
        self.open("View")
        self.press("t")
        self.press("ArrowRight")
        self.page.evaluate("testI18n.setLanguage('fr')")
        self.page.wait_for_function("document.documentElement.lang === 'fr'")
        self.assertTrue(self.page.locator(":focus").is_visible())
        self.assertEqual(
            self.page.locator('[role=menubar] > [tabindex="0"]').count(), 1
        )

    def test_mobile_and_rtl_nested_navigation(self):
        # With a touch screen a window this small is a phone, whose 3.0 bars have
        # the menus behind the round button. Classic keeps them along the top.
        self.classic()
        self.page.set_viewport_size({"width": 390, "height": 844})
        self.fixture()
        expect(self.row("Disabled action")).to_be_focused()
        self.press("End")
        self.press("ArrowRight")
        self.press("ArrowRight")
        expect(self.row("Final action")).to_be_focused()
        self.assertEqual(
            self.page.locator(":focus").evaluate(
                "el=>getComputedStyle(el.parentElement).position"
            ),
            "static",
        )
        self.press("Escape")
        self.press("Escape")
        self.press("Escape")
        self.press("Escape")
        self.page.set_viewport_size({"width": 1440, "height": 1000})
        self.page.evaluate("document.documentElement.dir='rtl'")
        self.open("Story")
        self.press("k")
        self.press("ArrowLeft")
        expect(self.row("Disabled action")).to_be_focused()
        self.press("End")
        self.press("ArrowLeft")
        expect(self.row("Further menu")).to_be_focused()
        self.press("ArrowRight")
        expect(self.row("Deeper menu")).to_be_focused()

    def test_project_screens_bar_runs_file_commands_in_the_editor(self):
        self.open("File")
        self.press("m")
        expect(self.row("Manage Projects…")).to_be_focused()
        self.press("Enter")
        self.page.wait_for_url("**/projects")
        bar = self.page.locator(".project-screen > .menu-bar")
        expect(bar.locator(".menu-bar-brand")).to_have_text("OpenDraft")
        self.assertEqual(
            bar.locator("[role=menubar] > [role=menuitem]").all_inner_texts(),
            ["File", "Help"],
        )
        self.open("File")
        expect(self.row("New Script")).to_be_focused()
        expect(self.row("Manage Projects…")).to_have_count(0)
        self.press("Escape")
        self.open("Help")
        self.press("a")
        self.press("Enter")
        expect(self.page.locator(".dialog-overlay")).to_be_visible()
        self.assertTrue(self.page.url.endswith("/projects"))
        self.page.get_by_role("button", name="Close", exact=True).click()
        self.open("File")
        self.press("o")
        expect(self.row("Open Script…")).to_be_focused()
        self.press("Enter")
        # The editor opens and runs the command once, keeping the open script.
        self.page.locator(".editor-main").wait_for()
        expect(self.page.locator(".ProseMirror")).to_contain_text(
            "Synthetic keyboard selection"
        )
        self.page.wait_for_function("testStore.getState().openFileOpen")
        self.assertIsNone(
            self.page.evaluate("testStore.getState().pendingAppCommand")
        )

    def test_project_view_project_menu_exports_and_opens_properties(self):
        # The open project's own commands live in the Project menu (the same
        # list as the header's Project ▾); File keeps the app-wide commands.
        project = {
            "id": "keyboard-project",
            "name": "Keyboard Project",
            "created_at": "2026-01-01T00:00:00Z",
            "updated_at": "2026-01-01T00:00:00Z",
            "properties": {},
            "color": "",
            "pinned": False,
            "sort_order": 0,
        }

        def projects_api(route):
            path = urlparse(route.request.url).path
            if path.rstrip("/") == "/api/projects/keyboard-project":
                route.fulfill(json=project)
            else:
                # Scripts, versions, links: an empty project.
                route.fulfill(json=[])

        self.page.route(re.compile(r"^http://127\.0\.0\.1:\d+/api/projects/"), projects_api)
        base = os.environ.get("OPENDRAFT_TEST_URL", "http://127.0.0.1:5173/")
        self.page.goto(base.rstrip("/") + "/project/keyboard-project")
        self.page.locator(".project-view-header").wait_for()
        self.open("File")
        expect(self.row("New Script")).to_be_focused()
        expect(self.row("Export Project as ZIP…")).to_have_count(0)
        self.press("Escape")
        self.open("Project")
        expect(self.row("Project Properties…")).to_be_focused()
        expect(self.row("Export Project as ZIP…")).to_be_visible()
        self.row("Project Properties…").click()
        expect(
            self.page.locator(".dialog-header", has_text="Project Properties")
        ).to_be_visible()
        self.page.get_by_role("button", name="Cancel", exact=True).click()
        self.open("Project")
        self.row("Export Project as ZIP…").click()
        dialog = self.page.get_by_role("dialog", name="Export Project")
        save = dialog.get_by_role("button", name="Save Archive…")
        expect(save).to_be_enabled()
        with self.page.expect_download() as download:
            save.click()
        self.assertEqual(download.value.suggested_filename, "Keyboard Project.zip")
        self.assertEqual(self.errors, [])

if __name__ == "__main__":
    unittest.main(verbosity=2)
