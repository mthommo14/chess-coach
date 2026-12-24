// The coach's Markdown as plain elements, by way of `marked`'s lexer. Nothing in it is ever set as HTML. The moves in it
// are buttons where it is known which position each one is about.
import { lexer, type Token, type Tokens } from 'marked';
import { Fragment, useState, type ReactNode } from 'react';

import { San } from '../ui';
import { Code } from './Code';
import { readMoves, type KnownLine, type Piece } from './moves';

export interface Moves {
  /** What the words can be about, the likeliest first. */
  readonly lines: readonly KnownLine[];
  /** The position the words begin at. */
  readonly at: { readonly line: KnownLine; readonly length: number } | null;
  /** Shows the end of a line on the board. */
  readonly onMove: (line: KnownLine) => void;
}

/**
 * With `arriving` each word is an element of its own, so that a new one can fade in (`.fresh` in sheet.css). What came that
 * way stays so when it is whole: the words that a reader has marked by then are still the same ones.
 */
export function Markdown({ text, moves, arriving = false }: { readonly text: string; readonly moves?: Moves; readonly arriving?: boolean }) {
  const [came, setCame] = useState(arriving);
  if (arriving && !came) setCame(true);
  return <div className="words">{draw(text, moves, came)}</div>;
}

/** A word with the space before it, by where it begins, which never changes while more words come after it. */
const wordsOf = (text: string): ReactNode => [...text.matchAll(/\s*\S+|\s+$/g)].map((word) => <span key={word.index} className="fresh">{word[0]}</span>);

const ENTITIES: Readonly<Record<string, string>> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" };
const decode = (text: string) => text.replace(/&(?:amp|lt|gt|quot|#39);/g, (entity) => ENTITIES[entity]!);
/** A link to anything else is shown as its words. */
const WEB_ADDRESS = /^(?:https?|mailto):/i;

/** Twice through all the words: a move is read with those before and after it in mind, and then everything is drawn. */
function draw(source: string, moves: Moves | undefined, apart: boolean): ReactNode {
  const tokens = lexer(source);
  const texts: string[] = [];
  drawn(tokens, (text) => {
    texts.push(decode(text));
    return null;
  });
  const pieces: readonly (readonly Piece[])[] = moves ? readMoves(texts, moves.lines, moves.at).pieces : texts.map((text) => [{ kind: 'words', text }]);
  let next = 0;
  return drawn(tokens, () =>
    pieces[next++]!.map((piece, index) =>
      piece.kind === 'words' ? (
        <Fragment key={index}>{apart ? wordsOf(piece.text) : piece.text}</Fragment>
      ) : (
        <San key={index} number={piece.number} san={piece.san.replaceAll('0', 'O')} onPress={() => moves!.onMove(piece.line)} />
      ),
    ),
  );
}

/** The blocks as elements. `plain` draws a text without anything in it, and is called for one after another as they stand. */
function drawn(source: readonly Token[], plain: (text: string) => ReactNode): ReactNode {
  const blocks = (tokens: readonly Token[]): ReactNode => tokens.map((token, index) => <Fragment key={index}>{block(token)}</Fragment>);
  const inline = (tokens: readonly Token[] | undefined, text: string): ReactNode =>
    tokens ? tokens.map((token, index) => <Fragment key={index}>{phrase(token)}</Fragment>) : plain(text);

  function block(token: Token): ReactNode {
    switch (token.type) {
      case 'space':
      case 'def':
        return null;
      case 'heading': {
        const { tokens, text } = token as Tokens.Heading;
        return <h3>{inline(tokens, text)}</h3>;
      }
      case 'list': {
        const { ordered, start, items } = token as Tokens.List;
        const rows = items.map((item, index) => (
          <li key={index}>
            {item.tokens.map((one, at) => (one.type === 'text' ? <span key={at}>{inline((one as Tokens.Text).tokens, one.text)}</span> : <Fragment key={at}>{block(one)}</Fragment>))}
          </li>
        ));
        return ordered ? <ol start={Number(start) || 1}>{rows}</ol> : <ul>{rows}</ul>;
      }
      case 'blockquote':
        return <blockquote>{blocks((token as Tokens.Blockquote).tokens)}</blockquote>;
      case 'code':
        return <Code text={(token as Tokens.Code).text} />;
      case 'hr':
        return <hr />;
      case 'table': {
        const { header, rows } = token as Tokens.Table;
        return (
          <div className="table" tabIndex={0}>
            <table>
              <thead>
                <tr>{header.map((cell, index) => <th key={index}>{inline(cell.tokens, cell.text)}</th>)}</tr>
              </thead>
              <tbody>
                {rows.map((row, at) => <tr key={at}>{row.map((cell, index) => <td key={index}>{inline(cell.tokens, cell.text)}</td>)}</tr>)}
              </tbody>
            </table>
          </div>
        );
      }
      default: {
        const { tokens, text = '' } = token as Tokens.Paragraph;
        return <p>{inline(tokens, text)}</p>;
      }
    }
  }

  function phrase(token: Token): ReactNode {
    switch (token.type) {
      case 'strong':
        return <strong>{inline((token as Tokens.Strong).tokens, token.text)}</strong>;
      case 'em':
        return <em>{inline((token as Tokens.Em).tokens, token.text)}</em>;
      case 'del':
        return <s>{inline((token as Tokens.Del).tokens, token.text)}</s>;
      case 'codespan':
        return <code>{plain(token.text)}</code>;
      case 'br':
        return <br />;
      case 'link': {
        const { href, tokens, text } = token as Tokens.Link;
        // A button does not go inside a link.
        return WEB_ADDRESS.test(href) ? <a href={href} target="_blank" rel="noreferrer">{decode(text)}</a> : inline(tokens, text);
      }
      case 'image':
        return (token as Tokens.Image).text;
      default:
        return inline((token as Tokens.Text).tokens, 'text' in token ? (token as Tokens.Text).text : '');
    }
  }

  return blocks(source);
}
