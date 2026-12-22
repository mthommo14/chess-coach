// Renders the coach's Markdown with React Native views, using the `marked` lexer.
// T3 Code draws Markdown with a native module that Expo Go lacks; this keeps T3's colours
// and sizes (body 16/23, headings 21/19/17/15, code 13/19) with plain Text and View.
import * as WebBrowser from 'expo-web-browser';
import { lexer, type Token, type Tokens } from 'marked';
import { memo, useMemo, type ReactNode } from 'react';
import { Linking, Platform, ScrollView, StyleSheet, Text, View, type TextStyle } from 'react-native';

import { haptics } from '@/lib/haptics';
import { useTheme } from '@/theme/ThemeProvider';
import { FONT_FAMILY, MONO_FAMILY, TYPE, WEIGHT } from '@/theme/typography';
import type { ThemeColors } from '@/theme/tokens';

const HEADING_SIZES = [21, 19, 17, 15, 15, 15];
const BLOCK_GAP = 12;

function openLink(href: string) {
  haptics.selection();
  void WebBrowser.openBrowserAsync(href).catch(() => Linking.openURL(href));
}

/** On the web a link is a real one, in a tab of its own, so the keyboard and the browser's own menu work on it. */
const linkProps = (href: string) =>
  Platform.OS === 'web' ? { href, hrefAttrs: { target: '_blank', rel: 'noreferrer' } } : { onPress: () => openLink(href) };
/** The words of a link to anything else are shown as plain text. */
const WEB_ADDRESS = /^(?:https?|mailto):/i;

