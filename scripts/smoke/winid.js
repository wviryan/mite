// Prints the window number of the given process's main window (wider than 600 px), or nothing.
function run(argv) {
  ObjC.import('CoreGraphics');
  const pid = Number(argv[0]);
  const list = ObjC.castRefToObject($.CGWindowListCopyWindowInfo($.kCGWindowListOptionAll, 0));
  for (let i = 0; i < list.count; i++) {
    const w = list.objectAtIndex(i);
    const b = ObjC.deepUnwrap(w.objectForKey('kCGWindowBounds'));
    if (ObjC.unwrap(w.objectForKey('kCGWindowOwnerPID')) === pid && b.Width > 600 && b.Height > 300)
      return String(ObjC.unwrap(w.objectForKey('kCGWindowNumber')));
  }
  return '';
}
