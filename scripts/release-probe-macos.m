// CI only. Loaded into the released Mac app on a disposable runner: WKWebView has
// no remote debugging in release builds. Runs JavaScript from $MEMIRO_PROBE_DIR/cmd.js
// in the app page and writes the returned string to out.json.
#import <Cocoa/Cocoa.h>
#import <WebKit/WebKit.h>

static WKWebView *findWebView(NSView *view) {
  if ([view isKindOfClass:[WKWebView class]]) return (WKWebView *)view;
  for (NSView *child in view.subviews) {
    WKWebView *found = findWebView(child);
    if (found) return found;
  }
  return nil;
}

static void writeResult(NSString *dir, NSDictionary *result) {
  NSData *data = [NSJSONSerialization dataWithJSONObject:result options:0 error:nil];
  [data writeToFile:[dir stringByAppendingPathComponent:@"out.json"] atomically:YES];
}

static void tick(NSString *dir) {
  NSString *cmd = [dir stringByAppendingPathComponent:@"cmd.js"];
  NSString *body = [NSString stringWithContentsOfFile:cmd encoding:NSUTF8StringEncoding error:nil];
  if (!body) return;
  WKWebView *web = nil;
  for (NSWindow *window in NSApp.windows) {
    web = window.contentView ? findWebView(window.contentView) : nil;
    if (web) break;
  }
  if (!web) return;
  [[NSFileManager defaultManager] removeItemAtPath:cmd error:nil];
  [web callAsyncJavaScript:body arguments:@{} inFrame:nil inContentWorld:WKContentWorld.pageWorld
      completionHandler:^(id value, NSError *error) {
        if (error) writeResult(dir, @{@"error" : error.userInfo.description ?: error.description});
        else writeResult(dir, @{@"value" : value ?: [NSNull null]});
      }];
}

__attribute__((constructor)) static void start(void) {
  const char *raw = getenv("MEMIRO_PROBE_DIR");
  NSString *dir = [NSString stringWithUTF8String:raw ? raw : "/tmp/memiro-probe"];
  dispatch_async(dispatch_get_main_queue(), ^{
    [NSTimer scheduledTimerWithTimeInterval:0.2 repeats:YES block:^(NSTimer *timer) { tick(dir); }];
  });
}
