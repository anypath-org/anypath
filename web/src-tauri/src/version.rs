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
}

fn parts(s: &str) -> Option<[u64; 3]> {
    let mut fields = s.split('.');
    let mut out = [0; 3];
    for field in &mut out {
        *field = fields.next()?.parse().ok()?;
    }
    fields.next().is_none().then_some(out)
}

pub fn newer(candidate: &str, current: &str) -> bool {
    matches!((parts(candidate),parts(current)), (Some(a),Some(b)) if a>b)
}
