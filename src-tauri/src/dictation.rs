//! Native mobile recognition. Each session owns its callbacks, including permission prompts.
#[tauri::command]
pub fn dictation_native_start(
    id: String,
    language: String,
    names: Option<Vec<String>>,
) -> Result<(), String> {
    if id.is_empty() || id.len() > 80 || language.len() > 40 {
        return Err("Invalid speech session".into());
    }
    call(
        "start",
        &id,
        &language,
        &name_list(names.unwrap_or_default()),
    )
    .map(|_| ())
}
#[tauri::command]
pub fn dictation_native_stop(id: String) -> Result<(), String> {
    call("stop", &id, "", "").map(|_| ())
}
#[tauri::command]
pub fn dictation_native_cancel(id: String) -> Result<(), String> {
    call("cancel", &id, "", "").map(|_| ())
}
#[tauri::command]
pub fn dictation_native_poll(id: String) -> Result<serde_json::Value, String> {
    let json = call("poll", &id, "", "")?.unwrap_or_else(|| "[]".into());
    serde_json::from_str(&json).map_err(|e| format!("Invalid device speech response: {e}"))
}
/// The script's names, one per line. Apple asks for no more than 100 phrases.
fn name_list(names: Vec<String>) -> String {
    names
        .iter()
        .map(|name| name.replace(['\0', '\n', '\r'], " ").trim().to_owned())
        .filter(|name| !name.is_empty())
        .take(100)
        .collect::<Vec<_>>()
        .join("\n")
}
// The names stay out of Android's speech dialog: its provider may send them away.
#[cfg(target_os = "android")]
fn call(action: &str, id: &str, language: &str, _names: &str) -> Result<Option<String>, String> {
    let value = match action {
        "start" => crate::android_static_call("dictationStart", &[id, language])?,
        "stop" | "cancel" => crate::android_static_call("dictationStop", &[id])?,
        _ => crate::android_static_call("dictationPoll", &[id])?,
    };
    if action != "poll" {
        if let Some(ref error) = value {
            return Err(error.clone());
        }
    }
    Ok(value)
}
#[cfg(target_os = "ios")]
fn call(action: &str, id: &str, language: &str, names: &str) -> Result<Option<String>, String> {
    use std::ffi::{CStr, CString};
    extern "C" {
        fn ios_dictation_start(
            id: *const std::ffi::c_char,
            language: *const std::ffi::c_char,
            names: *const std::ffi::c_char,
        );
        fn ios_dictation_stop(id: *const std::ffi::c_char);
        fn ios_dictation_cancel(id: *const std::ffi::c_char);
        fn ios_dictation_poll(id: *const std::ffi::c_char) -> *mut std::ffi::c_char;
        fn ios_free_string(ptr: *mut std::ffi::c_char);
    }
    let id = CString::new(id).map_err(|_| "Invalid speech session")?;
    let lang = CString::new(language).map_err(|_| "Invalid speech language")?;
    let names = CString::new(names).map_err(|_| "Invalid speech names")?;
    unsafe {
        match action {
            "start" => {
                ios_dictation_start(id.as_ptr(), lang.as_ptr(), names.as_ptr());
                Ok(None)
            }
            "stop" => {
                ios_dictation_stop(id.as_ptr());
                Ok(None)
            }
            "cancel" => {
                ios_dictation_cancel(id.as_ptr());
                Ok(None)
            }
            _ => {
                let ptr = ios_dictation_poll(id.as_ptr());
                if ptr.is_null() {
                    return Ok(None);
                }
                let result = CStr::from_ptr(ptr).to_string_lossy().into_owned();
                ios_free_string(ptr);
                Ok(Some(result))
            }
        }
    }
}
#[cfg(not(any(target_os = "ios", target_os = "android")))]
fn call(_action: &str, _id: &str, _language: &str, _names: &str) -> Result<Option<String>, String> {
    Err(
        "Device speech recognition is available only on iOS and Android. Use Local Whisper in the desktop app."
            .into(),
    )
}

#[cfg(test)]
mod tests {
    use super::name_list;

    #[test]
    fn names_are_one_per_line_and_capped() {
        let names = vec!["Siobhan".into(), "Black\nwater ".into(), " ".into()];
        assert_eq!(name_list(names), "Siobhan\nBlack water");
        assert_eq!(name_list(vec!["A".into(); 150]).lines().count(), 100);
    }
}
