//! TurantPhoto PC Helper — Windows tray app (pc-helper-build-spec.md).
//! Tray icon (green/yellow/red), one Hindi window (status, printer, QR, phones, today's count),
//! LAN API for the phone, FIFO print queue, mDNS. Starts hidden at logon; first run shows the QR.

pub mod hub;
pub mod db;
pub mod discovery;
pub mod errors;
pub mod pairing;
pub mod printers;
pub mod queue;
pub mod server;
pub mod testpdf;

use crate::hub::{Core, Profile, HELPER_VERSION, PROTOCOL_VERSION};
use crate::db::{now, Db, Job};
use crate::printers::WindowsBackend;
use serde_json::{json, Value};
use std::path::PathBuf;
use std::sync::atomic::Ordering;
use std::sync::{Arc, OnceLock};
use std::time::Duration;
use tauri::image::Image;
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, State};

static LOG_GUARD: OnceLock<tracing_appender::non_blocking::WorkerGuard> = OnceLock::new();

/// %LOCALAPPDATA%\TurantPhotoHelper\data (kept on uninstall so pairing survives a reinstall).
fn data_dir() -> PathBuf {
    let base = std::env::var_os("LOCALAPPDATA").map(PathBuf::from).unwrap_or_else(std::env::temp_dir);
    base.join("TurantPhotoHelper").join("data")
}

fn init_logging(dir: &std::path::Path) {
    let logs = dir.join("logs");
    let _ = std::fs::create_dir_all(&logs);
    // Daily files, 14 kept (spec §11). Logs carry job ids / printer / states only — never photos, names or tokens.
    if let Ok(appender) = tracing_appender::rolling::Builder::new()
        .rotation(tracing_appender::rolling::Rotation::DAILY)
        .filename_prefix("helper")
        .filename_suffix("log")
        .max_log_files(14)
        .build(&logs)
    {
        let (nb, guard) = tracing_appender::non_blocking(appender);
        let _ = LOG_GUARD.set(guard);
        let _ = tracing_subscriber::fmt()
            .with_writer(nb)
            .with_ansi(false)
            .with_env_filter(tracing_subscriber::EnvFilter::try_from_default_env().unwrap_or_else(|_| "info".into()))
            .try_init();
    }
    std::panic::set_hook(Box::new(|info| {
        tracing::error!(version = HELPER_VERSION, "PANIC: {info}");
    }));
}

/// Solid status dot for the tray (no icon files needed): green ready, yellow attention, red down.
fn dot(rgb: [u8; 3]) -> Image<'static> {
    const S: u32 = 32;
    let mut px = vec![0u8; (S * S * 4) as usize];
    let c = (S as f32 - 1.0) / 2.0;
    for y in 0..S {
        for x in 0..S {
            let d = ((x as f32 - c).powi(2) + (y as f32 - c).powi(2)).sqrt();
            let a = (14.5 - d).clamp(0.0, 1.0); // anti-aliased edge
            let ring = d > 11.5;
            let i = ((y * S + x) * 4) as usize;
            let col = if ring { [255, 255, 255] } else { rgb };
            px[i..i + 4].copy_from_slice(&[col[0], col[1], col[2], (a * 255.0) as u8]);
        }
    }
    Image::new_owned(px, S, S)
}

#[derive(Clone, Copy, PartialEq)]
enum Light {
    Green,
    Yellow,
    Red,
}

fn light(core: &Core) -> Light {
    if !core.server_ok.load(Ordering::Relaxed) {
        return Light::Red;
    }
    let (_, st) = core.status();
    if st.ready && core.db.device_count() > 0 {
        Light::Green
    } else {
        Light::Yellow
    }
}

fn show_window(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
}

fn qr_svg(data: &str) -> String {
    qrcode::QrCode::new(data.as_bytes())
        .map(|q| q.render::<qrcode::render::svg::Color>().min_dimensions(240, 240).quiet_zone(true).build())
        .unwrap_or_default()
}

fn job_line(j: &Job) -> Value {
    json!({
        "state": j.state,
        "message_hi": j.reason.as_deref().and_then(errors::Reason::from_code).map(|r| r.message_hi()),
        "ago_min": j.finished_at.map(|f| (now() - f) / 60),
    })
}

