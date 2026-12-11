"use client";

import { ApiBalAdminService } from "@/lib/bal-admin";
import type { BALWidgetConfig } from "@/lib/bal-admin/types";
import { trackEvent } from "@/lib/analytics/matomo";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState, createContext } from "react";
import styles from "./BALWidgetContext.module.css";

interface BALWidgetContextType {
  open: () => void;
  close: () => void;
  navigate: (to: string) => void;
  showWidget: () => void;
  hideWidget: () => void;
  isBalWidgetOpen: boolean;
  isBalWidgetReady: boolean;
  isWidgetVisible: boolean;
}

export const BALWidgetContext = createContext({
  open: () => {},
  close: () => {},
  navigate: (to: string) => {},
  showWidget: () => {},
  hideWidget: () => {},
  isBalWidgetOpen: false,
  isBalWidgetReady: false,
  isWidgetVisible: true,
} as BALWidgetContextType);

interface BALWidgetProviderProps {
  children: React.ReactNode;
}

const BAL_WIDGET_URL = process.env.NEXT_PUBLIC_BAL_WIDGET_URL;
const BAL_WIDGET_ORIGIN = BAL_WIDGET_URL
  ? new URL(BAL_WIDGET_URL).origin
  : null;

const visibleOnPages = ["/"];

const ALLOWED_URL_PROTOCOLS = ["http:", "https:", "mailto:"];
const ALLOWED_TARGETS = ["_blank", "_self", "_parent", "_top"];

// Only allow http(s)/mailto URLs to prevent javascript:/data: XSS via window.open
function sanitizeNavigateTo(content: unknown): {
  href: string;
  target: string;
} | null {
  if (!content || typeof content !== "object") {
    return null;
  }
  const { href, target } = content as { href?: unknown; target?: unknown };
  if (typeof href !== "string") {
    return null;
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(href, window.location.origin);
  } catch {
    return null;
  }

  if (!ALLOWED_URL_PROTOCOLS.includes(parsedUrl.protocol)) {
    return null;
  }

  const safeTarget =
    typeof target === "string" && ALLOWED_TARGETS.includes(target)
      ? target
      : "_blank";

  return { href: parsedUrl.toString(), target: safeTarget };
}

export function BALWidgetProvider({ children }: BALWidgetProviderProps) {
  const balWidgetRef = useRef<HTMLIFrameElement>(null);
  const transitionTimeout = useRef<NodeJS.Timeout>(undefined);
  // Surcharge manuelle (showWidget/hideWidget), valable pour la page courante.
  const [visibilityOverride, setVisibilityOverride] = useState<{
    pathname: string;
    visible: boolean;
  } | null>(null);
  const [isBalWidgetOpen, setIsBalWidgetOpen] = useState(false);
  const [isBalWidgetReady, setIsBalWidgetReady] = useState(false);
  const [isBalWidgetConfigLoaded, setIsBalWidgetConfigLoaded] = useState(false);
  const [balWidgetConfig, setBalWidgetConfig] =
    useState<BALWidgetConfig | null>(null);
  const pathname = usePathname();

  const isWidgetVisible =
    visibilityOverride?.pathname === pathname
      ? visibilityOverride.visible
      : visibleOnPages.includes(pathname);

  const postToWidget = useCallback((message: Record<string, unknown>) => {
    if (balWidgetRef.current && BAL_WIDGET_ORIGIN) {
      balWidgetRef.current.contentWindow?.postMessage(
        message,
        BAL_WIDGET_ORIGIN,
      );
    }
  }, []);

  const open = useCallback(
    () => postToWidget({ type: "BAL_WIDGET_OPEN" }),
    [postToWidget],
  );

  const close = useCallback(
    () => postToWidget({ type: "BAL_WIDGET_CLOSE" }),
    [postToWidget],
  );

  const navigate = useCallback(
    (to: string) => postToWidget({ type: "BAL_WIDGET_NAVIGATE", content: to }),
    [postToWidget],
  );

  // Fetch BAL widget config
  useEffect(() => {
    if (!BAL_WIDGET_ORIGIN) return;

    async function fetchBalWidgetConfig() {
      try {
        const data = await ApiBalAdminService.getBALWidgetConfig();

        setBalWidgetConfig(data);
      } catch (error) {
        console.error(error);
      }
    }

    fetchBalWidgetConfig();
  }, []);

  // Send config to BAL widget
  // once it's ready
  useEffect(() => {
    if (
      balWidgetRef.current &&
      balWidgetConfig &&
      isBalWidgetReady &&
      !isBalWidgetConfigLoaded
    ) {
      postToWidget({ type: "BAL_WIDGET_CONFIG", content: balWidgetConfig });
    }
  }, [
    postToWidget,
    balWidgetConfig,
    isBalWidgetReady,
    isBalWidgetConfigLoaded,
  ]);

  useEffect(() => {
    function BALWidgetMessageHandler(event: MessageEvent) {
      if (event.origin !== BAL_WIDGET_ORIGIN) return;

      switch (event.data?.type) {
        case "BAL_WIDGET_OPENED":
          clearTimeout(transitionTimeout.current);
          setIsBalWidgetOpen(true);
          trackEvent({ category: "bal-widget", action: "ouverture" });
          break;
        case "BAL_WIDGET_CLOSED":
          // Wait for transition to end before closing the iframe
          clearTimeout(transitionTimeout.current);
          transitionTimeout.current = setTimeout(() => {
            setIsBalWidgetOpen(false);
          }, 300);
          break;
        case "BAL_WIDGET_READY":
          setIsBalWidgetReady(true);
          break;
        case "BAL_WIDGET_CONFIG_LOADED":
          setIsBalWidgetConfigLoaded(true);
          break;
        case "BAL_WIDGET_PARENT_NAVIGATE_TO": {
          const safeNavigation = sanitizeNavigateTo(event.data.content);
          if (safeNavigation) {
            window.open(
              safeNavigation.href,
              safeNavigation.target,
              safeNavigation.target === "_blank"
                ? "noopener,noreferrer"
                : undefined,
            );
          }
          break;
        }
        default:
          break;
      }
    }

    window.addEventListener("message", BALWidgetMessageHandler);

    return () => {
      window.removeEventListener("message", BALWidgetMessageHandler);
      clearTimeout(transitionTimeout.current);
    };
  }, []);

  return (
    <BALWidgetContext.Provider
      value={{
        open,
        close,
        navigate,
        showWidget: () => setVisibilityOverride({ pathname, visible: true }),
        hideWidget: () => setVisibilityOverride({ pathname, visible: false }),
        isBalWidgetOpen,
        isBalWidgetReady,
        isWidgetVisible,
      }}
    >
      {children}
      {BAL_WIDGET_URL && (
        <iframe
          ref={balWidgetRef}
          src={BAL_WIDGET_URL}
          title="Centre d'aide"
          className={[
            styles.widget,
            isBalWidgetOpen ? styles.open : "",
            isWidgetVisible ? "" : styles.hidden,
          ]
            .filter(Boolean)
            .join(" ")}
        />
      )}
    </BALWidgetContext.Provider>
  );
}

export const BALWidgetConsumer = BALWidgetContext.Consumer;

export default BALWidgetContext;
