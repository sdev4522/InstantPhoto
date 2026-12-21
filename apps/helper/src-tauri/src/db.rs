//! SQLite store (spec §8.1): paired devices (token hashes only), job queue (metadata + hash only, never the photo,
//! never a file path), settings/profile. One file in %LOCALAPPDATA%\TurantPhotoHelper\data.

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::path::Path;
use std::sync::Mutex;

pub struct Db(Mutex<Connection>);

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Job {
    pub job_id: String,
    pub idempotency_key: String,
    pub printer_name: String,
    pub paper: String,
    pub media: String,
    pub quality: String,
    pub borderless: bool,
    pub copies: u32,
    pub calibration: bool,
    pub sheet_sha256: String,
    /// queued | printing | held | done | failed | unknown | cancelled
    pub state: String,
    pub reason: Option<String>,
    pub warnings: Vec<String>,
    pub device_id: String,
    pub created_at: i64,
    pub finished_at: Option<i64>,
}

#[derive(Debug, Clone, Serialize)]
pub struct Device {
    pub id: i64,
    pub device_id: String,
    pub name: String,
    pub paired_at: i64,
    pub last_seen: Option<i64>,
}

pub fn now() -> i64 {
    chrono::Utc::now().timestamp()
}

const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS devices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  device_id TEXT NOT NULL,
  name TEXT NOT NULL,
  shop_id TEXT NOT NULL DEFAULT '',
  token_hash TEXT NOT NULL UNIQUE,
  paired_at INTEGER NOT NULL,
  last_seen INTEGER
);
CREATE TABLE IF NOT EXISTS jobs (
  job_id TEXT PRIMARY KEY,
  idempotency_key TEXT NOT NULL UNIQUE,
  printer_name TEXT NOT NULL,
  paper TEXT NOT NULL,
  media TEXT NOT NULL,
  quality TEXT NOT NULL,
  borderless INTEGER NOT NULL DEFAULT 0,
  copies INTEGER NOT NULL DEFAULT 1,
  calibration INTEGER NOT NULL DEFAULT 0,
  sheet_sha256 TEXT NOT NULL,
  state TEXT NOT NULL,
  reason TEXT,
  warnings TEXT NOT NULL DEFAULT '',
  device_id TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  finished_at INTEGER
);
CREATE INDEX IF NOT EXISTS jobs_state ON jobs(state, created_at);
";

const JOB_COLS: &str = "job_id, idempotency_key, printer_name, paper, media, quality, borderless, copies, calibration, sheet_sha256, state, reason, warnings, device_id, created_at, finished_at";

fn row_job(r: &rusqlite::Row) -> rusqlite::Result<Job> {
    let warnings: String = r.get(12)?;
    Ok(Job {
        job_id: r.get(0)?,
        idempotency_key: r.get(1)?,
        printer_name: r.get(2)?,
        paper: r.get(3)?,
        media: r.get(4)?,
        quality: r.get(5)?,
        borderless: r.get::<_, i64>(6)? != 0,
        copies: r.get::<_, i64>(7)? as u32,
        calibration: r.get::<_, i64>(8)? != 0,
        sheet_sha256: r.get(9)?,
        state: r.get(10)?,
        reason: r.get(11)?,
        warnings: warnings.split(',').filter(|s| !s.is_empty()).map(String::from).collect(),
        device_id: r.get(13)?,
        created_at: r.get(14)?,
        finished_at: r.get(15)?,
    })
}

impl Db {
    pub fn open(path: &Path) -> rusqlite::Result<Db> {
        let c = Connection::open(path)?;
        let _ = c.pragma_update(None, "journal_mode", "WAL"); // best effort; returns a row on some builds
        c.execute_batch(SCHEMA)?;
        Ok(Db(Mutex::new(c)))
    }

    pub fn memory() -> Db {
        let c = Connection::open_in_memory().expect("sqlite");
        c.execute_batch(SCHEMA).expect("schema");
        Db(Mutex::new(c))
    }

