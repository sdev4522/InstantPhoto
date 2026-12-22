//! LAN API v1 (pc-helper-build-spec.md §5). Every route except /health and /pair needs
//! `Authorization: Bearer <device_token>`. Errors are always `{error, message_hi}`.

use crate::hub::{Core, Profile, HELPER_VERSION, MAX_QUEUE, MAX_SHEET_BYTES, PROTOCOL_VERSION};
use crate::db::{now, Device, Job};
use crate::errors::Reason;
use crate::pairing::{hash_token, random_token, MAX_PHONES};
use crate::queue;
use axum::extract::{DefaultBodyLimit, Multipart, Path, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use serde::Deserialize;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::sync::atomic::Ordering;
use std::sync::Arc;

pub struct ApiErr(pub Reason);

impl IntoResponse for ApiErr {
    fn into_response(self) -> Response {
        let code = StatusCode::from_u16(self.0.http_status()).unwrap_or(StatusCode::INTERNAL_SERVER_ERROR);
        (code, Json(json!({ "error": self.0.code(), "message_hi": self.0.message_hi(), "message": self.0.message_en() }))).into_response()
    }
}
impl From<Reason> for ApiErr {
    fn from(r: Reason) -> Self {
        ApiErr(r)
    }
}

type R<T> = Result<T, ApiErr>;

pub fn router(core: Arc<Core>) -> Router {
    Router::new()
        .route("/v1/health", get(health))
        .route("/v1/pair", post(pair))
        .route("/v1/printers", get(printers))
        .route("/v1/profile", get(profile_get).post(profile_set))
        .route("/v1/status", get(status))
        .route("/v1/jobs", post(submit))
        .route("/v1/jobs/{id}", get(job_get).delete(job_delete))
        .route("/v1/jobs/{id}/resume", post(job_resume))
        .route("/v1/jobs/{id}/reprint", post(job_reprint))
        .layer(DefaultBodyLimit::max(MAX_SHEET_BYTES + 64 * 1024))
        .layer(axum::middleware::from_fn(no_browsers))
        .with_state(core)
}

/// The phone app's native HTTP stack never sends `Origin`; browsers always do on cross-site requests.
/// Refusing them stops any web page open on a shop PC/phone (CSRF, DNS rebinding) from talking to the Helper.
async fn no_browsers(req: axum::extract::Request, next: axum::middleware::Next) -> Response {
    if req.headers().contains_key("origin") || req.headers().contains_key("sec-fetch-site") {
        return (StatusCode::FORBIDDEN, Json(json!({ "error": "forbidden", "message_hi": "ब्राउज़र से Helper नहीं चलता, TurantPhoto ऐप से जोड़ें" }))).into_response();
    }
    next.run(req).await
}

/// Ports tried, in order: the last port phones were paired on (sticky, so a reboot never moves us),
/// then 47821..=47830 (spec §2.1). Binds all interfaces (Wi-Fi, LAN, phone hotspot).
pub fn port_order(sticky: Option<u16>) -> Vec<u16> {
    let mut v: Vec<u16> = sticky.into_iter().filter(|p| (47821..=47830).contains(p)).collect();
    v.extend((47821..=47830u16).filter(|p| Some(*p) != sticky));
    v
}

pub async fn serve(core: Arc<Core>) -> std::io::Result<()> {
    let mut last_err = None;
    let sticky = core.db.get_meta("port").and_then(|s| s.parse::<u16>().ok());
    for port in port_order(sticky) {
        match tokio::net::TcpListener::bind(("0.0.0.0", port)).await {
            Ok(listener) => {
                if sticky != Some(port) {
                    core.db.set_meta("port", &port.to_string());
                }
                core.port.store(port, Ordering::Relaxed);
                core.server_ok.store(true, Ordering::Relaxed);
                tracing::info!(port, "LAN API listening");
                let r = axum::serve(listener, router(core.clone())).await;
                core.server_ok.store(false, Ordering::Relaxed);
                return r;
            }
            Err(e) => last_err = Some(e),
        }
    }
    Err(last_err.unwrap_or_else(|| std::io::Error::other("no free port")))
}

fn auth(core: &Core, h: &HeaderMap) -> R<Device> {
    let tok = h.get("authorization").and_then(|v| v.to_str().ok()).and_then(|v| v.strip_prefix("Bearer ")).unwrap_or("");
    if tok.is_empty() {
        return Err(Reason::Unauthorized.into());
    }
    core.db.device_by_hash(&hash_token(tok)).ok_or(ApiErr(Reason::Unauthorized))
}

fn job_json(core: &Core, j: &Job) -> Value {
    let reason = j.reason.as_deref().and_then(Reason::from_code);
    json!({
        "job_id": j.job_id,
        "state": j.state,
        "reason": j.reason,
        "message_hi": reason.map(|r| r.message_hi()),
        "message": reason.map(|r| r.message_en()),
        "warnings": j.warnings,
        "position": core.db.position(&j.job_id),
        "created_at": chrono::DateTime::from_timestamp(j.created_at, 0).map(|d| d.to_rfc3339()),
        "finished_at": j.finished_at.and_then(|t| chrono::DateTime::from_timestamp(t, 0)).map(|d| d.to_rfc3339()),
    })
}

async fn blocking<T: Send + 'static>(f: impl FnOnce() -> T + Send + 'static) -> T {
    tokio::task::spawn_blocking(f).await.expect("blocking task")
}

