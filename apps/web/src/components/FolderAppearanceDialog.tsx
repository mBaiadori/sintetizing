import { useState } from 'react';
import {
  FOLDER_COLOR_PALETTE,
  FOLDER_ICON_OPTIONS,
  type FolderAppearance,
} from '../utils/folder-appearance.js';
import { MaterialIcon, type MaterialIconName } from './MaterialIcon.js';
import { Dialog } from './ui/Dialog.js';

export interface FolderAppearanceDialogProps {
  readonly open: boolean;
  readonly categoryTitle: string;
  readonly initialAppearance: FolderAppearance;
  readonly onClose: () => void;
  readonly onSave: (appearance: FolderAppearance) => void;
}

export function FolderAppearanceDialog({
  open,
  categoryTitle,
  initialAppearance,
  onClose,
  onSave,
}: FolderAppearanceDialogProps) {
  const [selectedIcon, setSelectedIcon] = useState<MaterialIconName | undefined>(
    initialAppearance.icon,
  );
  const [selectedColor, setSelectedColor] = useState<string | undefined>(initialAppearance.color);

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onClose();
      }}
      title={`Personalizar pasta: ${categoryTitle}`}
      mode="adaptive"
      className="folder-appearance-dialog"
    >
      <div className="folder-appearance-body">
        <div className="folder-appearance-preview">
          <span
            className="folder-appearance-preview__icon"
            style={selectedColor ? { color: selectedColor } : undefined}
          >
            <MaterialIcon name={selectedIcon ?? 'folder_open'} />
          </span>
          <span className="folder-appearance-preview__title">{categoryTitle}</span>
        </div>

        <div className="folder-appearance-section">
          <div className="folder-appearance-section__header">
            <span>Ícone</span>
            {selectedIcon && (
              <button
                type="button"
                className="folder-appearance-clear-btn"
                onClick={() => setSelectedIcon(undefined)}
              >
                Remover ícone
              </button>
            )}
          </div>
          <div className="folder-appearance-icons">
            {FOLDER_ICON_OPTIONS.map((iconName) => {
              const active = selectedIcon === iconName;
              return (
                <button
                  key={iconName}
                  type="button"
                  className={
                    active
                      ? 'folder-appearance-icon-btn folder-appearance-icon-btn--active'
                      : 'folder-appearance-icon-btn'
                  }
                  aria-label={iconName}
                  aria-pressed={active}
                  onClick={() => setSelectedIcon(active ? undefined : iconName)}
                >
                  <span style={active && selectedColor ? { color: selectedColor } : undefined}>
                    <MaterialIcon name={iconName} />
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="folder-appearance-section">
          <div className="folder-appearance-section__header">
            <span>Cor (49 tons)</span>
            {selectedColor && (
              <button
                type="button"
                className="folder-appearance-clear-btn"
                onClick={() => setSelectedColor(undefined)}
              >
                Cor padrão
              </button>
            )}
          </div>
          <div className="folder-appearance-colors" role="radiogroup" aria-label="Paleta de cores">
            {FOLDER_COLOR_PALETTE.map((row, rowIdx) => (
              <div key={rowIdx} className="folder-appearance-color-row">
                {row.map((hex) => {
                  const active = selectedColor === hex;
                  return (
                    <button
                      key={hex}
                      type="button"
                      className={
                        active
                          ? 'folder-appearance-swatch folder-appearance-swatch--active'
                          : 'folder-appearance-swatch'
                      }
                      style={{ backgroundColor: hex }}
                      aria-label={`Cor ${hex}`}
                      aria-checked={active}
                      role="radio"
                      onClick={() => setSelectedColor(active ? undefined : hex)}
                    />
                  );
                })}
              </div>
            ))}
          </div>
        </div>

        <div className="folder-appearance-actions">
          <button
            type="button"
            className="btn-secondary"
            onClick={() => {
              onSave({});
              onClose();
            }}
          >
            Restaurar padrão
          </button>
          <button
            type="button"
            className="btn-primary"
            onClick={() => {
              onSave({ icon: selectedIcon, color: selectedColor });
              onClose();
            }}
          >
            Salvar
          </button>
        </div>
      </div>
    </Dialog>
  );
}