// ---------------------------------------------------------------- UI commands

#[tauri::command]
async fn ui_state(core: State<'_, Arc<Core>>) -> Result<Value, String> {
    let core = core.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let ip = discovery::lan_ip().unwrap_or_else(|| "—".into());
        let port = core.port();
        let (printer, st) = core.status();
        let (token, code, secs) = {
            let mut p = core.pairing.lock().unwrap();
            (p.token().to_string(), p.code().to_string(), p.seconds_left())
        };
        let qr = json!({
            "v": PROTOCOL_VERSION, "helper_id": core.helper_id, "host": ip, "port": port,
            "pairing_token": token, "helper_name": core.helper_name, "cert_fingerprint": null,
        })
        .to_string();
        let (today, last) = core.db.today_count();
        json!({
            "server_ok": core.server_ok.load(Ordering::Relaxed),
            "ready": st.ready,
            "message_hi": st.reason.map(|r| r.message_hi()),
            "warnings": st.warnings,
            "printer": printer,
            "printers": core.printers(false),
            "ip": ip,
            "port": port,
            "qr_svg": qr_svg(&qr),
            "code": code,
            "seconds_left": secs,
            "devices": core.db.devices(),
            "today": today,
            "last": last.as_ref().map(job_line),
            "queue": core.db.queue_len(),
            "version": HELPER_VERSION,
        })
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn new_pairing(core: State<'_, Arc<Core>>) {
    core.pairing.lock().unwrap().renew();
}

#[tauri::command]
fn revoke_device(core: State<'_, Arc<Core>>, id: i64) {
    core.db.revoke_device(id);
    tracing::info!(device_row = id, "phone removed");
}

#[tauri::command]
async fn refresh_printers(core: State<'_, Arc<Core>>) -> Result<Value, String> {
    let core = core.inner().clone();
    tauri::async_runtime::spawn_blocking(move || serde_json::to_value(core.printers(true)).unwrap_or(json!([])))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn set_printer(core: State<'_, Arc<Core>>, name: String) {
    let p = core.profile();
    let changed = p.printer_name != name;
    core.save_profile(Profile { printer_name: name, driver_paper_name: if changed { None } else { p.driver_paper_name.clone() }, ..p });
}

/// Calibration test sheet from the PC itself: raw 100 %, never counted (spec §7.4).
#[tauri::command]
fn test_print(core: State<'_, Arc<Core>>) -> Result<(), String> {
    let printer = core.chosen_printer().ok_or_else(|| errors::Reason::PrinterNotFound.message_hi().to_string())?;
    let paper = core.profile().paper;
    let pdf = testpdf::test_sheet(&paper);
    let id = uuid::Uuid::new_v4().to_string();
    std::fs::write(core.sheet_path(&id), &pdf).map_err(|e| e.to_string())?;
    use sha2::Digest;
    core.db
        .insert_job(&Job {
            job_id: id.clone(),
            idempotency_key: uuid::Uuid::new_v4().to_string(),
            printer_name: printer,
            paper,
            media: "glossy".into(),
            quality: "high".into(),
            borderless: false,
            copies: 1,
            calibration: true,
            sheet_sha256: hex::encode(sha2::Sha256::digest(&pdf)),
            state: "queued".into(),
            reason: None,
            warnings: vec![],
            device_id: "pc".into(),
            created_at: now(),
            finished_at: None,
        })
        .map_err(|e| e.to_string())?;
    core.wake.notify_one();
    Ok(())
}

#[tauri::command]
fn quit_app(app: AppHandle) {
    tracing::info!("Helper closed by operator");
    app.exit(0);
}

#[tauri::command]
fn open_logs(core: State<'_, Arc<Core>>) {
    let dir = core.data_dir.join("logs");
    let _ = std::process::Command::new("explorer").arg(dir).spawn();
}

// ---------------------------------------------------------------- run

pub fn run() {
    let dir = data_dir();
    let _ = std::fs::create_dir_all(&dir);
    init_logging(&dir);
    tracing::info!(version = HELPER_VERSION, "Helper starting");
    let started_hidden = std::env::args().any(|a| a == "--hidden");

    tauri::Builder::default()
        // Second launch → bring the existing window forward, no second process (spec §2.1).
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| show_window(app)))
        .plugin(tauri_plugin_autostart::init(tauri_plugin_autostart::MacosLauncher::LaunchAgent, Some(vec!["--hidden"])))
        .invoke_handler(tauri::generate_handler![ui_state, new_pairing, revoke_device, refresh_printers, set_printer, test_print, quit_app, open_logs])
        .on_window_event(|window, event| {
            // X hides to tray; printing keeps working (spec §2.3).
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.hide();
                let _ = window.emit("hidden-to-tray", ());
            }
        })
        .setup(move |app| {
            use tauri_plugin_autostart::ManagerExt;
            let _ = app.autolaunch().enable();

            let sumatra = app
                .path()
                .resource_dir()
                .map(|d| d.join("SumatraPDF.exe"))
                .unwrap_or_else(|_| PathBuf::from("SumatraPDF.exe"));
            let db = Db::open(&dir.join("helper.db")).expect("open helper.db");
            let recovered = db.recover_after_crash();
            if recovered > 0 {
                tracing::warn!(recovered, "jobs interrupted by a crash/restart marked unknown (no silent reprint)");
            }
            let core = Core::new(db, Arc::new(WindowsBackend { sumatra }), dir.clone());
            app.manage(core.clone());

            // LAN API (restart if it ever stops), queue worker, sweeper, mDNS.
            let c = core.clone();
            tauri::async_runtime::spawn(async move {
                loop {
                    if let Err(e) = server::serve(c.clone()).await {
                        tracing::error!("LAN API stopped: {e}");
                    }
                    tokio::time::sleep(Duration::from_secs(5)).await;
                }
            });
            tauri::async_runtime::spawn(queue::worker(core.clone()));
            tauri::async_runtime::spawn(queue::sweeper(core.clone()));
            tauri::async_runtime::spawn(discovery::announce(core.clone()));

            // Tray (Hindi menu).
            let open = MenuItem::with_id(app, "open", "Helper खोलो", true, None::<&str>)?;
            let test = MenuItem::with_id(app, "test", "टेस्ट प्रिंट", true, None::<&str>)?;
            let pair = MenuItem::with_id(app, "pair", "फ़ोन जोड़ो (QR)", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "बंद करो", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&open, &test, &pair, &quit])?;
            TrayIconBuilder::with_id("main")
                .icon(dot([234, 179, 8]))
                .tooltip("TurantPhoto Helper")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, ev| match ev.id.as_ref() {
                    "open" => show_window(app),
                    "pair" => {
                        show_window(app);
                        let _ = app.emit("show-pairing", ());
                    }
                    "test" => {
                        let core = app.state::<Arc<Core>>();
                        let _ = test_print(core);
                    }
                    "quit" => {
                        // Confirm in the window: "Helper band karne se phone se print nahi hoga".
                        show_window(app);
                        let _ = app.emit("ask-quit", ());
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, ev| {
                    if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = ev {
                        show_window(tray.app_handle());
                    }
                })
                .build(app)?;

            // Tray colour follows the real state.
            let handle = app.handle().clone();
            let c = core.clone();
            tauri::async_runtime::spawn(async move {
                let mut prev: Option<Light> = None;
                loop {
                    let cc = c.clone();
                    let l = tauri::async_runtime::spawn_blocking(move || light(&cc)).await.unwrap_or(Light::Red);
                    if prev != Some(l) {
                        if let Some(tray) = handle.tray_by_id("main") {
                            let (rgb, tip) = match l {
                                Light::Green => ([22, 163, 74], "TurantPhoto Helper — प्रिंट के लिए तैयार"),
                                Light::Yellow => ([234, 179, 8], "TurantPhoto Helper — प्रिंटर / फ़ोन देखो"),
                                Light::Red => ([220, 38, 38], "TurantPhoto Helper — बंद है"),
                            };
                            let _ = tray.set_icon(Some(dot(rgb)));
                            let _ = tray.set_tooltip(Some(tip));
                        }
                        prev = Some(l);
                    }
                    tokio::time::sleep(Duration::from_secs(5)).await;
                }
            });

            // First run (no phone yet) or manual launch → show the window with the QR.
            if !started_hidden || core.db.device_count() == 0 {
                show_window(app.handle());
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running TurantPhoto Helper");
}
