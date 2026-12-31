"use client";

import {
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
  type ReactNode,
} from "react";
import { useRouter } from "next/navigation";
import {
  Button,
  Checkbox,
  Input,
  Select,
  Tooltip,
  useModals,
  useToastProvider,
  VariantType,
} from "@gouvfr-lasuite/ui-components";
import turfLength from "@turf/length";
import { lineString } from "@turf/helpers";
import styles from "./LocalPathForm.module.css";
import { useLocalPathDrawer } from "../useLocalPathDrawer";
import { LocalPathSegmentForm } from "./LocalPathSegmentForm";
import { LocalPathBulkEditModal } from "./LocalPathBulkEditModal";
import { LeftPanelList } from "@/components/common/left-panel-list/LeftPanelList";
import type { Segment } from "../useLocalPathDrawer";
import { validateLocalPathInput } from "../validation";
import type { LocalPath } from "../types";
import {
  CLASSEMENT_LABELS,
  DELETION_REASON_LABELS,
  GESTIONNAIRE_LABELS,
  missingRequiredFields,
} from "../types";
import {
  LocalPathClassement,
  LocalPathDeletionReason,
  LocalPathGestionnaire,
  LocalPathRevetement,
  LocalPathSource,
  LocalPathStatus,
  LocalPathType,
  LocalPathEtat,
} from "@/generated/prisma/browser";
import { VoiesLocalesFormMap } from "./LocalPathFormMap";
import { geometryBounds } from "@/lib/geo/bounds";
import MapContext from "@/contexts/MapContext";
import { MERGE_TOLERANCE_METERS } from "../useLocalPathDrawer";
import { freeEnds, metersBetween } from "../segment-graph";
import Link from "next/link";
import { trackEvent } from "@/lib/analytics/matomo";

interface LocalPathFormProps {
  codeCommune: string;
  initial?: LocalPath;
  otherPaths?: LocalPath[];
}

const CLASSEMENT_OPTIONS = Object.values(LocalPathClassement).map((value) => ({
  label: CLASSEMENT_LABELS[value],
  value,
}));

const GESTIONNAIRE_OPTIONS = Object.values(LocalPathGestionnaire).map(
  (value) => ({
    label: GESTIONNAIRE_LABELS[value],
    value,
  }),
);

const DELETION_REASON_OPTIONS = Object.values(LocalPathDeletionReason).map(
  (value) => ({
    label: DELETION_REASON_LABELS[value],
    value,
  }),
);

const DEFUSE_ALL_HINT =
  "Gardez au moins un segment dans ce chemin pour défusionner les autres.";

interface SegmentItem {
  segment: Segment;
  index: number;
  length: number;
}

function formatLength(meters: number): string {
  if (meters >= 1000) return `${(meters / 1000).toFixed(2)} km`;
  return `${Math.round(meters)} m`;
}

