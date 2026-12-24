//! Drives the preview handler the way Explorer's preview pane does. The ignored test
//! does the same with an installed copy, in the process Windows runs it in:
//! `cargo test --test explorer -- --ignored`.
#![cfg(target_os = "windows")]

use opendraft_preview as _;
use std::ffi::c_void;
use windows::core::{w, Interface, GUID, HRESULT, HSTRING, PCWSTR, PWSTR};
use windows::Win32::Foundation::{COLORREF, HWND, LPARAM, RECT, WPARAM};
use windows::Win32::System::Com::{
    CLSIDFromString, CoCreateInstance, CoInitializeEx, IAgileObject, IClassFactory, CLSCTX_LOCAL_SERVER, COINIT_APARTMENTTHREADED,
};
use windows::Win32::UI::Shell::PropertiesSystem::IInitializeWithStream;
use windows::Win32::UI::Shell::{
    AssocQueryStringW, IPreviewHandler, IPreviewHandlerVisuals, SHCreateMemStream, ASSOCF_NONE, ASSOCSTR_SHELLEXTENSION,
};
use windows::Win32::UI::WindowsAndMessaging::*;

const CLSID: GUID = GUID::from_u128(0xCFBBF984_DCF2_409A_B2E4_116BA66C01D9);

// What Windows itself calls in the DLL.
extern "system" {
    fn DllGetClassObject(class: *const GUID, interface: *const GUID, object: *mut *mut c_void) -> HRESULT;
}

fn handler() -> IPreviewHandler {
    unsafe {
        let _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
        let mut factory = std::ptr::null_mut();
        DllGetClassObject(&CLSID, &IClassFactory::IID, &mut factory).ok().unwrap();
        IClassFactory::from_raw(factory).CreateInstance(None).unwrap()
    }
}

fn pane(width: i32, height: i32) -> (HWND, RECT) {
    let style = WS_OVERLAPPEDWINDOW | WS_VISIBLE;
    let window = unsafe {
        CreateWindowExW(WS_EX_TOPMOST, w!("STATIC"), None, style, 0, 0, width, height, None, None, None, None).unwrap()
    };
    let mut rect = RECT::default();
    unsafe { GetClientRect(window, &mut rect).unwrap() };
    (window, rect)
}

fn text_of(window: HWND) -> String {
    unsafe {
        let length = SendMessageW(window, WM_GETTEXTLENGTH, None, None).0 as usize;
        let mut text = vec![0u16; length + 1];
        SendMessageW(window, WM_GETTEXT, Some(WPARAM(text.len())), Some(LPARAM(text.as_mut_ptr() as isize)));
        String::from_utf16_lossy(&text[..length])
    }
}

/// Lets the window paint, and holds it open to look at with PREVIEW_HOLD=<ms>.
fn pump() {
    let hold = std::env::var("PREVIEW_HOLD").ok().and_then(|ms| ms.parse().ok()).unwrap_or(0u64);
    let end = std::time::Instant::now() + std::time::Duration::from_millis(hold);
    let mut message = MSG::default();
    loop {
        while unsafe { PeekMessageW(&mut message, None, 0, 0, PM_REMOVE) }.as_bool() {
            unsafe { DispatchMessageW(&message) };
        }
        if std::time::Instant::now() >= end {
            return;
        }
        std::thread::sleep(std::time::Duration::from_millis(10));
    }
}

#[test]
fn shows_a_script_in_the_preview_pane() {
    show_a_script(handler());
}

#[test]
#[ignore = "needs OpenDraft installed"]
fn installed_copy_shows_a_script() {
    let _ = unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED) };
    for extension in ["odraft", "fdx", "fountain", "fadein", "highland", "osf", "wdz", "celtx"] {
        let mut found = [0u16; 64];
        let mut length = found.len() as u32;
        unsafe {
            AssocQueryStringW(
                ASSOCF_NONE,
                ASSOCSTR_SHELLEXTENSION,
                &HSTRING::from(format!(".{extension}")),
                w!("{8895b1c6-b41f-4c1c-a562-0d564250836f}"),
                Some(PWSTR(found.as_mut_ptr())),
                &mut length,
            )
            .ok()
            .unwrap_or_else(|error| panic!(".{extension}: {error}"));
            assert_eq!(CLSIDFromString(PCWSTR(found.as_ptr())).unwrap(), CLSID, ".{extension}");
        }
    }
    show_a_script(unsafe { CoCreateInstance(&CLSID, None, CLSCTX_LOCAL_SERVER) }.unwrap());
}

