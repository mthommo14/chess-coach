// The coach's Markdown as plain elements, by way of `marked`'s lexer. Nothing in it is ever set as HTML.
import { lexer, type Token, type Tokens } from 'marked';
import type { ReactNode } from 'react';

const ENTITIES: Readonly<Record<string, string>> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" };
const decode = (text: string) => text.replace(/&(?:amp|lt|gt|quot|#39);/g, (entity) => ENTITIES[entity]!);
/** A link to anything else is shown as its words. */
const WEB_ADDRESS = /^(?:https?|mailto):/i;

export const Markdown = ({ text }: { readonly text: string }) => <div className="words">{blocks(lexer(text))}</div>;

const blocks = (tokens: readonly Token[]): ReactNode => tokens.map((token, index) => <Block key={index} token={token} />);
const inline = (tokens: readonly Token[] | undefined, text: string): ReactNode => (tokens ? tokens.map((token, index) => <Inline key={index} token={token} />) : decode(text));

function Block({ token }: { readonly token: Token }): ReactNode {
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
      const rows = items.map((item, index) => <li key={index}>{item.tokens.map((one, at) => (one.type === 'text' ? <span key={at}>{inline((one as Tokens.Text).tokens, one.text)}</span> : <Block key={at} token={one} />))}</li>);
      return ordered ? <ol start={Number(start) || 1}>{rows}</ol> : <ul>{rows}</ul>;
    }
    case 'blockquote':
      return <blockquote>{blocks((token as Tokens.Blockquote).tokens)}</blockquote>;
    case 'code':
      return <pre tabIndex={0}>{(token as Tokens.Code).text}</pre>;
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

function Inline({ token }: { readonly token: Token }): ReactNode {
  switch (token.type) {
    case 'strong':
      return <strong>{inline((token as Tokens.Strong).tokens, token.text)}</strong>;
    case 'em':
      return <em>{inline((token as Tokens.Em).tokens, token.text)}</em>;
    case 'del':
      return <s>{inline((token as Tokens.Del).tokens, token.text)}</s>;
    case 'codespan':
      return <code>{decode(token.text)}</code>;
    case 'br':
      return <br />;
    case 'link': {
      const { href, tokens, text } = token as Tokens.Link;
      const words = inline(tokens, text);
      return WEB_ADDRESS.test(href) ? <a href={href} target="_blank" rel="noreferrer">{words}</a> : words;
    }
    case 'image':
      return (token as Tokens.Image).text;
    default:
      return inline((token as Tokens.Text).tokens, 'text' in token ? (token as Tokens.Text).text : '');
  }
}
