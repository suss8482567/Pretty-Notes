import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState
} from "react";
import type { DragEvent } from "react";
import { toggleTaskCheckboxInMarkdown } from "../core/editor/markdown-blocks.ts";
import { createDefaultTable, serializeMarkdownTable } from "../core/editor/table-editing.ts";
import { clearMermaidSvgCache } from "../core/editor/preview.ts";
import { getSlashInsertionSnippet } from "../core/editor/slash-commands.ts";
import type { SelectionScope } from "../core/diff/selection-range.ts";
import { getLayoutConfig } from "../core/layouts/config.ts";
import type { LayoutSection } from "../core/layouts/model.ts";
import {
  appendSectionToMarkdown,
  mapSectionsToBoxes,
  parseLayoutDocument,
  replaceSectionText,
  updateSectionHeadingLine
} from "../core/layouts/model.ts";
import { useAppearance, useNotes, useNotifications } from "../state/index.ts";
import { applySyntaxActionToText } from "../state/note-helpers.ts";
import type { ToolbarCommand } from "./FormattingToolbar.tsx";
import { Icon } from "./icons.tsx";
import {
  commitSectionRawChange,
  normalizeHeaderRuleSelection,
  readLayoutSelectionScope
} from "./layout-grid-helpers.ts";
import { LayoutMoveMenu } from "./LayoutMoveMenu.tsx";
import { LayoutSectionCard } from "./LayoutSectionCard.tsx";

export interface SubjectLayoutGridHandle {
  commit: () => string;
  focusStart: () => void;
  getSelectionScope: () => SelectionScope | null;
  getActiveTextarea: () => HTMLTextAreaElement | null;
  insertTextAtCursor: (text: string) => void;
  applyCommand: (command: ToolbarCommand) => void;
}

interface SubjectLayoutGridProps {
  layoutId: string;
  editMode: boolean;
  onEditingChange: (editing: boolean) => void;
  onSelectionScopeChange?: (scope: SelectionScope | null) => void;
}

interface ActiveSectionEdit {
  sectionKey: string;
  sectionIndex: number;
  initialBody: string;
  raw: string;
  heading: string;
  isHeading: boolean;
}