    fn c(&self) -> std::sync::MutexGuard<'_, Connection> {
        self.0.lock().unwrap_or_else(|e| e.into_inner())
    }

    // ---------- meta ----------
    pub fn get_meta(&self, key: &str) -> Option<String> {
        self.c().query_row("SELECT value FROM meta WHERE key = ?1", [key], |r| r.get(0)).optional().ok().flatten()
    }
    pub fn set_meta(&self, key: &str, value: &str) {
        let _ = self.c().execute("INSERT INTO meta(key, value) VALUES(?1, ?2) ON CONFLICT(key) DO UPDATE SET value = excluded.value", params![key, value]);
    }

    // ---------- devices ----------
    pub fn add_device(&self, device_id: &str, name: &str, shop_id: &str, token_hash: &str) -> rusqlite::Result<i64> {
        let c = self.c();
        // Re-pairing the same phone replaces its old token.
        c.execute("DELETE FROM devices WHERE device_id = ?1", [device_id])?;
        c.execute(
            "INSERT INTO devices(device_id, name, shop_id, token_hash, paired_at) VALUES(?1, ?2, ?3, ?4, ?5)",
            params![device_id, name, shop_id, token_hash, now()],
        )?;
        Ok(c.last_insert_rowid())
    }
    pub fn device_by_hash(&self, token_hash: &str) -> Option<Device> {
        let c = self.c();
        let d = c
            .query_row("SELECT id, device_id, name, paired_at, last_seen FROM devices WHERE token_hash = ?1", [token_hash], |r| {
                Ok(Device { id: r.get(0)?, device_id: r.get(1)?, name: r.get(2)?, paired_at: r.get(3)?, last_seen: r.get(4)? })
            })
            .optional()
            .ok()
            .flatten();
        if let Some(d) = &d {
            let _ = c.execute("UPDATE devices SET last_seen = ?1 WHERE id = ?2", params![now(), d.id]);
        }
        d
    }
    pub fn devices(&self) -> Vec<Device> {
        let c = self.c();
        let mut st = c.prepare("SELECT id, device_id, name, paired_at, last_seen FROM devices ORDER BY paired_at").unwrap();
        st.query_map([], |r| Ok(Device { id: r.get(0)?, device_id: r.get(1)?, name: r.get(2)?, paired_at: r.get(3)?, last_seen: r.get(4)? }))
            .map(|it| it.filter_map(Result::ok).collect())
            .unwrap_or_default()
    }
    pub fn device_count(&self) -> usize {
        self.c().query_row("SELECT COUNT(*) FROM devices", [], |r| r.get::<_, i64>(0)).unwrap_or(0) as usize
    }
    pub fn revoke_device(&self, id: i64) {
        let _ = self.c().execute("DELETE FROM devices WHERE id = ?1", [id]);
    }

    // ---------- jobs ----------
    pub fn insert_job(&self, j: &Job) -> rusqlite::Result<()> {
        self.c().execute(
            &format!("INSERT INTO jobs({JOB_COLS}) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16)"),
            params![
                j.job_id, j.idempotency_key, j.printer_name, j.paper, j.media, j.quality, j.borderless as i64, j.copies as i64,
                j.calibration as i64, j.sheet_sha256, j.state, j.reason, j.warnings.join(","), j.device_id, j.created_at, j.finished_at
            ],
        )?;
        Ok(())
    }
    pub fn job(&self, job_id: &str) -> Option<Job> {
        self.c().query_row(&format!("SELECT {JOB_COLS} FROM jobs WHERE job_id = ?1"), [job_id], row_job).optional().ok().flatten()
    }
    pub fn job_by_key(&self, key: &str) -> Option<Job> {
        self.c().query_row(&format!("SELECT {JOB_COLS} FROM jobs WHERE idempotency_key = ?1"), [key], row_job).optional().ok().flatten()
    }
    pub fn jobs_in(&self, states: &[&str]) -> Vec<Job> {
        let c = self.c();
        let q = format!(
            "SELECT {JOB_COLS} FROM jobs WHERE state IN ({}) ORDER BY created_at, rowid",
            states.iter().map(|s| format!("'{s}'")).collect::<Vec<_>>().join(",")
        );
        let mut st = c.prepare(&q).unwrap();
        st.query_map([], row_job).map(|it| it.filter_map(Result::ok).collect()).unwrap_or_default()
    }
    pub fn next_queued(&self) -> Option<Job> {
        self.c()
            .query_row(&format!("SELECT {JOB_COLS} FROM jobs WHERE state = 'queued' ORDER BY created_at, rowid LIMIT 1"), [], row_job)
            .optional()
            .ok()
            .flatten()
    }
    pub fn queue_len(&self) -> usize {
        self.c()
            .query_row("SELECT COUNT(*) FROM jobs WHERE state IN ('queued','printing','held')", [], |r| r.get::<_, i64>(0))
            .unwrap_or(0) as usize
    }
    /// 1-based position among waiting jobs.
    pub fn position(&self, job_id: &str) -> usize {
        let q = self.jobs_in(&["printing", "held", "queued"]);
        q.iter().position(|j| j.job_id == job_id).map(|i| i + 1).unwrap_or(0)
    }
    pub fn set_state(&self, job_id: &str, state: &str, reason: Option<&str>, warnings: &[String]) {
        let finished = matches!(state, "done" | "failed" | "unknown" | "cancelled").then(now);
        let _ = self.c().execute(
            "UPDATE jobs SET state = ?2, reason = ?3, warnings = ?4, finished_at = COALESCE(?5, finished_at) WHERE job_id = ?1",
            params![job_id, state, reason, warnings.join(","), finished],
        );
    }
    /// Crash recovery (spec §2.4): a job that was printing when we died is never reprinted silently.
    pub fn recover_after_crash(&self) -> usize {
        self.c()
            .execute("UPDATE jobs SET state = 'unknown', reason = 'interrupted', finished_at = ?1 WHERE state = 'printing'", [now()])
            .unwrap_or(0)
    }
    pub fn today_count(&self) -> (usize, Option<Job>) {
        let start = chrono::Local::now().date_naive().and_hms_opt(0, 0, 0).unwrap().and_local_timezone(chrono::Local).unwrap().timestamp();
        let n = self
            .c()
            .query_row("SELECT COALESCE(SUM(copies),0) FROM jobs WHERE state = 'done' AND calibration = 0 AND finished_at >= ?1", [start], |r| r.get::<_, i64>(0))
            .unwrap_or(0) as usize;
        let last = self
            .c()
            .query_row(&format!("SELECT {JOB_COLS} FROM jobs WHERE finished_at IS NOT NULL ORDER BY finished_at DESC LIMIT 1"), [], row_job)
            .optional()
            .ok()
            .flatten();
        (n, last)
    }
    /// Metadata kept 30 days (spec §8.1).
    pub fn prune_old(&self) {
        let _ = self.c().execute("DELETE FROM jobs WHERE created_at < ?1 AND state NOT IN ('queued','printing','held')", [now() - 30 * 86400]);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    pub fn job(id: &str, key: &str) -> Job {
        Job {
            job_id: id.into(), idempotency_key: key.into(), printer_name: "EPSON L805 Series".into(), paper: "4x6".into(),
            media: "glossy".into(), quality: "high".into(), borderless: false, copies: 1, calibration: false,
            sheet_sha256: "ab".into(), state: "queued".into(), reason: None, warnings: vec![], device_id: "d".into(),
            created_at: now(), finished_at: None,
        }
    }

    #[test]
    fn idempotency_key_is_unique() {
        let db = Db::memory();
        db.insert_job(&job("a", "k1")).unwrap();
        assert!(db.insert_job(&job("b", "k1")).is_err());
        assert_eq!(db.job_by_key("k1").unwrap().job_id, "a");
    }

    #[test]
    fn crash_recovery_marks_printing_unknown_and_keeps_queued() {
        let db = Db::memory();
        db.insert_job(&job("a", "k1")).unwrap();
        db.insert_job(&job("b", "k2")).unwrap();
        db.set_state("a", "printing", None, &[]);
        assert_eq!(db.recover_after_crash(), 1);
        assert_eq!(db.job("a").unwrap().state, "unknown");
        assert_eq!(db.job("a").unwrap().reason.as_deref(), Some("interrupted"));
        assert_eq!(db.next_queued().unwrap().job_id, "b");
    }

    #[test]
    fn devices_replace_on_repair() {
        let db = Db::memory();
        db.add_device("phone1", "A", "s", "h1").unwrap();
        db.add_device("phone1", "A", "s", "h2").unwrap();
        assert_eq!(db.device_count(), 1);
        assert!(db.device_by_hash("h1").is_none());
        assert!(db.device_by_hash("h2").is_some());
    }
}
