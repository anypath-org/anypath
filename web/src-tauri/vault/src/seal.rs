use crate::Result;
use base64::{Engine, engine::general_purpose::STANDARD};
use ring::{aead, hkdf, rand};

pub fn random<const N: usize>() -> Result<[u8; N]> {
    let mut out = [0; N];
    rand::SecureRandom::fill(&rand::SystemRandom::new(), &mut out)
        .map_err(|_| "系统随机数不可用")?;
    Ok(out)
}
fn cipher(key: &[u8; 32]) -> aead::LessSafeKey {
    aead::LessSafeKey::new(aead::UnboundKey::new(&aead::AES_256_GCM, key).expect("32 bytes"))
}
/// nonce[12] and the ciphertext. `about` is authenticated with it.
pub fn encrypt(key: &[u8; 32], about: &str, text: &str) -> Result<Vec<u8>> {
    let nonce = random::<12>()?;
    let mut body = text.as_bytes().to_vec();
    cipher(key)
        .seal_in_place_append_tag(
            aead::Nonce::assume_unique_for_key(nonce),
            aead::Aad::from(about),
            &mut body,
        )
        .map_err(|_| "加密失败")?;
    Ok([&nonce[..], &body].concat())
}
pub fn decrypt(key: &[u8; 32], about: &str, sealed: &[u8]) -> Option<String> {
    let (nonce, body) = sealed.split_at_checked(12)?;
    let mut body = body.to_vec();
    let nonce = aead::Nonce::try_assume_unique_for_key(nonce).ok()?;
    let plain = cipher(key)
        .open_in_place(nonce, aead::Aad::from(about), &mut body)
        .ok()?;
    String::from_utf8(plain.to_vec()).ok()
}

struct Length;
impl hkdf::KeyType for Length {
    fn len(&self) -> usize {
        32
    }
}
fn derive(key: &[u8], salt: &[u8], about: &str) -> [u8; 32] {
    let mut out = [0; 32];
    hkdf::Salt::new(hkdf::HKDF_SHA256, salt)
        .extract(key)
        .expand(&[b"anypath sync v2\n", about.as_bytes()], Length)
        .and_then(|okm| okm.fill(&mut out))
        .expect("32 bytes");
    out
}
const FORMAT: &str = "2.";
/// "2." base64( salt[32] nonce[12] AES-256-GCM(text) ). Every text takes a
/// new salt, and so a new key derived from the sync key and the plugin.
pub fn seal(key: &[u8], about: &str, text: &str) -> Result<String> {
    let salt = random::<32>()?;
    let body = encrypt(&derive(key, &salt, about), about, text)?;
    Ok(FORMAT.to_owned() + &STANDARD.encode([&salt[..], &body].concat()))
}
pub fn open(key: &[u8], about: &str, sealed: &str) -> Option<String> {
    let all = STANDARD.decode(sealed.strip_prefix(FORMAT)?).ok()?;
    let (salt, body) = all.split_at_checked(32)?;
    decrypt(&derive(key, salt, about), about, body)
}
