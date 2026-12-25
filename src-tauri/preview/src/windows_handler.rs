//! The Explorer preview handler: a COM object Windows loads into its own
//! preview process (prevhost.exe) and gives a window to fill. The installers
//! register it (nsis-hooks.nsh, preview.wxs).
//!
//! The script is shown in a rich-text control, which every Windows has and
//! which scrolls, selects and copies by itself.

use crate::{parse, to_rtf, Script, MAX_BYTES};
use std::cell::{Cell, RefCell};
use std::ffi::c_void;
use std::sync::atomic::{AtomicU32, Ordering};
use windows::core::{implement, w, Error, IUnknown, Interface, Ref, Result, BOOL, GUID, HRESULT};
use windows::Win32::Foundation::*;
use windows::Win32::Graphics::Gdi::{GetSysColor, InvalidateRect, COLOR_WINDOW, COLOR_WINDOWTEXT, LOGFONTW};
use windows::Win32::System::Com::{IClassFactory, IClassFactory_Impl, IStream};
use windows::Win32::System::LibraryLoader::{LoadLibraryExW, LOAD_LIBRARY_SEARCH_SYSTEM32};
use windows::Win32::System::Ole::{IObjectWithSite, IObjectWithSite_Impl, IOleWindow, IOleWindow_Impl};
use windows::Win32::UI::Controls::RichEdit::*;
use windows::Win32::UI::Controls::{EM_GETFIRSTVISIBLELINE, EM_LINEINDEX, EM_LINESCROLL, EM_SETRECT};
use windows::Win32::UI::HiDpi::GetDpiForWindow;
use windows::Win32::UI::Input::KeyboardAndMouse::{GetFocus, SetFocus};
use windows::Win32::UI::Shell::PropertiesSystem::{IInitializeWithStream, IInitializeWithStream_Impl};
use windows::Win32::UI::Shell::{
    IPreviewHandler, IPreviewHandlerFrame, IPreviewHandlerVisuals, IPreviewHandlerVisuals_Impl, IPreviewHandler_Impl,
};
use windows::Win32::UI::WindowsAndMessaging::*;

/// {CFBBF984-DCF2-409A-B2E4-116BA66C01D9}, as the installers register it.
const CLSID: GUID = GUID::from_u128(0xCFBBF984_DCF2_409A_B2E4_116BA66C01D9);

const TWIPS_PER_INCH: i32 = 1440;
const TEXT_WIDTH: i32 = 6 * TWIPS_PER_INCH;
/// The text is laid out again when the pane changes by this much, not at
/// every pixel of a drag.
const WIDTH_STEP: i32 = TWIPS_PER_INCH / 4;

/// Objects and locks Windows still holds; the DLL stays loaded while any are.
static HELD: AtomicU32 = AtomicU32::new(0);

/// Not agile: COM must bring every call to the thread that made the object. By
/// default the crate lets calls in on any thread, and the control would then
/// belong to one that never reads its messages.
#[implement(IPreviewHandler, IPreviewHandlerVisuals, IInitializeWithStream, IObjectWithSite, IOleWindow, Agile = false)]
struct PreviewHandler {
    script: RefCell<Option<Script>>,
    site: RefCell<Option<IUnknown>>,
    parent: Cell<HWND>,
    rect: Cell<RECT>,
    edit: Cell<HWND>,
    /// The text width laid out for, in twips; 0 before the first time.
    width: Cell<i32>,
    background: Cell<COLORREF>,
    text_color: Cell<COLORREF>,
}

impl PreviewHandler {
    fn new() -> PreviewHandler {
        HELD.fetch_add(1, Ordering::SeqCst);
        let system_color = |index| COLORREF(unsafe { GetSysColor(index) });
        PreviewHandler {
            script: RefCell::new(None),
            site: RefCell::new(None),
            parent: Cell::default(),
            rect: Cell::default(),
            edit: Cell::default(),
            width: Cell::new(0),
            background: Cell::new(system_color(COLOR_WINDOW)),
            text_color: Cell::new(system_color(COLOR_WINDOWTEXT)),
        }
    }

    fn send(&self, message: u32, wparam: usize, lparam: isize) -> isize {
        unsafe { SendMessageW(self.edit.get(), message, Some(WPARAM(wparam)), Some(LPARAM(lparam))).0 }
    }