// ---------------------------------------------------------------- handlers

/// No auth, no printer names (spec §5.3). helper_id lets a paired phone find us again after an IP change.
async fn health(State(core): State<Arc<Core>>) -> Json<Value> {
    Json(json!({
        "helper_id": core.helper_id,
        "helper_version": HELPER_VERSION,
        "protocol_version": PROTOCOL_VERSION,
        "uptime_s": core.started.elapsed().as_secs(),
        "queue_length": core.db.queue_len(),
    }))
}

#[derive(Deserialize)]
struct PairReq {
    pairing_token: String,
    device_id: String,
    #[serde(default)]
    shop_id: String,
    #[serde(default)]
    device_name: String,
}

async fn pair(State(core): State<Arc<Core>>, Json(b): Json<PairReq>) -> R<Json<Value>> {
    if b.device_id.is_empty() || b.device_id.len() > 128 {
        return Err(Reason::BadRequest.into());
    }
    core.pairing.lock().unwrap_or_else(|e| e.into_inner()).verify(&b.pairing_token)?;
    let repairing = core.db.devices().iter().any(|d| d.device_id == b.device_id);
    if !repairing && core.db.device_count() >= MAX_PHONES {
        return Err(Reason::TooManyPhones.into());
    }
    let token = random_token();
    let name: String = if b.device_name.is_empty() { "Phone".into() } else { b.device_name.chars().take(60).collect() };
    core.db.add_device(&b.device_id, &name, &b.shop_id, &hash_token(&token)).map_err(|_| ApiErr(Reason::BadRequest))?;
    core.pairing.lock().unwrap_or_else(|e| e.into_inner()).renew(); // the shown QR is spent; show a fresh one for the next phone
    tracing::info!(device = %name, "phone paired");
    Ok(Json(json!({
        "device_token": token,
        "helper_id": core.helper_id,
        "protocol_version": PROTOCOL_VERSION,
        "helper_version": HELPER_VERSION,
    })))
}

async fn printers(State(core): State<Arc<Core>>, h: HeaderMap) -> R<Json<Value>> {
    auth(&core, &h)?;
    let c = core.clone();
    let list = blocking(move || c.printers(true)).await;
    Ok(Json(serde_json::to_value(list).unwrap_or(json!([]))))
}

async fn profile_get(State(core): State<Arc<Core>>, h: HeaderMap) -> R<Json<Value>> {
    auth(&core, &h)?;
    Ok(Json(serde_json::to_value(core.profile()).unwrap_or(json!({}))))
}

