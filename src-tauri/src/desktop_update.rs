//! Only selected direct desktop builds opt in. The webview supplies the version from
//! the notice, never an endpoint, verification key, package or install path.
#[cfg(any(target_os = "macos", test))]
use std::path::Path;
use std::time::Duration;
use tauri::utils::{config::BundleType, platform::bundle_type};
use tauri::{async_runtime::Mutex, ipc::Channel, Manager, State, WebviewWindow};
use tauri_plugin_updater::{Update, UpdaterExt};

const RELEASES: &str =
    "https://github.com/Proteus-Technologies-Private-Limited/OpenDraft/releases/download";
pub type Pending = Mutex<Option<(Update, Vec<u8>)>>;

// The Tauri bundler patches this marker separately in each executable.
// A Windows installer must never replace an installation of the other kind.
// DEB and RPM updates stay with the system package manager.
fn release_asset(
    version: &str,
    arch: &str,
    bundle: Option<BundleType>,
) -> Result<Option<(String, String)>, String> {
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
    let (target, extension) = match (bundle, arch) {
        (Some(BundleType::App), "aarch64") => ("aarch64", "app.tar.gz"),
        (Some(BundleType::App), "x86_64") => ("x64", "app.tar.gz"),
        (Some(BundleType::Nsis), "x86_64") => ("x64-setup", "exe"),
        (Some(BundleType::Msi), "x86_64") if beta.is_none() => ("x64_en-US", "msi"),
        (Some(BundleType::AppImage), "x86_64") => ("amd64", "AppImage"),
        _ => return Ok(None),
    };
    let base = format!("{RELEASES}/v{version}/OpenDraft_{version}_{target}");
    Ok(Some((
        format!("{base}.json"),
        format!("{base}.{extension}"),
    )))
}

#[cfg(any(target_os = "macos", test))]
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

fn installed_copy(_window: &WebviewWindow) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    check_location(&std::env::current_exe().map_err(|e| e.to_string())?)?;
    #[cfg(target_os = "linux")]
    {
        // Extracted AppImages lack an outer file to replace. Never write over
        // the executable inside an extraction directory or a system package.
        let image = std::path::PathBuf::from(_window.env().appimage.ok_or("missing AppImage")?);
        if !image.is_absolute() || !image.is_file() || image.is_symlink() {
            return Err("invalid AppImage location".into());
        }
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
    installed_copy(window)
}

#[tauri::command]
pub async fn stage_desktop_update(
    window: WebviewWindow,
    version: String,
    progress: Channel<u8>,
    pending: State<'_, Pending>,
) -> Result<bool, String> {
    let Some((manifest, package)) = release_asset(&version, std::env::consts::ARCH, bundle_type())?
    else {
        return Ok(false);
    };
    let mut slot = pending.try_lock().map_err(|_| "busy")?;
    installed_copy(&window)?;
    if slot.as_ref().is_some_and(|(u, _)| u.version == version) {
        return Ok(true);
    }
    let endpoint = tauri::Url::parse(&manifest).map_err(|e| e.to_string())?;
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
    if update.version != version || update.download_url.as_str() != package {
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
pub async fn install_desktop_update(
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
    // On Windows the installer owns relaunch and the plugin exits on handoff.
    #[cfg(windows)]
    return Ok(());
    #[cfg(not(windows))]
    window.app_handle().restart()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn selects_only_matching_packages() {
        use BundleType::*;
        for (kind, arch, name, ext) in [
            (App, "aarch64", "aarch64", "app.tar.gz"),
            (App, "x86_64", "x64", "app.tar.gz"),
            (Nsis, "x86_64", "x64-setup", "exe"),
            (Msi, "x86_64", "x64_en-US", "msi"),
            (AppImage, "x86_64", "amd64", "AppImage"),
        ] {
            let (manifest, package) = release_asset("2.23.0", arch, Some(kind)).unwrap().unwrap();
            let base = format!("{RELEASES}/v2.23.0/OpenDraft_2.23.0_{name}");
            assert_eq!(manifest, format!("{base}.json"));
            assert_eq!(package, format!("{base}.{ext}"));
        }
        for kind in [Some(Deb), Some(Rpm), None] {
            assert!(release_asset("2.23.0", "x86_64", kind).unwrap().is_none());
        }
        assert!(release_asset("2.23.0", "aarch64", Some(Nsis))
            .unwrap()
            .is_none());
        assert!(release_asset("2.23.0-beta.1", "x86_64", Some(Msi))
            .unwrap()
            .is_none());
        assert!(release_asset("2.23.0-beta.1", "x86_64", Some(AppImage))
            .unwrap()
            .unwrap()
            .1
            .ends_with("OpenDraft_2.23.0-beta.1_amd64.AppImage"));
        for v in [
            "latest",
            "../2.3.4",
            "2.3.4?x",
            "2.3.4-beta.",
            "2.3.4-beta.3/abc",
        ] {
            assert!(release_asset(v, "aarch64", Some(App)).is_err());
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
