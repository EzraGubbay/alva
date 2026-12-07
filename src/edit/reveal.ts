// When source shows: the selection ends that reveal it, and whether the editor has the keyboard at all.
import { searchPanelOpen } from '@codemirror/search';
import { type EditorState, StateEffect, StateField } from '@codemirror/state';

/** Whether the editor has the keyboard. Without it, nothing shows as source. */
export const setFocused = StateEffect.define<boolean>();
export const setDragging = StateEffect.define<boolean>();
/** Asks for the decorations to be built again although the text did not change. */
export const refresh = StateEffect.define<null>();

interface Reveal {
  focused: boolean;
  /** The user has clicked or typed in this document: until then a file shows fully rendered. */
  touched: boolean;
  dragging: boolean;
  /** The selection ends that show source. They hold still while the mouse is dragging. */
  ends: readonly number[];
}

const selectionEnds = (state: EditorState) => state.selection.ranges.flatMap((range) => (range.empty ? [range.head] : [range.anchor, range.head]));

export const reveal = StateField.define<Reveal>({
  create: () => ({ focused: false, touched: false, dragging: false, ends: [] }),
  update(value, tr) {
    let { focused, touched, dragging } = value;
    let released = false;
    for (const effect of tr.effects) {
      if (effect.is(setFocused)) focused = effect.value;
      if (effect.is(setDragging)) {
        released = dragging && !effect.value;
        dragging = effect.value;
      }
    }
    if ((tr.docChanged || tr.selection) && tr.isUserEvent('select')) touched = true;
    if (tr.docChanged && (tr.isUserEvent('input') || tr.isUserEvent('delete') || tr.isUserEvent('move'))) touched = true;
    let ends = value.ends;
    if (dragging && !released) {
      if (tr.docChanged) ends = ends.map((end) => tr.changes.mapPos(end));
    } else if (tr.docChanged || tr.selection || released || ends.length === 0) {
      const next = selectionEnds(tr.state);
      if (next.length !== ends.length || next.some((end, index) => end !== ends[index])) ends = next;
    }
    if (focused === value.focused && touched === value.touched && dragging === value.dragging && ends === value.ends) return value;
    return { focused, touched, dragging, ends };
  },
});

const NOTHING: readonly number[] = [];
export const revealed = (state: EditorState): readonly number[] => {
  const value = state.field(reveal);
  // While the find panel is open it has the keyboard, and a match inside hidden source has to show that source.
  return (value.focused || searchPanelOpen(state)) && value.touched ? value.ends : NOTHING;
};

