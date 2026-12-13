use super::*;

fn rect(x: i32, y: i32, width: u32, height: u32) -> Rect {
    Rect {
        x,
        y,
        width,
        height,
    }
}
fn screen(area: Rect, scale: f64) -> Screen {
    Screen { area, scale }
}
fn normal() -> Placement {
    Placement {
        bounds: rect(210, 85, 930, 650),
        scale: 1.,
        maximized: false,
    }
}

#[test]
fn restart_restores_latest_position_and_size() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("state.json");
    assert_eq!(Placement::load(&path), None);
    let mut last = normal();
    last.save(&path).unwrap();
    last.bounds = rect(315, 225, 804, 608);
    last.save(&path).unwrap();
    let saved = Placement::load(&path).unwrap();
    assert_eq!(saved, last);
    assert_eq!(
        saved.fit(&[screen(rect(0, 0, 1920, 1040), 1.)], (0, 0)),
        Some(last)
    );
}

#[test]
fn maximized_and_minimized_keep_the_restore_bounds() {
    let mut last = normal();
    last.observe(None);
    assert_eq!(last, normal());
    last.observe(Some(Placement {
        maximized: true,
        bounds: rect(-8, -8, 1936, 1056),
        ..normal()
    }));
    last.observe(None);
    assert_eq!(
        last,
        Placement {
            maximized: true,
            ..normal()
        }
    );
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("state.json");
    last.save(&path).unwrap();
    assert_eq!(Placement::load(&path), Some(last));
    last.observe(Some(normal()));
    assert_eq!(last, normal());
}

#[test]
fn secondary_screen_keeps_negative_coordinates() {
    let saved = Placement {
        bounds: rect(-1400, 60, 1100, 810),
        scale: 1.5,
        ..normal()
    };
    let screens = [
        screen(rect(0, 0, 1920, 1040), 1.),
        screen(rect(-1600, 0, 1600, 900), 1.5),
    ];
    assert_eq!(saved.fit(&screens, (0, 0)), Some(saved));
}

#[test]
fn disconnected_screen_centers_on_primary_and_rescales() {
    let saved = Placement {
        bounds: rect(-2200, 90, 1500, 900),
        scale: 1.5,
        maximized: true,
    };
    let fitted = saved
        .fit(&[screen(rect(0, 40, 1600, 960), 1.)], (0, 20))
        .unwrap();
    assert_eq!(fitted.bounds, rect(300, 210, 1000, 600));
    assert!(fitted.maximized);
    assert_eq!(fitted.scale, 1.);
}

#[test]
fn resized_desktop_keeps_window_controls_accessible() {
    let saved = Placement {
        bounds: rect(730, -100, 1400, 1024),
        ..normal()
    };
    let screen = screen(rect(30, 0, 1024, 768), 1.);
    assert_eq!(
        saved.fit(&[screen], (8, 28)).unwrap().bounds,
        rect(30, 0, 1016, 740)
    );
    assert_eq!(saved.fit(&[], (0, 0)), None);
}

#[test]
fn malformed_or_zero_size_is_ignored() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("state.json");
    std::fs::write(&path, b"{").unwrap();
    assert_eq!(Placement::load(&path), None);
    let mut last = normal();
    let tiny = Placement {
        bounds: rect(-32000, -32000, 0, 0),
        ..last
    };
    std::fs::write(&path, serde_json::to_vec(&tiny).unwrap()).unwrap();
    assert_eq!(Placement::load(&path), None);
    last.observe(Some(tiny));
    assert_eq!(last, normal());
    last.observe(Some(Placement {
        scale: 0.,
        ..normal()
    }));
    assert_eq!(last, normal());
}
