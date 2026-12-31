// Seuils de l'import des voies locales, calés sur 5 communes (74183, 74276, 74241, 74190,
// 30228). Distances en mètres, parts entre 0 et 1.

// --- Commun ---------------------------------------------------------------

/** Pas d'échantillonnage des tracés. */
export const SAMPLE_STEP = 5;
/** Un libellé est tracé là où un segment de voie passe à moins de cette distance. */
export const COVERED_DISTANCE = 15;
/** Longueur minimale d'un tracé retenu : en deçà, c'est du bruit. */
export const MIN_TRACE_LENGTH = 40;

// --- Appariement par le nom ------------------------------------------------

/** Similarité minimale de deux noms pour les déclarer identiques. */
export const NAME_MATCH_MIN = 0.85;
/** Similarité minimale de deux mots : tolère "Sous"/"Soux", pas "Brans"/"Plan". */
export const WORD_MATCH_MIN = 0.75;
/** Les mots plus courts doivent être strictement identiques. */
export const WORD_FUZZY_MIN_LENGTH = 4;
/** Écart de score en deçà duquel deux voies homonymes sont départagées par la distance. */
export const NAME_TIE_MARGIN = 0.02;
/**
 * Un morceau n'est retenu que s'il passe à cette distance d'un libellé de la voie : au-delà,
 * ce sont en pratique des homonymes d'un autre hameau.
 */
export const HOMONYM_MAX_DISTANCE = 250;

// --- Voies distinctes de même numéro ----------------------------------------

/**
 * Deux noms plus ressemblants désignent la même voie ("Pesse à Lapallud", "la Pallud aux
 * Pesses"). Plus bas que `NAME_MATCH_MIN` : partager le même numéro est déjà un indice.
 */
export const SAME_NUMBER_NAME_MIN = 0.5;
/** Au-delà de cet écart entre libellés et tracés, deux morceaux ne sont pas reliés. */
export const SAME_NUMBER_MAX_GAP = 250;

// --- Retrait des dessertes -------------------------------------------------

/** Une antenne plus longue peut être une vraie branche de la voie : elle est conservée. */
export const BRANCH_MAX_LENGTH = 200;
/** Part minimale de l'antenne longée par un libellé de la voie pour la conserver. */
export const BRANCH_MIN_LABELLED = 0.5;
export const BRANCH_LABEL_DISTANCE = 10;
/** Au départ de l'antenne, le libellé du tronc est forcément proche : portion ignorée. */
export const BRANCH_JUNCTION_MARGIN = 10;
/** En deçà de cet écart de longueur longée, deux antennes sont à égalité. */
export const BRANCH_TIE_LENGTH = 10;

// --- Calage géométrique sur la BD TOPO --------------------------------------

/** Couloir de tolérance entre un tronçon et le libellé qu'il longe. */
export const MATCH_DISTANCE = 8;
/** Part minimale d'un tronçon dans le couloir pour être candidat. */
export const TRONCON_MIN_INSIDE = 0.5;
/** Suffit à un tronçon qui relie deux tronçons candidats : sans lui, la voie serait trouée. */
export const BRIDGE_MIN_INSIDE = 0.3;
/** Part minimale d'un tracé retenu dans le couloir. */
export const TRACE_MIN_INSIDE = 0.8;
/** Coût d'un tronçon = longueur × (1 + facteur × part hors couloir). */
export const OUTSIDE_COST_FACTOR = 4;
/** Une voie est entièrement calée si cette part de ses libellés est couverte. */
export const COMPLETE_MIN_COVERAGE = 0.8;
/** Sinon elle l'est partiellement, si au moins cette longueur de tronçons la longe. */
export const PARTIAL_MIN_LENGTH = 100;
/** Part minimale d'un fragment ("Chemin" seul) recouverte par un tronçon. */
export const FRAGMENT_MIN_COVERAGE = 0.5;

// --- Reprise du tracé cadastral, confirmé par OSM ----------------------------

/** Le chemin est confirmé là où une voie OSM passe à moins de cette distance. */
export const OSM_MATCH_DISTANCE = 10;
/** Interruption tolérée de la confirmation OSM. */
export const OSM_GAP_TOLERANCE = 15;
/** Un libellé qui double à cette distance un tracé déjà repris ne l'est pas deux fois. */
export const DUPLICATE_DISTANCE = 10;
/** Raccord au tracé existant : on suit encore le libellé sur au plus cette distance… */
export const JOIN_MAX_WALK = 30;
/** … tant qu'il s'en rapproche d'au moins autant à chaque pas… */
export const JOIN_MIN_PROGRESS = 1;
/** … puis on s'accroche au tracé, s'il est à moins de cette distance… */
export const JOIN_MAX_DISTANCE = COVERED_DISTANCE + 2 * SAMPLE_STEP;
/** … de préférence à l'une de ses extrémités, si elle est aussi proche que cela. */
export const JOIN_ENDPOINT_DISTANCE = 10;

// --- Chemins sans classement -------------------------------------------------

/** Au-delà de cette part déjà longée par une voie classée, c'est la même voie. */
export const UNCLASSIFIED_MAX_KNOWN = 0.5;

// --- Avertissements ----------------------------------------------------------

/** Longueur sur un grand axe à partir de laquelle prévenir (en deçà : simple traversée). */
export const MAJOR_AXIS_MIN_LENGTH = 50;
