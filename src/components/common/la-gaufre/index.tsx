"use client";

import { LaGaufreV2 } from "@gouvfr-lasuite/ui-components";
import type { LaGaufreV2Props } from "@gouvfr-lasuite/ui-components";
import { useEffect, useState } from "react";

type GaufreData = Extract<LaGaufreV2Props, { data: unknown }>["data"];

const API_URL = `https://operateurs.suite.anct.gouv.fr/api/v1.0/lagaufre/services/?operator=${process.env.NEXT_PUBLIC_OPERATOR_ID}`;
const WIDGET_PATH = "https://static.suite.anct.gouv.fr/widgets/lagaufre.js";

let servicesPromise: Promise<GaufreData> | null = null;

function fetchServices(): Promise<GaufreData> {
  servicesPromise ??= fetch(API_URL)
    .then((response) => response.json() as Promise<GaufreData>)
    .catch((error) => {
      servicesPromise = null;
      throw error;
    });
  return servicesPromise;
}

/**
 * Les services sont chargés ici plutôt que par le widget : avec `apiUrl`, le
 * script initialise deux instances en parallèle quand l'effet est exécuté deux
 * fois (StrictMode en dev). Les deux partagent les mêmes évènements globaux, et
 * un clic dans l'une (ex. « Voir plus ») ferme l'autre. Avec `data`, l'init est
 * synchrone et la seconde remplace proprement la première.
 */
export function LaGaufre() {
  const [data, setData] = useState<GaufreData>();

  useEffect(() => {
    let cancelled = false;
    fetchServices()
      .then((services) => {
        if (!cancelled) setData(services);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  if (!data) return null;

  return <LaGaufreV2 data={data} widgetPath={WIDGET_PATH} />;
}
