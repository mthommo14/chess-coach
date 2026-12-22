import { ICONS, type IconName } from './icons';

export type { IconName } from './icons';

export function Icon({ name, className = '' }: { readonly name: IconName; readonly className?: string }) {
  return <svg className={`icon ${className}`} viewBox="0 0 24 24" aria-hidden dangerouslySetInnerHTML={{ __html: ICONS[name] }} />;
}
