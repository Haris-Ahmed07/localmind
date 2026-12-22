import { BACKUP_GROUPS, type BackupGroup } from '../../../../lib/backupApi.js';
import { Checkbox } from '../../../../ui/index.js';

interface Props {
  selected: BackupGroup[];
  onChange: (next: BackupGroup[]) => void;
  /** Show only these groups. */
  available?: BackupGroup[];
  detail?: (group: BackupGroup) => string | undefined;
}

export function GroupPicker({ selected, onChange, available, detail }: Props) {
  const toggle = (id: BackupGroup): void => onChange(selected.includes(id) ? selected.filter((item) => item !== id) : [...selected, id]);
  return (
    <div className="grid gap-x-6 gap-y-1 sm:grid-cols-2 lg:grid-cols-3">
      {BACKUP_GROUPS.filter((group) => !available || available.includes(group.id)).map((group) => (
        <Checkbox key={group.id} checked={selected.includes(group.id)} onCheckedChange={() => toggle(group.id)} label={group.label} description={detail?.(group.id) ?? group.help} />
      ))}
    </div>
  );
}
