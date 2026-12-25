import React from 'react';
import ReactDOM from 'react-dom/client';
import { HashRouter } from 'react-router-dom';
import { registerSW } from 'virtual:pwa-register';
import App from './App';
import './index.css';

registerSW({
  immediate: true,
  onNeedRefresh() {
    // 简单策略：提示用户有新版本，确认后刷新。更精细的"稍后提醒"交互可以后续再加。
    if (window.confirm('发现新版本，是否立即刷新？')) {
      window.location.reload();
    }
  },
  onOfflineReady() {
    console.info('应用已可离线使用');
  },
});

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <HashRouter>
      <App />
    </HashRouter>
  </React.StrictMode>
);
