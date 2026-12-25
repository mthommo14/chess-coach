// Who leads: everybody who has finished a game, as the table of a tournament.
import { pointsText, type Standing } from './words';

export const Standings = ({ standings }: { readonly standings: readonly Standing[] }) => (
  <table className="standings" aria-label="Who leads">
    <thead>
      <tr>
        <th scope="col"><span className="sr-only">Place</span></th>
        <th scope="col">Player</th>
        <th scope="col">Won</th>
        <th scope="col">Drawn</th>
        <th scope="col">Lost</th>
        <th scope="col" className="wide">Accuracy</th>
        <th scope="col">Points</th>
      </tr>
    </thead>
    <tbody>
      {standings.map(({ id, name, won, drew, lost, accuracy, points }) => (
        <tr key={id}>
          {/* Who has as many points has the same place. */}
          <td>{standings.findIndex((one) => one.points === points) + 1}</td>
          <th scope="row">{name}</th>
          <td>{won}</td>
          <td>{drew}</td>
          <td>{lost}</td>
          <td className="wide">{accuracy === null ? null : Math.round(accuracy)}</td>
          <td><b>{pointsText(points)}</b></td>
        </tr>
      ))}
    </tbody>
  </table>
);
