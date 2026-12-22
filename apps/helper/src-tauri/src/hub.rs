//! Shared Helper state: DB, printer backend, pairing, profile, paths.

use crate::db::Db;
use crate::pairing::Pairing;
use crate::printers::{PrinterBackend, PrinterInfo, PrinterStatus};
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU16, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tokio::sync::Notify;

pub const PROTOCOL_VERSION: u32 = 1;
pub const HELPER_VERSION: &str = env!("CARGO_PKG_VERSION");
pub const MAX_QUEUE: usize = 20;
pub const MAX_SHEET_BYTES: usize = 5 * 1024 * 1024;

/// Printer profile saved on the Helper (spec §7.2), synced from the phone wizard.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Profile {
    #[serde(default)]
    pub profile_id: String,
    #[serde(default)]
    pub printer_name: String,
    #[serde(default = "d_paper")]
    pub paper: String,
    #[serde(default)]
    pub driver_paper_name: Option<String>,
    #[serde(default = "d_media")]
    pub media: String,
    #[serde(default = "d_quality")]
    pub quality: String,
    #[serde(default)]
    pub borderless: bool,
    #[serde(default = "d_one")]
    pub scale_correction: f64,
    #[serde(default)]
    pub offset_x_mm: f64,
    #[serde(default)]
    pub offset_y_mm: f64,
    #[serde(default)]
    pub calibrated_at: Option<String>,
    #[serde(default)]
    pub last_ok_job_at: Option<String>,
}
impl Default for Profile {
    /// Same defaults as deserialising `{}`: 4×6, glossy, high, scale 1.0, borderless off.
    fn default() -> Self {
        serde_json::from_str("{}").expect("profile defaults")
    }
}
fn d_paper() -> String { "4x6".into() }
fn d_media() -> String { "glossy".into() }
fn d_quality() -> String { "high".into() }
fn d_one() -> f64 { 1.0 }

pub struct Core {
    pub db: Db,
    pub backend: Arc<dyn PrinterBackend>,
    pub pairing: Mutex<Pairing>,
    pub helper_id: String,
    pub helper_name: String,
    pub data_dir: PathBuf,
    pub port: AtomicU16,
    pub server_ok: AtomicBool,
    pub started: Instant,
    /// Wakes the queue worker (new job / resume).
    pub wake: Notify,
    printers_cache: Mutex<Option<(Instant, Vec<PrinterInfo>)>>,
    status_cache: Mutex<Option<(Instant, String, PrinterStatus)>>,
}

impl Core {
    pub fn new(db: Db, backend: Arc<dyn PrinterBackend>, data_dir: PathBuf) -> Arc<Core> {
        let helper_id = db.get_meta("helper_id").unwrap_or_else(|| {
            let id = uuid::Uuid::new_v4().to_string();
            db.set_meta("helper_id", &id);
            id
        });
        let helper_name = std::env::var("COMPUTERNAME").unwrap_or_else(|_| "SHOP-PC".into());
        let _ = std::fs::create_dir_all(data_dir.join("tmp"));
        Arc::new(Core {
            db,
            backend,
            pairing: Mutex::new(Pairing::new()),
            helper_id,
            helper_name,
            data_dir,
            port: AtomicU16::new(0),
            server_ok: AtomicBool::new(false),
            started: Instant::now(),
            wake: Notify::new(),
            printers_cache: Mutex::new(None),
            status_cache: Mutex::new(None),
        })
    }

    pub fn port(&self) -> u16 {
        self.port.load(Ordering::Relaxed)
    }

    pub fn profile(&self) -> Profile {
        self.db.get_meta("profile").and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default()
    }
    pub fn save_profile(&self, mut p: Profile) -> Profile {
        if p.profile_id.is_empty() {
            p.profile_id = uuid::Uuid::new_v4().to_string();
        }
        self.db.set_meta("profile", &serde_json::to_string(&p).unwrap_or_default());
        *self.status_cache.lock().unwrap_or_else(|e| e.into_inner()) = None;
        p
    }

    /// Spooler list, cached 30 s (PowerShell is slow).
    pub fn printers(&self, fresh: bool) -> Vec<PrinterInfo> {
        if !fresh {
            if let Some((t, l)) = &*self.printers_cache.lock().unwrap_or_else(|e| e.into_inner()) {
                if t.elapsed() < Duration::from_secs(30) {
                    return l.clone();
                }
            }
        }
        let l = self.backend.list();
        *self.printers_cache.lock().unwrap_or_else(|e| e.into_inner()) = Some((Instant::now(), l.clone()));
        l
    }

    /// The printer jobs go to: the profile's, else Windows' default (non-virtual) printer.
    pub fn chosen_printer(&self) -> Option<String> {
        let p = self.profile();
        if !p.printer_name.is_empty() {
            return Some(p.printer_name);
        }
        let l = self.printers(false);
        l.iter().find(|x| x.is_default).or(l.first()).map(|x| x.name.clone())
    }

    /// Live status of the chosen printer, cached 3 s.
    pub fn status(&self) -> (Option<String>, PrinterStatus) {
        let Some(name) = self.chosen_printer() else {
            return (None, PrinterStatus { ready: false, reason: Some(crate::errors::Reason::PrinterNotFound), warnings: vec![] });
        };
        if let Some((t, n, s)) = &*self.status_cache.lock().unwrap_or_else(|e| e.into_inner()) {
            if t.elapsed() < Duration::from_secs(3) && *n == name {
                return (Some(name), s.clone());
            }
        }
        let s = self.backend.status(&name);
        *self.status_cache.lock().unwrap_or_else(|e| e.into_inner()) = Some((Instant::now(), name.clone(), s.clone()));
        (Some(name), s)
    }

    /// Spooler document name: never the customer, never the photo (spec §9).
    pub fn doc_name(job_id: &str) -> String {
        format!("TurantPhoto-{}", &job_id[..8.min(job_id.len())])
    }
    pub fn sheet_path(&self, job_id: &str) -> PathBuf {
        self.data_dir.join("tmp").join(format!("{}.pdf", Self::doc_name(job_id)))
    }
}
