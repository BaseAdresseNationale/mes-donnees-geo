import MapContext from "@/contexts/MapContext";
import PanoramaxContext from "@/contexts/PanoramaxContext";
import { useParams, usePathname, useRouter } from "next/navigation";
import { useCallback, useContext, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useMap } from "react-map-gl/maplibre";
import {
  findNearestPictureForSequence,
  getPanoramaxSequenceThumbUrl,
  getPanoramaxThumbUrl,
  PANORAMAX_SEQUENCE_LAYER_ID,
  resolveNearestPictureAfterDive,
  snapPointToSequenceGeometry,
} from "./panoramax.layers";
import styles from "./PanoramaxLensDrag.module.css";
import Image from "next/image";
import { trackEvent } from "@/lib/analytics/matomo";

const DRAG_THRESHOLD_PX = 5;
const DIVE_TARGET_ZOOM = 20;
const DIVE_DURATION_MS = 900;

const SCAN_MODE_MESSAGE = "Scannez une trace Panoramax";
const DRAG_HOVER_MESSAGE = "Relâcher la souris pour ouvrir Panoramax";
const SCAN_HOVER_MESSAGE = "Cliquer pour ouvrir dans Panoramax";

// Inline close icon used to replace the camera-lens image while in scan mode.
const CLOSE_ICON_DATA_URL =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="18" height="18"><path fill="currentColor" d="M12 10.586l4.95-4.95 1.414 1.414L13.414 12l4.95 4.95-1.414 1.414L12 13.414l-4.95 4.95-1.414-1.414L10.586 12l-4.95-4.95L7.05 5.636z"/></svg>',
  );

interface DragState {
  pointerId: number;
  startX: number;
  startY: number;
  initialShowPanoramax: boolean;
  active: boolean;
}

interface LensState {
  x: number;
  y: number;
  sequenceId: string | null;
  pictureId: string | null;
}

