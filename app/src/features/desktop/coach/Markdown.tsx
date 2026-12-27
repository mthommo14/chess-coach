// The coach's Markdown as plain elements, by way of `marked`'s lexer. Nothing in it is ever set as HTML. The moves in it
// are buttons where it is known which position each one is about.
import { lexer, type Token, type Tokens } from 'marked';
import { Fragment, memo, useState, type ReactNode } from 'react';

import type { Color } from '@/api/types';

import { ends } from '../store/line';
import { Code } from './Code';
import { endOfLine, readMoves, tied, type KnownLine, type Tied } from './moves';
import { SaidMove } from './SaidMove';
import { gradeIn, scoresIn, type Score } from './scores';

export interface Moves {
  /** What the words can be about, the likeliest first. */
  readonly lines: readonly KnownLine[];
  /** The position the words begin at. */
  readonly at: { readonly line: KnownLine; readonly length: number } | null;
  /** Shows the end of a line on the board. */
  readonly onMove: (line: KnownLine) => void;
  /** The player's side, which says who "you" is and whether a number is good news. White's while nobody plays. */
  readonly side?: Color;
}

/**
 * With `arriving` each word is an element of its own, so that a new one can fade in (`.fresh` in talk.css). What came that
 * way stays so when it is whole: the words that a reader has marked by then are still the same ones.
 */
export function Markdown({ text, moves, arriving = false }: { readonly text: string; readonly moves?: Moves; readonly arriving?: boolean }) {
  const [came, setCame] = useState(arriving);
  if (arriving && !came) setCame(true);
  return (
    <div className="words">
      {blocksIn(text, moves).map((block, index) => (
        <Block key={index} {...block} side={moves?.side ?? 'white'} apart={came} onMove={moves?.onMove} />
      ))}
    </div>
  );
}

/** What is said in one go, as a paragraph or a cell. Whose a chance is can stand before the bold print it is in. */
interface Run {
  /** The first of its texts. */
  readonly begins: number;
  readonly under?: string;
}

/** A paragraph, a list or a table, with its texts and the moves in them, and the web addresses its links go to. */
interface Written {
  readonly token: Token;
  readonly runs: readonly Run[];
  readonly pieces: readonly (readonly Tied[])[];
  readonly addresses: readonly string[];
}

interface Drawn extends Written {
  readonly side: Color;
  readonly apart: boolean;
  readonly onMove?: Moves['onMove'];
}

/** While an answer is written most of it is whole already, and only what has changed is drawn again. */
const Block = memo(
  function Block(block: Drawn) {
    return draw(block);
  },
  (one, two) => one.token.raw === two.token.raw && one.side === two.side && one.apart === two.apart && one.onMove === two.onMove && areSame(one.pieces.flat(), two.pieces.flat()) && one.addresses.join('\n') === two.addresses.join('\n'),
);

/** What comes later can still make a move of a word, or a move of another line. */
const areSame = (one: readonly Tied[], two: readonly Tied[]): boolean => one.length === two.length && one.every((piece, index) => written(piece) === written(two[index]!) && lineOf(piece) === lineOf(two[index]!));
const lineOf = (piece: Tied): KnownLine | null => (piece.kind === 'move' ? piece.line : null);

/** Words that begin at `at` of what is said, with what the chances and scores in them mean behind each. */
function plainWords(text: string, at: number, scores: readonly Score[]): ReactNode {
  const drawn: ReactNode[] = [];
  let done = 0;
  for (const { from, to, text: printed, says, news } of scores) {
    if (from < at || to > at + text.length) continue;
    drawn.push(text.slice(done, from - at), <span key={from} className={news ? `score-of ${news}` : 'score-of'} data-tip={says} data-explains="">{printed}</span>);
    done = to - at;
  }
  return [...drawn, text.slice(done)];
}

/** A word with the space before it, by where it begins, which never changes while more words come after it. */
const wordsOf = (text: string, at: number, scores: readonly Score[]): ReactNode =>
  [...text.matchAll(/\s*\S+|\s+$/g)].map((word) => <span key={word.index} className="fresh">{plainWords(word[0], at + word.index, scores)}</span>);

const written = (piece: Tied): string => (piece.kind === 'words' ? piece.text : `${piece.before}${piece.number}${piece.san}${piece.after}`);