async fn profile_set(State(core): State<Arc<Core>>, h: HeaderMap, Json(p): Json<Profile>) -> R<Json<Value>> {
    auth(&core, &h)?;
    if !matches!(p.paper.as_str(), "4x6" | "a4") {
        return Err(Reason::WrongPaper.into());
    }
    if !p.printer_name.is_empty() {
        let c = core.clone();
        let names: Vec<String> = blocking(move || c.printers(true)).await.into_iter().map(|x| x.name).collect();
        if !names.contains(&p.printer_name) {
            return Err(Reason::PrinterNotFound.into());
        }
    }
    let saved = core.save_profile(p);
    Ok(Json(json!({ "profile_id": saved.profile_id, "saved": true })))
}

async fn status(State(core): State<Arc<Core>>, h: HeaderMap) -> R<Json<Value>> {
    auth(&core, &h)?;
    let c = core.clone();
    let (name, st) = blocking(move || c.status()).await;
    Ok(Json(json!({
        "printer_name": name,
        "ready": st.ready,
        "reason": st.reason.map(|r| r.code()),
        "message_hi": st.reason.map(|r| r.message_hi()),
        "message": st.reason.map(|r| r.message_en()),
        "warnings": st.warnings,
        "queue_length": core.db.queue_len(),
    })))
}

#[derive(Deserialize)]
struct Meta {
    job_id: String,
    idempotency_key: String,
    #[serde(default)]
    printer_name: Option<String>,
    paper: String,
    #[serde(default = "d_media")]
    media: String,
    #[serde(default = "d_quality")]
    quality: String,
    #[serde(default)]
    borderless: bool,
    #[serde(default = "d_copies")]
    copies: u32,
    sheet_sha256: String,
    #[serde(default)]
    calibration: bool,
    #[serde(default)]
    protocol_version: Option<u32>,
}
fn d_media() -> String { "glossy".into() }
fn d_quality() -> String { "high".into() }
fn d_copies() -> u32 { 1 }

fn is_uuid(s: &str) -> bool {
    uuid::Uuid::parse_str(s).is_ok()
}

