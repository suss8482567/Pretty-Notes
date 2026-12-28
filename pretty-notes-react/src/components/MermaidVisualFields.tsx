import {
  getPiePercentages,
  moveFlowchartStep,
  mutateMindmapAddChild,
  mutateMindmapAddSibling,
  mutateMindmapIndent
} from "../core/editor/mermaid-builder.ts";
import type {
  FlowchartShape,
  MermaidBuilderModel,
  MermaidFlowchartModel,
  MermaidMindmapModel,
  MermaidPieModel
} from "../core/editor/mermaid-builder.ts";
import { Icon } from "./icons.tsx";

interface MermaidVisualFieldsProps {
  model: MermaidBuilderModel;
  variant: "desktop" | "phone";
  onChange: (nextModel: MermaidBuilderModel) => void;
}

export function MermaidVisualFields({ model, variant, onChange }: MermaidVisualFieldsProps) {
  const isPhone = variant === "phone";
  const inputTextCls = isPhone ? "text-[16px] min-h-10" : "text-[14px] min-h-9";

  if (model.type === "pie") {
    return <PieFields model={model} isPhone={isPhone} inputTextCls={inputTextCls} onChange={onChange} />;
  }
  if (model.type === "mindmap") {
    return <MindmapFields model={model} isPhone={isPhone} inputTextCls={inputTextCls} onChange={onChange} />;
  }
  return <FlowchartFields model={model} isPhone={isPhone} inputTextCls={inputTextCls} onChange={onChange} />;
}

function PieFields({
  model,
  isPhone,
  inputTextCls,
  onChange
}: {
  model: MermaidPieModel;
  isPhone: boolean;
  inputTextCls: string;
  onChange: (next: MermaidPieModel) => void;
}) {
  const pcts = getPiePercentages(model.slices);
  const miniSize = isPhone ? "h-8 w-8" : "h-7 w-7";

  return (
    <div className="flex flex-col gap-2.5">
      <label className="flex items-center gap-2.5">
        <span className="text-[12.5px] font-semibold text-muted w-14 shrink-0">Title</span>
        <input
          type="text"
          value={model.title}
          placeholder="Breakdown"
          onChange={e => onChange({ ...model, title: e.target.value })}
          className={`flex-1 min-w-0 rounded-md bg-transparent px-2 text-ink focus:outline-none focus:bg-accent-soft ${inputTextCls}`}
        />
      </label>

      <div className="flex flex-col divide-y divide-line">
        {model.slices.map((slice, idx) => (
          <div key={slice.id} className="flex items-center gap-1.5 py-1">
            <input
              type="text"
              value={slice.label}
              placeholder="Label"
              aria-label={`Slice ${idx + 1} label`}
              onChange={e =>
                onChange({
                  ...model,
                  slices: model.slices.map((s, i) => (i === idx ? { ...s, label: e.target.value } : s))
                })
              }
              className={`flex-1 min-w-0 rounded-md bg-transparent px-2 text-ink focus:outline-none focus:bg-accent-soft ${inputTextCls}`}
            />
            <input
              type="number"
              min="0"
              step="any"
              value={Number.isFinite(slice.value) ? slice.value : 0}
              aria-label={`Slice ${idx + 1} value`}
              onChange={e => {
                const n = Number(e.target.value);
                onChange({
                  ...model,
                  slices: model.slices.map((s, i) =>
                    i === idx ? { ...s, value: Number.isFinite(n) && n >= 0 ? n : 0 } : s
                  )
                });
              }}
              className={`w-[72px] shrink-0 text-right rounded-md bg-transparent px-2 text-ink tabular-nums focus:outline-none focus:bg-accent-soft ${inputTextCls}`}
            />
            <span className="w-9 text-right text-[12px] text-muted tabular-nums shrink-0">
              {pcts[idx] ?? 0}%
            </span>
            <button
              type="button"
              disabled={model.slices.length <= 1}
              aria-label={`Remove slice ${idx + 1}`}
              onClick={() =>
                onChange({
                  ...model,
                  slices: model.slices.filter((_, i) => i !== idx)
                })
              }
              className={`${miniSize} inline-flex items-center justify-center rounded-md text-muted hover:text-err hover:bg-panel-hover disabled:opacity-35 transition-colors shrink-0 cursor-pointer`}
            >
              <Icon name="trash" className="w-3.5 h-3.5" />
            </button>
          </div>
        ))}
      </div>

      <button
        type="button"
        onClick={() =>
          onChange({
            ...model,
            slices: [...model.slices, { id: `pie_${Date.now()}`, label: "New slice", value: 20 }]
          })
        }
        className="self-start h-8 px-2 inline-flex items-center gap-1.5 rounded-md text-[12.5px] font-medium text-muted hover:text-ink hover:bg-panel-hover transition-colors cursor-pointer"
      >
        <Icon name="plus" className="w-3.5 h-3.5" />
        <span>Add slice</span>
      </button>
    </div>
  );
}

