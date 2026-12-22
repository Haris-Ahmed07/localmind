import { BookOpen, Brain, Briefcase, Code, Folder, FlaskConical, GraduationCap, Heart, Languages, Lightbulb, Mic, Palette, PenLine, Rocket, Scale, Stethoscope, Wrench, type LucideIcon } from 'lucide-react';
import { cn } from '../ui/cn.js';

/** The icon names that a project may use next to an emoji. The server stores the name as text. */
const ICONS: Record<string, LucideIcon> = {
  Folder, Stethoscope, GraduationCap, Code, Languages, PenLine, Mic, Briefcase, BookOpen, Brain, Lightbulb, Rocket, Wrench, FlaskConical, Palette, Scale, Heart,
};

export const PROJECT_ICON_NAMES: string[] = Object.keys(ICONS);

interface Props {
  icon: string;
  size?: number;
  className?: string;
}

/** A line icon when the value is one of the known names. Any other value is shown as text, so an emoji works. */
export function ProjectIcon({ icon, size = 16, className }: Props) {
  const Icon = Object.hasOwn(ICONS, icon) ? ICONS[icon] : undefined;
  if (Icon) return <Icon size={size} strokeWidth={1.75} aria-hidden="true" className={cn('shrink-0', className)} />;
  return (
    <span aria-hidden="true" className={cn('inline-grid shrink-0 place-items-center leading-none', className)} style={{ width: size, height: size, fontSize: size * 0.9 }}>
      {icon}
    </span>
  );
}
