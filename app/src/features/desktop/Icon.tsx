import { ICONS, type IconName } from './icons';

export type { IconName } from './icons';

/** 18 everywhere, 16 or 14 where the line is lower, 20 for the two steps along the moves. */
export function Icon({ name, size = 18, className = '' }: { readonly name: IconName; readonly size?: 14 | 16 | 18 | 20; readonly className?: string }) {
  return <svg className={`icon ${className}`} width={size} height={size} viewBox="0 0 24 24" aria-hidden dangerouslySetInnerHTML={{ __html: ICONS[name] }} />;
}
