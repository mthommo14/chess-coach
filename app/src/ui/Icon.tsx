// SVG twins of the SF Symbols used on iOS (see icons.ts), for the web and Android.
import type { SymbolWeight } from 'expo-symbols';
import type { ColorValue } from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';

import type { IconName } from './icons';

export interface IconProps {
  readonly name: IconName;
  readonly size?: number;
  readonly color: ColorValue;
  readonly weight?: SymbolWeight;
}

const STROKE: Partial<Record<SymbolWeight, number>> = {
  regular: 1.75,
  medium: 2,
  semibold: 2.4,
  bold: 2.75,
};

export function Icon({ name, size = 24, color, weight = 'medium' }: IconProps) {
  const stroke = String(color);
  const common = {
    stroke,
    strokeWidth: STROKE[weight] ?? 2,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    fill: 'none',
  };
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      {renderPaths(name, common, stroke)}
    </Svg>
  );
}

function renderPaths(
  name: IconName,
  common: Record<string, string | number>,
  color: string,
) {
  switch (name) {
    case 'arrowUp':
      return <Path d="M12 19.5V4.5M5.5 11 12 4.5 18.5 11" {...common} />;
    case 'stop':
      return <Rect x="6" y="6" width="12" height="12" rx="2.5" fill={color} />;
    case 'chevronDown':
      return <Path d="M6 9.5 12 15.5 18 9.5" {...common} />;
    case 'chevronRight':
      return <Path d="M9.5 6 15.5 12 9.5 18" {...common} />;
    case 'chevronLeft':
      return <Path d="M14.5 6 8.5 12 14.5 18" {...common} />;
    case 'xmark':
      return <Path d="M6.5 6.5 17.5 17.5M17.5 6.5 6.5 17.5" {...common} />;
    case 'checkmark':
      return <Path d="M5 12.5 9.5 17 19 7" {...common} />;
    case 'compose':
      return (
        <>
          <Path d="M12 4H6.5A2.5 2.5 0 0 0 4 6.5v11A2.5 2.5 0 0 0 6.5 20h11a2.5 2.5 0 0 0 2.5-2.5V12" {...common} />
          <Path d="M17.6 3.9a1.9 1.9 0 0 1 2.7 2.7L12 14.9l-3.5.8.8-3.5z" {...common} />
        </>
      );
    case 'list':
      return (
        <>
          <Path d="M9.5 6.5H20M9.5 12H20M9.5 17.5H20" {...common} />
          <Circle cx="5" cy="6.5" r="1.25" fill={color} />
          <Circle cx="5" cy="12" r="1.25" fill={color} />
          <Circle cx="5" cy="17.5" r="1.25" fill={color} />
        </>
      );
    case 'exclamationCircle':
      return (
        <>
          <Circle cx="12" cy="12" r="9" {...common} />
          <Path d="M12 7.5V13" {...common} />
          <Circle cx="12" cy="16.4" r="1.1" fill={color} />
        </>
      );
    case 'lightbulb':
      return (
        <>
          <Path d="M9.5 18h5M10.5 21h3" {...common} />
          <Path d="M12 3a6 6 0 0 0-3.6 10.8c.7.5 1.1 1.3 1.1 2.1V16h5v-.1c0-.8.4-1.6 1.1-2.1A6 6 0 0 0 12 3z" {...common} />
        </>
      );
    case 'eye':
      return (
        <>
          <Path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" {...common} />
          <Circle cx="12" cy="12" r="3" {...common} />
        </>
      );
    case 'forward':
      return (
        <>
          <Path d="M5 5.5 14.5 12 5 18.5z" fill={color} stroke={color} strokeLinejoin="round" strokeWidth={1.5} />
          <Path d="M18.5 5.5v13" {...common} />
        </>
      );
    case 'arrowRight':
      return <Path d="M4.5 12h15M13 5.5 19.5 12 13 18.5" {...common} />;
    case 'bubble':
      return <Path d="M5.5 4.5h13a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H10l-4.5 3.5v-3.5a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2z" {...common} />;
    case 'magnifyingglass':
      return (
        <>
          <Circle cx="10.5" cy="10.5" r="6" {...common} />
          <Path d="M15 15l5 5" {...common} />
        </>
      );
    case 'chart':
      return <Path d="M5 20V12M10 20V6M15 20v-9M20 20V9" {...common} />;
    case 'grid':
      return (
        <>
          <Rect x="4" y="4" width="16" height="16" rx="2.5" {...common} />
          <Path d="M9.33 4v16M14.67 4v16M4 9.33h16M4 14.67h16" {...common} />
        </>
      );
    case 'books':
      return (
        <>
          <Rect x="4" y="4.5" width="4.5" height="15" rx="1" {...common} />
          <Rect x="9.75" y="4.5" width="4.5" height="15" rx="1" {...common} />
          <Path d="M16 6.2l3.6-1 3 13.8-3.6 1z" {...common} />
        </>
      );
    case 'wrench':
      return <Path d="M14.5 6.5a4 4 0 0 0 5 5l-8.8 8.8a2.1 2.1 0 0 1-3-3L16.5 8.5a4 4 0 0 1-2-2zM14.7 3.6a4 4 0 0 1 5.7 5.7" {...common} />;
    case 'brain':
      return (
        <>
          <Path d="M12 5.5v13M12 5.5a3 3 0 0 0-5.6-1.2A3 3 0 0 0 4 8.5a3.2 3.2 0 0 0 .5 5.6A3.2 3.2 0 0 0 8 19a3 3 0 0 0 4-.5" {...common} />
          <Path d="M12 5.5a3 3 0 0 1 5.6-1.2A3 3 0 0 1 20 8.5a3.2 3.2 0 0 1-.5 5.6A3.2 3.2 0 0 1 16 19a3 3 0 0 1-4-.5" {...common} />
        </>
      );
    case 'retry':
      return <Path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3M19.5 4.5v4h-4" {...common} />;
    case 'trophy':
      return (
        <>
          <Path d="M7.5 4.5h9v5a4.5 4.5 0 0 1-9 0z" {...common} />
          <Path d="M7.5 6.5H4.5a3 3 0 0 0 3 4M16.5 6.5h3a3 3 0 0 1-3 4M12 14v3.5M8.5 20h7" {...common} />
        </>
      );
    case 'copy':
      return (
        <>
          <Rect x="8.5" y="8.5" width="11.5" height="11.5" rx="2.5" {...common} />
          <Path d="M15.5 8.5V6.5A2.5 2.5 0 0 0 13 4H6.5A2.5 2.5 0 0 0 4 6.5V13a2.5 2.5 0 0 0 2.5 2.5h2" {...common} />
        </>
      );
    case 'flip':
      return <Path d="M8 19.5V4.5M4.5 8 8 4.5 11.5 8M16 4.5v15M12.5 16l3.5 3.5 3.5-3.5" {...common} />;
    case 'reset':
      return <Path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3M4.5 4.5v4h4" {...common} />;
    case 'board':
      return (
        <>
          <Rect x="4" y="4" width="16" height="16" rx="2.5" {...common} />
          <Path d="M4 12h16M12 4v16" {...common} />
          <Rect x="4.9" y="4.9" width="7.1" height="7.1" fill={color} />
          <Rect x="12" y="12" width="7.1" height="7.1" fill={color} />
        </>
      );
    case 'link':
      return <Path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" {...common} />;
  }
}
