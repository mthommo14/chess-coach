// A game from just before a mistake of the player's, with their own side, to see how it goes with another move. They choose
// against whom, and one of the choices is about as strong as the opponent they had.
import { asOpponent, fromBefore } from '../board/play/instead';
import { playStockfish } from '../drive/actions';
import { useReview, useStrength } from '../drive/data';
import { Icon, type IconName } from '../Icon';
import { useBoard } from '../store/workspace';
import { MenuBtn } from '../ui';

export function PlayOut({ label, icon }: { readonly label: string; readonly icon: IconName }) {
  const board = useBoard();
  const review = useReview(board).data;
  const strength = useStrength().data;
  const from = review && fromBefore(review, board.line.cursor);
  return (
    <MenuBtn
      title={from ? `From before ${from.move}, against` : label}
      label={label}
      className="btn quiet"
      items={from ? asOpponent(review, strength).map(({ id, opponent, label: name, detail }) => ({ id, label: name, more: detail, run: () => playStockfish({ fen: from.fen, color: from.side, opponent, title: `Instead of ${from.move}` }) })) : []}
    >
      <Icon name={icon} />
      <span>{label}</span>
    </MenuBtn>
  );
}
