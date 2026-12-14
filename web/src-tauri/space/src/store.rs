//! Saved sessions outside Windows: one private file per space origin under the
//! application data directory. Windows uses the credential store instead.
use sha2::{Digest, Sha256};
use std::{fs, io, path::Path};

fn name(origin: &str) -> String {
    Sha256::digest(origin.as_bytes())
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}

// Same shape as the cookie accepted at sign-in.
fn valid(cookie: &str) -> bool {
    let Some((key, value)) = cookie.split_once('=') else {
        return false;
    };
    cookie.len() <= 1024
        && (key == "session"
            || key
                .strip_prefix("session_")
                .is_some_and(|n| n.parse::<u16>().is_ok()))
        && !value.is_empty()
        && value.bytes().all(|b| b.is_ascii_hexdigit() || b == b'.')
}

pub fn read(dir: &Path, origin: &str) -> Option<String> {
    let text = fs::read_to_string(dir.join(name(origin))).ok()?;
    valid(&text).then_some(text)
}

pub fn write(dir: &Path, origin: &str, cookie: Option<&str>) -> io::Result<()> {
    let path = dir.join(name(origin));
    let Some(cookie) = cookie else {
        return match fs::remove_file(&path) {
            Err(e) if e.kind() != io::ErrorKind::NotFound => Err(e),
            _ => Ok(()),
        };
    };
    if !valid(cookie) {
        return Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            "invalid session",
        ));
    }
    let mut builder = fs::DirBuilder::new();
    builder.recursive(true);
    #[cfg(unix)]
    std::os::unix::fs::DirBuilderExt::mode(&mut builder, 0o700);
    builder.create(dir)?;
    let temp = dir.join(format!("{}.tmp", name(origin)));
    let mut options = fs::OpenOptions::new();
    options.write(true).create(true).truncate(true);
    #[cfg(unix)]
    std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
    io::Write::write_all(&mut options.open(&temp)?, cookie.as_bytes())?;
    fs::rename(temp, path)
}
