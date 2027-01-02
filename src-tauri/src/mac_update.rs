//! Only the direct Mac builds opt in. The webview supplies the version from
//! the notice, never an endpoint, verification key, package or install path.
use std::{path::Path, time::Duration};
use tauri::{async_runtime::Mutex, ipc::Channel, Manager, State, WebviewWindow};
use tauri_plugin_updater::{Update, UpdaterExt};

const RELEASES: &str =
    "https://github.com/Proteus-Technologies-Private-Limited/OpenDraft/releases/download";
pub type Pending = Mutex<Option<(Update, Vec<u8>)>>;

fn release_base(version: &str, arch: &str) -> Result<String, String> {
    let (core, beta) = version
        .split_once("-beta.")
        .map_or((version, None), |(v, n)| (v, Some(n)));
    let number = |s: &str| !s.is_empty() && s.bytes().all(|b| b.is_ascii_digit());
    if core.split('.').count() != 3
        || !core.split('.').all(number)
        || beta.is_some_and(|n| !number(n))
    {
        return Err("invalid version".into());
    }
    let target = match arch {
        "aarch64" => "aarch64",
        "x86_64" => "x64",
        _ => return Err("unsupported Mac".into()),
    };
    Ok(format!(
        "{RELEASES}/v{version}/OpenDraft_{version}_{target}"
    ))
}

fn check_location(path: &Path) -> Result<(), String> {
    // Never point a development executable at the bundle installer.
    let app = path.ancestors().nth(3).ok_or("move")?;
    if app.extension().is_none_or(|e| e != "app")
        || !path.starts_with(app.join("Contents/MacOS"))
        || path
            .components()
            .any(|p| p.as_os_str() == "AppTranslocation")
        || app.parent().and_then(Path::parent) == Some(Path::new("/Volumes"))
    {
        return Err("move".into());
    }
    Ok(())
}

fn preflight(window: &WebviewWindow) -> Result<(), String> {
    if window
        .webview_windows()
        .keys()
        .any(|label| crate::desktop_windows::editor_label(label) && label != window.label())
    {
        return Err("busy".into());
    }
    check_location(&std::env::current_exe().map_err(|e| e.to_string())?)
}

#[tauri::command]
pub async fn stage_mac_update(
    window: WebviewWindow,
    version: String,
    progress: Channel<u8>,
    pending: State<'_, Pending>,
) -> Result<bool, String> {
    let mut slot = pending.try_lock().map_err(|_| "busy")?;
    check_location(&std::env::current_exe().map_err(|e| e.to_string())?)?;
    if slot.as_ref().is_some_and(|(u, _)| u.version == version) {
        return Ok(true);
    }
    let base = release_base(&version, std::env::consts::ARCH)?;
    let endpoint = tauri::Url::parse(&format!("{base}.json")).map_err(|e| e.to_string())?;
    let updater = window
        .updater_builder()
        .endpoints(vec![endpoint])
        .map_err(|e| e.to_string())?
        .timeout(Duration::from_secs(15))
        .build()
        .map_err(|e| e.to_string())?;
    let mut update = updater
        .check()
        .await
        .map_err(|e| e.to_string())?
        .ok_or("release unavailable")?;
    if update.version != version || update.download_url.as_str() != format!("{base}.app.tar.gz") {
        return Err("unexpected release".into());
    }
    update.timeout = Some(Duration::from_secs(600));
    let mut received = 0u64;
    let mut last = 0;
    let bytes = update
        .download(
            |chunk, total| {
                received += chunk as u64;
                if let Some(total) = total.filter(|n| *n > 0) {
                    let percent = (received * 100 / total).min(99) as u8;
                    if percent > last {
                        last = percent;
                        let _ = progress.send(percent);
                    }
                }
            },
            || {},
        )
        .await
        .map_err(|e| e.to_string())?;
    // download() returns only after signature and signed version verification.
    *slot = Some((update, bytes));
    Ok(true)
}

#[tauri::command]
pub async fn install_mac_update(
    window: WebviewWindow,
    version: String,
    pending: State<'_, Pending>,
) -> Result<(), String> {
    let mut slot = pending.try_lock().map_err(|_| "busy")?;
    preflight(&window)?;
    let (update, bytes) = slot
        .as_ref()
        .filter(|(u, _)| u.version == version)
        .ok_or("not staged")?;
    update.install(bytes).map_err(|e| e.to_string())?;
    slot.take();
    window.app_handle().restart()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_versioned_mac_assets() {
        assert!(release_base("2.23.0-beta.2", "x86_64")
            .unwrap()
            .ends_with("/v2.23.0-beta.2/OpenDraft_2.23.0-beta.2_x64"));
        assert!(release_base("2.23.0", "aarch64")
            .unwrap()
            .ends_with("/v2.23.0/OpenDraft_2.23.0_aarch64"));
        for v in [
            "latest",
            "../2.3.4",
            "2.3.4?x",
            "2.3.4-beta.",
            "2.3.4-beta.3/abc",
        ] {
            assert!(release_base(v, "aarch64").is_err());
        }
    }
    #[test]
    fn installed_copy_only() {
        assert!(check_location(Path::new("/tmp/target/debug/opendraft")).is_err());
        assert!(check_location(Path::new(
            "/Volumes/External/Apps/OpenDraft.app/Contents/MacOS/opendraft"
        ))
        .is_ok());
        assert!(check_location(Path::new(
            "/private/tmp/AppTranslocation/id/OpenDraft.app/Contents/MacOS/opendraft"
        ))
        .is_err());
        assert!(check_location(Path::new(
            "/Volumes/OpenDraft/OpenDraft.app/Contents/MacOS/opendraft"
        ))
        .is_err());
        assert!(check_location(Path::new(
            "/Applications/OpenDraft.app/Contents/MacOS/opendraft"
        ))
        .is_ok());
    }
}
