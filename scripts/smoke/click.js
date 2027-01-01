// Usage: osascript -l JavaScript scripts/smoke/click.js <pid> <x> <y> [cmd|right|double]
// Clicks at (x, y) in points from the top-left of the process's main window (shot.sh pixels / 2).
function run(argv) {
  ObjC.import('CoreGraphics');
  ObjC.import('AppKit');
  const pid = Number(argv[0]);
  const list = ObjC.castRefToObject($.CGWindowListCopyWindowInfo($.kCGWindowListOptionAll, 0));
  let bounds = null;
  for (let i = 0; i < list.count; i++) {
    const w = list.objectAtIndex(i);
    const b = ObjC.deepUnwrap(w.objectForKey('kCGWindowBounds'));
    if (ObjC.unwrap(w.objectForKey('kCGWindowOwnerPID')) === pid && b.Width > 600 && b.Height > 300) bounds = b;
  }
  if (!bounds) return 'no window';
  $.NSRunningApplication.runningApplicationWithProcessIdentifier(pid).activateWithOptions(2);
  delay(0.3);
  const p = $.CGPointMake(bounds.X + Number(argv[1]), bounds.Y + Number(argv[2]));
  const right = argv[3] === 'right';
  const [down, up, button] = right
    ? [$.kCGEventRightMouseDown, $.kCGEventRightMouseUp, $.kCGMouseButtonRight]
    : [$.kCGEventLeftMouseDown, $.kCGEventLeftMouseUp, $.kCGMouseButtonLeft];
  $.CGEventPost($.kCGHIDEventTap, $.CGEventCreateMouseEvent(null, $.kCGEventMouseMoved, p, button));
  delay(0.1);
  const clicks = argv[3] === 'double' ? [1, 2] : [1];
  for (const count of clicks)
    for (const type of [down, up]) {
      const e = $.CGEventCreateMouseEvent(null, type, p, button);
      $.CGEventSetIntegerValueField(e, $.kCGMouseEventClickState, count);
      if (argv[3] === 'cmd') $.CGEventSetFlags(e, $.kCGEventFlagMaskCommand);
      $.CGEventPost($.kCGHIDEventTap, e);
      delay(0.05);
    }
  return 'clicked';
}