    /// Fit the control to the pane, and the script to the control.
    fn arrange(&self) -> Result<()> {
        let edit = self.edit.get();
        if edit.is_invalid() {
            return Ok(());
        }
        let pane = self.rect.get();
        let (pane_width, pane_height) = (pane.right - pane.left, pane.bottom - pane.top);
        unsafe { MoveWindow(edit, pane.left, pane.top, pane_width, pane_height, true)? };

        let dpi = unsafe { GetDpiForWindow(edit) }.max(96) as i32;
        let mut client = RECT::default();
        unsafe { GetClientRect(edit, &mut client)? };
        let margin = dpi / 8;
        let available = (client.right - 2 * margin).max(1) * TWIPS_PER_INCH / dpi;
        let width = (available / WIDTH_STEP * WIDTH_STEP).clamp(WIDTH_STEP, TEXT_WIDTH);

        let text_width = if width == TEXT_WIDTH { TEXT_WIDTH * dpi / TWIPS_PER_INCH } else { client.right - 2 * margin };
        let left = (client.right - text_width) / 2;
        let text = RECT { left, top: margin, right: left + text_width, bottom: client.bottom };
        self.redraw_once(|| {
            self.send(EM_SETRECT, 0, &text as *const RECT as isize);
            if self.width.replace(width) != width {
                self.show();
            }
        });
        Ok(())
    }

    /// Lay the script out, keeping the line at the top of the pane in place.
    fn show(&self) {
        let script = self.script.borrow();
        let Some(script) = script.as_ref() else { return };
        let rgb = |COLORREF(color)| (color as u8, (color >> 8) as u8, (color >> 16) as u8);
        let (text, background) = (rgb(self.text_color.get()), rgb(self.background.get()));
        let rtf = to_rtf(script, self.width.get() as u32, text, background) + "\0";

        let first_line = self.send(EM_GETFIRSTVISIBLELINE, 0, 0);
        let first_character = self.send(EM_LINEINDEX, first_line as usize, 0);
        self.send(EM_SETBKGNDCOLOR, 0, self.background.get().0 as isize);
        let options = SETTEXTEX { flags: ST_DEFAULT, codepage: 0 };
        self.send(EM_SETTEXTEX, &options as *const SETTEXTEX as usize, rtf.as_ptr() as isize);
        if first_line > 0 {
            let line = self.send(EM_EXLINEFROMCHAR, 0, first_character);
            self.send(EM_LINESCROLL, 0, line - self.send(EM_GETFIRSTVISIBLELINE, 0, 0));
        }
    }

    fn redraw_once(&self, change: impl FnOnce()) {
        self.send(WM_SETREDRAW, 0, 0);
        change();
        self.send(WM_SETREDRAW, 1, 0);
        let _ = unsafe { InvalidateRect(Some(self.edit.get()), None, true) };
    }

    fn recolor(&self) {
        if !self.edit.get().is_invalid() {
            self.redraw_once(|| self.show());
        }
    }

    fn close(&self) {
        let edit = self.edit.take();
        if !edit.is_invalid() {
            let _ = unsafe { DestroyWindow(edit) };
        }
        self.width.set(0);
    }
}

impl Drop for PreviewHandler {
    fn drop(&mut self) {
        self.close();
        HELD.fetch_sub(1, Ordering::SeqCst);
    }
}

impl IInitializeWithStream_Impl for PreviewHandler_Impl {
    fn Initialize(&self, stream: Ref<IStream>, _mode: u32) -> Result<()> {
        let bytes = read_all(stream.ok()?)?;
        // This is the system's process: a file that trips the reader up shows
        // Windows' own "can't be previewed" message instead of ending it.
        let script = std::panic::catch_unwind(|| parse(&bytes));
        let Ok(Ok(script)) = script else {
            return Err(E_FAIL.into());
        };
        self.script.replace(Some(script));
        Ok(())
    }
}

fn read_all(stream: &IStream) -> Result<Vec<u8>> {
    let mut bytes = Vec::new();
    let mut chunk = vec![0u8; 64 * 1024];
    loop {
        let mut read = 0;
        unsafe { stream.Read(chunk.as_mut_ptr().cast(), chunk.len() as u32, Some(&mut read)).ok()? };
        if read == 0 {
            return Ok(bytes);
        }
        bytes.extend_from_slice(&chunk[..read as usize]);
        if bytes.len() > MAX_BYTES {
            return Err(E_FAIL.into());
        }
    }
}

impl IPreviewHandler_Impl for PreviewHandler_Impl {
    fn SetWindow(&self, parent: HWND, rect: *const RECT) -> Result<()> {
        self.parent.set(parent);
        if !self.edit.get().is_invalid() {
            unsafe { SetParent(self.edit.get(), Some(parent))? };
        }
        self.SetRect(rect)
    }

    fn SetRect(&self, rect: *const RECT) -> Result<()> {
        self.rect.set(*unsafe { rect.as_ref() }.ok_or(Error::from(E_POINTER))?);
        self.arrange()
    }

