import { computed, onBeforeUnmount, ref, watch, type Ref } from "vue";
import { SIDEBAR_WIDTH, normalizePaneWidth, type PaneWidthLimits } from "./preferences";

const KEY_STEP = 16;

export function useSidebarResize(
  sidebar: Ref<HTMLElement | undefined>,
  savedWidth: () => number,
  disabled: () => boolean,
  save: (width: number) => Promise<void>,
  { limits, fit }: { limits: PaneWidthLimits; fit: (available: number) => number } = {
    limits: SIDEBAR_WIDTH, fit: available => available * 0.4,
  },
) {
  const maxWidth = ref(limits.max);
  const dragWidth = ref<number>();
  const pendingWidth = ref<number>();
  const limitWidth = (value: number) => Math.min(maxWidth.value, normalizePaneWidth(value, limits));
  const width = computed(() => limitWidth(dragWidth.value ?? pendingWidth.value ?? savedWidth()));
  const resizing = computed(() => dragWidth.value !== undefined);
  let drag: { id: number; handle: HTMLElement; startX: number; startWidth: number; zoom: number } | undefined;
  let saveRevision = 0;

  watch(sidebar, (element, _, onCleanup) => {
    const shell = element?.parentElement;
    if (!shell) return;
    const measure = () => {
      // Limit the displayed width on small/zoomed windows without overwriting the saved preference.
      if (shell.clientWidth) maxWidth.value = normalizePaneWidth(fit(shell.clientWidth), limits);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(shell);
    onCleanup(() => observer.disconnect());
  }, { flush: "post" });
  onBeforeUnmount(stopResize);
  watch(disabled, stopResize);

  function commit(value: number) {
    if (value === (pendingWidth.value ?? savedWidth())) return;
    pendingWidth.value = value;
    const revision = ++saveRevision;
    const settle = () => {
      if (revision === saveRevision) pendingWidth.value = undefined;
    };
    void save(value).then(settle, settle);
  }

  function startResize(event: PointerEvent) {
    if (disabled() || drag || !event.isPrimary || event.button !== 0) return false;
    const handle = event.currentTarget as HTMLElement;
    const zoom = Number(getComputedStyle(document.documentElement).getPropertyValue("--ui-zoom")) || 1;
    const startWidth = limitWidth(sidebar.value?.offsetWidth ?? width.value);
    handle.setPointerCapture(event.pointerId);
    event.preventDefault();
    handle.focus({ preventScroll: true });
    drag = { id: event.pointerId, handle, startX: event.clientX, startWidth, zoom };
    dragWidth.value = startWidth;
    return true;
  }

  function moveResize(event: PointerEvent) {
    if (drag?.id === event.pointerId) {
      // Pointer coordinates are in viewport pixels while the CSS width is in unzoomed pixels.
      dragWidth.value = limitWidth(drag.startWidth + (event.clientX - drag.startX) / drag.zoom);
    }
  }

  function stopResize() {
    const active = drag;
    drag = undefined;
    dragWidth.value = undefined;
    if (active?.handle.hasPointerCapture(active.id)) active.handle.releasePointerCapture(active.id);
  }

  function finishResize(event: PointerEvent) {
    if (drag?.id !== event.pointerId) return;
    moveResize(event);
    const next = width.value;
    const changed = next !== drag.startWidth;
    stopResize();
    if (changed) commit(next);
  }

  function cancelResize(event: PointerEvent) {
    if (drag?.id === event.pointerId) stopResize();
  }

  function resizeWithKey(event: KeyboardEvent) {
    if (disabled() || drag || event.ctrlKey || event.metaKey || event.altKey) return;
    const current = width.value;
    const next = event.key === "ArrowLeft" ? limitWidth(current - KEY_STEP)
      : event.key === "ArrowRight" ? limitWidth(current + KEY_STEP)
      : event.key === "Home" ? limits.min
      : event.key === "End" ? maxWidth.value : undefined;
    if (next === undefined) return;
    event.preventDefault();
    if (next !== current) commit(next);
  }

  function resetWidth() {
    stopResize();
    if (!disabled()) commit(limits.initial);
  }

  return { width, minWidth: limits.min, maxWidth, resizing, startResize, moveResize, finishResize, cancelResize, resizeWithKey, resetWidth };
}
