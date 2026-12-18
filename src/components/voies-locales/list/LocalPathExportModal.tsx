"use client";

import { useState } from "react";
import {
  Button,
  Modal,
  ModalSize,
  Radio,
  RadioGroup,
} from "@gouvfr-lasuite/ui-components";
import { trackEvent } from "@/lib/analytics/matomo";
import styles from "./LocalPathExportModal.module.css";

type ExportFormat = "csv" | "geojson";

const FORMATS: { value: ExportFormat; label: string; description: string }[] =
  [
    {
      value: "csv",
      label: "CSV",
      description: "Tableur (Excel, LibreOffice…), sans géométrie.",
    },
    {
      value: "geojson",
      label: "GeoJSON",
      description: "Données géographiques pour un SIG (QGIS…).",
    },
  ];

function downloadFile(format: ExportFormat) {
  trackEvent({ category: "voies-locales", action: "export", name: format });
  const link = document.createElement("a");
  link.href = `/api/voies-locales/export/${format}`;
  link.download = "";
  document.body.appendChild(link);
  link.click();
  link.remove();
}

export function LocalPathExportModal({
  isOpen,
  onClose,
}: {
  isOpen: boolean;
  onClose: () => void;
}) {
  const [format, setFormat] = useState<ExportFormat>("csv");

  function handleExport() {
    downloadFile(format);
    onClose();
  }

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      size={ModalSize.SMALL}
      title="Exporter les voies qualifiées"
      rightActions={
        <>
          <Button variant="secondary" color="neutral" onClick={onClose}>
            Annuler
          </Button>
          <Button onClick={handleExport}>Exporter</Button>
        </>
      }
    >
      <fieldset className={styles.fieldset}>
        <legend className={styles.legend}>Format d&apos;export</legend>
        <RadioGroup>
          <div className={styles.options}>
            {FORMATS.map(({ value, label, description }) => (
              <Radio
                key={value}
                name="exportFormat"
                label={label}
                text={description}
                value={value}
                checked={format === value}
                onChange={() => setFormat(value)}
              />
            ))}
          </div>
        </RadioGroup>
      </fieldset>
    </Modal>
  );
}
