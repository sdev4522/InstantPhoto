//! Printers (spec §6, §7): Windows spooler list/status and silent print through bundled SumatraPDF.
//!
//! Spike choice: spooler data comes from the built-in PrintManagement PowerShell module + .NET PrinterSettings
//! (no unsafe FFI, works on Windows 10 1809+). Swap for `windows`-crate EnumPrintersW/EnumJobsW later if the
//! ~0.5 s PowerShell start-up becomes a problem; the trait below stays the same.

use crate::errors::{self, Reason};
use regex::Regex;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::Duration;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PrinterInfo {
    pub name: String,
    pub is_default: bool,
    /// ready | offline | error | busy
    pub status: String,
    pub status_reason: Option<String>,
    pub paper_sizes: Vec<String>,
    pub laser: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct PrinterStatus {
    pub ready: bool,
    pub reason: Option<Reason>,
    pub warnings: Vec<String>,
}

pub struct PrintRequest<'a> {
    pub printer: &'a str,
    pub pdf: &'a Path,
    /// Driver paper name for SumatraPDF `paper=` (e.g. "4x6", "4 x 6 in", "A4").
    pub driver_paper: &'a str,
}

#[derive(Debug, Clone, PartialEq)]
pub enum Spool {
    /// Still in the spooler (printing or waiting).
    Pending,
    /// Left the spooler without error.
    Done,
    /// Spooler shows a problem with the job / printer.
    Problem(Reason),
}

pub trait PrinterBackend: Send + Sync {
    fn list(&self) -> Vec<PrinterInfo>;
    fn status(&self, printer: &str) -> PrinterStatus;
    /// Hand ONE copy to the spooler, silently, at 100 % size. Ok = accepted by the spooler (not yet on paper).
    fn print(&self, req: &PrintRequest) -> Result<(), Reason>;
    /// Where is the spooler job for this document name?
    fn spool(&self, printer: &str, document: &str) -> Spool;
    /// Driver settings that differ from the profile (spec §7.2) — warn, never block.
    fn devmode_warnings(&self, _printer: &str, _paper: &str) -> Vec<String> {
        vec![]
    }
}

/// Virtual printers are hidden: the operator would pick "Microsoft Print to PDF" by mistake (spec §7.1).
pub fn is_virtual(name: &str) -> bool {
    let n = name.to_ascii_lowercase();
    ["pdf", "xps", "onenote", "fax", "microsoft print", "send to", "snagit"].iter().any(|k| n.contains(k))
}

pub fn looks_laser(name: &str, driver: &str) -> bool {
    let s = format!("{name} {driver}").to_ascii_lowercase();
    s.contains("laser") || s.contains("lbp") || Regex::new(r"\b(hl|mfc)-l?\d").unwrap().is_match(&s) || s.contains(" m1") && s.contains("hp")
}

/// Pick the driver's own name for our paper: every driver spells 4×6 differently (spec §6.1).
pub fn driver_paper_name(paper: &str, sizes: &[String]) -> String {
    if paper == "a4" {
        return sizes.iter().find(|s| s.trim().eq_ignore_ascii_case("a4")).cloned().unwrap_or_else(|| "A4".into());
    }
    let re = Regex::new(r"(?i)(4\s*[x×]\s*6|10\s*[x×]\s*15|102\s*[x×]\s*152|index card 4|postcard 4|\bkg\b)").unwrap();
    // Prefer borderless-free names: "4x6 in" over "4x6 in (Borderless)".
    let mut hits: Vec<&String> = sizes.iter().filter(|s| re.is_match(s)).collect();
    hits.sort_by_key(|s| (s.to_ascii_lowercase().contains("borderless") as u8, s.len()));
    hits.first().map(|s| s.to_string()).unwrap_or_else(|| "4x6".into())
}

// ------------------------------------------------------------------ Windows backend

pub struct WindowsBackend {
    pub sumatra: PathBuf,
}

#[derive(Deserialize)]
#[serde(rename_all = "PascalCase")]
struct PsPrinter {
    name: String,
    #[serde(default)]
    is_default: bool,
    #[serde(default)]
    status: String,
    #[serde(default)]
    driver: String,
    #[serde(default)]
    papers: Vec<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "PascalCase")]
struct PsJob {
    #[serde(default)]
    document_name: String,
    #[serde(default)]
    job_status: String,
}

