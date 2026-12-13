// Repository sorting, settings navigation, resizable panes and wallpaper regressions. Run after pnpm package.
// Uses a disposable WebView2 profile and portable app data.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { copyFile, mkdir, mkdtemp, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

assert.equal(process.platform, 'win32', 'This smoke test requires Windows and WebView2.');
const binary = resolve(process.argv[2] ?? 'src-tauri/target/release/gitmgr.exe');
const temp = await realpath(tmpdir());
const root = await realpath(await mkdtemp(join(temp, 'gitmgr-wallpaper-smoke-')));
assert.equal(dirname(root).toLowerCase(), temp.toLowerCase());
assert.ok(basename(root).startsWith('gitmgr-wallpaper-smoke-'));
const executable = join(root, 'gitmgr.exe');
const data = join(root, 'data');
const saved = join(data, 'wallpaper.image');
const deadline = async (get, reason) => {
  for (let i = 0; i < 100; i++) {
    const value = await get();
    if (value) return value;
    await delay(150);
  }
  throw new Error(reason);
};

async function run(check, { noBlob = false, noProtocol = false } = {}) {
  const port = await new Promise((ok, reject) => {
    const server = net.createServer().once('error', reject).listen(0, '127.0.0.1', () => {
      const { port } = server.address(); server.close(() => ok(port));
    });
  });
  const child = spawn(executable, [], { cwd: root, windowsHide: true, stdio: 'ignore', env: {
    ...process.env,
    WEBVIEW2_USER_DATA_FOLDER: join(root, noProtocol ? 'webview-fallback' : 'webview'),
    WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port} --remote-debugging-address=127.0.0.1`,
  } });
  const stopped = once(child, 'exit');
  let socket;
  try {
    const target = await deadline(async () => {
      if (child.exitCode !== null) throw new Error(`App exited: ${child.exitCode}`);
      try {
        const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(1000) })).json();
        return targets.find(item => item.type === 'page' && item.url.startsWith('http://tauri.localhost/'));
      } catch { return null; }
    }, 'No test WebView2 target.');
    socket = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((ok, reject) => {
      socket.addEventListener('open', ok, { once: true });
      socket.addEventListener('error', reject, { once: true });
    });
    let seq = 0;
    function cdp(method, params = {}) {
      return new Promise((ok, reject) => {
        const id = ++seq;
        const finish = () => { clearTimeout(timer); socket.removeEventListener('message', receive); };
        const timer = setTimeout(() => { finish(); reject(new Error(`Timeout: ${method}`)); }, 6000);
        function receive(event) {
          const message = JSON.parse(event.data);
          if (message.id !== id) return;
          finish();
          if (message.error) reject(new Error(message.error.message)); else ok(message.result);
        }
        socket.addEventListener('message', receive);
        socket.send(JSON.stringify({ id, method, params }));
      });
    }
    async function evaluate(expression, userGesture = false) {
      const response = await cdp('Runtime.evaluate', { expression, userGesture, awaitPromise: true, returnByValue: true });
      if (response.exceptionDetails) throw new Error(response.result.description);
      return response.result.value;
    }
    if (noBlob || noProtocol) {
      const source = [
        noBlob && `URL.createObjectURL = () => { throw new Error('test: object URLs unavailable'); };`,
        noProtocol && `const fetchOriginal = window.fetch;
          window.fetch = (url, ...rest) => String(url).startsWith('http://ipc.localhost/')
            ? Promise.reject(new Error('test: force postMessage IPC')) : fetchOriginal(url, ...rest);`,
        'window.__wallpaperSmokeFallback = true;',
      ].filter(Boolean).join('\n');
      await cdp('Page.enable');
      await deadline(() => evaluate('Boolean(window.__TAURI_INTERNALS__ && document.readyState === "complete")'), 'First page did not finish loading.');
      await cdp('Page.addScriptToEvaluateOnNewDocument', { source });
      await cdp('Page.navigate', { url: 'http://tauri.localhost/index.html?wallpaper-smoke=fallback' });
      await deadline(() => evaluate('window.__wallpaperSmokeFallback'), 'Fallback script was not installed.');
    }
    const query = (selector) => `document.querySelector(${JSON.stringify(selector)})`;
    const button = query('.nav-settings');
    const toggle = query('.collapse-nav');
    const separator = query('.sidebar-resizer');
    const menu = query('#settings-menu');
    const panel = query('.settings-surface');
    const categoryItem = category => query(`#settings-menu [data-category="${category}"]`);
    await deadline(() => evaluate(`Boolean(${button})`), 'Main window did not initialize.');

    async function mouseMove(target) {
      const point = await evaluate(`(() => {
        const rect = (${target}).getBoundingClientRect();
        return { x: Math.round((rect.left + rect.right) / 2), y: Math.round((rect.top + rect.bottom) / 2) };
      })()`);
      await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', ...point });
      return point;
    }
    async function click(target) {
      const point = await mouseMove(target);
      for (const type of ['mousePressed', 'mouseReleased']) {
        await cdp('Input.dispatchMouseEvent', { type, ...point, button: 'left', clickCount: 1 });
      }
    }
    async function key(key, code, virtualKey) {
      for (const type of ['keyDown', 'keyUp']) {
        await cdp('Input.dispatchKeyEvent', { type, key, code, windowsVirtualKeyCode: virtualKey, ...(type === 'keyDown' && key === 'Enter' ? { text: '\r' } : {}) });
      }
    }
    async function openMenu() {
      await mouseMove(query('.app-brand'));
      await mouseMove(button);
      await deadline(() => evaluate(`Boolean((${menu})?.offsetHeight)`), 'Hover did not open the settings menu.');
    }
    async function waitAligned(category) {
      const anchor = query(`#settings-${category}`);
      await deadline(() => evaluate(`(() => {
        const surface = ${panel};
        const anchor = ${anchor};
        if (!surface?.offsetHeight || !anchor) return false;
        const delta = anchor.getBoundingClientRect().top - surface.getBoundingClientRect().top;
        return Math.abs(delta - 20 * parseFloat(document.documentElement.style.getPropertyValue('--ui-zoom'))) < 3;
      })()`), `Settings section did not align: ${category}`);
    }
    async function verifyFooter(compact) {
      const expected = JSON.stringify(compact);
      const metrics = await evaluate(`(() => {
        const settings = ${button};
        const toggle = ${toggle};
        const rail = settings.closest('.app-sidebar');
        const s = settings.getBoundingClientRect();
        const t = toggle.getBoundingClientRect();
        const r = rail.getBoundingClientRect();
        return { inFooter: settings.parentElement === toggle.parentElement && !!settings.closest('.app-nav-footer'),
          sameRow: Math.abs(s.top - t.top) < 2 && s.right < t.left,
          stacked: s.bottom < t.top && Math.abs(s.left - t.left) < 2 && Math.abs(s.right - t.right) < 2,
          bottomGap: r.bottom - Math.max(s.bottom, t.bottom) };
      })()`);
      assert.ok(metrics.inFooter && metrics.bottomGap >= 0 && metrics.bottomGap < 20
        && (compact ? metrics.stacked : metrics.sameRow), `Unexpected footer layout (compact=${expected}): ${JSON.stringify(metrics)}`);
    }
    async function verifyFlyout(compact) {
      const geometry = await evaluate(`(() => {
        const trigger = (${button}).getBoundingClientRect();
        const collapse = (${toggle}).getBoundingClientRect();
        const popup = (${menu}).getBoundingClientRect();
        const zoom = parseFloat(document.documentElement.style.getPropertyValue('--ui-zoom'));
        return { gap: popup.left - trigger.right, top: popup.top, bottomDelta: popup.bottom - trigger.bottom,
          right: popup.right, bottom: popup.bottom, width: innerWidth, height: innerHeight, zoom,
          toggleClickable: document.elementFromPoint((collapse.left + collapse.right) / 2, (collapse.top + collapse.bottom) / 2)?.closest('.collapse-nav') === (${toggle}) };
      })()`);
      assert.ok(geometry.gap >= -2 && geometry.gap <= 16 && Math.abs(geometry.bottomDelta + (compact ? 0 : 38 * geometry.zoom)) < 8
        && geometry.top >= 0 && geometry.right <= geometry.width && geometry.bottom <= geometry.height && geometry.toggleClickable,
        `Invalid settings menu position at ${geometry.zoom}: ${JSON.stringify(geometry)}`);
    }
    async function verifySettingsNavigation() {
      // Jump from another page before the settings surface has even mounted.
      assert.equal(await evaluate(`Boolean(${panel})`), false);
      await verifyFooter(false);
      await openMenu();
      await verifyFlyout(false);
      assert.deepEqual(await evaluate(`[...document.querySelector('#settings-menu').children].map(el => el.matches('[role=menuitem]') ? el.dataset.category : null)`),
        ['general', 'appearance', 'motion', 'shortcuts', 'about']);
      await mouseMove(categoryItem('appearance'));
      await delay(275);
      assert.equal(await evaluate(`Boolean(${menu})`), true, 'The pointer must be able to enter the menu.');
      await click(categoryItem('appearance'));
      await waitAligned('appearance');
      assert.equal(await evaluate(`Boolean(${menu})`), false);
      assert.equal(await evaluate(`[...document.querySelectorAll('.settings-category')].filter(el => el.offsetHeight > 0).length`), 5);
      assert.equal(await evaluate(`document.querySelectorAll('.nav-settings').length`), 1);

      for (const category of ['motion', 'shortcuts', 'about', 'general']) {
        await openMenu();
        await click(categoryItem(category));
        await waitAligned(category);
      }
      await evaluate(`(${panel}).scrollTo({ top: 500, behavior: 'instant' })`);
      await openMenu();
      await click(categoryItem('general'));
      await waitAligned('general');
      await click(button);
      assert.equal(await evaluate(`(${panel}).scrollTop`), 0, 'Clicking Settings should open the page at the top.');
      assert.equal(await evaluate(`Boolean(${menu})`), false);

      await mouseMove(query('.app-brand'));
      await evaluate(`(${button}).focus()`);
      await key('ArrowRight', 'ArrowRight', 39);
      assert.equal(await evaluate('document.activeElement.dataset.category'), 'general');
      await key('ArrowDown', 'ArrowDown', 40);
      assert.equal(await evaluate('document.activeElement.dataset.category'), 'appearance');
      await key('Escape', 'Escape', 27);
      assert.equal(await evaluate(`document.activeElement === (${button}) && !(${menu})`), true);
      await key('ArrowDown', 'ArrowDown', 40);
      await key('End', 'End', 35);
      await key('Enter', 'Enter', 13);
      await waitAligned('about');
      assert.equal(await evaluate('document.activeElement.id'), 'settings-about-heading');

      await cdp('Emulation.setDeviceMetricsOverride', { width: 960, height: 640, deviceScaleFactor: 1, mobile: false });
      for (const compact of [false, true]) {
        if (compact) {
          await click(toggle);
          await deadline(() => evaluate(`Boolean(${query('.app-sidebar.is-compact')})`), 'The sidebar did not collapse.');
        }
        for (const zoom of [1.15, 1.35]) {
          await evaluate(`document.documentElement.style.setProperty('--ui-zoom', '${zoom}')`);
          await verifyFooter(compact);
          await openMenu();
          await verifyFlyout(compact);
          await click(categoryItem('appearance'));
          await waitAligned('appearance');
        }
      }
      await cdp('Emulation.clearDeviceMetricsOverride');
      await evaluate("document.documentElement.style.setProperty('--ui-zoom', '1')");
      await click(toggle);
      await deadline(() => evaluate(`Boolean(${separator})`), 'The sidebar did not expand.');
      console.log('Settings navigation smoke passed: hover, single page, five anchors, repeat jump, keyboard, compact and zoomed sidebar.');
    }
    async function waitSidebarWidth(width) {
      await deadline(() => evaluate(`(() => {
        const handle = ${separator};
        return Number(handle?.getAttribute('aria-valuenow')) === ${width}
          && handle.closest('.app-sidebar').offsetWidth === ${width};
      })()`), `Sidebar did not reach ${width}px.`);
    }
    async function verifySidebarResize() {
      async function storedWidth() {
        return JSON.parse(await readFile(join(data, 'settings.json'), 'utf8')).ui.appearance?.sidebarWidth;
      }
      async function sizeWindow(width, zoom) {
        await cdp('Emulation.setDeviceMetricsOverride', { width, height: 640, deviceScaleFactor: 1, mobile: false });
        await evaluate(`document.documentElement.style.setProperty('--ui-zoom', '${zoom}')`);
      }
      await waitSidebarWidth(208);
      await sizeWindow(960, 1.35);
      await waitSidebarWidth(208);
      const point = await mouseMove(separator);
      await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', ...point, button: 'left', buttons: 1, clickCount: 1 });
      const destination = { x: point.x + 54, y: point.y };
      await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', ...destination, button: 'left', buttons: 1 });
      await waitSidebarWidth(248); // 54 viewport pixels / 1.35 zoom = 40 CSS pixels.
      assert.equal(await storedWidth(), 208, 'Dragging should not write settings before release.');
      await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', ...destination, button: 'left', clickCount: 1 });
      await deadline(async () => (await storedWidth()) === 248, 'The dragged width was not saved.');

      await click(toggle);
      await deadline(() => evaluate(`!(${separator}) && ${query('.app-sidebar.is-compact')}?.offsetWidth === 62`), 'The sidebar did not settle into compact mode.');
      await verifyFooter(true);
      await click(toggle);
      await waitSidebarWidth(248);
      await verifyFooter(false);

      await evaluate(`(${separator}).focus()`);
      await key('ArrowRight', 'ArrowRight', 39);
      await waitSidebarWidth(264);
      await key('Home', 'Home', 36);
      await waitSidebarWidth(180);
      await sizeWindow(1200, 1);
      await deadline(() => evaluate(`(${separator}).getAttribute('aria-valuemax') === '420'`), 'The wide window did not allow the full resize range.');
      await key('End', 'End', 35);
      await waitSidebarWidth(420);
      await deadline(async () => (await storedWidth()) === 420, 'The keyboard width was not saved.');
      await sizeWindow(960, 1.35);
      const capped = await deadline(() => evaluate(`(() => {
        const max = Number((${separator}).getAttribute('aria-valuemax'));
        return max > 240 && max < 320 && max;
      })()`), 'The small zoomed window did not constrain the expanded width.');
      await waitSidebarWidth(capped);
      assert.equal(await storedWidth(), 420, 'A temporary viewport limit should not replace the saved width.');
      await sizeWindow(1200, 1);
      await waitSidebarWidth(420);

      const resetPoint = await mouseMove(separator);
      for (const clickCount of [1, 2]) {
        for (const type of ['mousePressed', 'mouseReleased']) {
          await cdp('Input.dispatchMouseEvent', { type, ...resetPoint, button: 'left', clickCount });
        }
      }
      await waitSidebarWidth(208);
      await key('ArrowRight', 'ArrowRight', 39);
      await waitSidebarWidth(224);
      await deadline(async () => (await storedWidth()) === 224, 'The final width was not saved.');
      await cdp('Emulation.clearDeviceMetricsOverride');
      await openMenu();
      await verifyFlyout(false);
      await click(categoryItem('appearance'));
      await waitAligned('appearance');
      console.log('Sidebar resize smoke passed: zoomed drag, compact toggle, keyboard, window limit and double-click reset.');
    }
    async function verifyCatalogSort() {
      const nameButton = query('[data-sort-field="name"]');
      const viewButton = query('#catalog-view-menu-trigger');
      const search = query('.catalog-tools input');
      const names = '[...document.querySelectorAll(".catalog .repo-name, .catalog-details tbody .repo-name")].map(el => el.textContent.trim())';
      async function waitOrder(expected) {
        const expectedJson = JSON.stringify(expected);
        await deadline(() => evaluate(`JSON.stringify(${names}) === ${JSON.stringify(expectedJson)}`),
          `Catalog order did not become ${expectedJson}.`);
      }
      async function setKeyword(value) {
        await evaluate(`(() => {
          const input = ${search};
          input.value = ${JSON.stringify(value)};
          input.dispatchEvent(new Event('input', { bubbles: true }));
        })()`);
      }
      async function switchView(view, label) {
        const option = query(`#catalog-view-menu [aria-label="${label}"]`);
        await click(viewButton);
        await deadline(() => evaluate(`Boolean((${option})?.offsetHeight)`), `Catalog view option not available: ${view}`);
        await click(option);
        await deadline(() => evaluate(`Boolean(${query(`[data-view="${view}"]`)})`), `Catalog view did not change: ${view}`);
      }

      await waitOrder(['Repo10', 'Other', 'Repo2']);
      await deadline(() => evaluate(`!(${viewButton}).disabled`), 'Catalog settings did not load.');
      await click(nameButton);
      await waitOrder(['Other', 'Repo2', 'Repo10']);
      assert.equal(await evaluate(`(${nameButton}).getAttribute("aria-pressed")`), 'true');
      await click(nameButton);
      await waitOrder(['Repo10', 'Repo2', 'Other']);
      await setKeyword('repo');
      await waitOrder(['Repo10', 'Repo2']);
      await setKeyword('');
      await waitOrder(['Repo10', 'Repo2', 'Other']);

      const sortedHeader = 'document.querySelector(".catalog-details th[aria-sort]")';
      await switchView('details', '\u8be6\u7ec6\u4fe1\u606f');
      await waitOrder(['Repo10', 'Repo2', 'Other']);
      assert.equal(await evaluate(`${sortedHeader}.getAttribute("aria-sort")`), 'descending');
      await click(nameButton);
      await waitOrder(['Other', 'Repo2', 'Repo10']);
      assert.equal(await evaluate(`${sortedHeader}.getAttribute("aria-sort")`), 'ascending');
      await evaluate(`(${query('[data-sort-field="vcs"]')}).focus()`);
      await key('Enter', 'Enter', 13);
      await waitOrder(['Repo2', 'Repo10', 'Other']);
      assert.deepEqual(await evaluate('[...document.querySelectorAll(".catalog-details th[aria-sort]")].map(el => [el.firstElementChild.dataset.sortField, el.getAttribute("aria-sort")])'),
        [['vcs', 'ascending']]);
      await switchView('tiles', '\u5e73\u94fa');
      await waitOrder(['Repo2', 'Repo10', 'Other']);
      console.log('Catalog sort smoke passed: alias and numeric sorting, filtering, keyboard and view changes.');
    }
    const studioHandle = query('.studio-resizer');
    const projectList = query('#studio-project-list');
    const mainNav = name => query(`.app-nav button[title="${name}"]`);
    const openStudio = () => click(mainNav('\u5de5\u4f5c\u526f\u672c'));
    const openOverview = () => click(mainNav('\u4ed3\u5e93\u603b\u89c8'));
    async function waitProjectListWidth(width) {
      await deadline(() => evaluate(`(${projectList})?.offsetWidth === ${width}
        && Number((${studioHandle}).getAttribute('aria-valuenow')) === ${width}`),
        `The working copy list did not reach ${width}px.`);
    }
    async function verifyProjectListResize() {
      const storedUi = async () => JSON.parse(await readFile(join(data, 'settings.json'), 'utf8')).ui;
      const setViewport = async (width, zoom) => {
        await cdp('Emulation.setDeviceMetricsOverride', { width, height: 680, deviceScaleFactor: 1, mobile: false });
        await evaluate(`document.documentElement.style.setProperty('--ui-zoom', '${zoom}')`);
      };
      const repo = query('.studio-list .proj-item');
      const details = query('.studio-detail');
      await setViewport(1280, 1.25);
      await openStudio();
      await waitProjectListWidth(288);
      await click(repo);
      await deadline(() => evaluate(`Boolean((${details}).querySelector('.proj-title'))`), 'The project did not open.');
      const detailsBeforeDrag = await evaluate(`(${details}).offsetWidth`);
      const initial = await mouseMove(studioHandle);
      await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', ...initial, button: 'left', buttons: 1, clickCount: 1 });
      const destination = { x: initial.x + 50, y: initial.y };
      await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', ...destination, button: 'left', buttons: 1 });
      await waitProjectListWidth(328);
      assert.equal(await evaluate(`(${details}).offsetWidth`), detailsBeforeDrag - 40, 'The detail pane should yield space during the drag.');
      assert.equal((await storedUi()).projectListWidth, 288, 'Do not write widths during the drag.');
      await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', ...destination, button: 'left', clickCount: 1 });
      await deadline(async () => (await storedUi()).projectListWidth === 328, 'The new working copy list width did not save.');
      assert.equal((await storedUi()).appearance.sidebarWidth, 208, 'The main navigation width must not change.');

      await key('ArrowLeft', 'ArrowLeft', 37);
      await waitProjectListWidth(312);
      await deadline(async () => (await storedUi()).projectListWidth === 312, 'Keyboard resize did not save.');
      await setViewport(960, 1.35);
      await waitProjectListWidth(220);
      assert.equal((await storedUi()).projectListWidth, 312, 'Narrow windows must not overwrite the saved width.');
      assert.ok(await evaluate(`(${details}).offsetWidth > 250`), 'A narrow window did not preserve space for details.');
      await setViewport(1280, 1.25);
      await waitProjectListWidth(312);
      const resetPoint = await mouseMove(studioHandle);
      for (const clickCount of [1, 2]) {
        for (const type of ['mousePressed', 'mouseReleased']) {
          await cdp('Input.dispatchMouseEvent', { type, ...resetPoint, button: 'left', clickCount });
        }
      }
      await waitProjectListWidth(288);
      await deadline(async () => (await storedUi()).projectListWidth === 288, 'Double-click reset did not save.');
      await key('ArrowRight', 'ArrowRight', 39);
      await waitProjectListWidth(304);
      await deadline(async () => (await storedUi()).projectListWidth === 304, 'The final list width did not save.');
      await cdp('Emulation.clearDeviceMetricsOverride');
      await evaluate("document.documentElement.style.setProperty('--ui-zoom', '1')");
      await openOverview();
      console.log('Working copy pane smoke passed: zoomed drag, detail reflow, narrow window, keyboard and double-click reset.');
    }
    if (!noProtocol) {
      await verifyCatalogSort();
      await verifyProjectListResize();
      await verifySettingsNavigation();
      await verifySidebarResize();
    } else {
      await waitSidebarWidth(224);
      await openStudio();
      await waitProjectListWidth(304); // Restore the list width on restart independently of the sidebar.
      await openMenu();
      await click(categoryItem('appearance'));
      await waitAligned('appearance');
    }
    const thumb = query('img.wallpaper-thumb');
    const alert = query('.wallpaper-error');
    const waitPreview = (width, format) => deadline(() => evaluate(`${thumb}?.naturalWidth === ${width} && ${thumb}?.src.startsWith(${JSON.stringify(format)})`), `Missing ${format} preview for ${width}px; ${width} must be decoded.`);
    const waitAlert = (text) => deadline(() => evaluate(`${alert}?.textContent.includes(${JSON.stringify(text)})`), `Missing inline error: ${text}`);
    async function select(file, viaButton = false) {
      if (viaButton) {
        await cdp('Page.enable');
        await cdp('Page.setInterceptFileChooserDialog', { enabled: true });
        let observed;
        function onMessage(event) {
          const message = JSON.parse(event.data);
          if (message.method === 'Page.fileChooserOpened') observed = message.params;
        }
        socket.addEventListener('message', onMessage);
        try {
          await evaluate(`[...document.querySelectorAll('.setting-control button')].find(el => el.textContent.trim() === '选择图片').click();`, true);
          const { backendNodeId } = await deadline(() => observed, 'The Choose Image button did not open the file chooser.');
          await cdp('DOM.setFileInputFiles', { files: [file], backendNodeId });
        } finally {
          socket.removeEventListener('message', onMessage);
          await cdp('Page.setInterceptFileChooserDialog', { enabled: false });
        }
        return;
      }
      const { root: doc } = await cdp('DOM.getDocument');
      const { nodeId } = await cdp('DOM.querySelector', { nodeId: doc.nodeId, selector: '.settings-surface input[type=file]' });
      assert.ok(nodeId, 'Missing wallpaper input.');
      await cdp('DOM.setFileInputFiles', { files: [file], nodeId });
    }
    async function fixture(mime, width, name) {
      const b64 = await evaluate(`(() => {
        const canvas = document.createElement('canvas'); canvas.width = ${width}; canvas.height = 7;
        const ctx = canvas.getContext('2d'); ctx.fillStyle = '#bf7721'; ctx.fillRect(0,0,${width},7);
        const url = canvas.toDataURL(${JSON.stringify(mime)});
        if (!url.startsWith(${JSON.stringify('data:' + mime + ';base64,')})) throw Error('Canvas format unsupported');
        return url.split(',')[1];
      })()`);
      const path = join(root, name);
      await writeFile(path, Buffer.from(b64, 'base64'));
      return path;
    }
    await check({ evaluate, waitPreview, waitAlert, select, fixture });
  } finally {
    socket?.close();
    if (child.exitCode === null) child.kill();
    await stopped;
  }
}

try {
  await copyFile(binary, executable);
  await mkdir(data);
  await writeFile(join(root, 'portable'), '');
  await writeFile(join(data, 'settings.json'), JSON.stringify({ scan_depth: 3, auto_refresh_secs: 0, ui: { startHidden: true, language: 'zh' } }));
  const projects = [
    { name: 'first', alias: 'Repo10', vcs: 'git' },
    { name: 'Other', vcs: 'svn' },
    { name: 'Repo2', vcs: 'git' },
  ].map((project, index) => ({ ...project, path: join(root, 'worktree-' + index) }));
  for (const project of projects) await mkdir(project.path);
  await writeFile(join(data, 'projects.json'), JSON.stringify(projects));
  let webp;
  await run(async ({ evaluate, fixture, select, waitPreview, waitAlert }) => {
    const cases = [['image/png', 11, '中文背景.png'], ['image/jpeg', 13, 'wallpaper.jpg'], ['image/webp', 17, 'wallpaper.webp']];
    for (const [mime, width, name] of cases) {
      const image = await fixture(mime, width, name);
      await select(image, width === 11);
      await waitPreview(width, 'blob:');
      assert.deepEqual(await readFile(saved), await readFile(image));
      webp = image;
    }
    const corrupt = join(root, 'corrupt.png');
    await writeFile(corrupt, Buffer.from([0x89, 80, 78, 71, 13, 10, 26, 10, 0]));
    await select(corrupt);
    await waitAlert('无法解码这张图片');
    await waitPreview(17, 'blob:');
    assert.deepEqual(await readFile(saved), await readFile(webp));
    const renamed = join(root, 'renamed.jpg');
    await writeFile(renamed, '<svg xmlns="http://www.w3.org/2000/svg"/>');
    await select(renamed);
    await waitAlert('仅修改扩展名不能转换格式');
    const oversize = join(root, 'oversize.png');
    await writeFile(oversize, Buffer.alloc(8 * 1024 * 1024 + 1));
    await select(oversize);
    await waitAlert('不能超过 8 MiB');
    assert.deepEqual(await readFile(saved), await readFile(webp));
    assert.equal(await evaluate('Boolean(document.querySelector(".shell-body")?.style.getPropertyValue("--wallpaper"))'), true);
  });
  await run(async ({ fixture, select, waitPreview, evaluate }) => {
    await waitPreview(17, 'data:image/webp;');
    assert.equal(await evaluate(`window.__TAURI_INTERNALS__.invoke("load_wallpaper").then(Array.isArray)`), true);
    const jpeg = await fixture('image/jpeg', 19, 'compatibility.jpg');
    await select(jpeg);
    await waitPreview(19, 'data:image/jpeg;');
    assert.deepEqual(await readFile(saved), await readFile(jpeg));
    await evaluate(`[...document.querySelectorAll('.setting-control button')].find(el => el.textContent.trim() === '移除').click();`);
    await deadline(() => evaluate('!document.querySelector(".wallpaper-thumb")'), 'Wallpaper preview was not removed.');
    await assert.rejects(stat(saved), { code: 'ENOENT' });
  }, { noBlob: true, noProtocol: true });
  console.log('Wallpaper smoke passed: PNG/JPEG/WebP, validation, preservation, restart, Blob/IPC fallback, and removal.');
} finally {
  await rm(root, { recursive: true, force: true, maxRetries: 4, retryDelay: 300 });
}
