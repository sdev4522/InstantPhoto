//! mDNS announce `_turantphoto._tcp.local.` (spec §4) with TXT helper_id, v, name. Re-announced every minute
//! and whenever the PC's LAN IP changes (Wi-Fi reconnect, wake from sleep, phone hotspot).

use crate::hub::{Core, PROTOCOL_VERSION};
use mdns_sd::{ServiceDaemon, ServiceInfo};
use std::sync::Arc;
use std::time::Duration;

const SERVICE: &str = "_turantphoto._tcp.local.";

pub fn lan_ip() -> Option<String> {
    local_ip_address::local_ip().ok().map(|ip| ip.to_string())
}

pub async fn announce(core: Arc<Core>) {
    let daemon = match ServiceDaemon::new() {
        Ok(d) => d,
        Err(e) => {
            tracing::warn!("mDNS unavailable: {e} (QR / manual IP still work)");
            return;
        }
    };
    let mut last: Option<(String, u16, String)> = None; // (ip, port, fullname)
    loop {
        let port = core.port();
        if let (Some(ip), true) = (lan_ip(), port != 0) {
            let changed = last.as_ref().map(|(i, p, _)| i != &ip || *p != port).unwrap_or(true);
            if changed {
                if let Some((_, _, full)) = last.take() {
                    let _ = daemon.unregister(&full);
                }
            }
            let instance = format!("TurantPhoto-{}", &core.helper_id[..8]);
            let host = format!("turant-{}.local.", &core.helper_id[..8]);
            let v = PROTOCOL_VERSION.to_string();
            let props = [("helper_id", core.helper_id.as_str()), ("v", v.as_str()), ("name", core.helper_name.as_str())];
            match ServiceInfo::new(SERVICE, &instance, &host, ip.as_str(), port, &props[..]) {
                Ok(info) => {
                    let full = info.get_fullname().to_string();
                    if let Err(e) = daemon.register(info) {
                        tracing::warn!("mDNS register failed: {e}");
                    } else if changed {
                        tracing::info!(%ip, port, "mDNS announced");
                    }
                    last = Some((ip, port, full));
                }
                Err(e) => tracing::warn!("mDNS info: {e}"),
            }
        }
        tokio::time::sleep(Duration::from_secs(60)).await;
    }
}
