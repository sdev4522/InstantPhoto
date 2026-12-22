//! mDNS announce `_turantphoto._tcp.local.` (spec §4) with TXT helper_id, v, name. Re-checked every 15 s
//! and whenever the PC's LAN IP changes (Wi-Fi reconnect, wake from sleep, phone hotspot).

use crate::hub::{Core, PROTOCOL_VERSION};
use mdns_sd::{ServiceDaemon, ServiceInfo};
use std::sync::Arc;
use std::time::Duration;

const SERVICE: &str = "_turantphoto._tcp.local.";

/// Adapters a phone can never reach (VMs, VPNs, WSL, Bluetooth). Picking one of these is the classic
/// "phone can't find the PC" bug, so they are ranked last.
const VIRTUAL: [&str; 12] = ["vethernet", "virtualbox", "vmware", "hyper-v", "wsl", "docker", "loopback", "bluetooth", "tailscale", "zerotier", "vpn", "tap"];

/// Score: real private LAN first (192.168 > 10 > 172.16-31), virtual adapters and link-local last.
pub fn rank(name: &str, ip: std::net::Ipv4Addr) -> i32 {
    let o = ip.octets();
    if ip.is_loopback() || ip.is_link_local() || ip.is_unspecified() {
        return -100;
    }
    let mut score = match o {
        [192, 168, ..] => 30,
        [10, ..] => 20,
        [172, b, ..] if (16..=31).contains(&b) => 10,
        _ => 0,
    };
    let n = name.to_lowercase();
    if VIRTUAL.iter().any(|v| n.contains(v)) {
        score -= 50;
    }
    if n.contains("wi-fi") || n.contains("wifi") || n.contains("wlan") || n.contains("ethernet") {
        score += 5;
    }
    score
}

/// All usable IPv4 addresses, best first (shown in the window as fallbacks).
pub fn lan_ips() -> Vec<String> {
    let mut v: Vec<(i32, String)> = local_ip_address::list_afinet_netifas()
        .unwrap_or_default()
        .into_iter()
        .filter_map(|(name, ip)| match ip {
            std::net::IpAddr::V4(v4) => Some((rank(&name, v4), v4.to_string())),
            _ => None,
        })
        .filter(|(r, _)| *r > -100)
        .collect();
    v.sort_by(|a, b| b.0.cmp(&a.0));
    v.dedup_by(|a, b| a.1 == b.1);
    let mut out: Vec<String> = v.into_iter().map(|(_, ip)| ip).collect();
    if out.is_empty() {
        if let Ok(ip) = local_ip_address::local_ip() {
            out.push(ip.to_string());
        }
    }
    out
}

pub fn lan_ip() -> Option<String> {
    lan_ips().into_iter().next()
}

#[cfg(test)]
mod tests {
    use super::rank;
    use std::net::Ipv4Addr;

    #[test]
    fn real_wifi_beats_virtual_adapters() {
        let wifi = rank("Wi-Fi", Ipv4Addr::new(192, 168, 1, 7));
        assert!(wifi > rank("vEthernet (Default Switch)", Ipv4Addr::new(172, 20, 0, 1)));
        assert!(wifi > rank("VirtualBox Host-Only Network", Ipv4Addr::new(192, 168, 56, 1)));
        assert!(rank("Ethernet", Ipv4Addr::new(10, 0, 0, 5)) > rank("Tailscale", Ipv4Addr::new(100, 64, 0, 2)));
        assert_eq!(rank("x", Ipv4Addr::new(169, 254, 1, 1)), -100);
    }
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
    let mut tick: u32 = 0;
    loop {
        tick = tick.wrapping_add(1);
        let port = core.port();
        if let (Some(ip), true) = (lan_ip(), port != 0) {
            let changed = last.as_ref().map(|(i, p, _)| i != &ip || *p != port).unwrap_or(true);
            if changed {
                if let Some((_, _, full)) = last.take() {
                    let _ = daemon.unregister(&full);
                }
            }
            if !changed && tick % 4 != 0 {
                tokio::time::sleep(Duration::from_secs(15)).await;
                continue; // unchanged: refresh the announcement once a minute only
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
        // IP changes (DHCP renew, Wi-Fi reconnect, wake from sleep) are picked up within 15 s.
        tokio::time::sleep(Duration::from_secs(15)).await;
    }
}