async fn submit(State(core): State<Arc<Core>>, h: HeaderMap, mut mp: Multipart) -> R<Response> {
    let dev = auth(&core, &h)?;
    let proto = h.get("x-turant-protocol").and_then(|v| v.to_str().ok()).and_then(|v| v.parse::<u32>().ok()).unwrap_or(1);
    if proto > PROTOCOL_VERSION {
        return Err(Reason::HelperUpdateNeeded.into());
    }
    let mut meta: Option<Meta> = None;
    let mut sheet: Option<Vec<u8>> = None;
    while let Some(field) = mp.next_field().await.map_err(|_| ApiErr(Reason::SheetCorrupt))? {
        let name = field.name().unwrap_or("").to_string();
        let bytes = field.bytes().await.map_err(|_| ApiErr(Reason::SheetCorrupt))?;
        match name.as_str() {
            "metadata" | "meta" => meta = Some(serde_json::from_slice(&bytes).map_err(|_| ApiErr(Reason::BadRequest))?),
            "sheet" | "sheet.pdf" => {
                if bytes.len() > MAX_SHEET_BYTES {
                    return Err(Reason::TooLarge.into());
                }
                sheet = Some(bytes.to_vec());
            }
            _ => {}
        }
    }
    let meta = meta.ok_or(ApiErr(Reason::BadRequest))?;
    if meta.protocol_version.unwrap_or(1) > PROTOCOL_VERSION {
        return Err(Reason::HelperUpdateNeeded.into());
    }
    // Path traversal / garbage: ids must be UUIDs; file paths never come from the client (spec §9).
    if !is_uuid(&meta.job_id) || !is_uuid(&meta.idempotency_key) {
        return Err(Reason::BadRequest.into());
    }
    // Idempotency first: a network retry gets the existing job, never a second print.
    if let Some(prev) = core.db.job_by_key(&meta.idempotency_key) {
        return Ok((StatusCode::OK, Json(job_json(&core, &prev))).into_response());
    }
    // Reject rather than guess a size (spec §5.4).
    if !matches!(meta.paper.as_str(), "4x6" | "a4") {
        return Err(Reason::WrongPaper.into());
    }
    if !(1..=10).contains(&meta.copies) {
        return Err(Reason::BadRequest.into());
    }
    let sheet = sheet.ok_or(ApiErr(Reason::SheetCorrupt))?;
    if hex::encode(Sha256::digest(&sheet)) != meta.sheet_sha256.to_ascii_lowercase() || !sheet.starts_with(b"%PDF-") {
        return Err(Reason::SheetCorrupt.into());
    }
    let printer = match meta.printer_name.filter(|n| !n.is_empty()) {
        Some(n) => n,
        None => core.chosen_printer().ok_or(ApiErr(Reason::PrinterNotFound))?,
    };
    let c = core.clone();
    let known: Vec<String> = blocking(move || c.printers(false)).await.into_iter().map(|p| p.name).collect();
    if !known.contains(&printer) {
        return Err(Reason::PrinterNotFound.into());
    }
    if core.db.queue_len() >= MAX_QUEUE {
        return Err(Reason::QueueFull.into());
    }
    if core.db.job(&meta.job_id).is_some() {
        return Err(Reason::BadRequest.into()); // same job_id with a different key
    }
    std::fs::write(core.sheet_path(&meta.job_id), &sheet).map_err(|_| ApiErr(Reason::PrintFailed))?;
    let job = Job {
        job_id: meta.job_id.clone(),
        idempotency_key: meta.idempotency_key,
        printer_name: printer,
        paper: meta.paper,
        media: meta.media,
        quality: meta.quality,
        borderless: meta.borderless,
        copies: meta.copies,
        calibration: meta.calibration,
        sheet_sha256: meta.sheet_sha256.to_ascii_lowercase(),
        state: "queued".into(),
        reason: None,
        warnings: vec![],
        device_id: dev.device_id,
        created_at: now(),
        finished_at: None,
    };
    if core.db.insert_job(&job).is_err() {
        // Lost a race with an identical retry: return that one.
        let _ = std::fs::remove_file(core.sheet_path(&job.job_id));
        let prev = core.db.job_by_key(&job.idempotency_key).ok_or(ApiErr(Reason::BadRequest))?;
        return Ok((StatusCode::OK, Json(job_json(&core, &prev))).into_response());
    }
    tracing::info!(job = %job.job_id, printer = %job.printer_name, paper = %job.paper, copies = job.copies, bytes = sheet.len(), "job queued");
    core.wake.notify_one();
    Ok((StatusCode::ACCEPTED, Json(job_json(&core, &job))).into_response())
}

async fn job_get(State(core): State<Arc<Core>>, h: HeaderMap, Path(id): Path<String>) -> R<Json<Value>> {
    auth(&core, &h)?;
    let j = core.db.job(&id).ok_or(ApiErr(Reason::NotFound))?;
    Ok(Json(job_json(&core, &j)))
}

async fn job_delete(State(core): State<Arc<Core>>, h: HeaderMap, Path(id): Path<String>) -> R<Json<Value>> {
    auth(&core, &h)?;
    queue::cancel(&core, &id)?;
    Ok(Json(json!({ "cancelled": true })))
}

async fn job_resume(State(core): State<Arc<Core>>, h: HeaderMap, Path(id): Path<String>) -> R<Json<Value>> {
    auth(&core, &h)?;
    let j = queue::resume(&core, &id)?;
    Ok(Json(job_json(&core, &j)))
}

