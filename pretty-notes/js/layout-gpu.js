export async function hasUsableWebGpuAdapter(timeoutMs = 500) {
  if (typeof navigator === "undefined" || !navigator.gpu?.requestAdapter) {
    return false;
  }
  try {
    const adapter = await Promise.race([
      navigator.gpu.requestAdapter(),
      new Promise(resolve => setTimeout(() => resolve(null), timeoutMs))
    ]);
    return Boolean(adapter);
  } catch {
    return false;
  }
}

export async function loadOptionalLayoutClassifier({
  isMobileViewport,
  hasUsableWebGpuAdapterFn = hasUsableWebGpuAdapter,
  loadClassifierFn,
  onProgress
}) {
  if (isMobileViewport() || !(await hasUsableWebGpuAdapterFn())) {
    return null;
  }
  try {
    return await loadClassifierFn(message => onProgress?.(message));
  } catch {
    return null;
  }
}

export async function runWithBusyLayout({
  isBusy,
  setBusy,
  statusText = "Matching sections to boxes…",
  task
}) {
  setBusy(true, statusText);
  try {
    return await task();
  } finally {
    if (isBusy()) setBusy(false);
  }
}
