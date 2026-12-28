use crate::{Result, seal};
use ring::digest;
use serde::Serialize;

// Crockford's base 32: no I, L, O and U.
const ALPHABET: &[u8; 32] = b"0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const LENGTH: usize = 28;
// The account's mark is this text sealed for a name no plugin can have.
const MARK: &str = "#sync-key";

// 12 bits that catch typing errors.
fn check(key: &[u8; 16]) -> u128 {
    let s = digest::digest(&digest::SHA256, &[b"anypath sync key", &key[..]].concat());
    (s.as_ref()[0] as u128) << 4 | (s.as_ref()[1] as u128) >> 4
}
/// 128 random bits and the check, as 28 characters in groups of four.
pub fn format(key: &[u8; 16]) -> String {
    let n = u128::from_be_bytes(*key);
    // 140 bits: the last three characters begin with the last three bits of
    // the key, so characters are taken from the two parts.
    let bit = |i: usize| {
        if i < 128 {
            (n >> (127 - i)) & 1
        } else {
            (check(key) >> (139 - i)) & 1
        }
    };
    let mut out = String::new();
    for c in 0..LENGTH {
        if c > 0 && c % 4 == 0 {
            out.push('-');
        }
        let v = (0..5).fold(0, |v, i| v << 1 | bit(c * 5 + i));
        out.push(ALPHABET[v as usize] as char);
    }
    out
}
pub fn parse(text: &str) -> Result<[u8; 16]> {
    let clean: Vec<u8> = text
        .chars()
        .filter(|c| !c.is_whitespace() && *c != '-')
        .map(|c| match c.to_ascii_uppercase() {
            'O' => b'0',
            'I' | 'L' => b'1',
            c if c.is_ascii() => c as u8,
            _ => b'?',
        })
        .collect();
    if clean.len() != LENGTH {
        return Err("同步密钥应为 28 个字母和数字".into());
    }
    let (mut n, mut sum) = (0u128, 0u128);
    for (c, x) in clean.iter().enumerate() {
        let v = ALPHABET
            .iter()
            .position(|a| a == x)
            .ok_or("同步密钥里有不会出现的字符，请检查")? as u128;
        for i in 0..5 {
            let b = v >> (4 - i) & 1;
            if c * 5 + i < 128 {
                n = n << 1 | b;
            } else {
                sum = sum << 1 | b;
            }
        }
    }
    let key = n.to_be_bytes();
    if check(&key) != sum {
        return Err("同步密钥有错字，请检查".into());
    }
    Ok(key)
}

/// A new key, not in use yet, and the mark that tells other devices of the
/// account that there is one.
#[derive(Serialize)]
pub struct Fresh {
    pub key: String,
    pub mark: String,
}
pub fn fresh() -> Result<Fresh> {
    let key = seal::random::<16>()?;
    Ok(Fresh {
        key: format(&key),
        mark: seal::seal(&key, MARK, MARK)?,
    })
}
pub(crate) fn opens(key: &[u8; 16], mark: &str) -> bool {
    seal::open(key, MARK, mark).is_some()
}
/// Whether a typed key is the one of this mark. An error tells of a typo.
pub fn matches(text: &str, mark: &str) -> Result<bool> {
    Ok(opens(&parse(text)?, mark))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn keys() {
        for key in [[0; 16], [255; 16], *b"0123456789abcdef"] {
            let text = format(&key);
            assert_eq!(text.len(), 34);
            assert_eq!(parse(&text).unwrap(), key);
            assert_eq!(parse(&text.to_lowercase().replace('-', " ")).unwrap(), key);
        }
        let key = fresh().unwrap().key;
        // Every single wrong character is a typo or, rarely, another key.
        let mut missed = 0;
        for i in (0..key.len()).filter(|i| i % 5 != 4) {
            let mut wrong = key.clone().into_bytes();
            wrong[i] = if wrong[i] == b'7' { b'8' } else { b'7' };
            missed += parse(&String::from_utf8(wrong).unwrap()).is_ok() as u32;
        }
        assert!(missed <= 1, "{missed}");
        assert!(parse(&key[..30]).unwrap_err().contains("28"));
        assert!(
            parse(&key.replacen(&key[..1], "U", 1))
                .unwrap_err()
                .contains("字符")
        );
        assert!(parse(&"密".repeat(28)).is_err());
    }
    #[test]
    fn marks() {
        let (a, b) = (fresh().unwrap(), fresh().unwrap());
        assert!(matches(&a.key, &a.mark).unwrap());
        assert!(!matches(&a.key, &b.mark).unwrap());
        assert!(!matches(&a.key, "").unwrap());
        assert!(!a.mark.contains(&a.key));
    }
}
