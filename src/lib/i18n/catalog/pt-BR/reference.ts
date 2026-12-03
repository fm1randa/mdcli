/** References to registry records (src/lib/reference.ts), in Brazilian Portuguese. The English catalog is typed by this one. */
export const ptBRReference = {
  errorReferenceUnknown: (entity: string, inputs: string, command: string) =>
    `Nenhuma ${entity} corresponde a ${inputs}. Veja: mdcli ${command} list`,
  errorReferenceAmbiguous: (entity: string, input: string, ids: string, command: string) =>
    `O nome "${input}" é de mais de uma ${entity} (${ids}): informe o ID. Veja: mdcli ${command} list`,
  errorReferenceInactive: (entity: string, name: string, id: number, command: string) =>
    `A ${entity} "${name}" (${id}) está inativa, então o app web não a oferece. ` +
    `Use uma ${entity} ativa (veja: mdcli ${command} list --active) ou reative-a no Meu Dinheiro.`,
};
