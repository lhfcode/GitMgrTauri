'use strict';

const tablist = document.querySelector('[data-demo-tabs]');
const tabs = [...tablist.querySelectorAll('button[data-panel]')];
const panels = tabs.map((tab) => document.getElementById(tab.dataset.panel));
const stacked = window.matchMedia('(max-width: 530px)');

function activate(index, moveFocus = false) {
  tabs.forEach((tab, i) => {
    const active = index === i;
    tab.setAttribute('aria-selected', String(active));
    tab.tabIndex = active ? 0 : -1;
    tab.classList.toggle('is-active', active);
    panels[i].hidden = !active;
  });
  if (moveFocus) tabs[index].focus();
}

function syncOrientation() {
  tablist.setAttribute('aria-orientation', stacked.matches ? 'horizontal' : 'vertical');
}

tablist.setAttribute('role', 'tablist');
syncOrientation();
stacked.addEventListener('change', syncOrientation);

tabs.forEach((tab, i) => {
  const panel = panels[i];
  tab.disabled = false;
  tab.setAttribute('role', 'tab');
  tab.setAttribute('aria-controls', panel.id);
  panel.setAttribute('role', 'tabpanel');
  panel.setAttribute('aria-labelledby', tab.id);
  panel.tabIndex = 0;
  tab.addEventListener('click', () => activate(i));
  tab.addEventListener('keydown', (event) => {
    const previous = stacked.matches ? 'ArrowLeft' : 'ArrowUp';
    const next = stacked.matches ? 'ArrowRight' : 'ArrowDown';
    let target;
    switch (event.key) {
      case previous: target = (i + tabs.length - 1) % tabs.length; break;
      case next: target = (i + 1) % tabs.length; break;
      case 'Home': target = 0; break;
      case 'End': target = tabs.length - 1; break;
      default: return;
    }
    event.preventDefault();
    activate(target, true);
  });
});

activate(tabs.findIndex((tab) => tab.classList.contains('is-active')));
requestAnimationFrame(() => tablist.closest('.demo').classList.add('demo-ready'));

const simulate = document.querySelector('.demo-action');
const route = document.querySelector('.demo-route');
const result = document.getElementById('demo-result');
let simulated = false;

simulate.disabled = false;
simulate.addEventListener('click', () => {
  simulated = !simulated;
  route.classList.toggle('is-simulated', simulated);
  result.classList.toggle('is-complete', simulated);
  result.textContent = simulated ? '直连超时 · 镜像附件校验通过' : '等待模拟 · 不会下载';
  simulate.textContent = simulated ? '重置演示' : '模拟下载';
});
