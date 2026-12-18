// @ts-nocheck
import * as sync from './utils/sync';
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
