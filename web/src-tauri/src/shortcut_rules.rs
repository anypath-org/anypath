use std::collections::BTreeMap;

#[derive(Clone, Debug, PartialEq, Eq)]
#[cfg_attr(windows, derive(serde::Serialize, serde::Deserialize))]
pub struct Rule {
    pub from: String,
    pub to: String,
    pub enabled: bool,
}

pub fn defaults() -> Vec<Rule> {
    vec![Rule {
        from: "Ctrl+Alt+A".into(),
        to: "Win+Shift+S".into(),
        enabled: false,
    }]
}

// Modifier masks and virtual keys match Win32. Only accept canonical chord
// names so duplicate detection and the native confirmation show the same thing.
const MODS: [(&str, u32, u16); 4] = [
    ("Ctrl", 2, 17),
    ("Alt", 1, 18),
    ("Win", 8, 91),
    ("Shift", 4, 16),
];
// Main keys besides letters, digits and F1 to F12. web/src/shortcuts.tsx lists
// the same names. Punctuation is named after the US layout.
const NAMED: [(&str, u16); 27] = [
    ("Space", 32),
    ("Tab", 9),
    ("Enter", 13),
    ("Esc", 27),
    ("Backspace", 8),
    ("Delete", 46),
    ("Insert", 45),
    ("Home", 36),
    ("End", 35),
    ("PageUp", 33),
    ("PageDown", 34),
    ("Up", 38),
    ("Down", 40),
    ("Left", 37),
    ("Right", 39),
    ("PrintScreen", 44),
    ("`", 192),
    ("-", 189),
    ("=", 187),
    ("[", 219),
    ("]", 221),
    ("\\", 220),
    (";", 186),
    ("'", 222),
    (",", 188),
    (".", 190),
    ("/", 191),
];
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub struct Chord {
    pub mods: u32,
    pub key: u16,
}

impl Chord {
    fn parse(text: &str) -> Result<Self, String> {
        let mut rest = text;
        let mut mods = 0;
        for (label, flag, _) in MODS {
            if let Some(tail) = rest.strip_prefix(label).and_then(|s| s.strip_prefix('+')) {
                rest = tail;
                mods |= flag;
            }
        }
        let key = match rest.as_bytes() {
            [b'A'..=b'Z' | b'0'..=b'9'] => rest.as_bytes()[0] as u16,
            _ => (1..=12)
                .map(|n| (format!("F{n}"), 111 + n))
                .find(|(name, _)| rest == name)
                .map(|(_, key)| key)
                .or_else(|| NAMED.iter().find(|(name, _)| rest == *name).map(|k| k.1))
                .ok_or("不支持的组合键")?,
        };
        // Windows keeps this one to itself: it can be neither caught nor sent.
        if mods & 3 == 3 && key == 46 {
            return Err("Ctrl+Alt+Delete 由系统保留".into());
        }
        Ok(Self { mods, key })
    }
    pub fn name(self) -> String {
        let main = match self.key {
            112..=123 => format!("F{}", self.key - 111),
            key => NAMED
                .iter()
                .find(|(_, k)| *k == key)
                .map_or_else(|| (key as u8 as char).to_string(), |k| k.0.into()),
        };
        MODS.iter()
            .filter(|(_, mask, _)| self.mods & mask != 0)
            .map(|(label, _, _)| format!("{label}+"))
            .collect::<String>()
            + &main
    }
    // Taking over any other key alone would break typing.
    fn works_alone(self) -> bool {
        matches!(self.key, 112..=122 | 44)
    }
    pub fn keys(self) -> Vec<u16> {
        MODS.iter()
            .filter(|(_, mask, _)| self.mods & mask != 0)
            .map(|(_, _, key)| *key)
            .chain([self.key])
            .collect()
    }
    pub fn id(self) -> i32 {
        (self.key as i32) * 16 + self.mods as i32
    }
}

// Keys on the navigation block. Sent without this flag, they count as the
// numeric keypad and lose Shift while NumLock is on.
pub fn extended(key: u16) -> bool {
    matches!(key, 33..=40 | 44..=46 | 91)
}

pub type Bindings = BTreeMap<Chord, Chord>;

pub fn validate(rules: &[Rule]) -> Result<Bindings, String> {
    if rules.len() > 32 {
        return Err("最多可保存 32 组映射".into());
    }
    let mut bindings = Bindings::new();
    for r in rules {
        let source = Chord::parse(&r.from)?;
        let target = Chord::parse(&r.to)?;
        if source.key == 123 {
            return Err("F12 不能用作原快捷键".into());
        }
        if source.mods == 0 && !source.works_alone() {
            return Err("原快捷键须包含修饰键，或使用 F1–F11、PrintScreen".into());
        }
        if source == target {
            return Err("原快捷键和目标快捷键不能相同".into());
        }
        if r.enabled && bindings.insert(source, target).is_some() {
            return Err(format!("{} 已重复启用", r.from));
        }
    }
    if bindings.values().any(|key| bindings.contains_key(key)) {
        return Err("目标不能同时是已启用的原快捷键，以免连续触发".into());
    }
    Ok(bindings)
}

