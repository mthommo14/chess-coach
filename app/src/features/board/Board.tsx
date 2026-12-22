import { createContext, memo, use, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, {
  Easing,
  FadeIn,
  FadeOut,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle, Defs, Line, Polygon, RadialGradient, Rect, Stop, SvgXml } from 'react-native-svg';

import type { ArrowTone, BoardArrow, Color } from '@/api/types';
import { useTheme } from '@/theme/ThemeProvider';
import { WEIGHT } from '@/theme/typography';
import { AppText } from '@/ui/AppText';

import { FILES, isLightSquare, pointToSquare, squareToCell } from './geometry';
import { PIECE_SVGS, type PieceCode } from './pieceSvgs';
import { checkSquare, diffPieces, isPromotionMove, legalDestinations, type BoardPiece } from './pieces';

const MOVE_MS = 220;
const TAP_SLOP = 8;
const PROMOTION_PIECES = ['q', 'n', 'r', 'b'] as const;

export interface BoardProps {
  readonly fen: string;
  readonly orientation: Color;
  readonly size: number;
  readonly lastMove: { readonly from: string; readonly to: string } | null;
  readonly hintSquare?: string | null;
  /** Whether the side to move in `fen` may be moved by the user right now. */
  readonly interactive: boolean;
  readonly onMove?: (uci: string) => void;
  /** Change it to shake the board, for a wrong move. */
  readonly shakeKey?: number;
  /** The coach's arrows and highlighted squares. */
  readonly arrows?: readonly BoardArrow[];
  readonly highlights?: readonly string[];
  /** A small picture of a position, as in the chat: no coordinates and no touch handling. */
  readonly still?: boolean;
  readonly testID?: string;
}

/** The drawings of the pieces. The desktop puts in the set picked in Appearance. */
export const PieceSetContext = createContext<Readonly<Record<PieceCode, string>>>(PIECE_SVGS);

export const PieceGlyph = memo(function PieceGlyph(props: { readonly code: PieceCode; readonly size: number }) {
  return <SvgXml xml={use(PieceSetContext)[props.code]} width={props.size} height={props.size} />;
});

export function Board(props: BoardProps) {
  const { colors } = useTheme();
  const reducedMotion = useReducedMotion();
  const cell = props.size / 8;
  const turn = props.fen.split(' ')[1] === 'b' ? 'b' : 'w';

  // Follow pieces from one position to the next so moves animate (props-to-state pattern).
  const [tracked, setTracked] = useState(() => ({ fen: props.fen, pieces: diffPieces([], props.fen), instant: null as string | null }));
  const [dropSquare, setDropSquare] = useState<string | null>(null);
  if (tracked.fen !== props.fen) {
    setTracked({ fen: props.fen, pieces: diffPieces(tracked.pieces, props.fen), instant: dropSquare });
  }

  const [selected, setSelected] = useState<string | null>(null);
  const [promotion, setPromotion] = useState<{ from: string; to: string } | null>(null);
  const [dragFrom, setDragFrom] = useState<string | null>(null);
  const dragX = useSharedValue(0);
  const dragY = useSharedValue(0);
  const gestureStart = useRef<{ x: number; y: number; square: string | null; dragging: boolean } | null>(null);

  const destinations = useMemo(
    () => (props.interactive ? legalDestinations(props.fen) : new Map<string, string[]>()),
    [props.fen, props.interactive],
  );
  const check = useMemo(() => checkSquare(props.fen), [props.fen]);
  const pieceAt = useMemo(() => new Map(tracked.pieces.map((piece) => [piece.square, piece])), [tracked.pieces]);

  // A new position clears any selection left over from the last one.
  const [selectionFen, setSelectionFen] = useState(props.fen);
  if (selectionFen !== props.fen) {
    setSelectionFen(props.fen);
    setSelected(null);
    setPromotion(null);
  }

  const isOwn = (square: string) => {
    const piece = pieceAt.get(square);
    return piece !== undefined && piece.code[0] === turn;
  };

  const tryMove = (from: string, to: string, viaDrag: boolean) => {
    if (!destinations.get(from)?.includes(to)) return false;
    if (isPromotionMove(props.fen, from, to)) {
      setPromotion({ from, to });
      setSelected(from);
      return true;
    }
    setDropSquare(viaDrag ? to : null);
    setSelected(null);
    props.onMove?.(`${from}${to}`);
    return true;
  };

  const pressSquare = (square: string) => {
    if (!props.interactive || promotion) return;
    if (selected && selected !== square && tryMove(selected, square, false)) return;
    if (isOwn(square)) setSelected(selected === square ? null : square);
    else setSelected(null);
  };

  const pan = usePanGesture({
    runOnJS: true,
    minDistance: 0,
    // Leave the strip next to the screen edge to the iOS back swipe (the board sits 12px in).
    hitSlop: { left: -10 },
    enabled: props.interactive && !promotion,
    onBegin: (event) => {
      const square = pointToSquare(event.x, event.y, props.size, props.orientation);
      gestureStart.current = { x: event.x, y: event.y, square, dragging: false };
    },
    onUpdate: (event) => {
      const start = gestureStart.current;
      if (!start?.square) return;
      if (!start.dragging) {
        if (Math.hypot(event.x - start.x, event.y - start.y) < TAP_SLOP || !isOwn(start.square)) return;
        start.dragging = true;
        setDragFrom(start.square);
        setSelected(start.square);
      }
      dragX.value = event.x - cell / 2;
      dragY.value = event.y - cell / 2;
    },
    onFinalize: (event) => {
      const start = gestureStart.current;
      gestureStart.current = null;
      if (!start?.square) return;
      if (start.dragging) {
        setDragFrom(null);
        const target = pointToSquare(event.x, event.y, props.size, props.orientation);
        if (!target || target === start.square || !tryMove(start.square, target, true)) {
          // Dropped off the board, back on its square, or on an illegal square: snap back.
          setSelected(start.square);
        }
        return;
      }
      if (!event.canceled) pressSquare(start.square);
    },
  });

  // Shake for a wrong move.
  const shake = useSharedValue(0);
  const shakeKey = props.shakeKey ?? 0;
  const firstShake = useRef(shakeKey);
  useEffect(() => {
    if (shakeKey === firstShake.current) return;
    const step = (to: number) => withTiming(to, { duration: 55, easing: Easing.inOut(Easing.quad) });
    shake.value = withSequence(step(-9), step(9), step(-7), step(6), step(-3), step(0));
  }, [shakeKey, shake]);
  const shakeStyle = useAnimatedStyle(() => ({ transform: [{ translateX: shake.value }] }));
  const ghostStyle = useAnimatedStyle(() => ({ transform: [{ translateX: dragX.value }, { translateY: dragY.value }, { scale: 1.18 }] }));

  const coordinateSize = Math.max(8.5, Math.min(12, cell * 0.21));
  const selectedTargets = selected ? (destinations.get(selected) ?? []) : [];
  const dragged = dragFrom ? pieceAt.get(dragFrom) : undefined;
  const coordinates = !props.still;

  const surface = (
        <View style={[styles.board, { width: props.size, height: props.size }]} accessibilityLabel="Chess board">
          {/* Squares, highlights and coordinates. */}
          {Array.from({ length: 64 }, (_, index) => {
            const col = index % 8;
            const row = Math.floor(index / 8);
            const file = props.orientation === 'white' ? col : 7 - col;
            const rank = props.orientation === 'white' ? 7 - row : row;
            const square = `${FILES[file]}${rank + 1}`;
            const light = isLightSquare(square);
            const highlight =
              selected === square
                ? colors.boardSelected
                : props.lastMove && (props.lastMove.from === square || props.lastMove.to === square)
                  ? colors.boardLastMove
                  : null;
            return (
              <View
                key={square}
                testID={`sq-${square}`}
                style={[
                  styles.square,
                  { left: col * cell, top: row * cell, width: cell, height: cell, backgroundColor: light ? colors.boardLight : colors.boardDark },
                ]}
              >
                {highlight ? <View style={[StyleSheet.absoluteFill, { backgroundColor: highlight }]} /> : null}
                {coordinates && col === 0 ? (
                  <AppText
                    style={[styles.rankLabel, { fontSize: coordinateSize, lineHeight: coordinateSize * 1.2, fontWeight: WEIGHT.semibold }]}
                    color={light ? colors.boardCoordOnLight : colors.boardCoordOnDark}
                  >
                    {rank + 1}
                  </AppText>
                ) : null}
                {coordinates && row === 7 ? (
                  <AppText
                    style={[styles.fileLabel, { fontSize: coordinateSize, lineHeight: coordinateSize * 1.2, fontWeight: WEIGHT.semibold }]}
                    color={light ? colors.boardCoordOnLight : colors.boardCoordOnDark}
                  >
                    {FILES[file]}
                  </AppText>
                ) : null}
              </View>
            );
          })}

          {/* Check and hint marks under the pieces. */}
          <Svg width={props.size} height={props.size} style={StyleSheet.absoluteFill} pointerEvents="none">
            <Defs>
              <RadialGradient id="check" cx="50%" cy="50%" r="50%">
                <Stop offset="0" stopColor={colors.boardCheck} stopOpacity={1} />
                <Stop offset="0.5" stopColor={colors.boardCheck} stopOpacity={0.6} />
                <Stop offset="1" stopColor={colors.boardCheck} stopOpacity={0} />
              </RadialGradient>
            </Defs>
            {check ? <SquareRect square={check} cell={cell} orientation={props.orientation} fill="url(#check)" /> : null}
          </Svg>
          {props.highlights && props.highlights.length > 0 ? (
            <Svg width={props.size} height={props.size} style={StyleSheet.absoluteFill} pointerEvents="none" testID="board-highlights">
              {props.highlights.map((square) => {
                const { col, row } = squareToCell(square, props.orientation);
                return (
                  <Circle
                    key={square}
                    cx={col * cell + cell / 2}
                    cy={row * cell + cell / 2}
                    r={cell * 0.43}
                    stroke={colors.boardHighlight}
                    strokeWidth={Math.max(2, cell * 0.08)}
                    fill="none"
                  />
                );
              })}
            </Svg>
          ) : null}
          {props.hintSquare ? (
            <HintRing square={props.hintSquare} cell={cell} orientation={props.orientation} color={colors.boardHint} reducedMotion={reducedMotion} />
          ) : null}

          {/* Pieces. */}
          {tracked.pieces.map((piece) => (
            <PieceView
              key={piece.id}
              piece={piece}
              cell={cell}
              orientation={props.orientation}
              animate={!reducedMotion && tracked.instant !== piece.square}
              faded={dragFrom === piece.square}
            />
          ))}

          {/* Legal move markers over the pieces, so captures show a ring around the target. */}
          <Svg width={props.size} height={props.size} style={StyleSheet.absoluteFill} pointerEvents="none">
            {selectedTargets.map((square) => {
              const { col, row } = squareToCell(square, props.orientation);
              const cx = col * cell + cell / 2;
              const cy = row * cell + cell / 2;
              return pieceAt.has(square) ? (
                <Circle key={square} cx={cx} cy={cy} r={cell * 0.44} stroke={colors.boardMoveDot} strokeWidth={cell * 0.09} fill="none" />
              ) : (
                <Circle key={square} cx={cx} cy={cy} r={cell * 0.16} fill={colors.boardMoveDot} />
              );
            })}
          </Svg>

          {/* The coach's arrows, over the pieces as on Lichess. */}
          {props.arrows && props.arrows.length > 0 ? (
            <Svg width={props.size} height={props.size} style={StyleSheet.absoluteFill} pointerEvents="none" testID="board-arrows">
              {props.arrows.map((arrow, index) => (
                <ArrowShape key={`${arrow.from}${arrow.to}${index}`} arrow={arrow} cell={cell} orientation={props.orientation} color={arrowColor(colors, arrow.tone)} />
              ))}
            </Svg>
          ) : null}

          {/* The piece being dragged follows the finger. */}
          {dragged ? (
            <Animated.View pointerEvents="none" style={[styles.ghost, { width: cell, height: cell }, ghostStyle]}>
              <PieceGlyph code={dragged.code} size={cell} />
            </Animated.View>
          ) : null}
        </View>
  );

  return (
    <Animated.View style={[{ width: props.size, height: props.size }, shakeStyle]} testID={props.testID}>
      {props.still ? surface : <GestureDetector gesture={pan}>{surface}</GestureDetector>}

      {promotion ? (
        <PromotionPicker
          color={turn}
          cell={cell}
          size={props.size}
          onPick={(piece) => {
            const { from, to } = promotion;
            setPromotion(null);
            setSelected(null);
            setDropSquare(null);
            props.onMove?.(`${from}${to}${piece}`);
          }}
          onCancel={() => {
            setPromotion(null);
            setSelected(null);
          }}
        />
      ) : null}
    </Animated.View>
  );
}

function arrowColor(colors: ReturnType<typeof useTheme>['colors'], tone: ArrowTone): string {
  if (tone === 'good') return colors.boardArrowGood;
  if (tone === 'bad') return colors.boardArrowBad;
  return colors.boardArrowNeutral;
}

/** A Lichess-style arrow from square centre to square centre: a thick shaft and a wide head. */
function ArrowShape(props: { readonly arrow: BoardArrow; readonly cell: number; readonly orientation: Color; readonly color: string }) {
  const from = squareToCell(props.arrow.from, props.orientation);
  const to = squareToCell(props.arrow.to, props.orientation);
  const x1 = from.col * props.cell + props.cell / 2;
  const y1 = from.row * props.cell + props.cell / 2;
  const x2 = to.col * props.cell + props.cell / 2;
  const y2 = to.row * props.cell + props.cell / 2;
  const length = Math.hypot(x2 - x1, y2 - y1);
  if (length === 0) return null;
  const ux = (x2 - x1) / length;
  const uy = (y2 - y1) / length;
  const head = props.cell * 0.42;
  const halfHead = props.cell * 0.3;
  // The head ends a little short of the centre, so the piece under it stays readable.
  const tipX = x2 - ux * props.cell * 0.12;
  const tipY = y2 - uy * props.cell * 0.12;
  const baseX = tipX - ux * head;
  const baseY = tipY - uy * head;
  const points = [
    `${tipX},${tipY}`,
    `${baseX - uy * halfHead},${baseY + ux * halfHead}`,
    `${baseX + uy * halfHead},${baseY - ux * halfHead}`,
  ].join(' ');
  return (
    <>
      <Line x1={x1} y1={y1} x2={baseX} y2={baseY} stroke={props.color} strokeWidth={props.cell * 0.17} strokeLinecap="round" />
      <Polygon points={points} fill={props.color} />
    </>
  );
}

function SquareRect(props: { readonly square: string; readonly cell: number; readonly orientation: Color; readonly fill: string }) {
  const { col, row } = squareToCell(props.square, props.orientation);
  return <Rect x={col * props.cell} y={row * props.cell} width={props.cell} height={props.cell} fill={props.fill} />;
}

function HintRing(props: {
  readonly square: string;
  readonly cell: number;
  readonly orientation: Color;
  readonly color: string;
  readonly reducedMotion: boolean;
}) {
  const { col, row } = squareToCell(props.square, props.orientation);
  return (
    <Animated.View
      entering={props.reducedMotion ? undefined : FadeIn.duration(200)}
      pointerEvents="none"
      testID="hint-ring"
      style={[
        styles.hint,
        { left: col * props.cell, top: row * props.cell, width: props.cell, height: props.cell, borderColor: props.color, borderWidth: Math.max(3, props.cell * 0.07) },
      ]}
    />
  );
}

const PieceView = memo(function PieceView(props: {
  readonly piece: BoardPiece;
  readonly cell: number;
  readonly orientation: Color;
  readonly animate: boolean;
  readonly faded: boolean;
}) {
  const { col, row } = squareToCell(props.piece.square, props.orientation);
  const targetX = col * props.cell;
  const targetY = row * props.cell;
  const x = useSharedValue(targetX);
  const y = useSharedValue(targetY);
  const cellRef = useRef(props.cell);

  useEffect(() => {
    // Resizing the board moves pieces instantly; only real moves animate.
    const resized = cellRef.current !== props.cell;
    cellRef.current = props.cell;
    if (props.animate && !resized) {
      const timing = { duration: MOVE_MS, easing: Easing.out(Easing.cubic) };
      x.value = withTiming(targetX, timing);
      y.value = withTiming(targetY, timing);
    } else {
      x.value = targetX;
      y.value = targetY;
    }
  }, [targetX, targetY, props.animate, props.cell, x, y]);

  const style = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }, { translateY: y.value }] }));
  return (
    <Animated.View
      pointerEvents="none"
      exiting={FadeOut.duration(140)}
      testID={`piece-${props.piece.square}-${props.piece.code}`}
      style={[styles.piece, { width: props.cell, height: props.cell }, style]}
    >
      {/* Opacity lives on an inner view: the outer one owns the exit animation. */}
      <View style={{ opacity: props.faded ? 0.3 : 1 }}>
        <PieceGlyph code={props.piece.code} size={props.cell} />
      </View>
    </Animated.View>
  );
});