function MindmapFields({
  model,
  isPhone,
  inputTextCls,
  onChange
}: {
  model: MermaidMindmapModel;
  isPhone: boolean;
  inputTextCls: string;
  onChange: (next: MermaidMindmapModel) => void;
}) {
  const miniSize = isPhone ? "h-8 w-8" : "h-7 w-7";

  return (
    <div className="flex flex-col gap-2.5">
      <label className="flex items-center gap-2.5">
        <span className="text-[12.5px] font-semibold text-muted w-14 shrink-0">Center</span>
        <input
          type="text"
          value={model.root}
          placeholder="Main idea"
          onChange={e => onChange({ ...model, root: e.target.value })}
          className={`flex-1 min-w-0 font-semibold rounded-md bg-transparent px-2 text-ink focus:outline-none focus:bg-accent-soft ${inputTextCls}`}
        />
      </label>

      <div className="flex flex-col divide-y divide-line">
        {model.nodes.map((node, idx) => {
          const indentPx = Math.max(0, node.depth - 1) * 16;
          const maxDepth = idx === 0 ? 1 : Math.min(4, (model.nodes[idx - 1]?.depth || 1) + 1);
          return (
            <div
              key={node.id}
              style={{ paddingLeft: `${indentPx}px` }}
              className="flex items-center gap-1 py-1"
            >
              <input
                type="text"
                value={node.label}
                placeholder="Topic"
                aria-label={`Branch ${idx + 1}`}
                onChange={e =>
                  onChange({
                    ...model,
                    nodes: model.nodes.map((n, i) => (i === idx ? { ...n, label: e.target.value } : n))
                  })
                }
                className={`flex-1 min-w-0 rounded-md bg-transparent px-2 text-ink focus:outline-none focus:bg-accent-soft ${inputTextCls}`}
              />
              <button
                type="button"
                disabled={node.depth <= 1}
                aria-label="Outdent branch"
                onClick={() => onChange({ ...model, nodes: mutateMindmapIndent(model.nodes, idx, -1) })}
                className={`${miniSize} inline-flex items-center justify-center rounded-md text-muted hover:text-ink hover:bg-panel-hover disabled:opacity-35 transition-colors shrink-0 cursor-pointer`}
              >
                <Icon name="outdent" className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                disabled={idx === 0 || node.depth >= maxDepth}
                aria-label="Indent branch"
                onClick={() => onChange({ ...model, nodes: mutateMindmapIndent(model.nodes, idx, 1) })}
                className={`${miniSize} inline-flex items-center justify-center rounded-md text-muted hover:text-ink hover:bg-panel-hover disabled:opacity-35 transition-colors shrink-0 cursor-pointer`}
              >
                <Icon name="indent" className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                aria-label="Add subtopic"
                onClick={() => {
                  const res = mutateMindmapAddChild(model.nodes, idx, "Subtopic");
                  onChange({ ...model, nodes: res.nodes });
                }}
                className={`${miniSize} inline-flex items-center justify-center rounded-md text-muted hover:text-ink hover:bg-panel-hover transition-colors shrink-0 cursor-pointer`}
              >
                <Icon name="plus" className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                disabled={model.nodes.length <= 1}
                aria-label="Remove branch"
                onClick={() =>
                  onChange({
                    ...model,
                    nodes: model.nodes.filter((_, i) => i !== idx)
                  })
                }
                className={`${miniSize} inline-flex items-center justify-center rounded-md text-muted hover:text-err hover:bg-panel-hover disabled:opacity-35 transition-colors shrink-0 cursor-pointer`}
              >
                <Icon name="trash" className="w-3.5 h-3.5" />
              </button>
            </div>
          );
        })}
      </div>

      <button
        type="button"
        onClick={() => {
          const res = mutateMindmapAddSibling(model.nodes, model.nodes.length - 1, "New topic");
          onChange({ ...model, nodes: res.nodes });
        }}
        className="self-start h-8 px-2 inline-flex items-center gap-1.5 rounded-md text-[12.5px] font-medium text-muted hover:text-ink hover:bg-panel-hover transition-colors cursor-pointer"
      >
        <Icon name="plus" className="w-3.5 h-3.5" />
        <span>Add topic</span>
      </button>
    </div>
  );
}