    fn DoPreview(&self) -> Result<()> {
        if self.script.borrow().is_none() || self.parent.get().is_invalid() {
            return Err(E_FAIL.into());
        }
        self.close();
        let style = WS_CHILD | WS_VISIBLE | WS_VSCROLL | WINDOW_STYLE((ES_MULTILINE | ES_READONLY) as u32);
        let edit = unsafe {
            LoadLibraryExW(w!("Msftedit.dll"), None, LOAD_LIBRARY_SEARCH_SYSTEM32)?;
            CreateWindowExW(
                WINDOW_EX_STYLE(0), MSFTEDIT_CLASS, None, style, 0, 0, 0, 0, Some(self.parent.get()), None, None, None,
            )?
        };
        self.edit.set(edit);
        // Without this the control stops at 32,000 characters.
        self.send(EM_EXLIMITTEXT, 0, i32::MAX as isize - 1);
        self.arrange()
    }

    fn Unload(&self) -> Result<()> {
        self.close();
        self.script.take();
        Ok(())
    }

    fn SetFocus(&self) -> Result<()> {
        unsafe { SetFocus(Some(self.edit.get())) }.map(|_| ())
    }

    fn QueryFocus(&self) -> Result<HWND> {
        let focus = unsafe { GetFocus() };
        if focus.is_invalid() { Err(Error::from_win32()) } else { Ok(focus) }
    }

    /// Keys such as Tab belong to Explorer.
    fn TranslateAccelerator(&self, message: *const MSG) -> Result<()> {
        let frame = self.site.borrow().as_ref().and_then(|site| site.cast::<IPreviewHandlerFrame>().ok());
        match frame {
            Some(frame) => unsafe { frame.TranslateAccelerator(message) },
            None => Err(Error::from_hresult(S_FALSE)),
        }
    }
}

impl IPreviewHandlerVisuals_Impl for PreviewHandler_Impl {
    fn SetBackgroundColor(&self, color: COLORREF) -> Result<()> {
        self.background.set(color);
        self.recolor();
        Ok(())
    }

    /// A screenplay is set in Courier whatever Explorer uses.
    fn SetFont(&self, _font: *const LOGFONTW) -> Result<()> {
        Ok(())
    }

    fn SetTextColor(&self, color: COLORREF) -> Result<()> {
        self.text_color.set(color);
        self.recolor();
        Ok(())
    }
}

impl IObjectWithSite_Impl for PreviewHandler_Impl {
    fn SetSite(&self, site: Ref<IUnknown>) -> Result<()> {
        self.site.replace(site.cloned());
        Ok(())
    }

    fn GetSite(&self, iid: *const GUID, out: *mut *mut c_void) -> Result<()> {
        match self.site.borrow().as_ref() {
            Some(site) => unsafe { site.query(iid, out).ok() },
            None => Err(E_FAIL.into()),
        }
    }
}

impl IOleWindow_Impl for PreviewHandler_Impl {
    fn GetWindow(&self) -> Result<HWND> {
        Ok(self.edit.get())
    }

    fn ContextSensitiveHelp(&self, _enter: BOOL) -> Result<()> {
        Err(E_NOTIMPL.into())
    }
}

#[implement(IClassFactory, Agile = false)]
struct Factory;

impl IClassFactory_Impl for Factory_Impl {
    fn CreateInstance(&self, outer: Ref<IUnknown>, iid: *const GUID, out: *mut *mut c_void) -> Result<()> {
        if outer.is_some() {
            return Err(CLASS_E_NOAGGREGATION.into());
        }
        let handler: IUnknown = PreviewHandler::new().into();
        unsafe { handler.query(iid, out).ok() }
    }

    fn LockServer(&self, lock: BOOL) -> Result<()> {
        if lock.as_bool() {
            HELD.fetch_add(1, Ordering::SeqCst);
        } else {
            HELD.fetch_sub(1, Ordering::SeqCst);
        }
        Ok(())
    }
}

/// # Safety
/// Called by COM, with valid pointers.
#[no_mangle]
unsafe extern "system" fn DllGetClassObject(class: *const GUID, iid: *const GUID, out: *mut *mut c_void) -> HRESULT {
    if class.is_null() || iid.is_null() || out.is_null() {
        return E_POINTER;
    }
    *out = std::ptr::null_mut();
    if *class != CLSID {
        return CLASS_E_CLASSNOTAVAILABLE;
    }
    let factory: IUnknown = Factory.into();
    factory.query(iid, out)
}

#[no_mangle]
extern "system" fn DllCanUnloadNow() -> HRESULT {
    if HELD.load(Ordering::SeqCst) == 0 { S_OK } else { S_FALSE }
}
