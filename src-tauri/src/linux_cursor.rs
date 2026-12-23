//! A themed arrow for every window under X11 (#492).
//!
//! WebKitGTK shows the ordinary arrow by setting *no* cursor on the web view
//! (`Cursor::Type::Pointer` is a null `GdkCursor`), and Tao sets one on the
//! toplevel only for undecorated or Wayland windows. Under X11 nothing in the
//! window then has a cursor, so it falls through to whatever the X server shows
//! for a window without one. KWin draws the user's theme there; xwayland-satellite
//! (Niri) and other bare X servers show the small core cursor. Text, links and
//! buttons ask for a named cursor, which is themed, so the cursor switched
//! between the two as it moved across the app.
//!
//! The AppImage always runs under X11 (linuxdeploy's GTK hook sets
//! `GDK_BACKEND=x11`), so it met this on every Wayland desktop that bridges X11
//! itself. Giving each toplevel the themed `default` cursor means the web view's
//! "no cursor" resolves to it. Wayland windows already get a themed default from
//! GDK and are left alone.
use gtk::prelude::*;

/// Name of the cursor set on the toplevel: the CSS / freedesktop arrow.
const ARROW: &str = "default";

/// Give `window` the theme's arrow, now if it is realized and again whenever it
/// is (re)realized. Does nothing on a display other than X11. Call once per
/// window, on GTK's main thread.
pub fn use_themed_arrow(window: &impl IsA<gtk::Window>) {
    let window = window.as_ref();
    if !is_x11(window) {
        return;
    }
    if window.is_realized() {
        apply(window);
    }
    window.connect_realize(|realized| apply(realized));
}

fn is_x11(window: &gtk::Window) -> bool {
    window.display().type_().name() == "GdkX11Display"
}

fn apply(window: &gtk::Window) {
    let Some(gdk_window) = window.window() else {
        eprintln!("[cursor] Window realized without a GDK window; cursor left as is");
        return;
    };
    match gtk::gdk::Cursor::from_name(&window.display(), ARROW) {
        Some(cursor) => gdk_window.set_cursor(Some(&cursor)),
        None => eprintln!("[cursor] No '{ARROW}' cursor on this display; leaving the X server's"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tauri_runtime_wry::tao::{
        event_loop::EventLoopBuilder,
        platform::unix::{EventLoopBuilderExtUnix, WindowExtUnix},
        window::WindowBuilder,
    };

    // Needs an X server: a headless `cargo test --lib` skips it, and
    // test-script/check-linux-titlebar.sh runs it under Xvfb.
    #[test]
    #[ignore = "requires X11; test.yml runs this explicitly under Xvfb"]
    fn real_tao_x11_window_gets_the_arrow() {
        let event_loop = EventLoopBuilder::<()>::new().with_any_thread(true).build();
        // Hidden like OpenDraft's windows are until placed: not realized yet.
        let window = WindowBuilder::new()
            .with_visible(false)
            .build(&event_loop)
            .expect("create real Tao X11 window");
        let native = window.gtk_window();
        assert_eq!(native.display().type_().name(), "GdkX11Display");
        let before = native.window().and_then(|w| w.cursor());
        assert!(
            before.is_none(),
            "Tao gives a decorated X11 window no cursor of its own"
        );

        use_themed_arrow(native);
        native.realize();
        assert!(
            native.window().and_then(|w| w.cursor()).is_some(),
            "the toplevel has the arrow, so the web view's unset cursor resolves to it"
        );
    }
}
