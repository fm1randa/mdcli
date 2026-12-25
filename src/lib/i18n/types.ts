import type { ptBRCatalog } from './pt-BR.js';

type PtBRCatalog = typeof ptBRCatalog;

export type MessageKey = keyof PtBRCatalog;

export type MessageArgs<K extends MessageKey> = Parameters<PtBRCatalog[K]>;

/**
 * The catalog shape. The pt-BR catalog defines it, so a key added there must be
 * added to en, and a message with parameters is a function whose signature both
 * catalogs share. It is mapped over the keys, so `message()` can call the entry
 * of a generic key with that key's arguments without a cast.
 */
export type Catalog = { [K in MessageKey]: (...args: MessageArgs<K>) => string };
