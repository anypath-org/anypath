// The verified bytes stay in the native process. A reply can consume only the
// package whose version was displayed, even if another release just arrived.
pub struct Pending<T> {
    retired: bool,
    ready: Option<(String, T)>,
    declined: Option<String>,
}
impl<T> Default for Pending<T> {
    fn default() -> Self {
        Self {
            retired: false,
            ready: None,
            declined: None,
        }
    }
}
impl<T> Pending<T> {
    pub fn retire(&mut self) {
        self.retired = true;
        self.ready = None;
    }
    pub fn version(&self) -> Option<&str> {
        self.ready.as_ref().map(|(v, _)| v.as_str())
    }
    pub fn needs_download(&self, version: &str, manual: bool) -> bool {
        !self.retired
            && self.version() != Some(version)
            && (manual || self.declined.as_deref() != Some(version))
    }
    pub fn offer(&mut self, version: &str, payload: T) {
        if self.retired {
            return;
        }
        self.ready = Some((version.into(), payload))
    }
    pub fn decide(&mut self, version: &str, install: bool) -> Result<Option<T>, &'static str> {
        if self.version() != Some(version) {
            return Err("更新版本已变化");
        }
        let (v, package) = self.ready.take().unwrap();
        if install {
            Ok(Some(package))
        } else {
            self.declined = Some(v);
            Ok(None)
        }
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn manual_retry_only() {
        let mut state = Pending::default();
        state.offer("1.0.0", 123);
        assert!(!state.needs_download("1.0.0", true));
        assert_eq!(state.decide("1.0.0", false), Ok(None));
        assert_eq!(state.version(), None);
        assert!(!state.needs_download("1.0.0", false));
        assert!(state.needs_download("1.0.0", true));
        assert!(state.needs_download("1.1.0", false));
    }
    #[test]
    fn only_current_once() {
        let mut state = Pending::default();
        state.offer("1.0.0", 123);
        state.offer("1.0.1", 456);
        assert!(state.decide("1.0.0", true).is_err());
        assert_eq!(state.version(), Some("1.0.1"));
        assert_eq!(state.decide("1.0.1", true), Ok(Some(456)));
        assert!(state.decide("1.0.1", true).is_err());
    }
}
#[test]
fn switching_source_discards_late_and_ready_packages() {
    let mut pending = Pending::default();
    pending.offer("1.2.3", 42);
    pending.retire();
    pending.offer("1.2.4", 99);
    assert_eq!(pending.version(), None);
    assert!(!pending.needs_download("1.2.5", true));
    assert!(pending.decide("1.2.3", true).is_err());
}
