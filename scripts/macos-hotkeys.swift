// Global hotkeys while a menu of the same program is open, on real macOS
// (macos-hotkeys.test.sh). Registers Command+Shift+9 as the client does.
//   plain   nothing else
//   pump    takes waiting hotkey events from the queue while the menu tracks
//   raw     gives the key back meanwhile and reads plain key events
//   press   presses the key
import AppKit
import Carbon
import WebKit

setvbuf(stdout, nil, _IONBF, 0)
let start = Date()
func say(_ s: String) { print(String(format: "%.2f ", Date().timeIntervalSince(start)) + s) }
let mode = CommandLine.arguments[1]
let app = NSApplication.shared
var key: EventHotKeyRef?
func register() {
  RegisterEventHotKey(UInt32(kVK_ANSI_9), UInt32(cmdKey | shiftKey), EventHotKeyID(signature: 1, id: 1), GetApplicationEventTarget(), 0, &key)
}

final class Host: NSObject, NSMenuDelegate, WKScriptMessageHandler {
  var item: NSStatusItem!
  var page: WKWebView!
  var timer: Timer?
  func run() {
    let c = WKWebViewConfiguration()
    c.userContentController.add(self, name: "back")
    page = WKWebView(frame: .init(x: 0, y: 0, width: 200, height: 200), configuration: c)
    page.loadHTMLString("<p>page", baseURL: nil)
    item = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
    item.button!.title = "M"
    let m = NSMenu()
    m.delegate = self
    for t in ["One", "Two", "Three"] { m.addItem(withTitle: t, action: nil, keyEquivalent: "") }
    item.menu = m
    for (name, on) in [(NSMenu.didBeginTrackingNotification, true), (NSMenu.didEndTrackingNotification, false)] {
      NotificationCenter.default.addObserver(forName: name, object: nil, queue: nil) { _ in self.track(on) }
    }
    DispatchQueue.main.asyncAfter(deadline: .now() + 4) { self.item.button!.performClick(nil) }
    DispatchQueue.main.asyncAfter(deadline: .now() + 7) { m.cancelTracking() }
  }
  func track(_ on: Bool) {
    say(on ? "menu open" : "menu closed")
    if mode == "pump" {
      timer?.invalidate()
      timer = nil
      if on {
        timer = Timer(timeInterval: 0.05, repeats: true) { _ in
          var kind = EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyPressed))
          var e: EventRef?
          while ReceiveNextEvent(1, &kind, 0, true, &e) == noErr, let got = e {
            SendEventToEventTarget(got, GetApplicationEventTarget())
            ReleaseEvent(got)
          }
        }
        RunLoop.main.add(timer!, forMode: .eventTracking)
      }
    }
    if mode == "raw" {
      if on { UnregisterEventHotKey(key) } else { register() }
    }
  }
  func hotkey(_ how: String) {
    say(how)
    page.evaluateJavaScript("webkit.messageHandlers.back.postMessage('x')")
  }
  func userContentController(_: WKUserContentController, didReceive _: WKScriptMessage) { say("page answered") }
}
let host = Host()

if mode == "press" {
  let source = CGEventSource(stateID: .hidSystemState)
  for (k, down, f) in [
    (kVK_Command, true, CGEventFlags.maskCommand), (kVK_Shift, true, [.maskCommand, .maskShift]),
    (kVK_ANSI_9, true, [.maskCommand, .maskShift]), (kVK_ANSI_9, false, [.maskCommand, .maskShift]),
    (kVK_Shift, false, .maskCommand), (kVK_Command, false, []),
  ] {
    let e = CGEvent(keyboardEventSource: source, virtualKey: CGKeyCode(k), keyDown: down)!
    e.flags = f
    e.post(tap: .cghidEventTap)
    usleep(40000)
  }
} else {
  app.setActivationPolicy(.accessory)
  say("permissions \(CGPreflightListenEventAccess()) \(AXIsProcessTrusted())")
  var kind = EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyPressed))
  InstallEventHandler(GetApplicationEventTarget(), { _, _, _ in host.hotkey("hotkey"); return noErr }, 1, &kind, nil, nil)
  register()
  if mode == "raw" {
    var raw = EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventRawKeyDown))
    InstallEventHandler(GetEventDispatcherTarget(), { _, e, _ in
      var code: UInt32 = 0
      GetEventParameter(e, EventParamName(kEventParamKeyCode), EventParamType(typeUInt32), nil, 4, nil, &code)
      host.hotkey("raw \(code)")
      return OSStatus(eventNotHandledErr)
    }, 1, &raw, nil, nil)
  }
  host.run()
  app.run()
}
