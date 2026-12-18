const sync = require('./utils/sync');
App({
  onLaunch() {
    if (sync.session()) {
      sync.syncNow().catch(() => {});
    }
  },
  onShow() {
    if (sync.session()) sync.syncNow().catch(() => {});
  },
});
