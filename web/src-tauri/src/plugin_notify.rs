//! Notifications of plugins (openspec/changes/pomodoro-plugin,
//! plugin-background). A plugin shows one now or books one within 24 hours;
//! the shell keeps the bookings in memory and shows them on time, whether or
//! not the plugin is still running. Nothing survives quitting the client.

pub const MAX_TITLE: usize = 64;
pub const MAX_BODY: usize = 256;
pub const MAX_PENDING: usize = 16;
pub const HORIZON_MS: i64 = 24 * 3600 * 1000;
/// Bookings missed while the computer slept are shown on waking if they are
/// at most this late, and dropped otherwise.
pub const LATE_MS: i64 = 3600 * 1000;

#[derive(Clone, Debug, PartialEq, Eq, serde::Deserialize)]
pub struct Item {
    pub plugin: String,
    /// The plugin's name: the notification's title, so a plugin cannot pass
    /// itself off as the system or AnyPath.
    pub name: String,
    pub id: String,
    /// Epoch milliseconds by this computer's clock; none shows it now.
    #[serde(default)]
    pub at: Option<i64>,
    pub title: String,
    #[serde(default)]
    pub body: String,
    /// The same in English, from a native plugin's program: it does not know
    /// the language of the interface.
    #[serde(default)]
    pub en: Option<Words>,
}

#[derive(Clone, Debug, PartialEq, Eq, serde::Deserialize)]
pub struct Words {
    pub name: String,
    pub title: String,
    #[serde(default)]
    pub body: String,
}

impl Item {
    pub fn in_language(mut self, english: bool) -> Self {
        if let (true, Some(w)) = (english, self.en.take()) {
            (self.name, self.title, self.body) = (w.name, w.title, w.body);
        }
        self
    }
}

pub fn check(item: &Item, now: i64) -> Result<(), &'static str> {
    let chars = |s: &str| s.chars().count();
    if item.plugin.is_empty() || item.plugin.len() > 200 || item.id.is_empty() || item.id.len() > 64 {
        return Err("通知标识无效");
    }
    if item.title.trim().is_empty() || chars(&item.title) > MAX_TITLE || chars(&item.name) > 48 {
        return Err("通知标题须为 1 至 64 个字符");
    }
    if chars(&item.body) > MAX_BODY {
        return Err("通知正文最多 256 个字符");
    }
    if let Some(at) = item.at {
        if at > now + HORIZON_MS {
            return Err("只能预约 24 小时内的通知");
        }
    }
    Ok(())
}

#[derive(Default)]
pub struct Schedule {
    items: Vec<Item>,
}
impl Schedule {
    /// Books `item`, replacing a booking of the same plugin and ID.
    pub fn book(&mut self, item: Item, now: i64) -> Result<(), &'static str> {
        check(&item, now)?;
        let same = |i: &Item| i.plugin == item.plugin && i.id == item.id;
        let others = self.items.iter().filter(|i| i.plugin == item.plugin && !same(i)).count();
        if others >= MAX_PENDING {
            return Err("未到期的通知已达 16 个");
        }
        self.items.retain(|i| !same(i));
        self.items.push(item);
        Ok(())
    }
    pub fn cancel(&mut self, plugin: &str, id: &str) {
        self.items.retain(|i| !(i.plugin == plugin && i.id == id));
    }
    pub fn clear(&mut self, plugin: &str) {
        self.items.retain(|i| i.plugin != plugin);
    }
    /// Removes the bookings due by `now` and returns those still worth showing.
    pub fn due(&mut self, now: i64) -> Vec<Item> {
        let (due, keep): (Vec<Item>, Vec<Item>) =
            self.items.drain(..).partition(|i| i.at.is_none_or(|at| at <= now));
        self.items = keep;
        let mut due: Vec<Item> = due
            .into_iter()
            .filter(|i| i.at.is_none_or(|at| now - at <= LATE_MS))
            .collect();
        due.sort_by_key(|i| i.at);
        due
    }
    #[cfg(test)]
    pub fn pending(&self, plugin: &str) -> usize {
        self.items.iter().filter(|i| i.plugin == plugin).count()
    }
}

#[cfg(desktop)]
pub use host::*;
#[cfg(desktop)]
mod host {
    use super::*;
    use std::{
        sync::Mutex,
        time::{Duration, SystemTime, UNIX_EPOCH},
    };
    use tauri::{AppHandle, Manager, State};
    use tauri_plugin_notification::NotificationExt;

    #[derive(Default)]
    pub struct Notices(Mutex<Schedule>);