pub fn transition(
    old: &Bindings,
    new: &Bindings,
    mut register: impl FnMut(Chord, bool) -> Result<(), String>,
    save: impl FnOnce() -> Result<(), String>,
) -> Result<(), String> {
    let mut added = Vec::new();
    let change = (|| {
        for &key in new.keys().filter(|k| !old.contains_key(k)) {
            register(key, true)?;
            added.push(key);
        }
        save()
    })();
    if let Err(error) = change {
        for key in added {
            let _ = register(key, false);
        }
        return Err(error);
    }
    for &key in old.keys().filter(|k| !new.contains_key(k)) {
        register(key, false)?;
    }
    Ok(())
}
#[cfg(test)]
mod tests {
    use super::*;
    fn rule(from: &str, to: &str) -> Rule {
        Rule {
            from: from.into(),
            to: to.into(),
            enabled: true,
        }
    }
    #[test]
    fn screenshot() {
        let rules = defaults();
        assert!(!rules[0].enabled);
        assert!(validate(&rules).unwrap().is_empty());
        let mapping = validate(&[rule("Ctrl+Alt+A", "Win+Shift+S")]).unwrap();
        let (source, target) = mapping.iter().next().unwrap();
        assert_eq!((source.mods, source.key), (3, 65));
        assert_eq!(target.keys(), vec![91, 16, 83]);
        assert!(validate(&[]).unwrap().is_empty());
    }
    #[test]
    fn reject_conflicts() {
        for key in [
            "A",
            "Ctrl+",
            "Ctrl+Alt+F12",
            "Ctrl+Ctrl+A",
            "Space",
            "Left",
            "F12",
            "Ctrl+Pause",
            "Ctrl+Alt+Delete",
            "Ctrl+Alt+Shift+Delete",
            "Alt+Ctrl+A",
            "Ctrl+Alt+AA",
        ] {
            assert!(validate(&[rule(key, "Win+Shift+S")]).is_err(), "{key}");
        }
        let r = rule("Ctrl+A", "Win+Shift+S");
        for other in [
            rule("Ctrl+A", "Alt+Q"),
            rule("Win+Shift+S", "Alt+Q"),
            rule("Ctrl+B", "Ctrl+A"),
            rule("Alt+A", "Alt+A"),
        ] {
            assert!(validate(&[r.clone(), other]).is_err());
        }
        assert_eq!(validate(&[r, rule("Ctrl+F1", "Alt+9")]).unwrap().len(), 2);
    }
    #[test]
    fn more_keys() {
        for (from, to) in [
            ("F8", "Space"),
            ("PrintScreen", "Win+Shift+S"),
            ("Ctrl+Alt+Left", "Home"),
            ("Shift+Tab", "Ctrl+/"),
            ("Ctrl+=", "Ctrl+\\"),
        ] {
            let map = validate(&[rule(from, to)]).expect(from);
            let (source, target) = map.iter().next().unwrap();
            assert_eq!((source.name().as_str(), target.name().as_str()), (from, to));
        }
        assert!(validate(&[rule("F8", "Ctrl+Alt+Delete")]).is_err());
        let names: std::collections::BTreeSet<_> = NAMED.iter().map(|k| k.1).collect();
        assert_eq!(names.len(), NAMED.len());
        assert!(extended(37) && extended(44) && !extended(32) && !extended(65));
    }
    #[test]
    fn change_target_and_remove_all() {
        let old = validate(&[rule("Ctrl+Alt+A", "Win+Shift+S")]).unwrap();
        let changed = validate(&[rule("Ctrl+Alt+A", "Alt+G")]).unwrap();
        transition(&old, &changed, |_, _| panic!("source unchanged"), || Ok(())).unwrap();
        let mut removed = vec![];
        transition(
            &changed,
            &Bindings::new(),
            |key, on| {
                assert!(!on);
                removed.push(key);
                Ok(())
            },
            || Ok(()),
        )
        .unwrap();
        assert_eq!(removed, old.keys().copied().collect::<Vec<_>>());
    }
    #[test]
    fn save_failure_releases_new_binding() {
        let next = validate(&[rule("Ctrl+Alt+A", "Win+Shift+S")]).unwrap();
        let mut calls = vec![];
        let result = transition(
            &Bindings::new(),
            &next,
            |_, on| {
                calls.push(on);
                Ok(())
            },
            || Err("write failed".into()),
        );
        assert!(result.is_err());
        assert_eq!(calls, [true, false]);
    }
    #[test]
    fn registration_rollback() {
        let old = validate(&[rule("Ctrl+A", "Alt+X")]).unwrap();
        let new = validate(&[rule("Ctrl+B", "Alt+X"), rule("Ctrl+C", "Alt+Y")]).unwrap();
        let mut active = old
            .keys()
            .copied()
            .collect::<std::collections::BTreeSet<_>>();
        let result = transition(
            &old,
            &new,
            |key, on| {
                if on && key.key == 67 {
                    return Err("occupied".into());
                }
                if on {
                    active.insert(key);
                } else {
                    active.remove(&key);
                }
                Ok(())
            },
            || Ok(()),
        );
        assert!(result.is_err());
        assert_eq!(active, old.keys().copied().collect());
    }
}