/// Same sheet again as a NEW job (only while the sheet is still kept: failed/unknown ≤ 10 min).
/// Phone decides free vs paid; the Helper never counts quota.
async fn job_reprint(State(core): State<Arc<Core>>, h: HeaderMap, Path(id): Path<String>) -> R<Response> {
    let dev = auth(&core, &h)?;
    let orig = core.db.job(&id).ok_or(ApiErr(Reason::NotFound))?;
    let src = core.sheet_path(&orig.job_id);
    if !src.exists() {
        return Err(Reason::NotFound.into()); // phone re-sends the sheet as a new job
    }
    if core.db.queue_len() >= MAX_QUEUE {
        return Err(Reason::QueueFull.into());
    }
    let new_id = uuid::Uuid::new_v4().to_string();
    std::fs::copy(&src, core.sheet_path(&new_id)).map_err(|_| ApiErr(Reason::PrintFailed))?;
    let job = Job {
        job_id: new_id.clone(),
        idempotency_key: uuid::Uuid::new_v4().to_string(),
        state: "queued".into(),
        reason: None,
        warnings: vec![],
        device_id: dev.device_id,
        created_at: now(),
        finished_at: None,
        ..orig
    };
    core.db.insert_job(&job).map_err(|_| ApiErr(Reason::BadRequest))?;
    core.wake.notify_one();
    Ok((StatusCode::ACCEPTED, Json(job_json(&core, &job))).into_response())
}

#[cfg(test)]
mod tests {

    #[test]
    fn sticky_port_first_then_range() {
        assert_eq!(super::port_order(Some(47824))[..2], [47824, 47821]);
        assert_eq!(super::port_order(None)[0], 47821);
        assert_eq!(super::port_order(Some(9999)).len(), 10);
        assert_eq!(super::port_order(Some(47824)).len(), 10);
    }

    use super::*;
    use crate::db::Db;
    use crate::printers::MockBackend;
    use axum::body::Body;
    use axum::http::Request;
    use http_body_util::BodyExt;
    use tower::ServiceExt;

    fn core() -> (Arc<Core>, tempfile::TempDir) {
        let dir = tempfile::tempdir().unwrap();
        (Core::new(Db::memory(), Arc::new(MockBackend::default()), dir.path().to_path_buf()), dir)
    }

    async fn call(core: &Arc<Core>, req: Request<Body>) -> (u16, Value) {
        let res = router(core.clone()).oneshot(req).await.unwrap();
        let status = res.status().as_u16();
        let bytes = res.into_body().collect().await.unwrap().to_bytes();
        (status, serde_json::from_slice(&bytes).unwrap_or(Value::Null))
    }

    async fn paired(core: &Arc<Core>) -> String {
        let tok = core.pairing.lock().unwrap_or_else(|e| e.into_inner()).token().to_string();
        let body = json!({ "pairing_token": tok, "device_id": "phone-1", "shop_id": "s1", "device_name": "Operator" }).to_string();
        let (st, v) = call(core, Request::post("/v1/pair").header("content-type", "application/json").body(Body::from(body)).unwrap()).await;
        assert_eq!(st, 200, "{v}");
        v["device_token"].as_str().unwrap().to_string()
    }

    fn multipart(meta: &Value, pdf: &[u8]) -> (String, Vec<u8>) {
        let b = "XBOUNDARYX";
        let mut body = Vec::new();
        body.extend_from_slice(format!("--{b}\r\nContent-Disposition: form-data; name=\"metadata\"\r\n\r\n{meta}\r\n").as_bytes());
        body.extend_from_slice(format!("--{b}\r\nContent-Disposition: form-data; name=\"sheet\"; filename=\"sheet.pdf\"\r\nContent-Type: application/pdf\r\n\r\n").as_bytes());
        body.extend_from_slice(pdf);
        body.extend_from_slice(format!("\r\n--{b}--\r\n").as_bytes());
        (format!("multipart/form-data; boundary={b}"), body)
    }

    fn meta(id: &str, key: &str, pdf: &[u8]) -> Value {
        json!({ "job_id": id, "idempotency_key": key, "printer_name": "EPSON L805 Series", "paper": "4x6", "media": "glossy",
                "quality": "high", "copies": 1, "sheet_sha256": hex::encode(Sha256::digest(pdf)), "created_at": "2026-12-22T10:15:00+05:30" })
    }

