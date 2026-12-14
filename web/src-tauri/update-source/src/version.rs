// Release versions: stable X.Y.Z or beta X.Y.Z-beta.N (N 1-98). See docs/decisions/0007.
fn number(s: &str) -> Option<u64> {
    (!s.is_empty() && s.len() <= 3 && (s == "0" || !s.starts_with('0')))
        .then(|| s.parse().ok())
        .flatten()
}

/// Sort key (major, minor, patch, beta) where a stable release uses 99.
pub fn parse(s: &str) -> Option<[u64; 4]> {
    let (base, beta) = match s.split_once('-') {
        None => (s, 99),
        Some((base, pre)) => {
            let n = pre.strip_prefix("beta.")?;
            if n.len() > 2 || n.starts_with('0') {
                return None;
            }
            let n: u64 = n.parse().ok()?;
            if !(1..=98).contains(&n) {
                return None;
            }
            (base, n)
        }
    };
    let mut fields = base.split('.');
    let mut out = [0, 0, 0, beta];
    for field in &mut out[..3] {
        *field = number(fields.next()?)?;
    }
    fields.next().is_none().then_some(out)
}

pub fn is_beta(s: &str) -> bool {
    matches!(parse(s), Some([_, _, _, n]) if n != 99)
}

pub fn newer(candidate: &str, current: &str) -> bool {
    matches!((parse(candidate), parse(current)), (Some(a), Some(b)) if a > b)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn release_signal() {
        for version in ["ping", "0.1.1", "0.1.2", "0.1.2.1", "2.0", "1.2.beta"] {
            assert!(!newer(version, "0.1.2"));
        }
        assert!(newer("0.1.10", "0.1.9"));
        assert!(newer("1.0.0", "0.9.9"));
    }
    #[test]
    fn beta_order() {
        assert!(newer("1.0.9-beta.1", "1.0.8"));
        assert!(newer("1.0.9-beta.2", "1.0.9-beta.1"));
        assert!(newer("1.0.9-beta.10", "1.0.9-beta.9"));
        assert!(newer("1.0.9", "1.0.9-beta.2"));
        assert!(!newer("1.0.9-beta.3", "1.0.9"));
        assert!(newer("1.0.10-beta.1", "1.0.9"));
        for bad in [
            "1.0.9-rc.1",
            "1.0.9-beta.0",
            "1.0.9-beta",
            "1.0.9-beta.99",
            "1.0.9-beta.01",
            "01.0.9",
        ] {
            assert!(!newer(bad, "1.0.8"), "{bad}");
        }
        assert!(is_beta("1.0.9-beta.1") && !is_beta("1.0.9") && !is_beta("x"));
    }
}