export const SubjectLayoutGrid = forwardRef<SubjectLayoutGridHandle, SubjectLayoutGridProps>(
  function SubjectLayoutGrid({ layoutId, editMode, onEditingChange, onSelectionScopeChange }, ref) {
    const { activeNote, updateNoteLayout } = useNotes();
    const { themeKey } = useAppearance();
    const { notify, setIsEditing } = useNotifications();

    const [activeEdit, setActiveEdit] = useState<ActiveSectionEdit | null>(null);
    const [dragSectionKey, setDragSectionKey] = useState<string | null>(null);
    const [dropTargetBoxId, setDropTargetBoxId] = useState<string | null>(null);
    const [moveMenu, setMoveMenu] = useState<{
      open: boolean;
      sectionKey: string;
      boxId: string;
      anchorEl: HTMLElement | null;
    }>({ open: false, sectionKey: "", boxId: "", anchorEl: null });

    const textareaRef = useRef<HTMLTextAreaElement>(null);
    const activeEditRef = useRef<ActiveSectionEdit | null>(null);
    activeEditRef.current = activeEdit;
    const activeNoteRef = useRef(activeNote);
    activeNoteRef.current = activeNote;
    const prevNoteIdRef = useRef(activeNote.id);
    const prevThemeKeyRef = useRef(themeKey);

    if (prevThemeKeyRef.current !== themeKey) {
      prevThemeKeyRef.current = themeKey;
      clearMermaidSvgCache();
    }

    const layout = useMemo(() => getLayoutConfig(layoutId), [layoutId]);
    const doc = useMemo(() => parseLayoutDocument(activeNote.body), [activeNote.body]);
    const mapping = useMemo(
      () =>
        mapSectionsToBoxes(doc, layout, {
          assignments: activeNote.layoutAssignments,
          headerLabels: activeNote.layoutHeaderLabels
        }),
      [doc, layout, activeNote.layoutAssignments, activeNote.layoutHeaderLabels]
    );

    useEffect(() => {
      if (prevNoteIdRef.current !== activeNote.id) {
        prevNoteIdRef.current = activeNote.id;
        setActiveEdit(null);
        setMoveMenu({ open: false, sectionKey: "", boxId: "", anchorEl: null });
      }
    }, [activeNote.id]);

    useEffect(() => {
      const editing = activeEdit !== null;
      onEditingChange(editing);
      setIsEditing(editing);
    }, [activeEdit, onEditingChange, setIsEditing]);

    useEffect(() => {
      if (!activeEdit) return;
      const raf = requestAnimationFrame(() => {
        const el = textareaRef.current;
        if (!el) return;
        el.focus();
        const len = el.value.length;
        el.setSelectionRange(len, len);
      });
      return () => cancelAnimationFrame(raf);
    }, [activeEdit?.sectionKey]);

    const commitEdit = useCallback((): string => {
      const note = activeNoteRef.current;
      const edit = activeEditRef.current;
      if (!edit) return note.body;
      const currentDoc = parseLayoutDocument(note.body);
      const section = currentDoc.sections.find(s => s.key === edit.sectionKey);
      activeEditRef.current = null;
      setActiveEdit(null);
      if (!section) return note.body;

      const composedRaw = edit.isHeading
        ? updateSectionHeadingLine(edit.raw, edit.heading)
        : edit.raw;

      const result = commitSectionRawChange({
        doc: currentDoc,
        section,
        sectionIdx: edit.sectionIndex,
        nextRaw: composedRaw,
        assignments: note.layoutAssignments,
        headerLabels: note.layoutHeaderLabels
      });

      if (
        result.nextBody !== note.body ||
        result.layoutAssignments !== undefined ||
        result.layoutHeaderLabels !== undefined
      ) {
        updateNoteLayout(
          note.id,
          {
            body: result.nextBody,
            ...(result.layoutAssignments ? { layoutAssignments: result.layoutAssignments } : {}),
            ...(result.layoutHeaderLabels ? { layoutHeaderLabels: result.layoutHeaderLabels } : {})
          },
          { immediate: true }
        );
      }
      return result.nextBody;
    }, [updateNoteLayout]);

    const cancelEdit = useCallback(() => {
      const edit = activeEditRef.current;
      activeEditRef.current = null;
      setActiveEdit(null);
      const note = activeNoteRef.current;
      if (edit && note.body !== edit.initialBody) {
        updateNoteLayout(note.id, { body: edit.initialBody }, { immediate: true });
      }
    }, [updateNoteLayout]);

    const startEdit = useCallback(
      (section: LayoutSection) => {
        if (activeEditRef.current?.sectionKey === section.key) return;
        if (activeEditRef.current) commitEdit();
        const note = activeNoteRef.current;
        const currentDoc = parseLayoutDocument(note.body);
        const sectionIndex = currentDoc.sections.findIndex(s => s.key === section.key);
        setActiveEdit({
          sectionKey: section.key,
          sectionIndex: sectionIndex >= 0 ? sectionIndex : 0,
          initialBody: note.body,
          raw: section.raw,
          heading: section.heading || "",
          isHeading: section.kind === "heading"
        });
      },
      [commitEdit]
    );

    const handleMoveSection = useCallback(
      (sectionKey: string, targetBoxId: string) => {
        const note = activeNoteRef.current;
        const nextAssignments = { ...(note.layoutAssignments || {}), [sectionKey]: targetBoxId };
        updateNoteLayout(note.id, { layoutAssignments: nextAssignments }, { immediate: true });
        const box = layout.boxes.find(b => b.id === targetBoxId);
        if (box) {
          notify({ level: "info", message: `Moved section to ${box.name}.`, dedupeKey: "layout-move" });
        }
      },
      [layout.boxes, notify, updateNoteLayout]
    );

    const handleAddSection = useCallback(
      (boxId: string, boxName: string) => {
        commitEdit();
        const note = activeNoteRef.current;
        const nextBody = appendSectionToMarkdown(note.body, `## ${boxName}`);
        const nextDoc = parseLayoutDocument(nextBody);
        const newSection = nextDoc.sections.at(-1);
        if (!newSection) return;
        const nextAssignments = { ...(note.layoutAssignments || {}), [newSection.key]: boxId };
        updateNoteLayout(
          note.id,
          { body: nextBody, layoutAssignments: nextAssignments },
          { immediate: true }
        );
        const sectionIndex = nextDoc.sections.length - 1;
        setActiveEdit({
          sectionKey: newSection.key,
          sectionIndex,
          initialBody: nextBody,
          raw: newSection.raw,
          heading: newSection.heading || boxName,
          isHeading: newSection.kind === "heading"
        });
      },
      [commitEdit, updateNoteLayout]
    );

    const handleToggleTask = useCallback(
      (section: LayoutSection, cbIdx: number, checked: boolean) => {
        const updatedRaw = toggleTaskCheckboxInMarkdown(section.raw, cbIdx, checked);
        const nextBody = replaceSectionText(doc, section.key, updatedRaw);
        updateNoteLayout(activeNote.id, { body: nextBody }, { immediate: true });
      },
      [activeNote.id, doc, updateNoteLayout]
    );

    const handleHeaderRuleChange = useCallback(
      (sectionKey: string, value: string) => {
        const clean = normalizeHeaderRuleSelection(value);
        const note = activeNoteRef.current;
        const nextHeaders = { ...(note.layoutHeaderLabels || {}) };
        if (clean) nextHeaders[sectionKey] = clean;
        else delete nextHeaders[sectionKey];
        const nextAssignments = { ...(note.layoutAssignments || {}) };
        delete nextAssignments[sectionKey];
        updateNoteLayout(
          note.id,
          { layoutHeaderLabels: nextHeaders, layoutAssignments: nextAssignments },
          { immediate: true }
        );
      },
      [updateNoteLayout]
    );

    const readSelectionScope = useCallback((silent = true): SelectionScope | null => {
      const note = activeNoteRef.current;
      const edit = activeEditRef.current;
      const scope = readLayoutSelectionScope({
        noteBody: note.body,
        doc,
        sectionKey: edit?.sectionKey ?? null,
        draftRaw: edit?.raw ?? "",
        textarea: textareaRef.current
      });
      if (!scope && !silent) onSelectionScopeChange?.(null);
      return scope;
    }, [doc, onSelectionScopeChange]);

    useEffect(() => {
      const onSelectionChange = () => {
        onSelectionScopeChange?.(readSelectionScope(true));
      };
      document.addEventListener("selectionchange", onSelectionChange);
      return () => document.removeEventListener("selectionchange", onSelectionChange);
    }, [onSelectionScopeChange, readSelectionScope]);

    const applyCommand = useCallback(
      (command: ToolbarCommand) => {
        const edit = activeEditRef.current;
        if (!edit) {
          notify({ level: "info", message: "Click Edit on a section first to format inside it.", dedupeKey: "layout-edit-first" });
          return;
        }
        const el = textareaRef.current;
        if (command.kind === "insertBlock") {
          const text =
            command.snippetId === "table"
              ? serializeMarkdownTable(createDefaultTable(2, 2))
              : getSlashInsertionSnippet(command.snippetId)?.text ?? "";
          if (!text) return;
          const base = edit.raw.trimEnd();
          const nextRaw = base ? `${base}\n\n${text}` : text;
          setActiveEdit(prev => (prev ? { ...prev, raw: nextRaw } : prev));
          return;
        }
        if (command.kind === "slash") return;
        const start = el?.selectionStart ?? edit.raw.length;
        const end = el?.selectionEnd ?? edit.raw.length;
        const res = applySyntaxActionToText(edit.raw, start, end, command);
        setActiveEdit(prev => (prev ? { ...prev, raw: res.value } : prev));
        requestAnimationFrame(() => {
          textareaRef.current?.focus();
          textareaRef.current?.setSelectionRange(res.selStart, res.selEnd);
        });
      },
      [notify]
    );

    const insertTextAtCursor = useCallback(
      (text: string) => {
        const edit = activeEditRef.current;
        if (!edit) {
          const nextBody = appendSectionToMarkdown(activeNoteRef.current.body, text);
          updateNoteLayout(activeNoteRef.current.id, { body: nextBody }, { immediate: true });
          return;
        }
        const el = textareaRef.current;
        const start = el?.selectionStart ?? edit.raw.length;
        const end = el?.selectionEnd ?? edit.raw.length;
        const nextRaw = edit.raw.slice(0, start) + text + edit.raw.slice(end);
        setActiveEdit(prev => (prev ? { ...prev, raw: nextRaw } : prev));
      },
      [updateNoteLayout]
    );

    useImperativeHandle(
      ref,
      () => ({
        commit: commitEdit,
        focusStart: () => {
          const firstSection = doc.sections[0];
          if (firstSection) startEdit(firstSection);
        },
        getSelectionScope: () => readSelectionScope(true),
        getActiveTextarea: () => textareaRef.current,
        insertTextAtCursor,
        applyCommand
      }),
      [applyCommand, commitEdit, doc.sections, insertTextAtCursor, readSelectionScope, startEdit]
    );

    const handleDragStart = (e: DragEvent<HTMLElement>, sectionKey: string) => {
      if (!editMode) {
        e.preventDefault();
        return;
      }
      e.dataTransfer.setData("text/plain", sectionKey);
      e.dataTransfer.effectAllowed = "move";
      setDragSectionKey(sectionKey);
    };

    const handleDropOnBox = (e: DragEvent<HTMLElement>, targetBoxId: string) => {
      if (!editMode) return;
      e.preventDefault();
      setDropTargetBoxId(null);
      const sectionKey = e.dataTransfer.getData("text/plain") || dragSectionKey;
      setDragSectionKey(null);
      if (sectionKey) handleMoveSection(sectionKey, targetBoxId);
    };

    return (
      <main className="flex-1 overflow-y-auto bg-canvas">
        <div
          id="pnr-layout-grid"
          data-layout-id={layout.id}
          className="pnr-layout-grid mx-auto w-full px-5 lg:px-7 py-5 pb-20"
        >
          {mapping.boxes.map(box => {
            const isDropTarget = editMode && dropTargetBoxId === box.id;
            return (
              <section
                key={box.id}
                data-box-id={box.id}
                data-drop-target={isDropTarget ? "true" : undefined}
                aria-label={`${box.name} box`}
                style={{
                  gridColumn: `${box.col || 1} / span ${box.colSpan || 1}`,
                  gridRow: `${box.row || 1} / span ${box.rowSpan || 1}`
                }}
                onDragOver={
                  editMode
                    ? e => {
                        e.preventDefault();
                        e.dataTransfer.dropEffect = "move";
                        if (dropTargetBoxId !== box.id) setDropTargetBoxId(box.id);
                      }
                    : undefined
                }
                onDragLeave={
                  editMode
                    ? e => {
                        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                          setDropTargetBoxId(prev => (prev === box.id ? null : prev));
                        }
                      }
                    : undefined
                }
                onDrop={editMode ? e => handleDropOnBox(e, box.id) : undefined}
                className="pnr-layout-box h-full min-w-0 flex flex-col gap-2.5 p-3.5 rounded-xl border border-line bg-panel-alt/38 transition-colors"
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="m-0 text-[11.5px] font-bold uppercase tracking-[0.07em] text-muted">
                    {box.name}
                  </h3>
                </div>

                <div className="flex-1 min-w-0 flex flex-col gap-2.5">
                  {box.sections.length === 0 ? (
                    <div className="flex-1 min-h-[44px] flex items-center justify-between gap-2 text-[13px] text-muted">
                      <span>Empty</span>
                      <button
                        type="button"
                        aria-label={`Add a section to ${box.name}`}
                        onClick={() => handleAddSection(box.id, box.name)}
                        className="h-7 px-2 rounded-md text-[12px] font-medium text-muted hover:text-ink hover:bg-panel-hover inline-flex items-center gap-1 transition-colors cursor-pointer"
                      >
                        <Icon name="plus" className="w-3.5 h-3.5" />
                        <span>Add section</span>
                      </button>
                    </div>
                  ) : (
                    box.sections.map((section, idx) => (
                      <LayoutSectionCard
                        key={section.key}
                        section={section}
                        sectionIndex={idx}
                        boxId={box.id}
                        boxName={box.name}
                        themeKey={themeKey}
                        editMode={editMode}
                        isEditing={activeEdit?.sectionKey === section.key}
                        isDragging={dragSectionKey === section.key}
                        draftHeading={activeEdit?.sectionKey === section.key ? activeEdit.heading : ""}
                        draftRaw={activeEdit?.sectionKey === section.key ? activeEdit.raw : ""}
                        textareaRef={textareaRef}
                        headerLabels={activeNote.layoutHeaderLabels}
                        onStartEdit={startEdit}
                        onDraftHeadingChange={heading =>
                          setActiveEdit(prev => (prev ? { ...prev, heading } : prev))
                        }
                        onDraftRawChange={raw =>
                          setActiveEdit(prev => (prev ? { ...prev, raw } : prev))
                        }
                        onCommitEdit={commitEdit}
                        onCancelEdit={cancelEdit}
                        onToggleTask={handleToggleTask}
                        onHeaderRuleChange={handleHeaderRuleChange}
                        onOpenMoveMenu={(secKey, bId, anchor) =>
                          setMoveMenu({ open: true, sectionKey: secKey, boxId: bId, anchorEl: anchor })
                        }
                        onDragStart={handleDragStart}
                        onDragEnd={() => {
                          setDragSectionKey(null);
                          setDropTargetBoxId(null);
                        }}
                        onMermaidExported={ok =>
                          notify({
                            level: ok ? "success" : "error",
                            message: ok ? "Exported diagram SVG." : "Could not export diagram SVG."
                          })
                        }
                      />
                    ))
                  )}
                </div>
              </section>
            );
          })}
        </div>

        <LayoutMoveMenu
          open={moveMenu.open}
          anchorEl={moveMenu.anchorEl}
          boxes={mapping.boxes}
          currentBoxId={moveMenu.boxId}
          onSelectBox={targetBoxId => handleMoveSection(moveMenu.sectionKey, targetBoxId)}
          onClose={() => setMoveMenu(prev => ({ ...prev, open: false }))}
        />
      </main>
    );
  }
);
