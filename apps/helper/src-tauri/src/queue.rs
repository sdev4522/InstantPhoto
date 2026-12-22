//! Job state machine + FIFO worker (spec §6.2, §8):
//!   queued → printing → done
//!                    ↘ held(reason) → printing (spooler resumes / phone "resume") | failed(reason)
//!                    ↘ failed(reason)
//!                    ↘ unknown (not confirmed in time / crash) — NEVER reprinted automatically
//!   queued → cancelled
//! Printer-side failures are never auto-retried (double sheet risk).

use crate::hub::Core;
use crate::db::{now, Job};
use crate::errors::Reason;
use crate::printers::{driver_paper_name, PrintRequest, Spool};
use std::sync::Arc;
use std::time::{Duration, Instant};

const CONFIRM_TIMEOUT: Duration = Duration::from_secs(120);
const HELD_MAX: Duration = Duration::from_secs(30 * 60);
const KEEP_FAILED_SHEET: i64 = 10 * 60;
const TMP_MAX_AGE: Duration = Duration::from_secs(3600);

pub async fn worker(core: Arc<Core>) {
    loop {
        match core.db.next_queued() {
            Some(job) => run_one(&core, job).await,
            None => {
                tokio::select! {
                    _ = core.wake.notified() => {}
                    _ = tokio::time::sleep(Duration::from_secs(2)) => {}
                }
            }
        }
    }
}

fn set(core: &Core, j: &Job, state: &str, reason: Option<Reason>, warnings: &[String]) {
    tracing::info!(job = %j.job_id, printer = %j.printer_name, paper = %j.paper, state, reason = reason.map(|r| r.code()), "job state");
    core.db.set_state(&j.job_id, state, reason.map(|r| r.code()), warnings);
}

/// Run blocking spooler work off the async runtime.
async fn blocking<T: Send + 'static>(f: impl FnOnce() -> T + Send + 'static) -> T {
    tokio::task::spawn_blocking(f).await.expect("blocking task")
}

pub async fn run_one(core: &Arc<Core>, job: Job) {
    let path = core.sheet_path(&job.job_id);
    if !path.exists() {
        set(core, &job, "failed", Some(Reason::SheetCorrupt), &[]);
        return;
    }
    set(core, &job, "printing", None, &[]);

    let (printer, paper) = (job.printer_name.clone(), job.paper.clone());
    let c = core.clone();
    let mut warnings: Vec<String> = blocking(move || c.backend.devmode_warnings(&printer, &paper)).await;
    let prof = core.profile();
    let driver_paper = match prof.driver_paper_name.filter(|_| prof.printer_name == job.printer_name && prof.paper == job.paper) {
        Some(n) => n,
        None => {
            let sizes = core.printers(false).into_iter().find(|p| p.name == job.printer_name).map(|p| p.paper_sizes).unwrap_or_default();
            driver_paper_name(&job.paper, &sizes)
        }
    };

    // Copies: one spooler job per copy, each confirmed before the next (spec §6.1). Stop on the first problem.
    for copy in 0..job.copies {
        let (c, printer, pdf, dp) = (core.clone(), job.printer_name.clone(), path.clone(), driver_paper.clone());
        let sent = blocking(move || c.backend.print(&PrintRequest { printer: &printer, pdf: &pdf, driver_paper: &dp })).await;
        if let Err(r) = sent {
            // Timeout: the spooler may or may not have it → unknown, operator decides. Anything else: failed.
            let state = if r == Reason::PrintTimeout { "unknown" } else { "failed" };
            tracing::warn!(job = %job.job_id, copy, reason = r.code(), "print command failed");
            set(core, &job, state, Some(r), &warnings);
            return;
        }
        match confirm(core, &job, &mut warnings).await {
            Ok(()) => continue,
            Err((state, r)) => {
                set(core, &job, state, Some(r), &warnings);
                return;
            }
        }
    }
    set(core, &job, "done", None, &warnings);
    let _ = std::fs::remove_file(&path); // privacy: sheet gone the moment it's printed (spec §6.4)
}

