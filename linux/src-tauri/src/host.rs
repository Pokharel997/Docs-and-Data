//! Native messaging helper for the browser extension.
//!
//! Chrome/Edge/Brave start this same binary with the extension's origin as an argument
//! (`chrome-extension://<id>/`), Firefox with the extension's ID, and talk to it over stdin/stdout: every message is a
//! 4-byte little-endian length followed by that many bytes of JSON.
//!
//!   {"cmd":"ping"}                         → {"ok":true,"version":"…"}
//!   {"cmd":"open","paths":["/a.csv"]}      → opens the files in the app (no paths: just starts it)
//!   {"cmd":"save","name":"x.csv","data":b64} → writes ~/Documents/Docs & Data/x.csv, opens it in the app
//!   {"cmd":"write","path":"/a.csv","data":b64,"backup":true} → overwrites an existing file (editing in the browser)
//!   {"cmd":"stat","path":"/a.csv"}         → {"ok":true,"mtime":…,"size":…}
use crate::files;
use base64::Engine;
use serde_json::{json, Value};
use std::io::{Read, Write};
use std::path::PathBuf;

#[allow(dead_code)]
pub const NAME: &str = "com.datadocs.host";
/// The extension: from the GitHub zip ("Load unpacked"), the Chrome Web Store and Edge Add-ons.
#[allow(dead_code)]
pub const EXTENSION_ORIGINS: &[&str] = &[
    "chrome-extension://cigokpbknkfmhhhinjnejdabdfefbgeb/", // Load unpacked
    "chrome-extension://knjhjjhmaddjhggbmkipcnhbibhbdmfg/", // Chrome Web Store
    "chrome-extension://iejngkefiliamnoccmkanmcedddladmh/", // Edge Add-ons
];
/// The Firefox extension (browser_specific_settings.gecko.id in extension/build.sh)
pub const FIREFOX_ID: &str = "docs-and-data@pokharel997.github.io";

pub fn is_host_launch() -> bool {
    std::env::args().skip(1).any(|a| a.starts_with("chrome-extension://") || a == FIREFOX_ID)
}

/// The program to launch for the GUI (inside an AppImage the binary path is temporary, $APPIMAGE is not).
pub fn app_exe() -> PathBuf {
    std::env::var_os("APPIMAGE").map(PathBuf::from)
        .or_else(|| std::env::current_exe().ok())
        .unwrap_or_else(|| PathBuf::from("data-docs"))
}

pub fn run() {
    let mut stdin = std::io::stdin().lock();
    loop {
        let mut len = [0u8; 4];
        if stdin.read_exact(&mut len).is_err() { return; }
        let len = u32::from_le_bytes(len) as usize;
        let mut buf = vec![0u8; len];
        if stdin.read_exact(&mut buf).is_err() { return; }
        let reply = match serde_json::from_slice::<Value>(&buf) {
            Ok(msg) => handle(&msg).unwrap_or_else(|e| json!({ "ok": false, "error": e })),
            Err(e) => json!({ "ok": false, "error": e.to_string() }),
        };
        if send(&reply).is_err() { return; }
    }
}

fn send(v: &Value) -> std::io::Result<()> {
    let bytes = serde_json::to_vec(v)?;
    let mut out = std::io::stdout().lock();
    out.write_all(&(bytes.len() as u32).to_le_bytes())?;
    out.write_all(&bytes)?;
    out.flush()
}

fn handle(msg: &Value) -> Result<Value, String> {
    match msg["cmd"].as_str().unwrap_or("") {
        "ping" => Ok(json!({ "ok": true, "app": "Docs & Data", "version": env!("CARGO_PKG_VERSION") })),
        "open" => {
            let paths: Vec<PathBuf> = msg["paths"].as_array().into_iter().flatten()
                .filter_map(|p| p.as_str()).map(PathBuf::from).filter(|p| p.exists()).collect();
            let asked = msg["paths"].as_array().map_or(0, |a| a.len());
            if asked > 0 && paths.is_empty() { return Err("File not found".into()); }
            launch(&paths)?;
            Ok(json!({ "ok": true }))
        }
        "save" => {
            let data = base64::engine::general_purpose::STANDARD
                .decode(msg["data"].as_str().unwrap_or("")).map_err(files::err)?;
            let dir = files::inbox_dir();
            std::fs::create_dir_all(&dir).map_err(files::err)?;
            let path = files::unique_path(&dir, msg["name"].as_str().unwrap_or("Untitled"));
            std::fs::write(&path, data).map_err(files::err)?;
            launch(&[path.clone()])?;
            Ok(json!({ "ok": true, "path": path.to_string_lossy() }))
        }
        "write" => {
            // only replaces files that already exist; new files are created through the browser's save dialog
            let path = PathBuf::from(msg["path"].as_str().unwrap_or(""));
            if !path.is_absolute() || !path.is_file() { return Err("File not found".into()); }
            let data = base64::engine::general_purpose::STANDARD
                .decode(msg["data"].as_str().unwrap_or("")).map_err(files::err)?;
            if msg["backup"].as_bool() == Some(true) { files::backup(&path, &backups_dir()); }
            files::write_atomic(&path, &data)?;
            let mtime = files::stat(&path).map(|s| s["mtime"].clone()).unwrap_or(json!(0));
            Ok(json!({ "ok": true, "path": path.to_string_lossy(), "mtime": mtime }))
        }
        "stat" => {
            let mut info = files::stat(&PathBuf::from(msg["path"].as_str().unwrap_or(""))).ok_or("File not found")?;
            info["ok"] = json!(true);
            Ok(info)
        }
        other => Err(format!("Unknown command {other}")),
    }
}