    async fn submit_req(core: &Arc<Core>, tok: &str, m: &Value, pdf: &[u8]) -> (u16, Value) {
        let (ct, body) = multipart(m, pdf);
        call(core, Request::post("/v1/jobs").header("authorization", format!("Bearer {tok}")).header("content-type", ct).body(Body::from(body)).unwrap()).await
    }

    #[tokio::test]
    async fn health_needs_no_auth_and_hides_printer() {
        let (c, _d) = core();
        let (st, v) = call(&c, Request::get("/v1/health").body(Body::empty()).unwrap()).await;
        assert_eq!(st, 200);
        assert_eq!(v["protocol_version"], 1);
        assert!(v.get("printer_name").is_none());
    }

    #[tokio::test]
    async fn browser_requests_are_refused() {
        let (c, _d) = core();
        let (st, v) = call(&c, Request::get("/v1/health").header("origin", "http://evil.example").body(Body::empty()).unwrap()).await;
        assert_eq!(st, 403);
        assert_eq!(v["error"], "forbidden");
        let (st, _) = call(&c, Request::get("/v1/health").body(Body::empty()).unwrap()).await;
        assert_eq!(st, 200);
    }

    #[tokio::test]
    async fn auth_required_and_revocable() {
        let (c, _d) = core();
        let (st, v) = call(&c, Request::get("/v1/status").body(Body::empty()).unwrap()).await;
        assert_eq!(st, 401);
        assert_eq!(v["error"], "unauthorized");
        assert!(v["message_hi"].as_str().unwrap().contains("QR"));
        let tok = paired(&c).await;
        let ok = call(&c, Request::get("/v1/status").header("authorization", format!("Bearer {tok}")).body(Body::empty()).unwrap()).await;
        assert_eq!(ok.0, 200);
        let id = c.db.devices()[0].id;
        c.db.revoke_device(id);
        let gone = call(&c, Request::get("/v1/status").header("authorization", format!("Bearer {tok}")).body(Body::empty()).unwrap()).await;
        assert_eq!(gone.0, 401);
    }

    #[tokio::test]
    async fn pairing_token_is_one_time() {
        let (c, _d) = core();
        let tok = c.pairing.lock().unwrap_or_else(|e| e.into_inner()).token().to_string();
        let body = json!({ "pairing_token": tok, "device_id": "p1" }).to_string();
        let r1 = call(&c, Request::post("/v1/pair").header("content-type", "application/json").body(Body::from(body.clone())).unwrap()).await;
        assert_eq!(r1.0, 200);
        let r2 = call(&c, Request::post("/v1/pair").header("content-type", "application/json").body(Body::from(body)).unwrap()).await;
        assert_eq!(r2.0, 403);
        assert_eq!(r2.1["error"], "bad-pairing-token");
    }

