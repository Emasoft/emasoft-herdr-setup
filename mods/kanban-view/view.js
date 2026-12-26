// One web page in macOS's own web view, in a window that covers the Herdr window. Run by kanban.sh:
//   printf <url> | osascript -l JavaScript view.js <dark|light>
// It ends with Exit, Cmd-W, Esc (when the page has nothing of its own to close) or when Herdr quits. It waits for
// events only: no timer, no polling. Hidden with Herdr, so macOS slows the page down when nobody sees it.
ObjC.import('Cocoa'); ObjC.import('WebKit'); ObjC.import('CoreGraphics')
const HERDR = 'dev.herdr.app', BAR = 34
let win, web, herdr, title, delegate

// Herdr's largest window in Cocoa's coordinates (from the bottom of the first screen), or null.
function herdrFrame() {
  const all = ObjC.deepUnwrap(ObjC.castRefToObject($.CGWindowListCopyWindowInfo($.kCGWindowListOptionOnScreenOnly, 0))) || []
  const mine = all.filter(w => w.kCGWindowOwnerPID === herdr.processIdentifier && w.kCGWindowLayer === 0).map(w => w.kCGWindowBounds)
  const b = mine.sort((x, y) => y.Width * y.Height - x.Width * x.Height)[0]
  if (!b) return null
  const top = $.NSScreen.screens.objectAtIndex(0).frame.size.height
  return $.NSMakeRect(b.X, top - b.Y - b.Height, b.Width, b.Height)
}
function show() {
  const f = herdrFrame()
  if (f) win.setFrameDisplay(f, true)
  win.makeKeyAndOrderFront(null)
  win.orderFrontRegardless  // over Herdr also when macOS does not let this program take the focus
  $.NSApp.activateIgnoringOtherApps(true)
  win.makeFirstResponder(web)
}
const quit = () => $.NSApp.terminate(null)

ObjC.registerSubclass({ name: 'KanbanWindow', superclass: 'NSWindow', methods: {
  canBecomeKeyWindow: { types: ['bool', []], implementation: () => true },
  canBecomeMainWindow: { types: ['bool', []], implementation: () => true } } })
// (No 'protocols': macOS does not know WebKit's by name here. The methods are found by their selectors.)
ObjC.registerSubclass({ name: 'KanbanDelegate', superclass: 'NSObject', methods: {
  'over:': { types: ['void', ['id']], implementation: () => { if (!herdr.hidden) show() } },
  'exit:': { types: ['void', ['id']], implementation: quit },
  // Herdr quit, was hidden or shown again, or came to the front (under this window, which then goes over it again).
  'observeValueForKeyPath:ofObject:change:context:': { types: ['void', ['id', 'id', 'id', 'void *']], implementation: () => {
    if (herdr.terminated) quit()
    else if (herdr.hidden) win.orderOut(null)
    // Later: macOS tells of the activation before it raises Herdr's windows, and they would land on top.
    else if (herdr.active || !win.visible) delegate.performSelectorWithObjectAfterDelay('over:', null, 0.25)
  } },
  'userContentController:didReceiveScriptMessage:': { types: ['void', ['id', 'id']], implementation: quit },
  // On a busy Mac the web view can take several seconds to start: the bar says what is going on.
  'webView:didFinishNavigation:': { types: ['void', ['id', 'id']], implementation: () => { title.stringValue = 'Kanban' } },
  'webView:didFailProvisionalNavigation:withError:': { types: ['void', ['id', 'id', 'id']], implementation: () => { title.stringValue = 'Kanban: the page did not load. Exit and try again.' } },
  'webViewWebContentProcessDidTerminate:': { types: ['void', ['id']], implementation: quit },
  // A link that wants a new window goes to the person's browser.
  'webView:createWebViewWithConfiguration:forNavigationAction:windowFeatures:': { types: ['id', ['id', 'id', 'id', 'id']],
    implementation: (_v, _c, action) => {
      const u = action.request.URL
      if (/^https?$/.test(ObjC.unwrap(u.scheme) || '')) $.NSWorkspace.sharedWorkspace.openURL(u)
      return $()
    } } } })

