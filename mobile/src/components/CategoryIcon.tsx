import {
  Briefcase,
  Bus,
  HeartPulse,
  Home,
  MoreHorizontal,
  PiggyBank,
  ShoppingBag,
  Utensils,
  Zap,
} from 'lucide-react';
import type { Category, TransactionType } from '../types/api';

interface CategoryIconProps {
  category: Category;
  type?: TransactionType;
  size?: number;
}

const CATEGORY_STYLE: Record<Category, { bg: string; fg: string }> = {
  comida: { bg: '#FBECE1', fg: '#9A430D' },
  transporte: { bg: '#E5F2FA', fg: '#0B5587' },
  servicios: { bg: '#FDF3D7', fg: '#8A5A00' },
  salud: { bg: '#FEECEB', fg: '#A32016' },
  hogar: { bg: '#EAE7FA', fg: '#493699' },
  personal: { bg: '#F5E7F1', fg: '#8A2B6B' },
  sueldo: { bg: '#E3F3EC', fg: '#0B6E4F' },
  otros: { bg: '#EAE5DA', fg: '#4B525C' },
};

export function CategoryIcon({ category, type, size = 22 }: CategoryIconProps) {
  if (type === 'goal_contribution') {
    return (
      <span
        className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#B5DEC9]"
        style={{ backgroundColor: '#E3F3EC', color: '#0B6E4F' }}
        aria-hidden="true"
      >
        <PiggyBank size={size} strokeWidth={1.5} />
      </span>
    );
  }

  const palette = CATEGORY_STYLE[category] ?? CATEGORY_STYLE.otros;

  const renderIcon = () => {
    switch (category) {
      case 'comida':
        return <Utensils size={size} strokeWidth={1.5} />;
      case 'transporte':
        return <Bus size={size} strokeWidth={1.5} />;
      case 'servicios':
        return <Zap size={size} strokeWidth={1.5} />;
      case 'salud':
        return <HeartPulse size={size} strokeWidth={1.5} />;
      case 'hogar':
        return <Home size={size} strokeWidth={1.5} />;
      case 'personal':
        return <ShoppingBag size={size} strokeWidth={1.5} />;
      case 'sueldo':
        return <Briefcase size={size} strokeWidth={1.5} />;
      default:
        return <MoreHorizontal size={size} strokeWidth={1.5} />;
    }
  };

  return (
    <span
      className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-black/10"
      style={{ backgroundColor: palette.bg, color: palette.fg }}
      aria-hidden="true"
    >
      {renderIcon()}
    </span>
  );
}
