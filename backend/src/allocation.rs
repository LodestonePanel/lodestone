//! Primary-allocation validation performed by the daemon.
//!
//! There is no allocation registry: a request simply asks the node whether the
//! given IPv4 address and port can be used right now.

use std::net::{Ipv4Addr, TcpListener, UdpSocket};

/// Check that `address` belongs to this host and that `port` is currently free.
pub fn validate(address: &str, port: u16) -> Result<(), String> {
    let address: Ipv4Addr = address
        .trim()
        .parse()
        .map_err(|_| "Primary allocation address must be a valid IPv4 address.".to_string())?;
    if port < 1024 {
        return Err("Primary allocation port must be between 1024 and 65535.".to_string());
    }
    if address.is_multicast() || address.is_broadcast() {
        return Err("Primary allocation address is not a usable IPv4 address.".to_string());
    }

    let bind_address = (address, port);
    TcpListener::bind(bind_address)
        .map_err(|error| format!("Port {port} on {address} is not available: {error}"))?;
    UdpSocket::bind(bind_address)
        .map_err(|error| format!("Port {port} on {address} is not available: {error}"))?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn free_port() -> u16 {
        let listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
        listener.local_addr().unwrap().port()
    }

    #[test]
    fn accepts_a_free_local_port() {
        let port = free_port();
        assert!(validate("127.0.0.1", port).is_ok());
    }

    #[test]
    fn rejects_invalid_addresses_and_ports() {
        assert!(validate("not-an-ip", 25565).is_err());
        assert!(validate("203.0.113.10", free_port()).is_err());
        assert!(validate("127.0.0.1", 80).is_err());
        assert!(validate("224.0.0.1", free_port()).is_err());
    }

    #[test]
    fn rejects_a_port_that_is_already_in_use() {
        let listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
        let port = listener.local_addr().unwrap().port();
        assert!(validate("127.0.0.1", port).is_err());
    }
}
