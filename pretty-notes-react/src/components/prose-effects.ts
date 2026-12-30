import {
  exportStandaloneMermaidSvg,
  getShortMermaidError,
  renderMermaidSvgSafe
} from "../core/editor/preview.ts";

export function applyProseEffects({
  root,
  diagramPrefix,
  readOnly = false,
  onMermaidExported,
  isCancelled
}: {
  root: HTMLElement;
  diagramPrefix: string;
  readOnly?: boolean;
  onMermaidExported?: (ok: boolean) => void;
  isCancelled: () => boolean;
}): void {
  root.querySelectorAll("table").forEach(table => {
    if (table.parentElement?.classList.contains("pnr-table-scroll")) return;
    const wrap = document.createElement("div");
    wrap.className = "pnr-table-scroll";
    table.parentNode?.insertBefore(wrap, table);
    wrap.appendChild(table);
  });

  const checkboxes = root.querySelectorAll<HTMLInputElement>('input[type="checkbox"]');
  checkboxes.forEach((cb, cbIdx) => {
    cb.disabled = readOnly;
    cb.dataset.cbIdx = String(cbIdx);
    const li = cb.closest("li");
    if (li) {
      li.classList.add("pnr-task-item");
      li.dataset.checked = cb.checked ? "true" : "false";
    }
  });

  const mermaidCodes = Array.from(root.querySelectorAll<HTMLElement>("pre > code.language-mermaid"));
  mermaidCodes.forEach(async (codeEl, mIdx) => {
    const pre = codeEl.parentElement;
    if (!pre) return;
    const def = codeEl.textContent || "";
    try {
      const svg = await renderMermaidSvgSafe(`${diagramPrefix}-${mIdx}`, def);
      if (isCancelled() || !pre.isConnected) return;
      const wrap = document.createElement("div");
      wrap.className = "pnr-mmd-wrap";
      const svgHost = document.createElement("div");
      svgHost.className = "pnr-mmd-svg";
      svgHost.innerHTML = svg;
      wrap.appendChild(svgHost);

      const dlBtn = document.createElement("button");
      dlBtn.type = "button";
      dlBtn.className = "pnr-mmd-dl";
      dlBtn.textContent = "Download SVG";
      dlBtn.addEventListener("click", ev => {
        ev.stopPropagation();
        exportStandaloneMermaidSvg(def, `${diagramPrefix}-${mIdx + 1}.svg`)
          .then(ok => onMermaidExported?.(ok))
          .catch(() => onMermaidExported?.(false));
      });
      wrap.appendChild(dlBtn);
      pre.replaceWith(wrap);
    } catch (err) {
      if (isCancelled() || !pre.isConnected) return;
      const errEl = document.createElement("div");
      errEl.className = "pnr-mmd-err";
      errEl.textContent = `Check diagram syntax: ${getShortMermaidError(err)}`;
      pre.replaceWith(errEl);
    }
  });
}
