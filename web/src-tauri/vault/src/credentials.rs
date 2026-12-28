//! The credential store of the current Windows user.
use windows_sys::Win32::Security::Credentials::*;

const NOT_FOUND: i32 = 1168;

fn wide(name: &str) -> Vec<u16> {
    name.encode_utf16().chain([0]).collect()
}
/// None when there is no such entry, an error code when that is unknown.
pub fn read(name: &str) -> Result<Option<String>, i32> {
    let mut cred = std::ptr::null_mut();
    // SAFETY: CredReadW owns the returned buffer until CredFree. Copy before freeing it.
    unsafe {
        if CredReadW(wide(name).as_ptr(), CRED_TYPE_GENERIC, 0, &mut cred) == 0 {
            return match std::io::Error::last_os_error().raw_os_error() {
                Some(NOT_FOUND) => Ok(None),
                code => Err(code.unwrap_or(-1)),
            };
        }
        let size = (*cred).CredentialBlobSize as usize;
        let data = (*cred).CredentialBlob;
        let value = if !data.is_null() && (1..=1024).contains(&size) {
            String::from_utf8(std::slice::from_raw_parts(data, size).to_vec()).map_err(|_| -1)
        } else {
            Err(-1)
        };
        CredFree(cred.cast());
        value.map(Some)
    }
}
/// Replaces or, without a value, removes an entry.
pub fn write(name: &str, value: Option<&str>) -> bool {
    let mut name = wide(name);
    // SAFETY: name and blob live for the duration of each synchronous call.
    unsafe {
        let Some(v) = value else {
            return CredDeleteW(name.as_ptr(), CRED_TYPE_GENERIC, 0) != 0;
        };
        let mut blob = v.as_bytes().to_vec();
        let c = CREDENTIALW {
            Type: CRED_TYPE_GENERIC,
            TargetName: name.as_mut_ptr(),
            CredentialBlobSize: blob.len() as u32,
            CredentialBlob: blob.as_mut_ptr(),
            Persist: CRED_PERSIST_LOCAL_MACHINE,
            ..Default::default()
        };
        CredWriteW(&c, 0) != 0
    }
}
