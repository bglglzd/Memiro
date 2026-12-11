import { Folder, FolderMinus } from "lucide-react";
import type { Collection, Meeting } from "../types";
import { MenuBack, MenuItem, MenuSeparator } from "./Menu";

/// Подменю «В папку»: список папок и «Убрать из папки».
export function FolderItems({
  meeting,
  collections,
  onBack,
  onPick,
}: {
  meeting: Meeting;
  collections: Collection[];
  onBack: () => void;
  /// id папки или пустая строка — вне папок.
  onPick: (collection: string) => void;
}) {
  return (
    <>
      <MenuBack onSelect={onBack}>В папку</MenuBack>
      <MenuSeparator />
      {collections.map((c) => (
        <MenuItem key={c.id} icon={Folder} checked={meeting.collection === c.id} onSelect={() => onPick(c.id)}>
          {c.name}
        </MenuItem>
      ))}
      {collections.length === 0 && <p className="menu-note">Папок пока нет. Создайте первую: «⋯» над списком встреч.</p>}
      {meeting.collection && (
        <MenuItem icon={FolderMinus} onSelect={() => onPick("")}>
          Убрать из папки
        </MenuItem>
      )}
    </>
  );
}