    fn now() -> i64 {
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_millis() as i64)
            .unwrap_or(0)
    }
    fn show(app: &AppHandle, item: &Item) -> Result<(), &'static str> {
        let body = if item.body.is_empty() {
            item.title.clone()
        } else {
            format!("{}\n{}", item.title, item.body)
        };
        app.notification()
            .builder()
            .title(if item.name.is_empty() { "AnyPath" } else { &item.name })
            .body(body)
            .show()
            .map_err(|_| "无法显示通知，请在系统设置中允许 AnyPath 通知")
    }

    /// Shows a notification of a native plugin's program
    /// (openspec/changes/mail-plugin).
    pub fn show_now(app: &AppHandle, item: Item) {
        let item = item.in_language(crate::background::english());
        if check(&item, now()).is_ok() {
            let _ = show(app, &item);
        }
    }

    /// Checks the bookings every second against the wall clock: a monotonic
    /// clock may stop while the computer sleeps.
    pub fn start(app: &AppHandle) {
        let app = app.clone();
        std::thread::spawn(move || {
            loop {
                std::thread::sleep(Duration::from_secs(1));
                let due = app.state::<Notices>().0.lock().unwrap().due(now());
                for item in due {
                    let _ = show(&app, &item);
                }
            }
        });
    }

    #[tauri::command]
    pub fn notify_schedule(app: AppHandle, state: State<'_, Notices>, item: Item) -> Result<(), &'static str> {
        let t = now();
        if item.at.is_none_or(|at| at <= t) {
            check(&item, t)?;
            return show(&app, &item);
        }
        state.0.lock().unwrap().book(item, t)
    }
    #[tauri::command]
    pub fn notify_cancel(state: State<'_, Notices>, plugin: String, id: String) {
        state.0.lock().unwrap().cancel(&plugin, &id)
    }
    #[tauri::command]
    pub fn notify_clear(state: State<'_, Notices>, plugin: String) {
        state.0.lock().unwrap().clear(&plugin)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    const NOW: i64 = 1_800_000_000_000;
    fn item(plugin: &str, id: &str, at: i64) -> Item {
        Item {
            plugin: plugin.into(),
            name: "番茄钟".into(),
            id: id.into(),
            at: Some(at),
            title: "专注结束".into(),
            body: "休息 5 分钟".into(),
            en: None,
        }
    }

    #[test]
    fn books_replaces_and_cancels() {
        let mut s = Schedule::default();
        s.book(item("timer", "end", NOW + 600_000), NOW).unwrap();
        s.book(item("timer", "end", NOW + 1_200_000), NOW).unwrap();
        assert_eq!(s.pending("timer"), 1);
        assert!(s.due(NOW + 600_000).is_empty(), "replaced by the later one");
        assert_eq!(s.due(NOW + 1_200_000).len(), 1);
        assert!(s.due(NOW + 1_300_000).is_empty(), "shown once");
        s.book(item("timer", "a", NOW + 1000), NOW).unwrap();
        s.cancel("timer", "a");
        assert!(s.due(NOW + 2000).is_empty());
    }

    /// What the device program sends for a native plugin.
    #[test]
    fn reads_a_notice() {
        let i: Item = serde_json::from_str(r#"{"plugin":"org.example.mail","name":"邮箱","id":"a","title":"张三","body":"开会"}"#).unwrap();
        assert_eq!(i.at, None);
        assert!(check(&i, NOW).is_ok());
        assert_eq!(i.clone().in_language(true).title, "张三", "no English given");
        let i: Item = serde_json::from_str(r#"{"plugin":"p","name":"邮箱","id":"a","title":"新邮件","body":"开会","en":{"name":"Mail","title":"New mail","body":"开会"}}"#).unwrap();
        assert_eq!(i.clone().in_language(false).title, "新邮件");
        let i = i.in_language(true);
        assert_eq!((i.name.as_str(), i.title.as_str()), ("Mail", "New mail"));
    }

    #[test]
    fn limits() {
        let mut s = Schedule::default();
        assert!(s.book(item("timer", "far", NOW + HORIZON_MS + 1), NOW).is_err());
        assert!(s.book(item("timer", "edge", NOW + HORIZON_MS), NOW).is_ok());
        s.clear("timer");
        for i in 0..16 {
            s.book(item("timer", &format!("n{i}"), NOW + 1000), NOW).unwrap();
        }
        assert!(s.book(item("timer", "n16", NOW + 1000), NOW).is_err());
        // Replacing one of the sixteen and other plugins are fine.
        assert!(s.book(item("timer", "n3", NOW + 5000), NOW).is_ok());
        assert!(s.book(item("other", "x", NOW + 1000), NOW).is_ok());
        let long = Item { title: "长".repeat(65), ..item("timer", "n3", NOW + 1) };
        assert!(s.book(long, NOW).is_err());
        let blank = Item { title: " ".into(), ..item("timer", "n3", NOW + 1) };
        assert!(s.book(blank, NOW).is_err());
        let body = Item { body: "字".repeat(257), ..item("timer", "n3", NOW + 1) };
        assert!(s.book(body, NOW).is_err());
        let ok = Item { title: "长".repeat(64), body: "字".repeat(256), ..item("timer", "n3", NOW + 1) };
        assert!(s.book(ok, NOW).is_ok());
    }

    #[test]
    fn clears_a_plugin() {
        let mut s = Schedule::default();
        s.book(item("timer", "a", NOW + 1000), NOW).unwrap();
        s.book(item("other", "a", NOW + 1000), NOW).unwrap();
        s.clear("timer");
        let due = s.due(NOW + 1000);
        assert_eq!(due.len(), 1);
        assert_eq!(due[0].plugin, "other");
    }

    #[test]
    fn after_sleep() {
        let mut s = Schedule::default();
        s.book(item("timer", "stale", NOW + 1000), NOW).unwrap();
        s.book(item("timer", "recent", NOW + 2000), NOW).unwrap();
        // Woke exactly an hour after the second: it is shown, the first is too late.
        let woke = NOW + 2000 + LATE_MS;
        let due = s.due(woke);
        assert_eq!(due.iter().map(|i| i.id.as_str()).collect::<Vec<_>>(), ["recent"]);
        assert_eq!(s.pending("timer"), 0, "the late one is dropped, not kept");
    }
}
