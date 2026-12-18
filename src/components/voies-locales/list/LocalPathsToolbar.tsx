"use client";

import {
  Button,
  DropdownMenu,
  DropdownMenuOption,
} from "@gouvfr-lasuite/ui-components";
import { useMemo, useState } from "react";
import styles from "./LocalPathsToolbar.module.css";
import {
  LocalPathPublishButton,
  type PublishHighlightRequest,
} from "./LocalPathPublishButton";
import type { PublicationChange } from "@/lib/publication/types";
import { LocalPathExportModal } from "./LocalPathExportModal";

interface LocalPathToolbarProps {
  changes: PublicationChange[];
  onHighlight: (request: PublishHighlightRequest | null) => void;
}

export function LocalPathToolbar({
  changes,
  onHighlight,
}: LocalPathToolbarProps) {
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);

  const menuOptions = useMemo<DropdownMenuOption[]>(
    () => [
      {
        id: "export",
        label: "Exporter",
        icon: <span className="material-icons">download</span>,
        callback: () => setIsExportModalOpen(true),
      },
    ],
    [],
  );

  return (
    <div className={styles.toolbar}>
      <div className={styles.actions}>
        <DropdownMenu
          options={menuOptions}
          isOpen={isMenuOpen}
          onOpenChange={setIsMenuOpen}
        >
          <Button
            variant="secondary"
            color="neutral"
            size="small"
            icon={<span className="material-icons">more_vert</span>}
            aria-label="Plus d'actions"
            aria-haspopup="menu"
            aria-expanded={isMenuOpen}
            onClick={() => setIsMenuOpen((open) => !open)}
          />
        </DropdownMenu>
        <LocalPathPublishButton changes={changes} onHighlight={onHighlight} />
      </div>
      <LocalPathExportModal
        isOpen={isExportModalOpen}
        onClose={() => setIsExportModalOpen(false)}
      />
    </div>
  );
}