    #[tokio::test]
    async fn idempotent_submit_validation_and_print() {
        let (c, _d) = core();
        let tok = paired(&c).await;
        let pdf = crate::testpdf::test_sheet("4x6");
        let (id, key) = (uuid::Uuid::new_v4().to_string(), uuid::Uuid::new_v4().to_string());
        let m = meta(&id, &key, &pdf);
        let (s1, v1) = submit_req(&c, &tok, &m, &pdf).await;
        assert_eq!(s1, 202, "{v1}");
        assert_eq!(v1["state"], "queued");
        let (s2, v2) = submit_req(&c, &tok, &m, &pdf).await;
        assert_eq!(s2, 200);
        assert_eq!(v2["job_id"], v1["job_id"]);
        assert_eq!(c.db.jobs_in(&["queued"]).len(), 1, "retry must not create a second job");

        // run the queue once with the mock printer → done + sheet deleted
        let j = c.db.next_queued().unwrap();
        queue::run_one(&c, j).await;
        assert_eq!(c.db.job(&id).unwrap().state, "done");
        assert!(!c.sheet_path(&id).exists(), "sheet must be deleted after print");

        // corrupt upload
        let mut bad = meta(&uuid::Uuid::new_v4().to_string(), &uuid::Uuid::new_v4().to_string(), &pdf);
        bad["sheet_sha256"] = json!("00");
        let (s3, v3) = submit_req(&c, &tok, &bad, &pdf).await;
        assert_eq!((s3, v3["error"].as_str()), (422, Some("sheet-corrupt")));
        // unknown paper → reject, never guess
        let mut p57 = meta(&uuid::Uuid::new_v4().to_string(), &uuid::Uuid::new_v4().to_string(), &pdf);
        p57["paper"] = json!("5x7");
        assert_eq!(submit_req(&c, &tok, &p57, &pdf).await.1["error"], "wrong-paper");
        // unknown printer
        let mut np = meta(&uuid::Uuid::new_v4().to_string(), &uuid::Uuid::new_v4().to_string(), &pdf);
        np["printer_name"] = json!("Nope");
        assert_eq!(submit_req(&c, &tok, &np, &pdf).await.0, 404);
        // path traversal attempt in job_id
        let trav = meta("../../evil", &uuid::Uuid::new_v4().to_string(), &pdf);
        assert_eq!(submit_req(&c, &tok, &trav, &pdf).await.0, 422);
    }

    #[tokio::test]
    async fn printer_side_failure_is_not_retried() {
        let dir = tempfile::tempdir().unwrap();
        let backend = Arc::new(MockBackend::default());
        *backend.fail_once.lock().unwrap_or_else(|e| e.into_inner()) = Some(Reason::DriverFail);
        let c = Core::new(Db::memory(), backend.clone(), dir.path().to_path_buf());
        let tok = paired(&c).await;
        let pdf = crate::testpdf::test_sheet("4x6");
        let id = uuid::Uuid::new_v4().to_string();
        submit_req(&c, &tok, &meta(&id, &uuid::Uuid::new_v4().to_string(), &pdf), &pdf).await;
        queue::run_one(&c, c.db.next_queued().unwrap()).await;
        let j = c.db.job(&id).unwrap();
        assert_eq!((j.state.as_str(), j.reason.as_deref()), ("failed", Some("driver-fail")));
        assert!(c.db.next_queued().is_none(), "no automatic retry");
        assert!(backend.printed.lock().unwrap_or_else(|e| e.into_inner()).is_empty());
    }

    #[tokio::test]
    async fn newer_protocol_is_refused() {
        let (c, _d) = core();
        let tok = paired(&c).await;
        let pdf = crate::testpdf::test_sheet("4x6");
        let (ct, body) = multipart(&meta(&uuid::Uuid::new_v4().to_string(), &uuid::Uuid::new_v4().to_string(), &pdf), &pdf);
        let (st, v) = call(&c, Request::post("/v1/jobs").header("authorization", format!("Bearer {tok}")).header("x-turant-protocol", "2")
            .header("content-type", ct).body(Body::from(body)).unwrap()).await;
        assert_eq!((st, v["error"].as_str()), (426, Some("helper-update-needed")));
    }

    #[tokio::test]
    async fn cancel_only_while_queued() {
        let (c, _d) = core();
        let tok = paired(&c).await;
        let pdf = crate::testpdf::test_sheet("a4");
        let id = uuid::Uuid::new_v4().to_string();
        let mut m = meta(&id, &uuid::Uuid::new_v4().to_string(), &pdf);
        m["paper"] = json!("a4");
        submit_req(&c, &tok, &m, &pdf).await;
        c.db.set_state(&id, "printing", None, &[]);
        let (st, _) = call(&c, Request::delete(format!("/v1/jobs/{id}")).header("authorization", format!("Bearer {tok}")).body(Body::empty()).unwrap()).await;
        assert_eq!(st, 409);
    }
}
