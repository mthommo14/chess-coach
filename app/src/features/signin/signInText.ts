// The small text work behind the sign-in screen. Pure.

/** A code as it was meant: people paste it with spaces in it. */
export const cleanCode = (typed: string): string => typed.replace(/\s/g, '');

const LINK_PROBLEMS: Record<string, string> = {
  link: 'That link did not work. It may be old or already used, so ask for a new email.',
  browser: 'That link opened in another browser than the one that asked for it. Ask for the email here, then open its link here.',
};

/** Why the link in the email did not sign the player in, from the address it came back to. */
export const linkProblem = (search: string): string | null => LINK_PROBLEMS[new URLSearchParams(search).get('sign_in') ?? ''] ?? null;

/** Where the player was going, without the note about the link. */
export function withoutLinkProblem(at: { readonly pathname: string; readonly search: string }): string {
  const query = new URLSearchParams(at.search);
  query.delete('sign_in');
  const rest = query.toString();
  return rest ? `${at.pathname}?${rest}` : at.pathname;
}
