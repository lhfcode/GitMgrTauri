// Tauri starts its own Vite process. Refuse duplicate launches before Tauri or Cargo starts.
import { readFileSync } from 'node:fs';
import { createConnection } from 'node:net';

const { build } = JSON.parse(readFileSync(new URL('../src-tauri/tauri.conf.json', import.meta.url), 'utf8'));
const url = new URL(build.devUrl);
const host = url.hostname.replace(/^\[|\]$/g, '');
const port = Number(url.port || (url.protocol === 'https:' ? 443 : 80));
const socket = createConnection({ host, port, autoSelectFamily: true, timeout: 2000 });

socket.once('connect', () => {
  socket.destroy();
  console.error(`开发端口已被占用：${url.origin}。`);
  console.error('如果 GitMgr 开发版已在运行，可从系统托盘打开。要重启，请先在原开发终端按 Ctrl+C，再运行 pnpm desktop。');
  console.error('如果端口被其他程序占用，请先停止对应程序。不会自动结束任何进程。');
  process.exitCode = 1;
});
socket.once('timeout', () => {
  socket.destroy();
  console.error(`检查开发端口超时：${url.origin}。请确认地址可达后再试。`);
  process.exitCode = 1;
});
socket.once('error', error => {
  if (error.code === 'ECONNREFUSED') return; // No listener is accepting connections.
  console.error(`无法检查开发端口 ${url.origin}：${error.message || error.code}`);
  process.exitCode = 1;
});