/// Watch the spooler until the copy is out. Holdable problems wait (spooler resumes once fixed).
async fn confirm(core: &Arc<Core>, job: &Job, warnings: &mut Vec<String>) -> Result<(), (&'static str, Reason)> {
    let doc = Core::doc_name(&job.job_id);
    let mut active = Duration::ZERO;
    let mut held_since: Option<Instant> = None;
    let mut last = Instant::now();
    loop {
        tokio::time::sleep(Duration::from_secs(1)).await;
        let (c, printer, d) = (core.clone(), job.printer_name.clone(), doc.clone());
        let spool = blocking(move || c.backend.spool(&printer, &d)).await;
        let step = last.elapsed();
        last = Instant::now();
        match spool {
            Spool::Done => {
                if held_since.is_some() {
                    core.db.set_state(&job.job_id, "printing", None, warnings);
                }
                return Ok(());
            }
            Spool::Problem(Reason::InkLow) => {
                if !warnings.iter().any(|w| w == "ink-low") {
                    warnings.push("ink-low".into());
                    core.db.set_state(&job.job_id, "printing", None, warnings);
                }
                active += step;
            }
            Spool::Problem(r) if r.is_holdable() => {
                let since = *held_since.get_or_insert_with(Instant::now);
                // Still broken (also right after a phone "resume") → show held with the reason.
                if core.db.job(&job.job_id).map(|j| j.state != "held").unwrap_or(true) {
                    set(core, job, "held", Some(r), warnings);
                }
                if since.elapsed() > HELD_MAX {
                    return Err(("unknown", r));
                }
            }
            Spool::Problem(r) => return Err(("failed", r)), // jam etc.: fail + full reprint option, no auto retry
            Spool::Pending => {
                if held_since.take().is_some() {
                    core.db.set_state(&job.job_id, "printing", None, warnings);
                }
                active += step;
            }
        }
        if active > CONFIRM_TIMEOUT {
            return Err(("unknown", Reason::PrintTimeout));
        }
    }
}

/// Phone pressed "Phir print karo" on a held job: back to printing, the watcher continues the same spooler job.
pub fn resume(core: &Core, job_id: &str) -> Result<Job, Reason> {
    let j = core.db.job(job_id).ok_or(Reason::NotFound)?;
    if j.state == "held" {
        core.db.set_state(job_id, "printing", None, &j.warnings);
        core.wake.notify_one();
    }
    core.db.job(job_id).ok_or(Reason::NotFound)
}

pub fn cancel(core: &Core, job_id: &str) -> Result<Job, Reason> {
    let j = core.db.job(job_id).ok_or(Reason::NotFound)?;
    if j.state != "queued" {
        return Err(Reason::AlreadyPrinting);
    }
    core.db.set_state(job_id, "cancelled", None, &[]);
    let _ = std::fs::remove_file(core.sheet_path(job_id));
    core.db.job(job_id).ok_or(Reason::NotFound)
}

/// Privacy sweeper (spec §6.4): failed/unknown sheets kept 10 min for reprint, stray tmp files max 1 h.
pub fn sweep(core: &Core) {
    let t = now();
    for j in core.db.jobs_in(&["done", "failed", "unknown", "cancelled"]) {
        let keep = matches!(j.state.as_str(), "failed" | "unknown") && j.finished_at.map(|f| t - f < KEEP_FAILED_SHEET).unwrap_or(false);
        if !keep {
            let _ = std::fs::remove_file(core.sheet_path(&j.job_id));
        }
    }
    let live: Vec<_> = core.db.jobs_in(&["queued", "printing", "held", "failed", "unknown"]).iter().map(|j| core.sheet_path(&j.job_id)).collect();
    if let Ok(rd) = std::fs::read_dir(core.data_dir.join("tmp")) {
        for e in rd.flatten() {
            let old = e.metadata().and_then(|m| m.modified()).map(|m| m.elapsed().unwrap_or_default() > TMP_MAX_AGE).unwrap_or(true);
            if old && !live.contains(&e.path()) {
                let _ = std::fs::remove_file(e.path());
            }
        }
    }
    core.db.prune_old();
}

pub async fn sweeper(core: Arc<Core>) {
    loop {
        sweep(&core);
        tokio::time::sleep(Duration::from_secs(60)).await;
    }
}
