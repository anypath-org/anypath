use std::{
    io::{self, BufRead, BufReader, Read, Write},
    net::{Ipv6Addr, TcpStream, ToSocketAddrs},
    time::Duration,
};

const INVALID: &str = "请填写 HTTP 代理主机和端口，例如 127.0.0.1:7890";

pub fn normalize(raw: &str) -> Result<String, &'static str> {
    let text = raw.trim();
    let addr = text.strip_prefix("http://").unwrap_or(text);
    let addr = addr.strip_suffix('/').unwrap_or(addr);
    let (host, port) = addr.rsplit_once(':').ok_or(INVALID)?;
    let port = port.parse::<u16>().ok().filter(|p| *p > 0).ok_or(INVALID)?;
    let valid = if host.starts_with('[') && host.ends_with(']') {
        host[1..host.len() - 1].parse::<Ipv6Addr>().is_ok()
    } else {
        host.len() <= 253
            && host.split('.').all(|label| {
                !label.is_empty()
                    && label.len() <= 63
                    && !label.starts_with('-')
                    && !label.ends_with('-')
                    && label
                        .bytes()
                        .all(|c| c.is_ascii_alphanumeric() || c == b'-')
            })
    };
    if !valid {
        return Err(INVALID);
    }
    Ok(format!("http://{host}:{port}"))
}

// The target comes only from the validated update origin. TLS runs
// end-to-end after the HTTP CONNECT response.
pub fn proxy_connection(address: &str) -> io::Result<TcpStream> {
    let host = address
        .strip_prefix("http://")
        .ok_or_else(|| io::Error::other(INVALID))?;
    let stream = host
        .to_socket_addrs()?
        .find_map(|addr| TcpStream::connect_timeout(&addr, Duration::from_secs(5)).ok())
        .ok_or_else(|| io::Error::other("无法连接代理"))?;
    Ok(stream)
}
pub fn tunnel(address: &str, target: &str) -> io::Result<TcpStream> {
    let mut stream = proxy_connection(address)?;
    stream.set_read_timeout(Some(Duration::from_secs(8)))?;
    stream.set_write_timeout(Some(Duration::from_secs(8)))?;
    write!(
        stream,
        "CONNECT {target} HTTP/1.1\r\nHost: {target}\r\n\r\n"
    )?;
    let mut headers = BufReader::new((&stream).take(16384));
    let mut line = String::new();
    headers.read_line(&mut line)?;
    let mut words = line.split_whitespace();
    if !matches!(words.next(), Some("HTTP/1.0" | "HTTP/1.1")) || words.next() != Some("200") {
        return Err(io::Error::other("代理拒绝连接"));
    }
    loop {
        line.clear();
        if headers.read_line(&mut line)? == 0 {
            return Err(io::Error::other("代理响应不完整"));
        }
        if line == "\r\n" {
            break;
        }
    }
    Ok(stream)
}

#[derive(Clone, Default)]
#[cfg_attr(windows, derive(serde::Serialize))]
pub struct Progress {
    pub stage: &'static str,
    pub version: String,
    pub received: u64,
    pub total: Option<u64>,
    pub message: &'static str,
}
impl Progress {
    pub fn begin(&mut self) -> bool {
        if matches!(self.stage, "checking" | "download" | "verifying") {
            return false;
        }
        *self = Self {
            stage: "checking",
            ..Self::default()
        };
        true
    }
    pub fn chunk(&mut self, size: usize, total: Option<u64>) {
        self.stage = "download";
        self.received += size as u64;
        self.total = total;
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{BufRead, BufReader, Write};
    use std::net::TcpListener;
    #[test]
    fn addresses() {
        for addr in ["127.0.0.1:7890", "http://127.0.0.1:7890/"] {
            assert_eq!(normalize(addr).unwrap(), "http://127.0.0.1:7890");
        }
        assert_eq!(normalize("http://[::1]:80").unwrap(), "http://[::1]:80");
        for bad in [
            "https://example.com:443",
            "host",
            "host:0",
            "host:99999",
            "http://u:p@host:88",
            "http://host:80/a",
            "host:88?x",
            "h\r\nx:1",
            "h --evil:1",
            "host#x:12",
            "file:///tmp",
        ] {
            assert!(normalize(bad).is_err(), "{bad}")
        }
    }
    #[test]
    fn tunnel_only_accepts_success() {
        for code in [200, 403, 407] {
            let server = TcpListener::bind("127.0.0.1:0").unwrap();
            let addr = format!("http://{}", server.local_addr().unwrap());
            let task = std::thread::spawn(move || {
                let (mut s, _) = server.accept().unwrap();
                let mut input = BufReader::new(&s);
                let mut line = String::new();
                input.read_line(&mut line).unwrap();
                assert_eq!(line, "CONNECT mirror.example.org:8443 HTTP/1.1\r\n");
                while line != "\r\n" {
                    line.clear();
                    assert!(input.read_line(&mut line).unwrap() > 0)
                }
                write!(s, "HTTP/1.1 {code} Result\r\n\r\n").unwrap();
            });
            assert_eq!(
                tunnel(&addr, "mirror.example.org:8443").is_ok(),
                code == 200
            );
            task.join().unwrap();
        }
    }
    #[test]
    fn no_duplicate() {
        let mut p = Progress::default();
        assert!(p.begin());
        assert!(!p.begin());
        p.chunk(100, Some(300));
        p.chunk(50, Some(300));
        assert_eq!((p.received, p.total), (150, Some(300)));
        assert!(!p.begin());
        p.stage = "failed";
        assert!(p.begin());
        assert_eq!(p.received, 0);
    }
}
