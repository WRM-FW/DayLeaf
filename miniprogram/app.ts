// @ts-nocheck
import * as sync from './utils/sync';
import { CLOUD_ENV_ID } from './utils/config';
App({
  onLaunch() {
    if (CLOUD_ENV_ID && wx.cloud) wx.cloud.init({ env: CLOUD_ENV_ID, traceUser: true });
    if (sync.session()) {
      sync.syncNow().catch(() => {});
    }
  },
  onShow() {
    if (sync.session()) sync.syncNow().catch(() => {});
  },
});