/// Same folder the app keeps backups in (Tauri's app data dir for com.pokharel.datadocs).
fn backups_dir() -> PathBuf {
    #[cfg(windows)]
    let base = std::env::var_os("APPDATA").map(PathBuf::from);
    #[cfg(not(windows))]
    let base = std::env::var_os("XDG_DATA_HOME").map(PathBuf::from)
        .or_else(|| std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".local/share")));
    base.unwrap_or_else(std::env::temp_dir).join("com.pokharel.datadocs").join("Backups")
}

/// Starts the app (or hands the files to the running one), detached from the browser.
fn launch(paths: &[PathBuf]) -> Result<(), String> {
    use std::process::{Command, Stdio};
    let mut cmd = Command::new(app_exe());
    cmd.args(paths).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        cmd.process_group(0); // keep running when the browser closes the helper
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        // DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP, out of the browser's job so it keeps running
        if cmd.creation_flags(0x0000_0008 | 0x0000_0200 | 0x0100_0000).spawn().is_ok() { return Ok(()); }
        cmd.creation_flags(0x0000_0008 | 0x0000_0200);
    }
    cmd.spawn().map(|_| ()).map_err(files::err)
}

/// Registers the helper with Firefox and every Chromium-based browser that is installed (Linux).
#[cfg(target_os = "linux")]
pub fn install_manifests() {
    if std::env::var_os("FLATPAK_ID").is_some() { return; } // browsers can't start an app inside the sandbox
    let Some(home) = std::env::var_os("HOME").map(PathBuf::from) else { return };
    let config = std::env::var_os("XDG_CONFIG_HOME").map(PathBuf::from).unwrap_or_else(|| home.join(".config"));
    let manifest = json!({
        "name": NAME,
        "description": "Docs & Data — opens files from the browser extension",
        "path": app_exe().to_string_lossy(),
        "type": "stdio",
        "allowed_origins": EXTENSION_ORIGINS,
    });
    let text = serde_json::to_string_pretty(&manifest).unwrap_or_default();
    // Firefox: same helper, its own file listing the extension's ID
    let mut firefox = manifest.clone();
    firefox.as_object_mut().map(|m| { m.remove("allowed_origins"); m.insert("allowed_extensions".into(), json!([FIREFOX_ID])); });
    let ff_text = serde_json::to_string_pretty(&firefox).unwrap_or_default();
    if home.join(".mozilla").is_dir() {
        let dir = home.join(".mozilla/native-messaging-hosts");
        let file = dir.join(format!("{NAME}.json"));
        if std::fs::read_to_string(&file).ok().as_deref() != Some(ff_text.as_str()) && std::fs::create_dir_all(&dir).is_ok() {
            let _ = std::fs::write(&file, &ff_text);
        }
    }
    for browser in ["google-chrome", "google-chrome-beta", "google-chrome-unstable", "chromium",
                    "BraveSoftware/Brave-Browser", "microsoft-edge", "microsoft-edge-beta", "vivaldi", "opera"] {
        let base = config.join(browser);
        if !base.is_dir() { continue; }
        let dir = base.join("NativeMessagingHosts");
        let file = dir.join(format!("{NAME}.json"));
        if std::fs::read_to_string(&file).ok().as_deref() == Some(text.as_str()) { continue; }
        if std::fs::create_dir_all(&dir).is_ok() { let _ = std::fs::write(&file, &text); }
    }
}

/// Registers the helper with Firefox and the Chromium-based browsers (Windows: a manifest file plus a
/// registry key per browser, under HKEY_CURRENT_USER so no admin rights are needed).
#[cfg(windows)]
pub fn install_manifests() {
    use std::os::windows::process::CommandExt;
    let Some(base) = std::env::var_os("LOCALAPPDATA").map(PathBuf::from) else { return };
    let dir = base.join("com.pokharel.datadocs");
    let _ = std::fs::create_dir_all(&dir);
    let exe = app_exe().to_string_lossy().into_owned();
    let chrome = json!({ "name": NAME, "description": "Docs & Data — opens files from the browser extension",
        "path": exe, "type": "stdio", "allowed_origins": EXTENSION_ORIGINS });
    let firefox = json!({ "name": NAME, "description": "Docs & Data — opens files from the browser extension",
        "path": exe, "type": "stdio", "allowed_extensions": [FIREFOX_ID] });
    let write = |file: &str, v: &Value| -> PathBuf {
        let path = dir.join(file);
        let text = serde_json::to_string_pretty(v).unwrap_or_default();
        if std::fs::read_to_string(&path).ok().as_deref() != Some(text.as_str()) { let _ = std::fs::write(&path, text); }
        path
    };
    let chrome_file = write(&format!("{NAME}.json"), &chrome);
    let firefox_file = write(&format!("{NAME}.firefox.json"), &firefox);
    let keys = [
        ("Software\\Google\\Chrome", &chrome_file),
        ("Software\\Chromium", &chrome_file),
        ("Software\\Microsoft\\Edge", &chrome_file),
        ("Software\\BraveSoftware\\Brave-Browser", &chrome_file),
        ("Software\\Vivaldi", &chrome_file),
        ("Software\\Mozilla", &firefox_file),
    ];
    for (browser, file) in keys {
        let key = format!("HKCU\\{browser}\\NativeMessagingHosts\\{NAME}");
        let _ = std::process::Command::new("reg")
            .args(["add", &key, "/ve", "/t", "REG_SZ", "/d", &file.to_string_lossy(), "/f"])
            .creation_flags(0x0800_0000) // CREATE_NO_WINDOW
            .output();
    }
}

#[cfg(not(any(target_os = "linux", windows)))]
pub fn install_manifests() {}