fn show_a_script(handler: IPreviewHandler) {
    let mut script = std::fs::read(concat!(env!("CARGO_MANIFEST_DIR"), "/tests/fixtures/script.fountain")).unwrap();
    // Well past the 32,000 characters a rich-text control holds unless told.
    script.extend("\n\nA long walk home.".repeat(5_000).into_bytes());
    script.extend(b"\n\nThe very last line.");

    let (window, rect) = pane(760, 900);
    let t = std::time::Instant::now();
    unsafe {
        let stream = SHCreateMemStream(Some(&script)).unwrap();
        handler.cast::<IInitializeWithStream>().unwrap().Initialize(&stream, 0).unwrap();
        eprintln!("{:?} Initialize(st", t.elapsed());
        handler.SetWindow(window, &rect).unwrap();
        eprintln!("{:?} SetWindow(wind", t.elapsed());
        handler.DoPreview().unwrap();
        eprintln!("{:?} DoPreview().un", t.elapsed());
        pump();

        let edit = GetWindow(window, GW_CHILD).unwrap();
        let mut process = 0;
        let thread = GetWindowThreadProcessId(edit, Some(&mut process));
        let mut class = [0u16; 64];
        let n = GetClassNameW(edit, &mut class);
        eprintln!("{} {process} {thread} own {}", String::from_utf16_lossy(&class[..n as usize]), std::process::id());
        for message in [WM_NULL, WM_GETTEXTLENGTH, 0x043D] {
            let mut answer = 0;
            let ok = SendMessageTimeoutW(edit, message, WPARAM(0), LPARAM(0), SMTO_NORMAL, 3000, Some(&mut answer));
            eprintln!("{:?} message {message:x} {} {answer} {:?}", t.elapsed(), ok.0, windows::core::Error::from_win32());
        }
        let text = text_of(edit);
        eprintln!("{:?} let text = tex", t.elapsed());
        for expected in ["THE LAST TRAIN", "INT. STATION - NIGHT", "MARA (O.S.)", "{Café} — naïve.", "We should stay.", "The very last line."] {
            assert!(text.contains(expected), "{expected} is missing from: {}", &text[..text.len().min(3_000)]);
        }
        assert!(!text.contains("\\par"));

        // Narrower, then dark: the same script again, not a second copy.
        let narrow = RECT { right: 300, ..rect };
        handler.SetRect(&narrow).unwrap();
        eprintln!("{:?} SetRect(narro", t.elapsed());
        let visuals: IPreviewHandlerVisuals = handler.cast().unwrap();
        visuals.SetBackgroundColor(COLORREF(0x201F1E)).unwrap();
        visuals.SetTextColor(COLORREF(0xEEEEEE)).unwrap();
        eprintln!("{:?} SetTextColor(C", t.elapsed());
        pump();
        let again = text_of(edit);
        assert_eq!(again.matches("THE LAST TRAIN").count(), 1);
        assert!(again.contains("The very last line."));

        handler.Unload().unwrap();
        assert!(!IsWindow(Some(edit)).as_bool());
        assert!(handler.DoPreview().is_err());
        DestroyWindow(window).unwrap();
    }
}

/// An agile object is called on whatever thread a call arrives on, and in
/// Windows' preview process its window then hangs.
#[test]
fn stays_on_its_own_thread() {
    assert!(handler().cast::<IAgileObject>().is_err());
}

#[test]
fn refuses_what_is_not_a_script() {
    let stream = unsafe { SHCreateMemStream(Some(b"PK\x03\x04 not a zip")) }.unwrap();
    let initialize: IInitializeWithStream = handler().cast().unwrap();
    assert!(unsafe { initialize.Initialize(&stream, 0) }.is_err());
}
