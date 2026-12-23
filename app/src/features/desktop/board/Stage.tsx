import { useState } from 'react';

import { playOnBoard } from '../drive/actions';
import { useLesson, useReview } from '../drive/data';
import { useEvaluation } from '../drive/useEvaluation';
import { shownFen, shownMove } from '../store/line';
import { canMove } from '../store/moves';
import { conceals, controllerOf } from '../store/status';
import { drillOf, sessionOf } from '../store/subjects';
import { useTab } from '../store/workspace';
import { Controls } from './Controls';
import { DeskBoard } from './DeskBoard';
import { EvalBar } from './EvalBar';
import type { Drawing } from './hand';
import { marksOf } from './marks';

/** The one board, its bar and the row that goes with it. */
export function Stage({ size }: { readonly size: number }) {
  const tab = useTab();
  const evaluation = useEvaluation();
  const marks = marksOf(tab, evaluation, useReview(tab).data, useLesson(tab).data);
  const [drawing, setDrawing] = useState<Drawing | null>(null);
  const wrong = (sessionOf(tab)?.puzzle?.wrongCount ?? 0) + (drillOf(tab)?.mistakes ?? 0);
  return (
    <section className="center" aria-label="Board">
      <div className={`game ${controllerOf(tab)}`}>
        <Controls />
        <div className="position" data-thread="blue">
          <EvalBar cp={evaluation.cp} failed={evaluation.status === 'failed'} orientation={tab.orientation} quiet={conceals(tab)} />
          <DeskBoard
            // Each board has its own selection and marks, and one does not glide into another.
            key={tab.id}
            fen={shownFen(tab)}
            orientation={tab.orientation}
            size={size}
            lastMove={shownMove(tab)}
            interactive={canMove(tab)}
            onMove={playOnBoard}
            grade={marks.grade}
            arrows={marks.arrows}
            squares={marks.hintSquare ? [...marks.highlights, marks.hintSquare] : marks.highlights}
            refused={wrong}
            drawing={drawing}
            onDraw={setDrawing}
          />
        </div>
      </div>
    </section>
  );
}