// Date locale (pas UTC) au format attendu par <input type="date">.
function todayIsoDate(): string {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

// Le <span> capte le survol, qu'un bouton désactivé ne remonte pas.
function HintWhenDisabled({
  hint,
  children,
}: {
  hint: string | null;
  children: ReactNode;
}) {
  if (!hint) return children;
  return (
    <Tooltip content={hint} placement="top">
      <span className={styles.hintAnchor}>{children}</span>
    </Tooltip>
  );
}

function DeletionReasonPrompt({
  pathName,
  onChange,
}: {
  pathName: string;
  onChange: (reason: LocalPathDeletionReason | null) => void;
}) {
  const [reason, setReason] = useState<LocalPathDeletionReason | null>(null);
  return (
    <div className={styles.deletePrompt}>
      <p>Supprimer définitivement la voie « {pathName} » ?</p>
      <Select
        label="Raison de la suppression"
        fullWidth
        options={DELETION_REASON_OPTIONS}
        value={reason ?? undefined}
        onChange={(e) => {
          const value = e.target.value
            ? (e.target.value as LocalPathDeletionReason)
            : null;
          setReason(value);
          onChange(value);
        }}
        clearable
      />
    </div>
  );
}

// Un champ vide n'est pas le numéro 0 : la voie reste à qualifier.
function parseNumero(value: string): number | null {
  return value.trim() === "" ? null : Number(value);
}

async function readError(res: Response, fallback: string): Promise<string> {
  const body = (await res.json().catch(() => null)) as {
    error?: string;
  } | null;
  return body?.error ?? fallback;
}

export function LocalPathForm({
  codeCommune,
  initial,
  otherPaths = [],
}: LocalPathFormProps) {
  const router = useRouter();
  const { mapRef, setMapMessage, setMapChildren, flyToBounds } =
    useContext(MapContext);
  const modals = useModals();
  const { toast } = useToastProvider();
  const [pending, startTransition] = useTransition();

  const notifyError = (message: string) =>
    toast(message, VariantType.ERROR, { duration: 8000 });

  const [nom, setNom] = useState(initial?.nom ?? "");
  const [classement, setClassement] = useState<LocalPathClassement | null>(
    initial ? (initial.classement ?? null) : LocalPathClassement.CHEMIN_RURAL,
  );
  const [numero, setNumero] = useState(
    initial?.numero !== undefined ? String(initial.numero) : "",
  );
  const [commentaire, setCommentaire] = useState(initial?.commentaire ?? "");
  const [gestionnaire, setGestionnaire] =
    useState<LocalPathGestionnaire | null>(initial?.gestionnaire ?? null);
  const [dateDAffectation, setDateDAffectation] = useState(
    initial?.dateDAffectation ?? todayIsoDate(),
  );
  const [hoveredSegmentId, setHoveredSegmentId] = useState<string | null>(null);
  const [checkedSegmentIds, setCheckedSegmentIds] = useState<Set<string>>(
    new Set(),
  );
  const [isBulkEditOpen, setIsBulkEditOpen] = useState(false);
  const deletionReasonRef = useRef<LocalPathDeletionReason | null>(null);

  // Fly to the initial path if provided
  useEffect(() => {
    if (!initial?.segments.length) return;
    const bounds = geometryBounds({
      type: "MultiLineString",
      coordinates: initial.segments.map((s) => s.path.coordinates),
    });
    flyToBounds(bounds);
  }, [flyToBounds, initial]);

  const drawer = useLocalPathDrawer(
    mapRef,
    setMapMessage,
    initial ? { segments: initial.segments } : null,
  );

  // Autres chemins dont une extrémité libre touche (à ~15m près) une extrémité
  // libre du chemin en cours d'édition (ou la pointe du tracé en cours si on est
  // en train de dessiner) : proposés à la fusion.
  const mergeablePaths = useMemo(() => {
    const preview = drawer.previewCoordinates;
    let ends = freeEnds(drawer.segments).map((end) => end.position);
    if (preview) {
      // Le tracé en cours prolonge une extrémité libre (ou démarre un nouveau
      // chemin) : cette extrémité est remplacée par la pointe dynamique.
      const tip = preview.at(-1)!;
      const extended = ends.findIndex(
        (end) => metersBetween(preview[0], end) <= 5,
      );
      ends =
        extended === -1
          ? [...ends, preview[0], tip]
          : ends.map((end, i) => (i === extended ? tip : end));
    }
    if (ends.length === 0) return [];
    return otherPaths.filter((p) => {
      if (drawer.mergedPathIds.includes(p.id)) return false;
      if (p.segments.length === 0) return false;
      const otherEnds = freeEnds(
        p.segments.map((segment) => ({
          coordinates: segment.path.coordinates,
        })),
      );
      return ends.some((end) =>
        otherEnds.some(
          (other) =>
            metersBetween(end, other.position) <= MERGE_TOLERANCE_METERS,
        ),
      );
    });
  }, [
    drawer.segments,
    drawer.previewCoordinates,
    drawer.mergedPathIds,
    otherPaths,
  ]);

  // Exclut les segments supprimés depuis leur sélection.
  const selectedSegmentIds = useMemo(
    () =>
      new Set(
        drawer.segments
          .filter((s) => checkedSegmentIds.has(s.id))
          .map((s) => s.id),
      ),
    [drawer.segments, checkedSegmentIds],
  );
  const checkedIdsList = useMemo(
    () => [...selectedSegmentIds],
    [selectedSegmentIds],
  );

  // `useLayoutEffect` (pas `useEffect`) : doit rester dans le même flush
  // synchrone que le `flushSync` de `useLocalPathDrawer` (glisser d'un point
  // en mode sélection), sinon la ligne éditée ne se met à jour visuellement
  // qu'à l'arrêt du geste (un `useEffect` classique, passif, n'est pas
  // garanti synchrone même sous `flushSync`).
  useLayoutEffect(() => {
    const preview = drawer.previewCoordinates
      ? [
          {
            id: "__preview__",
            coordinates: drawer.previewCoordinates,
            sourceRef: null,
            source: LocalPathSource.MANUEL,
            type: LocalPathType.TRONCON,
            revetement: LocalPathRevetement.NON_REVETU,
            largeurMoyenne: null,
            etat: LocalPathEtat.BON,
            fermeALaCirculation: null,
            servitudes: [],
            delimitation: null,
          },
        ]
      : [];

    const displaySegments = [...drawer.segments, ...preview];

    setMapChildren(
      <VoiesLocalesFormMap
        drawSegments={displaySegments}
        hoveredSegmentId={hoveredSegmentId}
        checkedSegmentIds={checkedIdsList}
        onHoverSegment={setHoveredSegmentId}
        selectedSegmentId={drawer.selectedSegmentId}
        otherPaths={otherPaths}
        mergeablePaths={mergeablePaths}
        onMergePath={drawer.mergePath}
        onCommitDrawSegment={drawer.commitDrawSegment}
      />,
    );

    return () => {
      setMapChildren(null);
    };
  }, [
    setMapChildren,
    drawer.segments,
    drawer.previewCoordinates,
    drawer.mergePath,
    drawer.commitDrawSegment,
    drawer.selectedSegmentId,
    otherPaths,
    mergeablePaths,
    hoveredSegmentId,
    checkedIdsList,
  ]);

  const segmentLengths = useMemo(
    () =>
      drawer.segments.map((seg) =>
        seg.coordinates.length >= 2
          ? turfLength(lineString(seg.coordinates), { units: "meters" })
          : 0,
      ),
    [drawer.segments],
  );
  const totalLength = useMemo(
    () => segmentLengths.reduce((sum, l) => sum + l, 0),
    [segmentLengths],
  );

  const segmentItems = useMemo(
    () =>
      drawer.segments.map((segment, index) => ({
        segment,
        index,
        length: segmentLengths[index] ?? 0,
      })),
    [drawer.segments, segmentLengths],
  );

  const segmentSelection = useMemo(
    () => ({
      selectedKeys: selectedSegmentIds,
      onToggle: (key: string) =>
        setCheckedSegmentIds((prev) => {
          const next = new Set(prev);
          if (next.has(key)) next.delete(key);
          else next.add(key);
          return next;
        }),
      onSelectAll: (keys: string[]) =>
        setCheckedSegmentIds((prev) => new Set([...prev, ...keys])),
      onClear: () => setCheckedSegmentIds(new Set()),
    }),
    [selectedSegmentIds],
  );

  // Raccourci clavier : Delete/Backspace supprime le segment sélectionné.
  // Ignoré quand la saisie est dans un champ de formulaire.
  const { selectedSegmentId, removeSegment } = drawer;
  useEffect(() => {
    if (!selectedSegmentId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Delete" && e.key !== "Backspace") return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        target?.isContentEditable
      )
        return;
      e.preventDefault();
      removeSegment(selectedSegmentId);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectedSegmentId, removeSegment]);

  const isEdit = Boolean(initial);

  // Les segments cochés peuvent être retirés du chemin, ou détachés dans un
  // nouveau chemin s'il en reste au moins un.
  const portion = useMemo(() => {
    const indices = new Set<number>();
    drawer.segments.forEach((s, i) => {
      if (selectedSegmentIds.has(s.id)) indices.add(i);
    });
    return {
      indices,
      canRemove: indices.size > 0,
      canDefuse: indices.size > 0 && indices.size < drawer.segments.length,
    };
  }, [drawer.segments, selectedSegmentIds]);

  function removePortion() {
    if (!portion.canRemove) return;
    drawer.removeSegments([...selectedSegmentIds]);
    setCheckedSegmentIds(new Set());
  }

  // Une voie qualifiée, peut-être publiée, ne peut pas redevenir incomplète.
  function notifyIncompleteQualified(): boolean {
    const missing = missingRequiredFields({
      classement,
      numero: parseNumero(numero),
    });
    if (initial?.statut !== LocalPathStatus.QUALIFIEE || missing.length === 0) {
      return false;
    }
    notifyError(
      `Champ obligatoire pour une voie qualifiée : ${missing.join(", ")}.`,
    );
    return true;
  }

  async function defuse() {
    if (!initial || !portion.canDefuse) return;
    if (notifyIncompleteQualified()) return;
    const decision = await modals.confirmationModal({
      title: "Défusionner ces segments ?",
      children: `Un nouveau chemin à qualifier, sans nom ni numéro, sera créé avec les ${portion.indices.size} segments sélectionnés. Ils seront retirés de ce chemin.`,
    });
    if (decision !== "yes") return;

    const all = drawer.toSegmentsInput();
    const detached = validateLocalPathInput({
      nom: null,
      classement,
      numero: null,
      gestionnaire,
      dateDAffectation,
      commentaire: null,
      segments: all.filter((_, i) => portion.indices.has(i)),
    });
    const remaining = validateLocalPathInput({
      nom: nom.trim() || null,
      classement,
      numero: parseNumero(numero),
      gestionnaire,
      dateDAffectation,
      commentaire: commentaire.trim() || null,
      segments: all.filter((_, i) => !portion.indices.has(i)),
    });
    if (!detached.ok || !remaining.ok) {
      notifyError(
        (!detached.ok && detached.error) ||
          (!remaining.ok && remaining.error) ||
          "La défusion a échoué.",
      );
      return;
    }

    startTransition(async () => {
      try {
        const headers = { "content-type": "application/json" };
        const created = await fetch("/api/voies-locales", {
          method: "POST",
          headers,
          body: JSON.stringify(detached.data),
        });
        if (!created.ok) {
          notifyError(await readError(created, "La défusion a échoué."));
          return;
        }
        const newPath = (await created.json()) as LocalPath;
        const updated = await fetch(`/api/voies-locales/${initial.id}`, {
          method: "PUT",
          headers,
          body: JSON.stringify(remaining.data),
        });
        if (!updated.ok) {
          notifyError(await readError(updated, "La défusion a échoué."));
          return;
        }
        if (drawer.mergedPathIds.length > 0) {
          await Promise.allSettled(
            drawer.mergedPathIds.map((id) =>
              fetch(`/api/voies-locales/${id}`, { method: "DELETE" }),
            ),
          );
        }
        trackEvent({ category: "voies-locales", action: "defusion" });
        toast("Les segments ont été défusionnés.", VariantType.SUCCESS, {
          duration: 5000,
        });
        router.push(`/${codeCommune}/voies-locales/${newPath.id}`);
      } catch {
        notifyError("La défusion a échoué.");
      }
    });
  }

  function submit() {
    if (notifyIncompleteQualified()) return;
    const validation = validateLocalPathInput({
      nom: nom.trim() || null,
      classement,
      numero: parseNumero(numero),
      gestionnaire,
      dateDAffectation,
      commentaire: commentaire.trim() || null,
      segments: drawer.toSegmentsInput(),
    });
    if (!validation.ok) {
      notifyError(validation.error);
      return;
    }

    startTransition(async () => {
      try {
        const url = isEdit
          ? `/api/voies-locales/${initial!.id}`
          : "/api/voies-locales";
        const res = await fetch(url, {
          method: isEdit ? "PUT" : "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(validation.data),
        });
        if (!res.ok) {
          notifyError(await readError(res, "L'enregistrement a échoué."));
          return;
        }
        // Les chemins fusionnés n'existent plus en tant que chemins distincts :
        // leurs segments viennent d'être absorbés dans la voie enregistrée.
        if (drawer.mergedPathIds.length > 0) {
          await Promise.allSettled(
            drawer.mergedPathIds.map((id) =>
              fetch(`/api/voies-locales/${id}`, { method: "DELETE" }),
            ),
          );
        }
        trackEvent({
          category: "voies-locales",
          action: isEdit ? "modification" : "creation",
        });
        if (drawer.mergedPathIds.length > 0) {
          trackEvent({
            category: "voies-locales",
            action: "fusion",
            name: "voies fusionnées",
            value: drawer.mergedPathIds.length,
          });
        }
        const missing = missingRequiredFields(validation.data);
        if (missing.length > 0) {
          toast(
            `Voie enregistrée, à qualifier. À renseigner avant publication : ${missing.join(", ")}.`,
            VariantType.INFO,
            { duration: 8000 },
          );
        } else {
          toast("Voie enregistrée avec succès.", VariantType.SUCCESS, {
            duration: 5000,
          });
        }
        router.push(`/${codeCommune}/voies-locales`);
      } catch {
        notifyError("L'enregistrement a échoué.");
      }
    });
  }

  async function remove() {
    if (!initial) return;
    deletionReasonRef.current = null;
    const decision = await modals.deleteConfirmationModal({
      title: "Supprimer cette voie ?",
      children: (
        <DeletionReasonPrompt
          pathName={initial.nom || "sans nom"}
          onChange={(reason) => {
            deletionReasonRef.current = reason;
          }}
        />
      ),
    });
    if (decision !== "delete") return;
    startTransition(async () => {
      try {
        const res = await fetch(`/api/voies-locales/${initial.id}`, {
          method: "DELETE",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ deletionReason: deletionReasonRef.current }),
        });
        if (!res.ok) {
          notifyError(await readError(res, "La suppression a échoué."));
          return;
        }
        trackEvent({ category: "voies-locales", action: "suppression" });
        toast("Voie supprimée.", VariantType.SUCCESS, { duration: 5000 });
        router.push(`/${codeCommune}/voies-locales`);
      } catch {
        notifyError("La suppression a échoué.");
      }
    });
  }

  const missingFields = missingRequiredFields({
    classement,
    numero: parseNumero(numero),
  });

  return (
    <>
      <form
        className={styles.form}
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
        aria-label={
          isEdit ? "Édition d'un chemin rural" : "Nouveau chemin rural"
        }
      >
        <div className={styles.header}>
          <Link href={`/${codeCommune}/voies-locales`} className={styles.back}>
            <span className="material-icons">arrow_back</span>
            Retour à la liste
          </Link>
        </div>
        <Input
          label="Nom du chemin"
          fullWidth
          value={nom}
          onChange={(e) => setNom(e.target.value)}
          disabled={pending}
        />

        <div className={styles.pathIdentifier}>
          <Select
            label="Classement"
            className={styles.pathType}
            options={CLASSEMENT_OPTIONS}
            value={classement ?? undefined}
            onChange={(e) =>
              setClassement(
                e.target.value ? (e.target.value as LocalPathClassement) : null,
              )
            }
            disabled={pending}
            clearable={false}
          />

          <Input
            className={styles.pathNumber}
            label="Numéro"
            type="number"
            min={0}
            step={1}
            value={numero}
            onChange={(e) => setNumero(e.target.value)}
            disabled={pending}
            aria-describedby={
              missingFields.length > 0 ? "local-path-missing-fields" : undefined
            }
          />
        </div>
        {missingFields.length > 0 && (
          <p id="local-path-missing-fields" className={styles.missingFields}>
            À renseigner avant publication : {missingFields.join(", ")}.
            {initial?.statut !== LocalPathStatus.QUALIFIEE &&
              " Sans cela, la voie reste à qualifier."}
          </p>
        )}

        <Select
          label="Gestionnaire"
          fullWidth
          options={GESTIONNAIRE_OPTIONS}
          value={gestionnaire ?? undefined}
          onChange={(e) =>
            setGestionnaire(
              e.target.value ? (e.target.value as LocalPathGestionnaire) : null,
            )
          }
          clearable
          disabled={pending}
        />

        <Input
          label="Date d'affectation"
          type="date"
          fullWidth
          required
          value={dateDAffectation}
          onChange={(e) => setDateDAffectation(e.target.value)}
          disabled={pending}
        />

        <div className={styles.textareaField}>
          <label
            className={styles.textareaLabel}
            htmlFor="local-path-commentaire"
          >
            Commentaire
          </label>
          <textarea
            id="local-path-commentaire"
            className={styles.textarea}
            value={commentaire}
            onChange={(e) => setCommentaire(e.target.value)}
            disabled={pending}
          />
        </div>

        <section className={styles.segments} aria-label="Segments du chemin">
          <LeftPanelList<SegmentItem>
            variant="inline"
            ariaLabel="Liste des segments"
            items={segmentItems}
            getKey={(item) => item.segment.id}
            selection={segmentSelection}
            onHoverChange={setHoveredSegmentId}
            emptyMessage={
              drawer.isReady
                ? "Cliquez sur la carte pour tracer un segment."
                : "Initialisation de l'outil de dessin\u2026"
            }
            noResultsMessage="Aucun segment."
            header={
              <>
                <h3 className={styles.segmentsHeader}>
                  <span>Segments</span>
                  <span>
                    {drawer.segments.length}
                    {drawer.segments.length > 0 &&
                      ` — ${formatLength(totalLength)}`}
                  </span>
                </h3>
                {selectedSegmentIds.size >= 1 && (
                  <div className={styles.bulkActions}>
                    <Button
                      type="button"
                      size="small"
                      color="brand"
                      variant="secondary"
                      icon={<span className="material-icons">edit</span>}
                      onClick={() => setIsBulkEditOpen(true)}
                      disabled={pending || selectedSegmentIds.size < 2}
                    >
                      Édition multiple ({selectedSegmentIds.size})
                    </Button>

                    <Button
                      type="button"
                      size="small"
                      color="error"
                      variant="secondary"
                      icon={<span className="material-icons">delete</span>}
                      onClick={removePortion}
                      disabled={pending || !portion.canRemove}
                    >
                      Supprimer
                    </Button>
                    <HintWhenDisabled
                      hint={
                        !isEdit
                          ? "Enregistrez le chemin avant de défusionner."
                          : !portion.canDefuse
                            ? DEFUSE_ALL_HINT
                            : null
                      }
                    >
                      <Button
                        type="button"
                        size="small"
                        color="neutral"
                        variant="secondary"
                        icon={
                          <span className="material-icons">call_split</span>
                        }
                        onClick={defuse}
                        disabled={pending || !isEdit || !portion.canDefuse}
                      >
                        Défusionner
                      </Button>
                    </HintWhenDisabled>
                  </div>
                )}
              </>
            }
            renderItem={({ segment: seg, index: i, length }, ctx) => (
              <div
                className={styles.segmentItem}
                onMouseEnter={ctx.onMouseEnter}
                onMouseLeave={ctx.onMouseLeave}
              >
                <Checkbox
                  type="checkbox"
                  className={styles.segmentCheckbox}
                  checked={ctx.selected}
                  onChange={ctx.toggle}
                  aria-label={`Sélectionner le segment ${i + 1}`}
                  disabled={pending}
                />
                <details
                  className={styles.segmentAccordion}
                  open={drawer.selectedSegmentId === seg.id}
                >
                  <summary
                    className={styles.segmentSummary}
                    onClick={(e) => {
                      // Contrôlé par la sélection : un seul segment ouvert à
                      // la fois, synchronisé avec le mode sélection carte.
                      e.preventDefault();
                      drawer.selectSegment(
                        drawer.selectedSegmentId === seg.id ? null : seg.id,
                      );
                    }}
                  >
                    <span className={styles.segmentLabel}>
                      Segment {i + 1}
                      <span className={styles.segmentLength}>
                        {formatLength(length)}
                      </span>
                    </span>
                  </summary>
                  <div className={styles.segmentBody}>
                    <LocalPathSegmentForm
                      index={i}
                      segment={seg}
                      disabled={pending}
                      onChange={(patch) =>
                        drawer.updateSegmentAttributes(seg.id, patch)
                      }
                    />
                  </div>
                </details>
                <Button
                  type="button"
                  variant="tertiary"
                  className={styles.segmentRemove}
                  onClick={() => drawer.removeSegment(seg.id)}
                  aria-label={`Supprimer le segment ${i + 1}`}
                  disabled={pending}
                  icon={<span className="material-icons">delete</span>}
                />
              </div>
            )}
          />
        </section>

        <div className={styles.actions}>
          <Button
            type="button"
            color="neutral"
            variant="tertiary"
            onClick={() => router.push(`/${codeCommune}/voies-locales`)}
            disabled={pending}
          >
            Annuler
          </Button>
          {isEdit && (
            <Button
              type="button"
              color="error"
              variant="tertiary"
              onClick={remove}
              disabled={pending}
            >
              Supprimer
            </Button>
          )}
          <span className={styles.actionsSpacer} />
          <Button type="submit" color="brand" disabled={pending}>
            {pending ? "Enregistrement..." : "Enregistrer"}
          </Button>
        </div>
      </form>
      <LocalPathBulkEditModal
        isOpen={isBulkEditOpen}
        onClose={() => setIsBulkEditOpen(false)}
        count={selectedSegmentIds.size}
        onApply={(patch) =>
          drawer.updateSegmentsAttributes([...selectedSegmentIds], patch)
        }
      />
    </>
  );
}
