//! Monitor coordinates are physical pixels, including negative desktop origins.
use serde::{Deserialize, Serialize};
use std::{fs, io, path::Path};

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct Rect {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
}

#[derive(Clone, Copy, Debug)]
pub struct Screen {
    pub area: Rect,
    pub scale: f64,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct Placement {
    // Outer top-left and inner dimensions match Tauri's set_position and set_size.
    pub bounds: Rect,
    pub scale: f64,
    pub maximized: bool,
}

impl Rect {
    fn overlap(self, other: Self) -> i64 {
        fn axis(a: i32, w: u32, b: i32, v: u32) -> i64 {
            let (a, b) = (i64::from(a), i64::from(b));
            ((a + i64::from(w)).min(b + i64::from(v)) - a.max(b)).max(0)
        }
        axis(self.x, self.width, other.x, other.width)
            * axis(self.y, self.height, other.y, other.height)
    }
}

impl Placement {
    fn valid(&self) -> bool {
        (1..=65535).contains(&self.bounds.width)
            && (1..=65535).contains(&self.bounds.height)
            && (0.25..=16.).contains(&self.scale)
    }

    pub fn load(path: &Path) -> Option<Self> {
        let file = fs::File::open(path).ok()?;
        if file.metadata().ok()?.len() > 4096 {
            return None;
        }
        serde_json::from_reader::<_, Self>(file)
            .ok()
            .filter(Self::valid)
    }

    pub fn save(&self, path: &Path) -> io::Result<()> {
        let dir = path.parent().ok_or(io::ErrorKind::InvalidInput)?;
        fs::create_dir_all(dir)?;
        let mut tmp = tempfile::NamedTempFile::new_in(dir)?;
        serde_json::to_writer(&mut tmp, self)?;
        tmp.persist(path)?;
        Ok(())
    }

    // Missing samples include minimized/fullscreen windows and failed OS queries.
    pub fn observe(&mut self, sample: Option<Self>) {
        if let Some(current) = sample.filter(Self::valid) {
            if current.maximized {
                self.maximized = true;
            } else {
                *self = current;
            }
        }
    }

    /// Prefer the monitor with the most overlap, or the primary (first) monitor.
    pub fn fit(self, screens: &[Screen], frame: (u32, u32)) -> Option<Self> {
        let (screen, overlap) = screens
            .iter()
            .filter(|s| {
                s.area.width > frame.0 && s.area.height > frame.1 && (0.25..=16.).contains(&s.scale)
            })
            .map(|s| (s, self.bounds.overlap(s.area)))
            .rev()
            .max_by_key(|(_, area)| *area)?;
        let area = screen.area;
        let ratio = screen.scale / self.scale;
        let width =
            ((self.bounds.width as f64 * ratio).round() as u32).clamp(1, area.width - frame.0);
        let height =
            ((self.bounds.height as f64 * ratio).round() as u32).clamp(1, area.height - frame.1);
        let place = |value: i32, origin: i32, space: u32| {
            let room = i32::try_from(space).unwrap_or(i32::MAX);
            if overlap == 0 {
                origin.saturating_add(room / 2)
            } else {
                value.clamp(origin, origin.saturating_add(room))
            }
        };
        Some(Self {
            bounds: Rect {
                x: place(self.bounds.x, area.x, area.width - width - frame.0),
                y: place(self.bounds.y, area.y, area.height - height - frame.1),
                width,
                height,
            },
            scale: screen.scale,
            maximized: self.maximized,
        })
    }
}

#[cfg(test)]
mod tests;
