import styles from "./ProConnectRoadmap.module.css";

const STEPS = [
  {
    title: "À partir du 1er avril 2027 - Création de compte",
    description: "Seules les adresses avec les prérequis seront acceptées",
    emphasis: "pour créer un compte.",
  },
  {
    title: "À partir du 1er janvier 2028 - Connexion",
    description: "Seules les adresses avec les prérequis seront acceptées",
    emphasis: "pour se connecter.",
  },
];

export function ProConnectRoadmap() {
  return (
    <section
      className={styles.roadmap}
      aria-labelledby="proconnect-roadmap-title"
    >
      <h2 id="proconnect-roadmap-title" className={styles.title}>
        Les dates clés
      </h2>
      <p className={styles.intro}>
        ProConnect acceptera bientôt uniquement les adresses professionnelles
        nominatives, sur le nom de domaine de votre collectivité (ex :
        prenom.nom@nomdemairie.fr). Anticipez dès maintenant les délais pour
        obtenir une adresse conforme.
      </p>
      <ol className={styles.steps} role="list">
        {STEPS.map(({ title, description, emphasis }, index) => (
          <li key={title} className={styles.step}>
            <span className={styles.marker} aria-hidden="true">
              {index + 1}
            </span>
            <div className={styles.card}>
              <h3 className={styles.cardTitle}>{title}</h3>
              <p className={styles.cardDescription}>
                {description} <strong>{emphasis}</strong>
              </p>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