fn powershell(script: &str, timeout: Duration) -> Option<String> {
    let mut cmd = Command::new("powershell.exe");
    cmd.args(["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script]);
    hide_window(&mut cmd);
    run_with_timeout(cmd, timeout).and_then(|(code, out)| (code == 0).then_some(out))
}

#[cfg(windows)]
fn hide_window(cmd: &mut Command) {
    use std::os::windows::process::CommandExt;
    cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW: no console flash on the shop PC
}
#[cfg(not(windows))]
fn hide_window(_cmd: &mut Command) {}

/// Run a command, kill it after `timeout`. Returns (exit code, stdout).
fn run_with_timeout(mut cmd: Command, timeout: Duration) -> Option<(i32, String)> {
    use std::io::Read;
    cmd.stdout(std::process::Stdio::piped()).stderr(std::process::Stdio::null());
    let mut child = cmd.spawn().ok()?;
    // Drain stdout on a thread: a full pipe (big printer list) would otherwise block the child forever.
    let reader = child.stdout.take().map(|mut o| {
        std::thread::spawn(move || {
            let mut out = String::new();
            let _ = o.read_to_string(&mut out);
            out
        })
    });
    let start = std::time::Instant::now();
    loop {
        match child.try_wait() {
            Ok(Some(st)) => {
                let out = reader.and_then(|h| h.join().ok()).unwrap_or_default();
                return Some((st.code().unwrap_or(-1), out));
            }
            Ok(None) if start.elapsed() > timeout => {
                let _ = child.kill();
                let _ = child.wait();
                return None;
            }
            Ok(None) => std::thread::sleep(Duration::from_millis(100)),
            Err(_) => return None,
        }
    }
}

fn ps_quote(s: &str) -> String {
    format!("'{}'", s.replace('\'', "''"))
}

/// JSON from ConvertTo-Json is an object for one item and an array for many.
fn one_or_many<T: for<'de> Deserialize<'de>>(json: &str) -> Vec<T> {
    let json = json.trim();
    if json.is_empty() {
        return vec![];
    }
    if json.starts_with('[') {
        serde_json::from_str(json).unwrap_or_default()
    } else {
        serde_json::from_str::<T>(json).map(|x| vec![x]).unwrap_or_default()
    }
}

const LIST_PS: &str = r#"
Add-Type -AssemblyName System.Drawing
$def = (New-Object System.Drawing.Printing.PrinterSettings).PrinterName
@(Get-Printer | ForEach-Object {
  $ps = New-Object System.Drawing.Printing.PrinterSettings
  $ps.PrinterName = $_.Name
  [pscustomobject]@{
    Name = $_.Name
    IsDefault = ($_.Name -eq $def)
    Status = [string]$_.PrinterStatus
    Driver = [string]$_.DriverName
    Papers = @($ps.PaperSizes | ForEach-Object { $_.PaperName })
  }
}) | ConvertTo-Json -Depth 3 -Compress
"#;

impl PrinterBackend for WindowsBackend {
    fn list(&self) -> Vec<PrinterInfo> {
        let out = powershell(LIST_PS, Duration::from_secs(20)).unwrap_or_default();
        one_or_many::<PsPrinter>(&out)
            .into_iter()
            .filter(|p| !is_virtual(&p.name))
            .map(|p| {
                let reason = errors::from_printer_status(&p.status);
                PrinterInfo {
                    laser: looks_laser(&p.name, &p.driver),
                    status: match reason {
                        None => "ready".into(),
                        Some(Reason::PrinterOffline) => "offline".into(),
                        Some(_) => "error".into(),
                    },
                    status_reason: reason.map(|r| r.code().to_string()),
                    name: p.name,
                    is_default: p.is_default,
                    paper_sizes: p.papers,
                }
            })
            .collect()
    }

    fn status(&self, printer: &str) -> PrinterStatus {
        let script = format!(
            "$p = Get-Printer -Name {} -ErrorAction SilentlyContinue; if ($p) {{ [string]$p.PrinterStatus }} else {{ 'NOTFOUND' }}",
            ps_quote(printer)
        );
        match powershell(&script, Duration::from_secs(10)).map(|s| s.trim().to_string()) {
            None => PrinterStatus { ready: false, reason: Some(Reason::PrinterOffline), warnings: vec![] },
            Some(s) if s == "NOTFOUND" => PrinterStatus { ready: false, reason: Some(Reason::PrinterNotFound), warnings: vec![] },
            Some(s) => {
                let reason = errors::from_printer_status(&s).filter(|r| *r != Reason::InkLow);
                let warnings = if errors::is_low_ink(&s) { vec!["ink-low".to_string()] } else { vec![] };
                PrinterStatus { ready: reason.is_none(), reason, warnings }
            }
        }
    }

    fn print(&self, req: &PrintRequest) -> Result<(), Reason> {
        if !self.sumatra.exists() {
            tracing::error!("SumatraPDF missing at {}", self.sumatra.display());
            return Err(Reason::DriverFail);
        }
        let mut cmd = Command::new(&self.sumatra);
        // noscale = Actual Size 100 %. NEVER fit/shrink (spec §0.2, §6.1).
        cmd.args([
            "-print-to",
            req.printer,
            "-print-settings",
            &format!("noscale,paper={},bin=auto", req.driver_paper),
            "-silent",
        ])
        .arg(req.pdf);
        hide_window(&mut cmd);
        match run_with_timeout(cmd, Duration::from_secs(60)) {
            None => Err(Reason::PrintTimeout),
            Some((code, _)) => {
                tracing::info!(printer = req.printer, paper = req.driver_paper, exit = code, "sumatra");
                errors::from_sumatra_exit(code).map_or(Ok(()), Err)
            }
        }
    }

    fn spool(&self, printer: &str, document: &str) -> Spool {
        let script = format!(
            "@(Get-PrintJob -PrinterName {} -ErrorAction SilentlyContinue | Select-Object DocumentName,@{{n='JobStatus';e={{[string]$_.JobStatus}}}}) | ConvertTo-Json -Compress",
            ps_quote(printer)
        );
        let Some(out) = powershell(&script, Duration::from_secs(10)) else { return Spool::Pending };
        let jobs = one_or_many::<PsJob>(&out);
        match jobs.iter().find(|j| j.document_name.contains(document)) {
            None => {
                // Job left the queue. A printer-level fault right now still means "not on paper yet".
                let st = self.status(printer);
                match st.reason {
                    Some(r) if r != Reason::PrinterNotFound => Spool::Problem(r),
                    _ => Spool::Done,
                }
            }
            Some(j) => match errors::from_printer_status(&j.job_status) {
                Some(Reason::PrintFailed) | None => {
                    // Job status is often just "Error"; the printer status says why.
                    let st = self.status(printer);
                    match (st.reason, errors::from_printer_status(&j.job_status)) {
                        (Some(r), _) => Spool::Problem(r),
                        (None, Some(r)) => Spool::Problem(r),
                        (None, None) => Spool::Pending,
                    }
                }
                Some(r) => Spool::Problem(r),
            },
        }
    }

    fn devmode_warnings(&self, printer: &str, paper: &str) -> Vec<String> {
        let script = format!("[string](Get-PrintConfiguration -PrinterName {} -ErrorAction SilentlyContinue).PaperSize", ps_quote(printer));
        let Some(cur) = powershell(&script, Duration::from_secs(10)) else { return vec![] };
        let cur = cur.trim().to_ascii_lowercase();
        let want_a4 = paper == "a4";
        let is_a4 = cur.contains("a4");
        if !cur.is_empty() && want_a4 != is_a4 {
            vec!["driver-settings-changed".into()]
        } else {
            vec![]
        }
    }
}

// ------------------------------------------------------------------ test backend

/// In-memory printer for unit tests and for running the API without hardware.
#[derive(Default)]
pub struct MockBackend {
    pub fail_once: std::sync::Mutex<Option<Reason>>,
    pub printed: std::sync::Mutex<Vec<String>>,
}

impl PrinterBackend for MockBackend {
    fn list(&self) -> Vec<PrinterInfo> {
        vec![PrinterInfo {
            name: "EPSON L805 Series".into(),
            is_default: true,
            status: "ready".into(),
            status_reason: None,
            paper_sizes: vec!["A4".into(), "4 x 6 in (Borderless)".into(), "4 x 6 in".into()],
            laser: false,
        }]
    }
    fn status(&self, _p: &str) -> PrinterStatus {
        PrinterStatus { ready: true, reason: None, warnings: vec![] }
    }
    fn print(&self, req: &PrintRequest) -> Result<(), Reason> {
        if let Some(r) = self.fail_once.lock().unwrap_or_else(|e| e.into_inner()).take() {
            if !r.is_holdable() {
                return Err(r);
            }
        }
        self.printed.lock().unwrap_or_else(|e| e.into_inner()).push(req.pdf.file_name().unwrap().to_string_lossy().to_string());
        Ok(())
    }
    fn spool(&self, _p: &str, _d: &str) -> Spool {
        Spool::Done
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hides_virtual_printers() {
        assert!(is_virtual("Microsoft Print to PDF"));
        assert!(is_virtual("OneNote (Desktop)"));
        assert!(is_virtual("Fax"));
        assert!(!is_virtual("EPSON L805 Series"));
        assert!(!is_virtual("Canon G3010 series"));
    }

    #[test]
    fn picks_driver_paper_names() {
        let epson = vec!["A4".to_string(), "4 x 6 in (Borderless)".into(), "4 x 6 in".into(), "Letter".into()];
        assert_eq!(driver_paper_name("4x6", &epson), "4 x 6 in");
        let canon = vec!["A4".to_string(), "10x15cm(4x6)".into()];
        assert_eq!(driver_paper_name("4x6", &canon), "10x15cm(4x6)");
        assert_eq!(driver_paper_name("4x6", &[]), "4x6");
        assert_eq!(driver_paper_name("a4", &epson), "A4");
    }

    #[test]
    fn laser_hint() {
        assert!(looks_laser("HP LaserJet Pro M126nw", ""));
        assert!(looks_laser("Canon LBP2900", ""));
        assert!(looks_laser("Brother HL-L2321D series", ""));
        assert!(!looks_laser("EPSON L3250 Series", "EPSON L3250 Series"));
    }

    #[test]
    fn ps_json_one_or_many() {
        let one: Vec<PsJob> = one_or_many(r#"{"DocumentName":"TurantPhoto-ab12.pdf","JobStatus":"Printing"}"#);
        assert_eq!(one.len(), 1);
        let many: Vec<PsJob> = one_or_many(r#"[{"DocumentName":"a","JobStatus":""},{"DocumentName":"b","JobStatus":"Error"}]"#);
        assert_eq!(many.len(), 2);
        assert!(one_or_many::<PsJob>("").is_empty());
        assert_eq!(ps_quote("O'Neil"), "'O''Neil'");
    }
}