const ENTITIES: Readonly<Record<string, string>> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" };
const decode = (text: string) => text.replace(/&(?:amp|lt|gt|quot|#39);/g, (entity) => ENTITIES[entity]!);
/** A link to anything else is shown as its words. */
const WEB_ADDRESS = /^(?:https?|mailto):/i;

/** All the words are gone through before anything is drawn: a move is read with those before and after it in mind. */
function blocksIn(source: string, moves: Moves | undefined): readonly Written[] {
  const texts: string[] = [];
  const note = (text: string) => {
    texts.push(decode(text));
    return null;
  };
  const blocks = lexer(source).map((token) => {
    const from = texts.length;
    const runs: Run[] = [];
    const addresses: string[] = [];
    drawn(token, note, (under) => runs.push({ begins: texts.length - from, under }), (address) => addresses.push(address));
    return { token, runs, addresses, from, to: texts.length };
  });
  const pieces: readonly (readonly Tied[])[] = moves ? tied(readMoves(texts, moves.lines, moves.at).pieces) : texts.map((text) => [{ kind: 'words', text }]);
  return blocks.map(({ token, runs, addresses, from, to }) => ({ token, runs, addresses, pieces: pieces.slice(from, to) }));
}

function draw({ token, runs, pieces, side, apart, onMove }: Drawn): ReactNode {
  const scores = runs.map(({ begins, under }, index) => scoresIn(pieces.slice(begins, runs[index + 1]?.begins).flat().map(written).join(''), side, under));
  let [next, run, at] = [0, -1, 0];
  const say = () =>
    pieces[next++]!.map((piece, index) => {
      const from = at;
      at += written(piece).length;
      return piece.kind === 'words' ? (
        <Fragment key={index}>{(apart ? wordsOf : plainWords)(piece.text, from, scores[run]!)}</Fragment>
      ) : (
        <span key={index} className="tied">
          {piece.before}
          <SaidMove number={piece.number} san={piece.san.replaceAll('0', 'O')} fen={endOfLine(piece.line)} last={ends(piece.line.moves.at(-1)!.uci)} onPress={() => onMove!(piece.line)} />
          {piece.after}
        </span>
      );
    });
  return drawn(token, say, () => {
    run += 1;
    at = 0;
  });
}

/**
 * A block as elements. `plain` draws a text without anything in it, and is called for one after another as they stand.
 * `begin` is called before the first of those that belong together, with the head of the column for a cell of a table.
 * `leads` is told the address of each link, whose words `plain` is not called for.
 */
function drawn(source: Token, plain: (text: string) => ReactNode, begin: (under?: string) => void, leads?: (address: string) => void): ReactNode {
  const blocks = (tokens: readonly Token[]): ReactNode => tokens.map((token, index) => <Fragment key={index}>{block(token)}</Fragment>);
  const inline = (tokens: readonly Token[] | undefined, text: string): ReactNode =>
    tokens ? tokens.map((token, index) => <Fragment key={index}>{phrase(token)}</Fragment>) : plain(text);
  const whole = (tokens: readonly Token[] | undefined, text: string, under?: string): ReactNode => {
    begin(under);
    return inline(tokens, text);
  };

  function block(token: Token): ReactNode {
    switch (token.type) {
      case 'space':
      case 'def':
        return null;
      case 'heading': {
        const { tokens, text } = token as Tokens.Heading;
        return <h3 className="heading">{whole(tokens, text)}</h3>;
      }
      case 'list': {
        const { ordered, start, items } = token as Tokens.List;
        const rows = items.map((item, index) => (
          <li key={index}>
            {item.tokens.map((one, at) => (one.type === 'text' ? <span key={at}>{whole((one as Tokens.Text).tokens, one.text)}</span> : <Fragment key={at}>{block(one)}</Fragment>))}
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
                <tr>{header.map((cell, index) => <th key={index}>{whole(cell.tokens, cell.text)}</th>)}</tr>
              </thead>
              <tbody>
                {rows.map((row, at) => (
                  <tr key={at}>
                    {row.map((cell, index) => <td key={index} data-grade={gradeIn(cell.text) ?? undefined}>{whole(cell.tokens, cell.text, header[index]?.text)}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      }
      default: {
        const { tokens, text = '' } = token as Tokens.Paragraph;
        return <p>{whole(tokens, text)}</p>;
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
        if (!WEB_ADDRESS.test(href)) return inline(tokens, text);
        leads?.(href);
        // A button does not go inside a link.
        return <a href={href} target="_blank" rel="noreferrer">{decode(text)}</a>;
      }
      case 'image':
        return (token as Tokens.Image).text;
      default:
        return inline((token as Tokens.Text).tokens, 'text' in token ? (token as Tokens.Text).text : '');
    }
  }

  return block(source);
}
