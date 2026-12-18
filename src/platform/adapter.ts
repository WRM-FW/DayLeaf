/**
 * 平台 Adapter：隔离 Web / Capacitor(Android,iOS) / Tauri(Windows,macOS) 差异。
 * 首期只实现 Web；原生期新增实现类，UI 不改。
 */
export interface PlatformAdapter {
  readonly platform: 'web' | 'android' | 'ios' | 'windows' | 'macos';
  /** 稳定的本机设备 ID（首次生成后持久化） */
  deviceId(): Promise<string>;
  /** 申请持久化存储，返回是否已授予 */
  requestPersistentStorage(): Promise<boolean>;
  /** 下载/保存文本文件 */
  saveTextFile(fileName: string, text: string, mime: string): Promise<void>;
}

export class WebPlatformAdapter implements PlatformAdapter {
  readonly platform = 'web' as const;

  async deviceId(): Promise<string> {
    const key = 'dayleaf.deviceId';
    let id = localStorage.getItem(key);
    if (!id) {
      id = crypto.randomUUID();
      localStorage.setItem(key, id);
    }
    return id;
  }

  async requestPersistentStorage(): Promise<boolean> {
    try {
      if (navigator.storage?.persist) {
        // 部分浏览器/无头环境下 persist() 可能长期不返回，加超时兜底
        return await Promise.race([
          navigator.storage.persist(),
          new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 1500)),
        ]);
      }
    } catch { /* 不支持则忽略 */ }
    return false;
  }

  async saveTextFile(fileName: string, text: string, mime: string): Promise<void> {
    const blob = new Blob([text], { type: `${mime};charset=utf-8` });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