function PromotionPicker(props: {
  readonly color: 'w' | 'b';
  readonly cell: number;
  readonly size: number;
  readonly onPick: (piece: (typeof PROMOTION_PIECES)[number]) => void;
  readonly onCancel: () => void;
}) {
  const { colors } = useTheme();
  const button = Math.min(props.cell * 1.25, (props.size - 48) / 4);
  return (
    <Animated.View entering={FadeIn.duration(150)} style={[StyleSheet.absoluteFill, styles.promotionLayer]}>
      <Pressable accessibilityLabel="Cancel promotion" style={[StyleSheet.absoluteFill, { backgroundColor: colors.backdrop }]} onPress={props.onCancel} />
      <View style={[styles.promotionCard, { backgroundColor: colors.card, borderColor: colors.border, shadowColor: colors.shadow }]} testID="promotion-picker">
        {PROMOTION_PIECES.map((piece) => (
          <Pressable
            key={piece}
            accessibilityRole="button"
            accessibilityLabel={`Promote to ${{ q: 'queen', n: 'knight', r: 'rook', b: 'bishop' }[piece]}`}
            onPress={() => props.onPick(piece)}
            testID={`promote-${piece}`}
            style={({ pressed }) => [styles.promotionButton, { width: button, height: button, backgroundColor: pressed ? colors.groupedCard : 'transparent' }]}
          >
            <PieceGlyph code={`${props.color}${piece.toUpperCase()}` as PieceCode} size={button * 0.9} />
          </Pressable>
        ))}
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  board: { borderRadius: 6, overflow: 'hidden' },
  square: { position: 'absolute' },
  rankLabel: { position: 'absolute', top: 1.5, left: 2.5 },
  fileLabel: { position: 'absolute', bottom: 0.5, right: 3 },
  hint: { position: 'absolute', borderRadius: 4 },
  piece: { position: 'absolute', left: 0, top: 0 },
  ghost: { position: 'absolute', left: 0, top: 0, zIndex: 10 },
  promotionLayer: { alignItems: 'center', justifyContent: 'center', borderRadius: 6, overflow: 'hidden' },
  promotionCard: {
    flexDirection: 'row',
    gap: 4,
    padding: 8,
    borderRadius: 16,
    borderWidth: 1,
    shadowOpacity: 0.18,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 10,
  },
  promotionButton: { alignItems: 'center', justifyContent: 'center', borderRadius: 10 },
});