function FlowchartFields({
  model,
  isPhone,
  inputTextCls,
  onChange
}: {
  model: MermaidFlowchartModel;
  isPhone: boolean;
  inputTextCls: string;
  onChange: (next: MermaidFlowchartModel) => void;
}) {
  const miniSize = isPhone ? "h-8 w-8" : "h-7 w-7";

  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex items-center gap-2">
        <span className="text-[12.5px] font-semibold text-muted w-14 shrink-0">Flow</span>
        <button
          type="button"
          aria-pressed={model.direction === "TD"}
          onClick={() => onChange({ ...model, direction: "TD" })}
          className={`h-8 px-2.5 rounded-md text-[13px] transition-colors cursor-pointer ${
            model.direction === "TD"
              ? "bg-accent-soft text-ink font-semibold"
              : "text-muted hover:text-ink hover:bg-panel-hover"
          }`}
        >
          Top–Down
        </button>
        <button
          type="button"
          aria-pressed={model.direction === "LR"}
          onClick={() => onChange({ ...model, direction: "LR" })}
          className={`h-8 px-2.5 rounded-md text-[13px] transition-colors cursor-pointer ${
            model.direction === "LR"
              ? "bg-accent-soft text-ink font-semibold"
              : "text-muted hover:text-ink hover:bg-panel-hover"
          }`}
        >
          Left–Right
        </button>
      </div>

      <div className="flex flex-col divide-y divide-line">
        {model.steps.map((step, idx) => (
          <div key={step.id} className="flex flex-col gap-0.5 py-1">
            <div className="flex items-center gap-1">
              <select
                value={step.shape}
                aria-label={`Step ${idx + 1} shape`}
                onChange={e =>
                  onChange({
                    ...model,
                    steps: model.steps.map((s, i) =>
                      i === idx ? { ...s, shape: e.target.value as FlowchartShape } : s
                    )
                  })
                }
                className="rounded-md bg-transparent px-1.5 py-1.5 text-[13px] font-medium text-muted focus:outline-none focus:bg-accent-soft shrink-0 cursor-pointer"
              >
                <option value="rect">Step</option>
                <option value="diamond">Decision</option>
                <option value="stadium">Start/End</option>
              </select>

              <input
                type="text"
                value={step.label}
                placeholder="Label"
                aria-label={`Step ${idx + 1} label`}
                onChange={e =>
                  onChange({
                    ...model,
                    steps: model.steps.map((s, i) => (i === idx ? { ...s, label: e.target.value } : s))
                  })
                }
                className={`flex-1 min-w-0 rounded-md bg-transparent px-2 text-ink focus:outline-none focus:bg-accent-soft ${inputTextCls}`}
              />

              <button
                type="button"
                disabled={idx === 0}
                aria-label="Move step up"
                onClick={() => onChange({ ...model, steps: moveFlowchartStep(model.steps, idx, -1) })}
                className={`${miniSize} inline-flex items-center justify-center rounded-md text-muted hover:text-ink hover:bg-panel-hover disabled:opacity-35 transition-colors shrink-0 cursor-pointer`}
              >
                <Icon name="arrowUp" className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                disabled={idx === model.steps.length - 1}
                aria-label="Move step down"
                onClick={() => onChange({ ...model, steps: moveFlowchartStep(model.steps, idx, 1) })}
                className={`${miniSize} inline-flex items-center justify-center rounded-md text-muted hover:text-ink hover:bg-panel-hover disabled:opacity-35 transition-colors shrink-0 cursor-pointer`}
              >
                <Icon name="arrowDown" className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                disabled={model.steps.length <= 1}
                aria-label="Remove step"
                onClick={() =>
                  onChange({
                    ...model,
                    steps: model.steps.filter((_, i) => i !== idx)
                  })
                }
                className={`${miniSize} inline-flex items-center justify-center rounded-md text-muted hover:text-err hover:bg-panel-hover disabled:opacity-35 transition-colors shrink-0 cursor-pointer`}
              >
                <Icon name="trash" className="w-3.5 h-3.5" />
              </button>
            </div>

            {idx < model.steps.length - 1 && (
              <input
                type="text"
                value={step.edgeLabel}
                placeholder="Arrow label (optional, e.g. Yes)"
                aria-label={`Arrow label after step ${idx + 1}`}
                onChange={e =>
                  onChange({
                    ...model,
                    steps: model.steps.map((s, i) => (i === idx ? { ...s, edgeLabel: e.target.value } : s))
                  })
                }
                className="ml-2 rounded-md bg-transparent px-2 py-1 text-[13px] text-muted focus:outline-none focus:bg-accent-soft"
              />
            )}
          </div>
        ))}
      </div>

      <button
        type="button"
        onClick={() =>
          onChange({
            ...model,
            steps: [...model.steps, { id: `fc_${Date.now()}`, shape: "rect", label: "Next step", edgeLabel: "" }]
          })
        }
        className="self-start h-8 px-2 inline-flex items-center gap-1.5 rounded-md text-[12.5px] font-medium text-muted hover:text-ink hover:bg-panel-hover transition-colors cursor-pointer"
      >
        <Icon name="plus" className="w-3.5 h-3.5" />
        <span>Add step</span>
      </button>
    </div>
  );
}
