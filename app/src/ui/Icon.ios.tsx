import { SymbolView, type SymbolWeight } from 'expo-symbols';
import type { ColorValue } from 'react-native';

import { SF_SYMBOLS, type IconName } from './icons';

export interface IconProps {
  readonly name: IconName;
  readonly size?: number;
  readonly color: ColorValue;
  readonly weight?: SymbolWeight;
}

export function Icon({ name, size = 24, color, weight = 'medium' }: IconProps) {
  return (
    <SymbolView
      name={SF_SYMBOLS[name]}
      size={size}
      tintColor={color}
      weight={weight}
      type="monochrome"
      style={{ width: size, height: size }}
    />
  );
}
