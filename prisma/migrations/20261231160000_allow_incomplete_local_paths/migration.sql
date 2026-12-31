-- Une voie importée peut ne pas avoir de classement ni de numéro tant qu'elle est à qualifier.
ALTER TABLE "local_paths" ALTER COLUMN "classement" DROP NOT NULL,
ALTER COLUMN "numero" DROP NOT NULL;

-- Seules les voies qualifiées sont publiées, dans un modèle où ces deux champs sont
-- obligatoires. Contrainte non gérée par Prisma.
ALTER TABLE "local_paths" ADD CONSTRAINT "local_paths_qualifiee_complete"
CHECK ("statut" <> 'qualifiee' OR ("classement" IS NOT NULL AND "numero" IS NOT NULL));
