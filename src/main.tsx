import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { setLocale } from './i18n';
import './styles.css';

setLocale('zh-CN');

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// 离线可用：生产环境注册 Service Worker（网络优先，缓存兜底）
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => {
      /* SW 注册失败不影响本地日记功能 */
    });
  });
}