const ENTITIES: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" };
function decode(text: string): string {
  return text.replace(/&(amp|lt|gt|quot|#39);/g, (entity) => ENTITIES[entity] ?? entity);
}

export const Markdown = memo(function Markdown(props: { readonly text: string; readonly testID?: string }) {
  const { colors } = useTheme();
  const tokens = useMemo(() => lexer(props.text), [props.text]);
  const body: TextStyle = {
    ...TYPE.body,
    color: colors.mdBody,
    fontFamily: FONT_FAMILY,
  };
  return (
    <View testID={props.testID} style={styles.root}>
      {renderBlocks(tokens, colors, body, 'b')}
    </View>
  );
});

function renderBlocks(tokens: readonly Token[], colors: ThemeColors, body: TextStyle, key: string): ReactNode[] {
  const out: ReactNode[] = [];
  tokens.forEach((token, index) => {
    const node = renderBlock(token, colors, body, `${key}.${index}`);
    if (node === null) return;
    out.push(
      <View key={`${key}.${index}`} style={out.length > 0 ? styles.gap : undefined}>
        {node}
      </View>,
    );
  });
  return out;
}

function renderBlock(token: Token, colors: ThemeColors, body: TextStyle, key: string): ReactNode {
  switch (token.type) {
    case 'space':
    case 'def':
      return null;
    case 'paragraph':
    case 'text': {
      const t = token as Tokens.Paragraph | Tokens.Text;
      return <Text style={body}>{t.tokens ? renderInline(t.tokens, colors, key) : decode(t.text)}</Text>;
    }
    case 'heading': {
      const t = token as Tokens.Heading;
      const size = HEADING_SIZES[Math.min(t.depth, 6) - 1]!;
      return (
        <Text
          accessibilityRole="header"
          style={[body, { fontSize: size, lineHeight: Math.round(size * 1.32), fontWeight: WEIGHT.bold, color: colors.mdStrong }]}
        >
          {renderInline(t.tokens, colors, key)}
        </Text>
      );
    }
    case 'list':
      return renderList(token as Tokens.List, colors, body, key);
    case 'blockquote': {
      const t = token as Tokens.Blockquote;
      return (
        <View style={[styles.quote, { borderLeftColor: colors.mdBlockquoteBorder }]}>
          {renderBlocks(t.tokens, colors, { ...body, color: colors.foregroundSecondary }, key)}
        </View>
      );
    }
    case 'code': {
      const t = token as Tokens.Code;
      return (
        <ScrollView
          horizontal
          testID="reply-code"
          // A mouse has nothing else to show that there is more to the right.
          showsHorizontalScrollIndicator={Platform.OS === 'web'}
          style={[styles.codeBlock, { backgroundColor: colors.mdCodeBg, borderColor: colors.border }]}
          contentContainerStyle={styles.codeContent}
        >
          <Text style={[styles.codeText, { color: colors.mdCodeText }]}>{t.text}</Text>
        </ScrollView>
      );
    }
    case 'table':
      return renderTable(token as Tokens.Table, colors, body, key);
    case 'hr':
      return <View style={[styles.hr, { backgroundColor: colors.mdHr }]} />;
    case 'html':
      return <Text style={body}>{(token as Tokens.HTML).text}</Text>;
    default:
      return 'text' in token && typeof token.text === 'string' ? <Text style={body}>{token.text}</Text> : null;
  }
}

function renderList(list: Tokens.List, colors: ThemeColors, body: TextStyle, key: string): ReactNode {
  const start = typeof list.start === 'number' ? list.start : 1;
  return (
    <View style={styles.list}>
      {list.items.map((item, index) => (
        <View key={`${key}.li${index}`} style={styles.listItem}>
          <Text style={[body, styles.marker, { color: colors.foregroundSecondary }]}>
            {list.ordered ? `${start + index}.` : '•'}
          </Text>
          <View style={styles.listBody}>{renderBlocks(item.tokens, colors, body, `${key}.li${index}`)}</View>
        </View>
      ))}
    </View>
  );
}

function renderTable(table: Tokens.Table, colors: ThemeColors, body: TextStyle, key: string): ReactNode {
  const cell = (value: Tokens.TableCell, column: number, header: boolean, cellKey: string) => (
    <View
      key={cellKey}
      style={[
        styles.cell,
        { borderColor: colors.border },
        column === 0 && styles.firstCell,
        header && { backgroundColor: colors.subtle },
      ]}
    >
      <Text
        style={[
          body,
          TYPE.footnote,
          header && { fontWeight: WEIGHT.semibold },
          { textAlign: value.align ?? 'left' },
        ]}
      >
        {renderInline(value.tokens, colors, cellKey)}
      </Text>
    </View>
  );
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={Platform.OS === 'web'}>
      <View testID="reply-table" style={[styles.table, { borderColor: colors.border }]}>
        <View style={styles.row}>{table.header.map((value, column) => cell(value, column, true, `${key}.h${column}`))}</View>
        {table.rows.map((row, rowIndex) => (
          <View key={`${key}.r${rowIndex}`} style={[styles.row, styles.bodyRow, { borderColor: colors.border }]}>
            {row.map((value, column) => cell(value, column, false, `${key}.r${rowIndex}.${column}`))}
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

function renderInline(tokens: readonly Token[], colors: ThemeColors, key: string): ReactNode[] {
  return tokens.map((token, index) => {
    const childKey = `${key}.${index}`;
    switch (token.type) {
      case 'text':
      case 'escape': {
        const t = token as Tokens.Text;
        return t.tokens ? (
          <Text key={childKey}>{renderInline(t.tokens, colors, childKey)}</Text>
        ) : (
          decode(t.text)
        );
      }
      case 'strong':
        return (
          <Text key={childKey} style={{ fontWeight: WEIGHT.bold, color: colors.mdStrong }}>
            {renderInline((token as Tokens.Strong).tokens, colors, childKey)}
          </Text>
        );
      case 'em':
        return (
          <Text key={childKey} style={styles.em}>
            {renderInline((token as Tokens.Em).tokens, colors, childKey)}
          </Text>
        );
      case 'del':
        return (
          <Text key={childKey} style={styles.del}>
            {renderInline((token as Tokens.Del).tokens, colors, childKey)}
          </Text>
        );
      case 'codespan':
        return (
          <Text
            key={childKey}
            style={[styles.inlineCode, { color: colors.mdInlineCodeText, backgroundColor: colors.mdCodeBg, borderColor: colors.border }]}
          >
            {(token as Tokens.Codespan).text}
          </Text>
        );
      case 'link': {
        const t = token as Tokens.Link;
        if (!WEB_ADDRESS.test(t.href)) return <Text key={childKey}>{renderInline(t.tokens, colors, childKey)}</Text>;
        return (
          <Text
            key={childKey}
            accessibilityRole="link"
            {...linkProps(t.href)}
            style={{ color: colors.mdLink }}
          >
            {renderInline(t.tokens, colors, childKey)}
          </Text>
        );
      }
      case 'br':
        return '\n';
      case 'image':
        return (token as Tokens.Image).text;
      default:
        return 'text' in token && typeof token.text === 'string' ? decode(token.text) : null;
    }
  });
}

const styles = StyleSheet.create({
  root: { minWidth: 0 },
  gap: { marginTop: BLOCK_GAP },
  quote: { borderLeftWidth: 3, paddingLeft: 10.5 },
  codeBlock: { borderRadius: 10.5, borderWidth: StyleSheet.hairlineWidth },
  codeContent: { padding: 10.5 },
  codeText: { fontFamily: MONO_FAMILY, fontSize: 13, lineHeight: 19 },
  hr: { height: StyleSheet.hairlineWidth, marginVertical: 3.5 },
  list: { gap: 3.5 },
  listItem: { flexDirection: 'row' },
  marker: { width: 22, fontVariant: ['tabular-nums'] },
  listBody: { flex: 1, minWidth: 0 },
  table: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 10.5, overflow: 'hidden' },
  row: { flexDirection: 'row' },
  bodyRow: { borderTopWidth: StyleSheet.hairlineWidth },
  cell: { minWidth: 84, paddingHorizontal: 10.5, paddingVertical: 7, borderLeftWidth: StyleSheet.hairlineWidth },
  firstCell: { borderLeftWidth: 0 },
  em: { fontStyle: 'italic' },
  del: { textDecorationLine: 'line-through' },
  inlineCode: { fontFamily: MONO_FAMILY, fontSize: 14 },
});