export function PanoramaxLensDrag() {
  const map = useMap();
  const pathname = usePathname();
  const router = useRouter();
  const { codeCommune, plugin } = useParams<{
    codeCommune: string;
    plugin: string;
  }>();
  const { showPanoramax, setShowPanoramax, isDiving, setIsDiving, setReturnPath } =
    useContext(PanoramaxContext);
  const { setMapMessage, setSavedFlyToBounds } = useContext(MapContext);

  const dragRef = useRef<DragState | null>(null);
  const justDraggedRef = useRef(false);
  const [lens, setLens] = useState<LensState | null>(null);
  const [scanMode, setScanMode] = useState(false);

  const isViewerRoute = pathname.endsWith("/panoramax-viewer");

  // Always-up-to-date refs so the long-lived window listeners see fresh values.
  const showPanoramaxRef = useRef(showPanoramax);
  useEffect(() => {
    showPanoramaxRef.current = showPanoramax;
  }, [showPanoramax]);
  const scanModeRef = useRef(scanMode);
  useEffect(() => {
    scanModeRef.current = scanMode;
  }, [scanMode]);
  // Fresh pathname for the long-lived window listeners (module route to
  // return to when closing the viewer).
  const pathnameRef = useRef(pathname);
  useEffect(() => {
    pathnameRef.current = pathname;
  }, [pathname]);
  // Remembers showPanoramax value at the moment we entered scan mode, so we
  // can restore it cleanly on exit.
  const initialShowPanoramaxRef = useRef<boolean | null>(null);

  // Query the panoramax feature under the given client coordinates.
  // Returns information about the sequence under the cursor and, when
  // possible, the nearest picture (id + coords). When the picture layer is
  // not yet populated at this zoom level, only the sequence info is returned
  // along with the unprojected lng/lat of the cursor (used as dive target).
  const queryFeatureAt = useCallback(
    (clientX: number, clientY: number) => {
      const m = map.current?.getMap();
      if (!m) return null;
      const container = m.getContainer();
      const rect = container.getBoundingClientRect();
      const px = clientX - rect.left;
      const py = clientY - rect.top;
      if (px < 0 || py < 0 || px > rect.width || py > rect.height) return null;
      const seqFeatures = m.queryRenderedFeatures([px, py], {
        layers: [PANORAMAX_SEQUENCE_LAYER_ID],
      });
      const seq = seqFeatures?.[0];
      const sequenceId =
        (seq?.properties?.id as string | undefined) ??
        (seq?.id != null ? String(seq.id) : undefined);
      if (!sequenceId) return null;
      const ll = m.unproject([px, py]);
      // Snap the cursor to the nearest point on the sequence polyline so the
      // dive lands on the line itself (see snapPointToSequenceGeometry).
      const snapped = snapPointToSequenceGeometry(m, seq, [ll.lng, ll.lat]);
      const nearest = findNearestPictureForSequence(m, px, py, sequenceId);
      return {
        sequenceId,
        pictureId: nearest?.id ?? null,
        coords: nearest?.coords ?? null,
        lngLat: snapped,
      };
    },
    [map],
  );

  const endDrag = useCallback(() => {
    document.body.classList.remove("panoramax-dragging");
    dragRef.current = null;
    // The lens follower stays visible while in scan mode; only hide it otherwise.
    if (!scanModeRef.current) {
      setLens(null);
      setMapMessage(null);
    } else {
      // Drag ended while in scan mode — reset to the default scan message.
      setMapMessage(SCAN_MODE_MESSAGE);
    }
  }, [setMapMessage]);

  // Replaces the toggle’s lens icon with a close icon while in scan mode.
  const swapToggleIcon = useCallback((mode: "close" | "lens") => {
    const button = document.getElementById("panoramax-toggle");
    const img = button?.querySelector("img") as HTMLImageElement | null;
    if (!button || !img) return;
    if (mode === "close") {
      if (!img.dataset.originalSrc) {
        img.dataset.originalSrc = img.src;
      }
      img.src = CLOSE_ICON_DATA_URL;
      img.alt = "Quitter le mode scan Panoramax";
      button.classList.add("scan-mode");
    } else {
      if (img.dataset.originalSrc) {
        img.src = img.dataset.originalSrc;
        delete img.dataset.originalSrc;
      }
      img.alt = "Panoramax";
      button.classList.remove("scan-mode");
    }
  }, []);

  const enterScanMode = useCallback(() => {
    if (scanModeRef.current) return;
    initialShowPanoramaxRef.current = showPanoramaxRef.current;
    setScanMode(true);
    if (!showPanoramaxRef.current) {
      setShowPanoramax(true);
    }
    document.body.classList.add("panoramax-dragging");
    setMapMessage(SCAN_MODE_MESSAGE);
    swapToggleIcon("close");
  }, [setMapMessage, setShowPanoramax, swapToggleIcon]);

  const exitScanMode = useCallback(
    (restoreLayer = true) => {
      if (!scanModeRef.current) return;
      setScanMode(false);
      document.body.classList.remove("panoramax-dragging");
      setMapMessage(null);
      swapToggleIcon("lens");
      setLens(null);
      if (
        restoreLayer &&
        initialShowPanoramaxRef.current !== null &&
        initialShowPanoramaxRef.current !== showPanoramaxRef.current
      ) {
        setShowPanoramax(initialShowPanoramaxRef.current);
      }
      initialShowPanoramaxRef.current = null;
    },
    [setMapMessage, setShowPanoramax, swapToggleIcon],
  );

  // When a dive starts (whether triggered by a feature click in scan mode or by
  // dropping the lens on a feature), exit scan mode. We restore the layer to
  // its original visibility so the toggle returns to its previous state once
  // the viewer closes.
  useEffect(() => {
    if (isDiving && scanModeRef.current) {
      exitScanMode(true);
    }
  }, [isDiving, exitScanMode]);

  // Always exit scan mode when navigating to the viewer route.
  useEffect(() => {
    if (isViewerRoute && scanModeRef.current) {
      exitScanMode(true);
    }
  }, [isViewerRoute, exitScanMode]);

  // Long-lived window listeners — installed once. We read `dragRef.current`
  // imperatively, so handlers don't need to be re-bound on every render.
  useEffect(() => {
    const handlePointerMove = (e: PointerEvent) => {
      const drag = dragRef.current;
      // Track an in-progress drag from the toggle button.
      if (drag && e.pointerId === drag.pointerId) {
        if (!drag.active) {
          const dx = e.clientX - drag.startX;
          const dy = e.clientY - drag.startY;
          if (Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) return;
          drag.active = true;
          // Drag overrides scan-mode toggle on this gesture.
          document.body.classList.add("panoramax-dragging");
          if (!showPanoramaxRef.current) {
            setShowPanoramax(true);
          }
          setMapMessage(SCAN_MODE_MESSAGE);
        }
        const feature = queryFeatureAt(e.clientX, e.clientY);
        const sequenceId = feature?.sequenceId ?? null;
        const pictureId = feature?.pictureId ?? null;
        setLens({ x: e.clientX, y: e.clientY, sequenceId, pictureId });
        setMapMessage(sequenceId ? DRAG_HOVER_MESSAGE : SCAN_MODE_MESSAGE);
        return;
      }
      // Scan mode: lens follows the cursor without an active drag.
      if (scanModeRef.current) {
        const feature = queryFeatureAt(e.clientX, e.clientY);
        const sequenceId = feature?.sequenceId ?? null;
        const pictureId = feature?.pictureId ?? null;
        setLens({ x: e.clientX, y: e.clientY, sequenceId, pictureId });
        setMapMessage(sequenceId ? SCAN_HOVER_MESSAGE : SCAN_MODE_MESSAGE);
      }
    };

    const handlePointerUp = (e: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag || e.pointerId !== drag.pointerId) return;

      if (!drag.active) {
        // No movement — it's a click on the toggle: toggle scan mode.
        justDraggedRef.current = false;
        dragRef.current = null;
        if (scanModeRef.current) {
          exitScanMode(true);
        } else {
          enterScanMode();
        }
        return;
      }

      // A drag occurred — suppress the upcoming synthetic click on the toggle.
      justDraggedRef.current = true;

      const feature = queryFeatureAt(e.clientX, e.clientY);
      const m = map.current?.getMap();

      if (m && feature) {
        // Determine the dive target: the picture coordinates when known,
        // otherwise the lng/lat under the cursor on the sequence.
        const target: [number, number] = feature.coords ?? feature.lngLat;
        const knownPictureId = feature.pictureId;
        const sequenceId = feature.sequenceId;

        // Save current view to restore later (from the viewer page)
        setSavedFlyToBounds(
          m.getBounds().toArray() as [[number, number], [number, number]],
        );
        // Remember the module the user came from so the viewer returns there.
        setReturnPath(pathnameRef.current);
        setIsDiving(true);
        trackEvent({ category: "carte", action: "panoramax-ouverture" });
        const onMoveEnd = async () => {
          m.off("moveend", onMoveEnd);
          let pictureId: string | null = knownPictureId;
          if (!pictureId) {
            const resolved = await resolveNearestPictureAfterDive(
              m,
              target,
              sequenceId,
            );
            pictureId = resolved?.id ?? null;
          }
          setIsDiving(false);
          if (pictureId) {
            router.push(
              `/${codeCommune}/panoramax-viewer?pictureID=${encodeURIComponent(pictureId)}`,
            );
          }
        };
        m.on("moveend", onMoveEnd);
        m.easeTo({
          center: target,
          zoom: DIVE_TARGET_ZOOM,
          duration: DIVE_DURATION_MS,
          essential: true,
        });
        endDrag();
        // After a drag, the toggle should return to its inactive state
        // (sequences only appear in scan mode or while dragging). Preserve
        // it only when the user was already in scan mode.
        if (!scanModeRef.current && showPanoramaxRef.current) {
          setShowPanoramax(false);
        }
        return;
      }

      // Dropped outside any sequence — cancel the drag and exit scan mode if any.
      endDrag();
      if (scanModeRef.current) {
        exitScanMode(true);
      } else if (showPanoramaxRef.current) {
        // Drag forced the layer on; turn it back off.
        setShowPanoramax(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (dragRef.current) {
        endDrag();
      }
      if (scanModeRef.current) {
        exitScanMode(true);
      }
    };

    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerUp);
    window.addEventListener("pointercancel", handlePointerUp);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
      window.removeEventListener("pointercancel", handlePointerUp);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [
    map,
    queryFeatureAt,
    setShowPanoramax,
    setIsDiving,
    setMapMessage,
    router,
    codeCommune,
    plugin,
    endDrag,
    enterScanMode,
    exitScanMode,
    setSavedFlyToBounds,
    setReturnPath,
  ]);

  // Delegate pointerdown on the (imperatively-created) #panoramax-toggle button.
  useEffect(() => {
    if (isViewerRoute) return;
    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      const target = e.target as HTMLElement | null;
      const button = target?.closest?.(
        "#panoramax-toggle",
      ) as HTMLButtonElement | null;
      if (!button) return;
      if (button.hasAttribute("data-unavailable")) return;
      // On touch, prevent the browser from turning this into a scroll/zoom
      // gesture (which would emit pointercancel and abort the drag).
      if (e.pointerType !== "mouse" && e.cancelable) {
        e.preventDefault();
      }
      // Capture the pointer on the button so subsequent pointermove/up keep
      // being delivered to the window listeners even when the finger/cursor
      // leaves the button and moves over the map (whose maplibre handlers
      // would otherwise swallow touch events).
      try {
        button.setPointerCapture(e.pointerId);
      } catch {
        /* setPointerCapture may throw if the pointer is already captured */
      }
      dragRef.current = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        initialShowPanoramax: showPanoramaxRef.current,
        active: false,
      };
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [isViewerRoute]);

  // Swallow the synthetic click that follows pointerup if a drag occurred,
  // so the toggle button doesn't switch state.
  useEffect(() => {
    const onClickCapture = (e: MouseEvent) => {
      if (!justDraggedRef.current) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest?.("#panoramax-toggle")) {
        e.stopPropagation();
        e.preventDefault();
      }
      justDraggedRef.current = false;
    };
    document.addEventListener("click", onClickCapture, true);
    return () => document.removeEventListener("click", onClickCapture, true);
  }, []);

  if (!lens) return null;

  const thumbUrl = lens.pictureId
    ? getPanoramaxThumbUrl(lens.pictureId)
    : lens.sequenceId
      ? getPanoramaxSequenceThumbUrl(lens.sequenceId)
      : null;

  return createPortal(
    <div
      className={`${styles.lens} ${lens.sequenceId ? styles.lensHovering : ""}`}
      style={{
        transform: `translate(${lens.x}px, ${lens.y}px) translate(-50%, -50%)`,
      }}
      aria-hidden="true"
    >
      <Image
        width={24}
        height={24}
        src="/icons/panoramax.svg"
        alt=""
        className={styles.icon}
      />
      {thumbUrl && (
        <Image
          width={100}
          height={100}
          src={thumbUrl}
          alt="Aperçu"
          className={styles.thumb}
          unoptimized
        />
      )}
    </div>,
    document.body,
  );
}
