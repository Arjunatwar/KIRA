#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::process::{Child, Command};
use std::sync::{Arc, Mutex};
use std::path::{Path, PathBuf};
use std::net::TcpStream;
use std::time::Duration;
use tauri::{Manager, WindowEvent};

struct AppState {
    _backend_process: Arc<Mutex<Option<Child>>>,
}

fn find_node_executable(app_dir: &Path) -> String {
    let bundled = app_dir.join("node.exe");
    if bundled.exists() {
        return bundled.to_string_lossy().to_string();
    }
    let bundled_app = app_dir.join("resources").join("app").join("node.exe");
    if bundled_app.exists() {
        return bundled_app.to_string_lossy().to_string();
    }
    let standard = Path::new(r"C:\Program Files\nodejs\node.exe");
    if standard.exists() {
        return standard.to_string_lossy().to_string();
    }
    "node".to_string()
}

fn start_backend_server() -> Option<Child> {
    let exe_path = std::env::current_exe().unwrap_or_else(|_| PathBuf::from("."));
    let app_dir = exe_path.parent().unwrap_or_else(|| Path::new("."));
    
    let server_entry = app_dir.join("resources").join("app").join("dist").join("server.cjs");
    let fallback_entry = app_dir.join("dist").join("server.cjs");

    let entry = if server_entry.exists() {
        server_entry
    } else if fallback_entry.exists() {
        fallback_entry
    } else {
        println!("[Rust Shell] server.cjs not found");
        return None;
    };

    let app_data = std::env::var("APPDATA").unwrap_or_else(|_| {
        std::env::var("USERPROFILE")
            .map(|home| format!(r"{home}\AppData\Roaming"))
            .unwrap_or_else(|_| ".".to_string())
    });
    let data_dir = PathBuf::from(app_data).join("MYRAA");
    let app_root = app_dir.join("resources").join("app");

    let node_bin = find_node_executable(app_dir);
    println!("[Rust Shell] Spawning backend {:?} with {:?}", entry, node_bin);

    #[cfg(windows)]
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x08000000;

    let mut cmd = Command::new(node_bin);
    cmd.current_dir(app_dir)
        .arg("--max-old-space-size=256")
        .arg(&entry)
        .env("NODE_ENV", "production")
        .env("MYRAA_LAUNCHED_BY", "tauri-rust")
        .env("MYRAA_EXECUTABLE", &exe_path)
        .env("MYRAA_DATA_DIR", data_dir)
        .env("MYRAA_APP_ROOT", app_root)
        .env("MYRAA_PORT", "47130");

    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);

    cmd.spawn().ok()
}

fn wait_for_server(port: u16, max_seconds: u64) -> bool {
    let addr = format!("127.0.0.1:{}", port);
    for _ in 0..(max_seconds * 10) {
        if TcpStream::connect_timeout(&addr.parse().unwrap(), Duration::from_millis(100)).is_ok() {
            return true;
        }
        std::thread::sleep(Duration::from_millis(100));
    }
    false
}

#[tauri::command]
fn toggle_companion(app_handle: tauri::AppHandle, show: bool) -> Result<(), String> {
    if let Some(companion) = app_handle.get_webview_window("companion") {
        if show {
            companion.show().map_err(|e| e.to_string())?;
        } else {
            companion.hide().map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}

fn main() {
    std::env::set_var(
        "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS",
        "--renderer-process-limit=2 --disable-gpu-memory-buffer-video-frames --js-flags=--max-old-space-size=256 --disk-cache-size=33554432",
    );

    let backend = start_backend_server();
    let backend_arc = Arc::new(Mutex::new(backend));
    let backend_cleanup = Arc::clone(&backend_arc);

    // Wait for the backend to be listening on 47130 (up to 15 seconds)
    wait_for_server(47130, 15);

    tauri::Builder::default()
        .manage(AppState {
            _backend_process: backend_arc,
        })
        .invoke_handler(tauri::generate_handler![toggle_companion])
        .setup(|app| {
            if let Some(main_win) = app.get_webview_window("main") {
                let _ = main_win.navigate(tauri::Url::parse("http://127.0.0.1:47130").unwrap());
            }
            Ok(())
        })
        .on_window_event(move |window, event| {
            if window.label() == "main" {
                if let WindowEvent::Destroyed = event {
                    if let Ok(mut lock) = backend_cleanup.lock() {
                        if let Some(ref mut child) = *lock {
                            let _ = child.kill();
                        }
                    }
                }
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running KIRA Tauri application");
}
