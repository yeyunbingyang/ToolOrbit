use std::{
    net::TcpListener, os::windows::process::CommandExt, path::PathBuf, process::Command,
    sync::Mutex,
};

pub(crate) const BAIDU_PORT: u16 = 28768;
pub(crate) const PLUGIN_PORTS: std::ops::RangeInclusive<u16> = 28700..=28799;
pub(crate) const FALLBACK_PORTS: std::ops::RangeInclusive<u16> = 28780..=28799;
pub(crate) const BIND_CONFLICT_EXIT: u32 = 98;
pub(crate) static START: Mutex<()> = Mutex::new(());

pub(crate) fn conflict(port: u16) -> Option<i32> {
    TcpListener::bind(("127.0.0.1", port)).err()?.raw_os_error()
}

pub(crate) fn bind_conflict(port: u16) -> bool {
    matches!(conflict(port), Some(10013 | 10048))
}

fn dynamic_range(output: &str) -> Option<std::ops::RangeInclusive<u16>> {
    let mut values = output
        .lines()
        .filter_map(|line| line.rsplit_once(':')?.1.trim().parse::<u16>().ok());
    let start = values.next()?;
    let count = values.next()?;
    Some(start..=start.checked_add(count.checked_sub(1)?)?)
}

pub(crate) fn dynamic_tcp_ports() -> Option<std::ops::RangeInclusive<u16>> {
    let netsh = PathBuf::from(std::env::var_os("SystemRoot")?).join("System32/netsh.exe");
    let output = Command::new(netsh)
        .args(["interface", "ipv4", "show", "dynamicport", "tcp"])
        .creation_flags(0x08000000)
        .output()
        .ok()?;
    output.status.success().then_some(())?;
    dynamic_range(&String::from_utf8_lossy(&output.stdout))
}

pub(crate) fn candidates(id: &str, preferred: Option<u16>) -> impl Iterator<Item = u16> + '_ {
    let in_range = move |port, range: std::ops::RangeInclusive<u16>| {
        crate::tts::plugin_port_block(id, port).all(|member| range.contains(&member))
    };
    preferred
        .filter(move |port| {
            let range = if FALLBACK_PORTS.contains(port) {
                FALLBACK_PORTS
            } else {
                PLUGIN_PORTS
            };
            in_range(*port, range)
        })
        .into_iter()
        .chain(FALLBACK_PORTS.filter(move |port| in_range(*port, FALLBACK_PORTS)))
}

pub(crate) fn available(
    id: &str,
    port: u16,
    dynamic: Option<&std::ops::RangeInclusive<u16>>,
    active: &std::collections::HashSet<u16>,
) -> bool {
    crate::tts::plugin_port_block(id, port).all(|member| {
        !dynamic.is_some_and(|range| range.contains(&member))
            && !active.contains(&member)
            && TcpListener::bind(("127.0.0.1", member)).is_ok()
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn localized_dynamic_range_and_contiguous_fallback() {
        assert_eq!(
            dynamic_range(
                "起始端口 : 1024
端口数 : 13977"
            ),
            Some(1024..=15000)
        );
        assert_eq!(
            dynamic_range(
                "Start Port : 49152
Number of Ports : 16384"
            ),
            Some(49152..=65535)
        );
        assert_eq!(
            candidates("gpt-sovits", Some(28713))
                .take(3)
                .collect::<Vec<_>>(),
            [28713, 28783, 28784]
        );
        assert_eq!(candidates("example", Some(8000)).next(), Some(28780));
        let active = [28781].into_iter().collect();
        assert!(!available("gpt-sovits", 28783, None, &active));
        assert!(!available(
            "example",
            28780,
            Some(&(28780..=28799)),
            &active
        ));
    }

    #[test]
    fn exhausted_fallback_does_not_escape_the_pool() {
        let active = FALLBACK_PORTS.collect();
        assert!(candidates("example", None)
            .find(|port| available("example", *port, None, &active))
            .is_none());
        assert!(candidates("gpt-sovits", Some(28781))
            .filter(|port| FALLBACK_PORTS.contains(port))
            .all(|port| *crate::tts::plugin_port_block("gpt-sovits", port).start() >= 28780));
    }
}
