import type { ptBRReference as SectionType } from '../pt-BR/reference.js';

/** References to registry records (src/lib/reference.ts), in English. Typed by the pt-BR section, so a missing key fails typecheck. */
export const enReference: typeof SectionType = {
  errorReferenceUnknown: (entity, inputs, command) => `No ${entity} matches ${inputs}. See: mdcli ${command} list`,
  errorReferenceAmbiguous: (entity, input, ids, command) =>
    `The name "${input}" belongs to more than one ${entity} (${ids}): use the ID. See: mdcli ${command} list`,
  errorReferenceInactive: (entity, name, id, command) =>
    `The ${entity} "${name}" (${id}) is inactive, so the web app does not offer it. ` +
    `Use an active ${entity} (see: mdcli ${command} list --active) or reactivate it in Meu Dinheiro.`,
};
