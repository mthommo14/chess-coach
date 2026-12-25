/**
 * The name of an opening in one line. Where the whole does not fit, the name stands there without its variation, and the
 * whole in the tip: "Ponziani Opening" says more than "Ponziani Opening: Jaenisch Coun...".
 */
export function OpeningName({ children: name }: { readonly children: string }) {
  const at = name.indexOf(': ');
  if (at < 0) return <span className="opening-name" data-tip={name}>{name}</span>;
  return (
    <span className="opening-name parted" data-tip={name}>
      <span>{name.slice(0, at)}</span>
      {/* It goes into a second line, which nobody sees, when it has no room in the first. */}
      <span>{name.slice(at)}</span>
    </span>
  );
}
