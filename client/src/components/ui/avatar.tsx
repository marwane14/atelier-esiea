import { cn } from '@/lib/utils';

export interface MemberAvatarProps {
  initials: string;
  color: string;
  name?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  online?: boolean;
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<MemberAvatarProps['size']>, string> = {
  xs: 'h-6 w-6 text-[10px]',
  sm: 'h-7 w-7 text-[11px]',
  md: 'h-8 w-8 text-xs',
  lg: 'h-11 w-11 text-sm',
};

export function MemberAvatar({
  initials,
  color,
  name,
  size = 'md',
  online,
  className,
}: MemberAvatarProps) {
  return (
    <span
      title={name}
      className={cn(
        'relative inline-flex shrink-0 select-none items-center justify-center rounded-full font-semibold text-white ring-2 ring-surface',
        SIZE_CLASSES[size],
        className
      )}
      style={{ backgroundColor: color }}
    >
      {initials.slice(0, 2).toUpperCase()}
      {online !== undefined && (
        <span
          aria-label={online ? 'En ligne' : 'Hors ligne'}
          className={cn(
            'absolute -bottom-0.5 -right-0.5 block h-2.5 w-2.5 rounded-full ring-2 ring-surface',
            online ? 'bg-emerald-500' : 'bg-stone-300'
          )}
        />
      )}
    </span>
  );
}
