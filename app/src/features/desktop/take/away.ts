// Takes the board on show along: to the clipboard as text, or as a picture. It is said when it is done, because a clipboard
// shows nothing itself.
import type { AiGame, PlayerDetails } from '@/api/types';

import { peek } from '../resource';
import { shownFen } from '../store/line';
import type { Board } from '../store/model';
import { workspace } from '../store/workspace';
import { showToast } from '../toast';
import type { MenuItem } from '../ui';
import { pictureOf } from './picture';
import { hasGame, pgnOf } from './take';

/** Without https a browser has no clipboard for a page, as on a phone that opens the laptop's own address. The old way still works there. */
function copyOldWay(text: string): boolean {
  const field = document.createElement('textarea');
  const focused = document.activeElement as HTMLElement | null;
  field.value = text;
  field.readOnly = true;
  field.style.cssText = 'position:fixed;inset:0 auto auto 0;opacity:0';
  document.body.append(field);
  field.select();
  try {
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    field.remove();
    focused?.focus({ preventScroll: true });
  }
}

async function copy(text: string, said: string) {
  let done = false;
  try {
    await navigator.clipboard.writeText(text);
    done = true;
  } catch {
    done = copyOldWay(text);
  }
  if (done) showToast(said);
  else showToast('The browser did not let me copy it.', { tone: 'error' });
}

export function copyGame() {
  const board = workspace.onShow();
  if (!hasGame(board)) return;
  const player = peek<PlayerDetails>('player');
  const ai = board.subject.kind === 'ai' ? peek<AiGame>(`ai-game:${board.subject.id}`) : null;
  void copy(pgnOf(board, { me: player?.name || player?.username || 'You', ai }), 'The game is copied, as a PGN.');
}

export const copyPosition = () => void copy(shownFen(workspace.onShow()), 'The position is copied, as a FEN.');

const NAME = 'chessbrain.png';

function download(picture: Blob) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(picture);
  link.download = NAME;
  link.click();
  // Not at once: some browsers begin to read it only after the press is over.
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}

/** Where a finger is the pointer, a picture is sent to somebody or put with the photos. That is what its share sheet does. */
const shares = (file: File) => window.matchMedia('(pointer: coarse)').matches && typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] });

export async function savePicture() {
  try {
    const picture = await pictureOf(workspace.onShow());
    const file = new File([picture], NAME, { type: picture.type });
    if (shares(file)) {
      try {
        return await navigator.share({ files: [file] });
      } catch (error) {
        // They closed the sheet, and want nothing more.
        if (error instanceof DOMException && error.name === 'AbortError') return;
      }
    }
    download(picture);
    showToast('The picture is with your downloads.');
  } catch {
    showToast('The picture could not be made.', { tone: 'error' });
  }
}

/** What the menu of the thread on show offers, wherever that menu is. */
export const alongOf = (board: Board): readonly MenuItem[] => [
  ...(hasGame(board) ? [{ id: 'copy-game', label: 'Copy the game', run: copyGame }] : []),
  { id: 'copy-position', label: 'Copy the position', run: copyPosition },
  { id: 'picture', label: 'Save a picture of the board', run: () => void savePicture() },
];