function menu(delegate) {
  const bar = $.NSMenu.alloc.init, item = $.NSMenuItem.alloc.init, m = $.NSMenu.alloc.init
  for (const [title, action, key] of [['Copy', 'copy:', 'c'], ['Select All', 'selectAll:', 'a'], ['Exit', 'exit:', 'w'], ['Quit', 'exit:', 'q']]) {
    const i = m.addItemWithTitleActionKeyEquivalent(title, action, key)
    if (action === 'exit:') i.target = delegate
  }
  item.submenu = m; bar.addItem(item); $.NSApp.mainMenu = bar
}

function run(argv) {
  const url = ObjC.unwrap($.NSString.alloc.initWithDataEncoding($.NSFileHandle.fileHandleWithStandardInput.readDataToEndOfFile, $.NSUTF8StringEncoding)).trim()
  if (!/^http:\/\/127\.0\.0\.1:\d+\//.test(url)) throw new Error('not a page of this Mac')
  const app = $.NSApplication.sharedApplication
  app.setActivationPolicy($.NSApplicationActivationPolicyAccessory)
  app.appearance = $.NSAppearance.appearanceNamed(argv[0] === 'dark' ? 'NSAppearanceNameDarkAqua' : 'NSAppearanceNameAqua')
  const running = $.NSRunningApplication.runningApplicationsWithBundleIdentifier(HERDR)
  if (!running.count) throw new Error('Herdr is not running')
  herdr = running.objectAtIndex(0)
  delegate = $.KanbanDelegate.alloc.init
  menu(delegate)

  const f = herdrFrame() || $.NSScreen.mainScreen.visibleFrame, w = f.size.width, h = f.size.height
  win = $.KanbanWindow.alloc.initWithContentRectStyleMaskBackingDefer(f, $.NSWindowStyleMaskBorderless, $.NSBackingStoreBuffered, false)
  win.title = 'Kanban'
  win.collectionBehavior = $.NSWindowCollectionBehaviorFullScreenAuxiliary | $.NSWindowCollectionBehaviorMoveToActiveSpace
  win.backgroundColor = $.NSColor.windowBackgroundColor

  const c = $.WKWebViewConfiguration.alloc.init
  c.websiteDataStore = $.WKWebsiteDataStore.nonPersistentDataStore
  c.userContentController.addScriptMessageHandlerName(delegate, 'exit')
  // Asked before the page itself handles the key: Esc first closes its open card, then its selection.
  c.userContentController.addUserScript($.WKUserScript.alloc.initWithSourceInjectionTimeForMainFrameOnly(
    `addEventListener('keydown', e => { if (e.key === 'Escape' && !document.querySelector('dialog[open], .card.picked')) webkit.messageHandlers.exit.postMessage('') }, true)`,
    $.WKUserScriptInjectionTimeAtDocumentStart, true))
  web = $.WKWebView.alloc.initWithFrameConfiguration($.NSMakeRect(0, 0, w, h - BAR), c)
  web.UIDelegate = delegate
  web.navigationDelegate = delegate
  web.autoresizingMask = $.NSViewWidthSizable | $.NSViewHeightSizable
  const exit = $.NSButton.buttonWithTitleTargetAction('Exit  ✕', delegate, 'exit:')
  exit.frame = $.NSMakeRect(w - 92, h - BAR + 4, 84, 26)
  exit.autoresizingMask = $.NSViewMinXMargin | $.NSViewMinYMargin
  exit.toolTip = 'Close the kanban and stop its server (Esc or Cmd-W)'
  title = $.NSTextField.labelWithString('Kanban: opening the page…')
  title.frame = $.NSMakeRect(14, h - BAR + 8, 300, 18)
  title.autoresizingMask = $.NSViewMinYMargin
  for (const v of [web, title, exit]) win.contentView.addSubview(v)

  // Not the notifications of NSWorkspace: osascript never gets them (macOS 27.2), and the view outlived Herdr.
  for (const what of ['terminated', 'hidden', 'active']) herdr.addObserverForKeyPathOptionsContext(delegate, what, $.NSKeyValueObservingOptionNew, null)
  web.loadRequest($.NSURLRequest.requestWithURL($.NSURL.URLWithString(url + '#still')))
  show()
  console.log('kanban-view: shown')  // kanban.sh waits for this line
  app.run
}
